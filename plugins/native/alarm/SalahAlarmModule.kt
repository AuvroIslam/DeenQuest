package com.deenquest.mobile.alarm

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

/**
 * The JS bridge for DeenQuest's salah scheduling.
 *
 * JS computes every prayer time and hands down one ordered schedule; native
 * keeps exactly one AlarmManager alarm armed for whichever entry comes next and
 * either posts a notification (the prayer's own time) or rings until dismissed
 * (an alarm the user set). See SalahReminderScheduler for the arming rules.
 */
class SalahAlarmModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {
    override fun getName(): String = "SalahAlarmModule"

    // ── Dynamic salah reminders ──────────────────────────────────────
    // JS owns the prayer-time calculation and hands down a pre-computed
    // schedule; native owns "arm exactly one alarm for the next one".

    /**
     * Replace the cached schedule and re-arm. `scheduleJson` is an ascending
     * `[{"n":"Fajr","t":<epochMs>}, …]`, already filtered for muted prayers;
     * `bodiesJson` maps prayer name to notification body.
     */
    @ReactMethod
    fun setSalahSchedule(scheduleJson: String, bodiesJson: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            SalahReminderStore.setSchedule(ctx, scheduleJson)
            SalahReminderStore.setBodies(ctx, bodiesJson)
            promise.resolve(resultMap(SalahReminderScheduler.reschedule(ctx)))
        } catch (e: Exception) {
            Log.e(TAG, "Failed to set salah schedule", e)
            promise.reject("SCHEDULE_ERROR", e.message, e)
        }
    }

    /** Turn reminders on or off. Off cancels the armed alarm immediately. */
    @ReactMethod
    fun setRemindersEnabled(enabled: Boolean, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            SalahReminderStore.setEnabled(ctx, enabled)
            promise.resolve(resultMap(SalahReminderScheduler.reschedule(ctx)))
        } catch (e: Exception) {
            Log.e(TAG, "Failed to toggle reminders", e)
            promise.reject("TOGGLE_ERROR", e.message, e)
        }
    }

    /** Re-arm from the existing cached schedule (settings change, app resume). */
    @ReactMethod
    fun refreshReminders(promise: Promise) {
        try {
            promise.resolve(resultMap(SalahReminderScheduler.reschedule(reactApplicationContext)))
        } catch (e: Exception) {
            promise.reject("REFRESH_ERROR", e.message, e)
        }
    }

    /** Current state, for the settings UI and for verifying no duplicates. */
    @ReactMethod
    fun getReminderStatus(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val map = Arguments.createMap()
            map.putBoolean("enabled", SalahReminderStore.isEnabled(ctx))
            map.putBoolean("canScheduleExact", SalahReminderScheduler.canScheduleExact(ctx))
            map.putBoolean("armed", SalahReminderScheduler.isArmed(ctx))
            map.putString("armedName", SalahReminderStore.armedName(ctx))
            map.putDouble("armedTime", SalahReminderStore.armedTime(ctx).toDouble())
            map.putBoolean("armedExact", SalahReminderStore.armedExact(ctx))
            map.putInt("scheduleSize", SalahReminderStore.readSchedule(ctx).size)
            map.putDouble("horizon", SalahReminderStore.horizonMs(ctx).toDouble())
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("STATUS_ERROR", e.message, e)
        }
    }

    /**
     * Open Android's "Alarms & reminders" screen for DeenQuest. Returns false
     * when the OS has no such screen (pre-Android 12), so the UI can avoid
     * offering a button that goes nowhere.
     */
    @ReactMethod
    fun openExactAlarmSettings(promise: Promise) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            promise.resolve(false)
            return
        }
        try {
            val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)
                .setData(Uri.parse("package:${reactApplicationContext.packageName}"))
            val activity = reactApplicationContext.currentActivity
            if (activity != null) {
                activity.startActivity(intent)
            } else {
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                reactApplicationContext.startActivity(intent)
            }
            promise.resolve(true)
        } catch (e: Exception) {
            Log.w(TAG, "Could not open exact alarm settings", e)
            promise.resolve(false)
        }
    }

    private fun resultMap(r: SalahReminderScheduler.Result) = Arguments.createMap().apply {
        putBoolean("armed", r.armed)
        putString("name", r.name)
        putDouble("timeMs", r.timeMs.toDouble())
        putBoolean("exact", r.exact)
        putString("reason", r.reason)
    }

    companion object {
        private const val TAG = "SalahAlarmModule"
    }
}
