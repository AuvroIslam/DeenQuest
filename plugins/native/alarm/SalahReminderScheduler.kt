package com.deenquest.mobile.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.util.Log

/**
 * Keeps exactly ONE AlarmManager alarm armed for the next prayer.
 *
 * Idempotent by construction: every arm goes through a single stable request
 * code, and `reschedule` always cancels before it arms. Calling it three times
 * in a row leaves one alarm, not three.
 *
 * No foreground service is involved — AlarmManager wakes the receiver directly,
 * so nothing of DeenQuest needs to stay resident between prayers.
 */
object SalahReminderScheduler {
    private const val TAG = "SalahReminder"

    /** Stable across the process and across reboots: the uniqueness guarantee. */
    private const val REQUEST_CODE = 7001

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

    private fun pendingIntent(context: Context, flags: Int): PendingIntent? {
        val intent = Intent(context.applicationContext, SalahReminderReceiver::class.java)
            .setAction(SalahReminderReceiver.ACTION_FIRE)
        return PendingIntent.getBroadcast(context.applicationContext, REQUEST_CODE, intent, flags)
    }

    /** Whether we may use exact alarms right now (the user can revoke this). */
    fun canScheduleExact(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        return alarmManager(context)?.canScheduleExactAlarms() == true
    }

    /** Cancel whatever we have armed. Safe when nothing is armed. */
    fun cancel(context: Context) {
        val am = alarmManager(context)
        val pi = pendingIntent(context, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        if (am != null && pi != null) {
            am.cancel(pi)
            pi.cancel()
        }
        SalahReminderStore.clearArmed(context)
    }

    /** True when an alarm of ours is currently registered with the system. */
    fun isArmed(context: Context): Boolean =
        pendingIntent(context, PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE) != null

    /**
     * Cancel, find the next prayer, arm exactly one alarm.
     *
     * This is the single entry point for every trigger — enabling reminders, a
     * settings or location change, an alarm firing, reboot, a timezone change.
     */
    @Synchronized
    fun reschedule(context: Context, notBeforeMs: Long = 0L): Result {
        val ctx = context.applicationContext
        // Retract anything the previous alarm implementation left registered.
        // Self-guarded, so this is a boolean read after the first run.
        SalahLegacyCleanup.runOnce(ctx)
        cancel(ctx)

        if (!SalahReminderStore.isEnabled(ctx)) {
            Log.d(TAG, "Reminders disabled — nothing armed")
            return Result(false, null, 0L, false, "disabled")
        }

        // notBeforeMs is the instant that just fired. AlarmManager can deliver a
        // hair before the wall-clock target, and without this floor "the next
        // one after now" could select the prayer we are currently notifying
        // about — arming it again seconds later and double-notifying.
        val now = maxOf(System.currentTimeMillis(), notBeforeMs)
        val next = SalahReminderStore.nextInstant(ctx, now)
        if (next == null) {
            // JS tops the schedule up on every sync; an empty list means the app
            // has not run for longer than the cached horizon.
            Log.w(TAG, "No future prayer in the cached schedule — needs a refresh")
            return Result(false, null, 0L, false, "schedule_exhausted")
        }

        val am = alarmManager(ctx) ?: return Result(false, null, 0L, false, "no_alarm_manager")
        val pi = pendingIntent(ctx, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            ?: return Result(false, null, 0L, false, "no_pending_intent")

        // Exactness is the only thing the permission changes; the dynamic
        // one-at-a-time behaviour is identical either way, so a user who
        // declines still gets reminders, just with looser timing.
        val exact = canScheduleExact(ctx)
        try {
            if (exact) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
            }
        } catch (e: SecurityException) {
            // The permission can be revoked between the check and the call.
            Log.w(TAG, "Exact alarm refused, falling back to inexact", e)
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, next.timeMs, pi)
            SalahReminderStore.recordArmed(ctx, next.name, next.timeMs, false, next.kind)
            return Result(true, next.name, next.timeMs, false, "armed_inexact_fallback")
        }

        SalahReminderStore.recordArmed(ctx, next.name, next.timeMs, exact, next.kind)
        Log.d(TAG, "Armed ${next.name} for ${next.timeMs} (exact=$exact)")
        return Result(true, next.name, next.timeMs, exact, if (exact) "armed_exact" else "armed_inexact")
    }
}
