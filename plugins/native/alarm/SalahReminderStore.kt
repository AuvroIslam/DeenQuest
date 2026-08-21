package com.deenquest.mobile.alarm

import android.content.Context
import android.content.SharedPreferences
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
 * is what makes the reminders survive offline), but only ever ONE AlarmManager
 * alarm is armed at a time. See SalahReminderScheduler.
 */
object SalahReminderStore {
    private const val PREFS = "deenquest_salah_reminders"
    private const val KEY_ENABLED = "enabled"
    private const val KEY_SCHEDULE = "schedule"
    private const val KEY_BODIES = "bodies"
    private const val KEY_ARMED_TIME = "armed_time"
    private const val KEY_ARMED_NAME = "armed_name"
    private const val KEY_ARMED_EXACT = "armed_exact"
    private const val KEY_ARMED_KIND = "armed_kind"

    /** Post a quiet notification when the prayer's time arrives. */
    const val KIND_NOTIFY = "notify"

    /** Ring for real until dismissed — an alarm the user set themselves. */
    const val KIND_RING = "ring"

    /** A single thing to wake up for: which prayer, when, and what to do. */
    data class Instant(val name: String, val timeMs: Long, val kind: String)

    private fun prefs(context: Context): SharedPreferences =
        context.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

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

    /** First instant strictly after `afterMs`, or null when the list is exhausted. */
    fun nextInstant(context: Context, afterMs: Long): Instant? =
        readSchedule(context).firstOrNull { it.timeMs > afterMs }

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
    fun armedKind(context: Context): String =
        prefs(context).getString(KEY_ARMED_KIND, KIND_NOTIFY) ?: KIND_NOTIFY
}
