package com.deenquest.mobile.alarm

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Cancels alarms left behind by the previous in-app alarm system.
 *
 * That version armed one AlarmManager alarm per prayer through a receiver we
 * have since deleted. Uninstalling the class does not retract the alarm: it
 * stays registered until it fires once, then is dropped because nothing
 * handles it. Harmless, but it is a stale wakeup the user did not ask for, so
 * we retract it properly on the first run of the new build.
 *
 * A PendingIntent is identified by its request code plus Intent.filterEquals
 * (action and component), not by the class being loadable — so the old ones can
 * still be reconstructed and cancelled even though the receiver is gone.
 */
object SalahLegacyCleanup {
    private const val TAG = "SalahReminder"
    private const val PREFS = "deenquest_salah_reminders"
    private const val KEY_DONE = "legacy_alarms_cleared"

    private const val LEGACY_RECEIVER = "com.deenquest.mobile.alarm.SalahAlarmReceiver"
    private const val LEGACY_ACTION = "com.deenquest.mobile.alarm.FIRE"
    private const val LEGACY_PREFIX = "deenquest-alarm-"

    private val PRAYERS = listOf("Fajr", "Dhuhr", "Asr", "Maghrib", "Isha")

    /** Runs at most once per install; cheap boolean read on every later call. */
    fun runOnce(context: Context) {
        val ctx = context.applicationContext
        val prefs = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (prefs.getBoolean(KEY_DONE, false)) return

        val am = ctx.getSystemService(Context.ALARM_SERVICE) as? AlarmManager
        var cancelled = 0

        for (prayer in PRAYERS) {
            // The old scheduler keyed each alarm by "deenquest-alarm-<Prayer>"
            // and used its String.hashCode() as the request code.
            val requestCode = "$LEGACY_PREFIX$prayer".hashCode()
            val intent = Intent()
                .setClassName(ctx.packageName, LEGACY_RECEIVER)
                .setAction(LEGACY_ACTION)

            // NO_CREATE: only match an alarm that actually exists, so we never
            // create one just to cancel it.
            val existing = PendingIntent.getBroadcast(
                ctx, requestCode, intent,
                PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE
            )
            if (existing != null) {
                am?.cancel(existing)
                existing.cancel()
                cancelled += 1
            }
        }

        prefs.edit().putBoolean(KEY_DONE, true).apply()
        if (cancelled > 0) Log.d(TAG, "Cleared $cancelled legacy alarm(s) from the old build")
    }
}
