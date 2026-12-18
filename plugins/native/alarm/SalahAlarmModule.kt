package com.deenquest.mobile.alarm

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.provider.Settings
import android.util.Log
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.LifecycleEventListener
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
class SalahAlarmModule(reactContext: ReactApplicationContext) :
    ReactContextBaseJavaModule(reactContext), LifecycleEventListener {
    override fun getName(): String = "SalahAlarmModule"

    init {
        reactContext.addLifecycleEventListener(this)
    }

    /**
     * Opening DeenQuest while an alarm rings lands on the alarm screen. That
     * matters when notifications are blocked: the ringer still sounds, but
     * with no notification there would otherwise be no Dismiss to press.
     */
    override fun onHostResume() {
        val ctx = reactApplicationContext
        val ringing = SalahReminderStore.ringing(ctx) ?: return
        try {
            ctx.startActivity(
                SalahAlarmActivity.intent(ctx, ringing.name, ringing.body, ringing.timeMs, startRing = true)
            )
        } catch (e: Exception) {
            Log.w(TAG, "Could not bring up the ringing alarm", e)
        }
    }

    override fun onHostPause() {}
    override fun onHostDestroy() {}

    /**
     * Restart DeenQuest from its launcher activity. Android only applies a
     * layout-direction change (I18nManager.forceRTL, for Urdu / Arabic /
     * Persian) on a fresh process, so the language picker calls this after
     * switching between a left-to-right and a right-to-left language.
     */
    @ReactMethod
    fun restartApp() {
        val ctx = reactApplicationContext
        val launch = ctx.packageManager.getLaunchIntentForPackage(ctx.packageName) ?: return
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
        ctx.currentActivity?.finishAffinity()
        ctx.startActivity(launch)
        Runtime.getRuntime().exit(0)
    }

    /**
     * Arm a real alarm `seconds` from now for `name`. It goes through the same
     * receiver, ringer and lock-screen path as a prayer alarm, so a user can
     * lock the phone and hear exactly what they will hear at prayer time.
     * Resolves whether it was armed exactly (false: Android will not let it ring).
     */
    @ReactMethod
    fun testAlarm(name: String, seconds: Double, promise: Promise) {
        try {
            val ms = (seconds.coerceIn(3.0, 3600.0) * 1000).toLong()
            promise.resolve(SalahReminderScheduler.armTest(reactApplicationContext, name, ms))
        } catch (e: Exception) {
            promise.reject("TEST_ERROR", e.message, e)
        }
    }

    // ── Dynamic salah reminders ──────────────────────────────────────
    // JS owns the prayer-time calculation and hands down a pre-computed
    // schedule; native owns "arm exactly one alarm for the next one".

    /**
     * Replace the cached schedule and re-arm. `scheduleJson` is an ascending
     * `[{"n":"Fajr","t":<epochMs>}, …]`, already filtered for muted prayers;
     * `bodiesJson` maps prayer name to notification body.
     */
    @ReactMethod
    fun setSalahSchedule(scheduleJson: String, bodiesJson: String, labelsJson: String, promise: Promise) {
        try {
            val ctx = reactApplicationContext
            SalahReminderStore.setSchedule(ctx, scheduleJson)
            SalahReminderStore.setBodies(ctx, bodiesJson)
            SalahReminderStore.setLabels(ctx, labelsJson)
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
            // Whichever slot goes off first — a prayer's notification or an alarm.
            val notifyAt = SalahReminderStore.armedTime(ctx)
            val ringAt = SalahReminderStore.ringArmedTime(ctx)
            val ringFirst = ringAt > 0L && (notifyAt <= 0L || ringAt < notifyAt)
            map.putString(
                "armedName",
                if (ringFirst) SalahReminderStore.ringArmedName(ctx) else SalahReminderStore.armedName(ctx)
            )
            map.putDouble("armedTime", (if (ringFirst) ringAt else notifyAt).toDouble())
            map.putBoolean("ringing", SalahReminderStore.ringing(ctx) != null)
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

    // ── Reliability: what can stop an alarm on this particular phone ──

    /**
     * Everything Android will tell us about whether an alarm can ring here.
     * The autostart switch some brands add is not readable by any API, so all
     * we can report is whether the brand has one.
     */
    @ReactMethod
    fun getAlarmHealth(promise: Promise) {
        try {
            val ctx = reactApplicationContext
            val map = Arguments.createMap()
            map.putInt("sdk", Build.VERSION.SDK_INT)
            map.putString("manufacturer", Build.MANUFACTURER.orEmpty().lowercase())
            map.putBoolean("canScheduleExact", SalahReminderScheduler.canScheduleExact(ctx))
            map.putBoolean("canFullScreen", canUseFullScreenIntent())
            map.putBoolean("ignoringBatteryOptimizations", isIgnoringBatteryOptimizations())
            map.putBoolean("hasAutostartScreen", autostartBrand() != null)
            promise.resolve(map)
        } catch (e: Exception) {
            promise.reject("HEALTH_ERROR", e.message, e)
        }
    }

    /**
     * Android 14 only grants full-screen intents automatically to apps whose
     * core function is alarms or calls. Without it the alarm still rings, but
     * as a heads-up notification instead of taking over the lock screen.
     */
    private fun canUseFullScreenIntent(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
        val nm = reactApplicationContext.getSystemService(NotificationManager::class.java) ?: return true
        return nm.canUseFullScreenIntent()
    }

    private fun isIgnoringBatteryOptimizations(): Boolean {
        val pm = reactApplicationContext.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return true
        return pm.isIgnoringBatteryOptimizations(reactApplicationContext.packageName)
    }

    /** Android 14+'s per-app "Full-screen notifications" switch. */
    @ReactMethod
    fun openFullScreenIntentSettings(promise: Promise) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE &&
            launch(Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).setData(packageUri()))
        ) {
            promise.resolve(true)
            return
        }
        promise.resolve(launch(appDetails()))
    }

    /**
     * DeenQuest's App info page, where Battery → Unrestricted lives on Android
     * 12+ (and Battery saver → No restrictions on MIUI). Deliberately not the
     * "ignore battery optimisations" prompt: that needs a permission Play
     * restricts to a narrow list of app types.
     */
    @ReactMethod
    fun openBatterySettings(promise: Promise) {
        promise.resolve(launch(appDetails()))
    }

    /**
     * The brand's own autostart / background-start screen. These are private
     * activities that move between OS versions, so each known location is tried
     * in turn and App info is the fallback that always exists.
     */
    @ReactMethod
    fun openAutostartSettings(promise: Promise) {
        for ((pkg, cls) in AUTOSTART_SCREENS[autostartBrand()].orEmpty()) {
            val intent = Intent().setComponent(ComponentName(pkg, cls))
            if (launch(intent)) {
                promise.resolve(true)
                return
            }
        }
        promise.resolve(launch(appDetails()))
    }

    private fun autostartBrand(): String? {
        val m = Build.MANUFACTURER.orEmpty().lowercase()
        return when {
            m.contains("xiaomi") || m.contains("redmi") || m.contains("poco") -> "xiaomi"
            m.contains("oppo") || m.contains("realme") || m.contains("oneplus") -> "oppo"
            m.contains("vivo") || m.contains("iqoo") -> "vivo"
            m.contains("huawei") || m.contains("honor") -> "huawei"
            else -> null
        }
    }

    private fun packageUri(): Uri = Uri.parse("package:${reactApplicationContext.packageName}")

    private fun appDetails(): Intent =
        Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).setData(packageUri())

    /** Start a settings screen; false when it does not exist or is not ours to open. */
    private fun launch(intent: Intent): Boolean {
        return try {
            val activity = reactApplicationContext.currentActivity
            if (activity != null) {
                activity.startActivity(intent)
            } else {
                reactApplicationContext.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
            true
        } catch (e: Exception) {
            // ActivityNotFoundException on another OS version, SecurityException
            // when the brand has stopped exporting the screen.
            Log.d(TAG, "Could not open ${intent.component ?: intent.action}: ${e.message}")
            false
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

        /** Known autostart screens per brand family, most current first. */
        private val AUTOSTART_SCREENS: Map<String, List<Pair<String, String>>> = mapOf(
            "xiaomi" to listOf(
                "com.miui.securitycenter" to "com.miui.permcenter.autostart.AutoStartManagementActivity",
            ),
            "oppo" to listOf(
                "com.coloros.safecenter" to "com.coloros.safecenter.permission.startup.StartupAppListActivity",
                "com.coloros.safecenter" to "com.coloros.safecenter.startupapp.StartupAppListActivity",
                "com.oppo.safe" to "com.oppo.safe.permission.startup.StartupAppListActivity",
                "com.oneplus.security" to "com.oneplus.security.chainlaunch.view.ChainLaunchAppListActivity",
            ),
            "vivo" to listOf(
                "com.vivo.permissionmanager" to "com.vivo.permissionmanager.activity.BgStartUpManagerActivity",
                "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager",
                "com.iqoo.secure" to "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity",
            ),
            "huawei" to listOf(
                "com.huawei.systemmanager" to "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity",
                "com.huawei.systemmanager" to "com.huawei.systemmanager.optimize.process.ProtectActivity",
            ),
        )
    }
}
