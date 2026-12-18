package com.deenquest.mobile.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log
import com.deenquest.mobile.MainActivity

/**
 * Keeps at most ONE AlarmManager alarm armed per slot.
 *
 * Two independent slots, because the two kinds of instant have very different
 * stakes:
 *   - **notify** — the quiet notification at a prayer's own time.
 *   - **ring** — an alarm the user set, which must ring. Armed with
 *     setAlarmClock(): the one AlarmManager call Android never defers for Doze,
 *     App Standby buckets or battery saver.
 *
 * They used to share a single chain, which meant an alarm was only armed once
 * the notification before it had fired — so a notification Doze held back past
 * the alarm's time made the chain step over the alarm without ringing it.
 *
 * Idempotent by construction: every arm goes through a stable request code per
 * slot, and `reschedule` always cancels before it arms.
 */
object SalahReminderScheduler {
    private const val TAG = "SalahReminder"

    /** Stable across the process and across reboots: the uniqueness guarantee. */
    private const val REQUEST_CODE = 7001
    private const val WATCHDOG_REQUEST_CODE = 7002
    private const val RING_REQUEST_CODE = 7003
    private const val TEST_REQUEST_CODE = 7004

    /** How often a ringing alarm checks that its ringer is still alive. */
    const val WATCHDOG_INTERVAL_MS = 60_000L

    /** Outcome of a reschedule, surfaced to JS for the settings UI. */
    data class Result(
        val armed: Boolean,
        val name: String?,
        val timeMs: Long,
        val exact: Boolean,
        val reason: String,
    )

    private fun alarmManager(context: Context): AlarmManager? =
        context.getSystemService(Context.ALARM_SERVICE) as? AlarmManager

    private fun pendingIntent(context: Context, action: String, requestCode: Int, flags: Int): PendingIntent? {
        val intent = Intent(context.applicationContext, SalahReminderReceiver::class.java)
            .setAction(action)
        return PendingIntent.getBroadcast(context.applicationContext, requestCode, intent, flags)
    }

    private fun notifyIntent(context: Context, flags: Int) =
        pendingIntent(context, SalahReminderReceiver.ACTION_FIRE, REQUEST_CODE, flags)

    private fun ringIntent(context: Context, flags: Int) =
        pendingIntent(context, SalahReminderReceiver.ACTION_RING, RING_REQUEST_CODE, flags)

    private const val ARM = PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
    private const val PEEK = PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE

    /** Whether we may use exact alarms right now (the user can revoke this). */
    fun canScheduleExact(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return alarmManager(context)?.canScheduleExactAlarms() == true
    }

    /** Cancel whatever we have armed. Safe when nothing is armed. */
    fun cancel(context: Context) {
        val am = alarmManager(context)
        for (pi in listOf(notifyIntent(context, ARM), ringIntent(context, ARM))) {
            if (am != null && pi != null) {
                am.cancel(pi)
                pi.cancel()
            }
        }
        SalahReminderStore.clearArmed(context)
        SalahReminderStore.clearRingArmed(context)
    }

    /** True when an alarm of ours is currently registered with the system. */
    fun isArmed(context: Context): Boolean =
        notifyIntent(context, PEEK) != null || ringIntent(context, PEEK) != null

    /** Tapping the status-bar alarm icon opens the Salah screen. */
    private fun showIntent(context: Context): PendingIntent {
        val launch = Intent(context, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("screen", "Salah")
        return PendingIntent.getActivity(context, 3, launch, ARM)
    }

    /**
     * Arm one alarm that has to go off — the alarm clock path when exact alarms
     * are allowed, the loose one when they are not. Returns whether it is exact.
     */
    private fun armAlarmClock(context: Context, timeMs: Long, pi: PendingIntent): Boolean {
        val am = alarmManager(context) ?: return false
        if (canScheduleExact(context)) {
            try {
                am.setAlarmClock(AlarmManager.AlarmClockInfo(timeMs, showIntent(context)), pi)
                return true
            } catch (e: SecurityException) {
                // The permission can be revoked between the check and the call.
                Log.w(TAG, "Alarm clock refused, falling back to inexact", e)
            }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, timeMs, pi)
        return false
    }

    /**
     * Cancel, find the next of each kind, arm one alarm per slot.
     *
     * This is the single entry point for every trigger — enabling reminders, a
     * settings or location change, an alarm firing, reboot, a timezone change.
     */
    @Synchronized
    fun reschedule(context: Context, notifyNotBeforeMs: Long = 0L, ringNotBeforeMs: Long = 0L): Result {
        val ctx = context.applicationContext
        // Retract anything the previous alarm implementation left registered.
        // Self-guarded, so this is a boolean read after the first run.
        SalahLegacyCleanup.runOnce(ctx)
        cancel(ctx)

        if (!SalahReminderStore.isEnabled(ctx)) {
            Log.d(TAG, "Reminders disabled — nothing armed")
            return Result(false, null, 0L, false, "disabled")
        }

        // The floors are the instant that just fired, per slot. AlarmManager can
        // deliver a hair before the wall-clock target, and without a floor "the
        // next one after now" could select the prayer we are currently handling
        // — arming it again seconds later and firing twice. Per slot, because a
        // notification's floor must never push an alarm past its own time.
        val now = System.currentTimeMillis()
        val am = alarmManager(ctx) ?: return Result(false, null, 0L, false, "no_alarm_manager")
        val exactAllowed = canScheduleExact(ctx)

        var first: Result? = null
        fun consider(r: Result) {
            if (first == null || r.timeMs < first!!.timeMs) first = r
        }

        SalahReminderStore.nextInstant(ctx, maxOf(now, notifyNotBeforeMs), SalahReminderStore.KIND_NOTIFY)?.let { next ->
            val pi = notifyIntent(ctx, ARM) ?: return@let
            var exact = exactAllowed
            try {
                if (exact) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
                } else {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
                }
            } catch (e: SecurityException) {
                Log.w(TAG, "Exact alarm refused, falling back to inexact", e)
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
                exact = false
            }
            SalahReminderStore.recordArmed(ctx, next.name, next.timeMs, exact, next.kind)
            Log.d(TAG, "Armed notify ${next.name} for ${next.timeMs} (exact=$exact)")
            consider(Result(true, next.name, next.timeMs, exact, if (exact) "armed_exact" else "armed_inexact"))
        }

        SalahReminderStore.nextInstant(ctx, maxOf(now, ringNotBeforeMs), SalahReminderStore.KIND_RING)?.let { next ->
            val pi = ringIntent(ctx, ARM) ?: return@let
            val exact = armAlarmClock(ctx, next.timeMs, pi)
            SalahReminderStore.recordRingArmed(ctx, next.name, next.timeMs)
            Log.d(TAG, "Armed ring ${next.name} for ${next.timeMs} (alarmClock=$exact)")
            consider(Result(true, next.name, next.timeMs, exact, if (exact) "armed_exact" else "armed_inexact"))
        }

        // JS tops the schedule up on every sync; nothing to arm means the app
        // has not run for longer than the cached horizon.
        return first ?: Result(false, null, 0L, false, "schedule_exhausted").also {
            Log.w(TAG, "No future prayer in the cached schedule — needs a refresh")
        }
    }

    // ── while ringing ────────────────────────────────────────────────

    /**
     * Re-check the ringer in a minute. If the process was killed mid-ring (low
     * memory, an OEM task killer), this alarm is what brings the sound back —
     * and because it is an alarm clock, it is allowed to start the ringer from
     * the background.
     */
    fun armWatchdog(context: Context) {
        val pi = pendingIntent(context, SalahReminderReceiver.ACTION_WATCHDOG, WATCHDOG_REQUEST_CODE, ARM) ?: return
        armAlarmClock(context, System.currentTimeMillis() + WATCHDOG_INTERVAL_MS, pi)
    }

    fun cancelWatchdog(context: Context) {
        val pi = pendingIntent(context, SalahReminderReceiver.ACTION_WATCHDOG, WATCHDOG_REQUEST_CODE, ARM) ?: return
        alarmManager(context)?.cancel(pi)
        pi.cancel()
    }

    /**
     * A real alarm a few seconds out, through the same receiver and ringer a
     * prayer alarm uses — so testing it proves the whole path, lock screen and
     * all, rather than a shortcut that only looks the same.
     */
    fun armTest(context: Context, name: String, delayMs: Long): Boolean {
        val pi = pendingIntent(context, SalahReminderReceiver.ACTION_TEST, TEST_REQUEST_CODE, ARM) ?: return false
        SalahReminderStore.prefs(context).edit().putString("test_name", name).apply()
        return armAlarmClock(context, System.currentTimeMillis() + delayMs, pi)
    }

    fun testName(context: Context): String =
        SalahReminderStore.prefs(context).getString("test_name", null) ?: "Salah"
}
