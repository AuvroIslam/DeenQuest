package com.deenquest.mobile.alarm

import android.content.Context
import android.content.SharedPreferences
import android.os.Build
import android.os.UserManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject

/**
 * The reminder system's view of the world, held in SharedPreferences so the
 * BroadcastReceiver can read it without waking the React Native process.
 *
 * DeenQuest calculates prayer times in JS (Aladhan, honouring the user's
 * location, calculation method and madhab). Native never recalculates. It is
 * handed a pre-computed ascending list of prayer instants and only ever answers
 * "which one is next?" — so there is exactly one source of truth for the times.
 *
 * Note the distinction from the alarms themselves: this list may span weeks (it
 * is what makes the reminders survive offline), but at most one AlarmManager
 * alarm is armed per slot at a time. See SalahReminderScheduler.
 *
 * Lives in *device-protected* storage. A phone that reboots overnight (Pixels
 * install updates at night, and restart themselves after days locked) sits
 * before its first unlock at Fajr; credential storage is unreadable then, and
 * an alarm that cannot read its schedule cannot ring.
 */
object SalahReminderStore {
    private const val TAG = "SalahReminder"
    const val PREFS = "deenquest_salah_reminders"
    private const val KEY_MIGRATED = "moved_to_device_storage"

    private const val KEY_ENABLED = "enabled"
    private const val KEY_SCHEDULE = "schedule"
    private const val KEY_BODIES = "bodies"
    private const val KEY_LABELS = "labels"
    private const val KEY_ARMED_TIME = "armed_time"
    private const val KEY_ARMED_NAME = "armed_name"
    private const val KEY_ARMED_EXACT = "armed_exact"
    private const val KEY_ARMED_KIND = "armed_kind"
    private const val KEY_RING_TIME = "ring_armed_time"
    private const val KEY_RING_NAME = "ring_armed_name"
    private const val KEY_RINGING_NAME = "ringing_name"
    private const val KEY_RINGING_BODY = "ringing_body"
    private const val KEY_RINGING_TIME = "ringing_time"

    /** Post a quiet notification when the prayer's time arrives. */
    const val KIND_NOTIFY = "notify"

    /** Ring for real until dismissed — an alarm the user set themselves. */
    const val KIND_RING = "ring"

    /** A single thing to wake up for: which prayer, when, and what to do. */
    data class Instant(val name: String, val timeMs: Long, val kind: String)

    /** What is ringing right now, persisted so a killed ringer can come back. */
    data class Ringing(val name: String, val body: String, val timeMs: Long)

    @Volatile private var migrated = false

    fun isUserUnlocked(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return true
        val um = context.getSystemService(UserManager::class.java) ?: return true
        return um.isUserUnlocked
    }

    fun prefs(context: Context): SharedPreferences {
        val app = context.applicationContext
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) {
            return app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        }
        val device = app.createDeviceProtectedStorageContext()
        if (!migrated) migrate(app, device)
        return device.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    }

    /**
     * One-time move of the file earlier builds kept in credential storage.
     * Only possible once the user has unlocked; before that we run on whatever
     * device storage already holds, and try again next time.
     */
    @Synchronized
    private fun migrate(app: Context, device: Context) {
        if (migrated) return
        val devicePrefs = device.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        if (devicePrefs.getBoolean(KEY_MIGRATED, false)) {
            migrated = true
            return
        }
        if (!isUserUnlocked(app)) return
        try {
            // Copied entry by entry rather than moveSharedPreferencesFrom(): a
            // moved file can sit behind an already-cached, empty instance.
            val old = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val edit = devicePrefs.edit()
            for ((key, value) in old.all) {
                when (value) {
                    is Boolean -> edit.putBoolean(key, value)
                    is Long -> edit.putLong(key, value)
                    is Int -> edit.putInt(key, value)
                    is Float -> edit.putFloat(key, value)
                    is String -> edit.putString(key, value)
                }
            }
            edit.putBoolean(KEY_MIGRATED, true).commit()
            old.edit().clear().commit()
            migrated = true
        } catch (e: Exception) {
            Log.w(TAG, "Could not move reminder prefs to device storage", e)
        }
    }

    // ── reminder state ───────────────────────────────────────────────

    fun isEnabled(context: Context): Boolean = prefs(context).getBoolean(KEY_ENABLED, false)

    fun setEnabled(context: Context, enabled: Boolean) {
        prefs(context).edit().putBoolean(KEY_ENABLED, enabled).apply()
    }

    // ── the schedule ─────────────────────────────────────────────────

    /**
     * Replace the whole schedule. `json` is `[{"n":"Fajr","t":1699999999999}, …]`
     * already sorted ascending and already filtered for muted prayers by JS.
     */
    fun setSchedule(context: Context, json: String) {
        prefs(context).edit().putString(KEY_SCHEDULE, json).apply()
    }

    /** Per-prayer notification body text, so the copy lives in JS with the rest. */
    fun setBodies(context: Context, json: String) {
        prefs(context).edit().putString(KEY_BODIES, json).apply()
    }

    /**
     * The words drawn on the alarm screen and notifications, in the app's
     * language: `{"names":{"Fajr":"ফজর",…},"title":"{name} — …","dismiss":…,"hint":…}`.
     * Native has no i18n of its own; without this a Bangla user wakes to English.
     */
    fun setLabels(context: Context, json: String) {
        prefs(context).edit().putString(KEY_LABELS, json).apply()
    }

    private fun labels(context: Context): JSONObject? {
        val raw = prefs(context).getString(KEY_LABELS, null) ?: return null
        return try { JSONObject(raw) } catch (e: Exception) { null }
    }

    /** "ফজর" for "Fajr" in Bangla; the internal name when nothing is stored. */
    fun displayName(context: Context, name: String): String =
        labels(context)?.optJSONObject("names")?.optString(name, "")?.takeIf { it.isNotEmpty() } ?: name

    fun label(context: Context, key: String, fallback: String): String =
        labels(context)?.optString(key, "")?.takeIf { it.isNotEmpty() } ?: fallback

    /** "Fajr — time to pray", localised. */
    fun alarmTitle(context: Context, name: String): String =
        label(context, "title", "{name} — time to pray").replace("{name}", displayName(context, name))

    fun bodyFor(context: Context, name: String): String? {
        val raw = prefs(context).getString(KEY_BODIES, null) ?: return null
        return try {
            val o = JSONObject(raw)
            if (o.has(name)) o.getString(name) else null
        } catch (e: Exception) {
            null
        }
    }

    fun readSchedule(context: Context): List<Instant> {
        val raw = prefs(context).getString(KEY_SCHEDULE, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val out = ArrayList<Instant>(arr.length())
            for (i in 0 until arr.length()) {
                val o = arr.getJSONObject(i)
                val t = o.optLong("t", 0L)
                val n = o.optString("n", "")
                val k = o.optString("k", KIND_NOTIFY)
                if (t > 0L && n.isNotEmpty()) out.add(Instant(n, t, k))
            }
            // Defensive: never trust ordering we did not produce ourselves.
            out.sortedBy { it.timeMs }
        } catch (e: Exception) {
            emptyList()
        }
    }

    /** First instant of `kind` strictly after `afterMs`, or null when exhausted. */
    fun nextInstant(context: Context, afterMs: Long, kind: String): Instant? =
        readSchedule(context).firstOrNull { it.timeMs > afterMs && it.kind == kind }

    /** How far the cached schedule reaches — used to warn JS to top it up. */
    fun horizonMs(context: Context): Long = readSchedule(context).lastOrNull()?.timeMs ?: 0L

    // ── what is currently armed (diagnostics + duplicate detection) ───

    fun recordArmed(context: Context, name: String, timeMs: Long, exact: Boolean, kind: String) {
        prefs(context).edit()
            .putString(KEY_ARMED_NAME, name)
            .putLong(KEY_ARMED_TIME, timeMs)
            .putBoolean(KEY_ARMED_EXACT, exact)
            .putString(KEY_ARMED_KIND, kind)
            .apply()
    }

    fun clearArmed(context: Context) {
        prefs(context).edit()
            .remove(KEY_ARMED_NAME).remove(KEY_ARMED_TIME).remove(KEY_ARMED_EXACT)
            .remove(KEY_ARMED_KIND)
            .apply()
    }

    fun armedName(context: Context): String? = prefs(context).getString(KEY_ARMED_NAME, null)
    fun armedTime(context: Context): Long = prefs(context).getLong(KEY_ARMED_TIME, 0L)
    fun armedExact(context: Context): Boolean = prefs(context).getBoolean(KEY_ARMED_EXACT, false)

    // ── the ring slot: the next alarm the user set ─────────────────────

    fun recordRingArmed(context: Context, name: String, timeMs: Long) {
        prefs(context).edit().putString(KEY_RING_NAME, name).putLong(KEY_RING_TIME, timeMs).apply()
    }

    fun clearRingArmed(context: Context) {
        prefs(context).edit().remove(KEY_RING_NAME).remove(KEY_RING_TIME).apply()
    }

    fun ringArmedName(context: Context): String? = prefs(context).getString(KEY_RING_NAME, null)
    fun ringArmedTime(context: Context): Long = prefs(context).getLong(KEY_RING_TIME, 0L)

    // ── what is ringing right now ──────────────────────────────────────

    /** commit(), not apply(): the process may die a moment later. */
    fun setRinging(context: Context, ringing: Ringing) {
        prefs(context).edit()
            .putString(KEY_RINGING_NAME, ringing.name)
            .putString(KEY_RINGING_BODY, ringing.body)
            .putLong(KEY_RINGING_TIME, ringing.timeMs)
            .commit()
    }

    fun clearRinging(context: Context) {
        prefs(context).edit()
            .remove(KEY_RINGING_NAME).remove(KEY_RINGING_BODY).remove(KEY_RINGING_TIME)
            .commit()
    }

    fun ringing(context: Context): Ringing? {
        val p = prefs(context)
        val name = p.getString(KEY_RINGING_NAME, null) ?: return null
        return Ringing(
            name,
            p.getString(KEY_RINGING_BODY, null) ?: "It's time for $name.",
            p.getLong(KEY_RINGING_TIME, 0L),
        )
    }
}
