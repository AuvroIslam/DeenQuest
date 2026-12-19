package com.deenquest.mobile.alarm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.text.format.DateFormat
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import com.deenquest.mobile.R
import java.lang.ref.WeakReference
import java.util.Date

/**
 * The full-screen alarm, shown over the lock screen the way a clock app does.
 *
 * Launched by the ringing service's full-screen intent. The UI is built in code
 * rather than XML deliberately: these sources are copied into the generated
 * android/ tree by a config plugin, and one self-contained file is far less to
 * go wrong than a file plus a set of resource entries.
 *
 * Colours mirror src/theme.ts (verdigris & brass on stone) and follow the
 * app's light/dark choice, so the alarm looks like the rest of DeenQuest
 * rather than a bare system screen.
 *
 * Dismiss stops the service, which is what actually silences the alarm — this
 * screen only sends the command.
 *
 * It can also *start* the ringer. When Android refuses the ringing service a
 * background start, the loud fallback notification opens this screen instead,
 * and an activity on screen is allowed to start it.
 */
class SalahAlarmActivity : Activity() {

    companion object {
        private const val EXTRA_START_RING = "startRing"

        private var current: WeakReference<SalahAlarmActivity>? = null

        fun intent(context: Context, name: String, body: String, timeMs: Long, startRing: Boolean): Intent =
            Intent(context, SalahAlarmActivity::class.java)
                .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                .putExtra("name", name)
                .putExtra("body", body)
                .putExtra("timeMs", timeMs)
                .putExtra(EXTRA_START_RING, startRing)

        /** The alarm was dismissed elsewhere (notification, swipe) — close. */
        fun closeAll() {
            current?.get()?.let { it.runOnUiThread { it.finish() } }
            current = null
        }

    }

    /**
     * Mirrors DARK_COLORS / LIGHT_COLORS in src/theme.ts. JS sends the app's
     * theme choice with the alarm labels; a missing value means dark, which is
     * also the kinder screen to be woken by.
     */
    private class Palette(
        val bg: String,
        val tile: String,      // the stone well the Kaaba sits in
        val tileEdge: String,
        val text: String,
        val textSub: String,
        val textMuted: String,
        val accent: String,    // the clock and the button
        val onAccent: String,
    )

    private val dark = Palette(
        bg = "#0B1413", tile = "#E9E7E0", tileEdge = "#2C4740",
        text = "#ECEAE4", textSub = "#C3C7C1", textMuted = "#99A39E",
        accent = "#CFA14A", onAccent = "#0B1413",
    )
    private val light = Palette(
        bg = "#E9E7E0", tile = "#F5F4EF", tileEdge = "#CDC9BE",
        text = "#141D1B", textSub = "#38433F", textMuted = "#69716D",
        accent = "#0F5A50", onAccent = "#F5F4EF",
    )

    private val palette: Palette
        get() = if (SalahReminderStore.label(this, "theme", "dark") == "light") light else dark

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        current = WeakReference(this)
        showOverLockScreen()
        render(intent)
    }

    override fun onResume() {
        super.onResume()
        val ringing = SalahReminderStore.ringing(this)
        if (ringing == null) {
            // Dismissed while this screen was in the background.
            finish()
            return
        }
        if (!SalahRingService.running) {
            // Either the fallback path sent us here, or the ringer died: we are
            // in the foreground now, so starting it is allowed.
            val start = Intent(this, SalahRingService::class.java)
                .putExtra("name", ringing.name)
                .putExtra("body", ringing.body)
                .putExtra("timeMs", ringing.timeMs)
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) startForegroundService(start)
                else startService(start)
            } catch (e: Exception) {
                android.util.Log.w("SalahReminder", "Alarm screen could not start the ringer", e)
            }
        }
    }

    override fun onDestroy() {
        if (current?.get() === this) current = null
        super.onDestroy()
    }

    /** A second prayer landing while this is already up — refresh in place. */
    override fun onNewIntent(intent: Intent?) {
        super.onNewIntent(intent)
        setIntent(intent)
        render(intent)
    }

    private fun render(source: Intent?) {
        setContentView(
            buildUi(
                name = source?.getStringExtra("name") ?: "Salah",
                body = source?.getStringExtra("body") ?: "It's time to pray.",
                timeMs = source?.getLongExtra("timeMs", 0L) ?: 0L,
            )
        )
    }

    private fun showOverLockScreen() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true)
            setTurnScreenOn(true)
        } else {
            @Suppress("DEPRECATION")
            window.addFlags(
                WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or
                    WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
            )
        }
        // Keep the display up while it rings, as an alarm should.
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        window.statusBarColor = Color.parseColor(palette.bg)
        window.navigationBarColor = Color.parseColor(palette.bg)
        // Dark system-bar icons on the light (stone) screen.
        if (palette === light && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            @Suppress("DEPRECATION")
            window.decorView.systemUiVisibility =
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
        }
    }

    private fun dp(value: Int): Int = TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics
    ).toInt()

    private fun text(
        value: String,
        sizeSp: Float,
        color: String,
        bold: Boolean = false,
        topMargin: Int = 0,
    ) = TextView(this).apply {
        this.text = value
        setTextColor(Color.parseColor(color))
        setTextSize(TypedValue.COMPLEX_UNIT_SP, sizeSp)
        gravity = Gravity.CENTER
        if (bold) setTypeface(typeface, Typeface.BOLD)
        layoutParams = LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ).apply { setMargins(0, dp(topMargin), 0, 0) }
    }

    private fun buildUi(name: String, body: String, timeMs: Long): View {
        val p = palette
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor(p.bg))
            setPadding(dp(32), dp(56), dp(32), dp(56))
        }

        root.addView(logoTile(p))
        root.addView(text("DeenQuest", 13f, p.textMuted, bold = true, topMargin = 24))
        // Localised ("ফজর" in Bangla): JS hands the labels down with the schedule.
        val shown = SalahReminderStore.displayName(this, name)
        // Long names (Tahajjud, তাহাজ্জুদ) step down a size rather than wrap.
        root.addView(text(shown, if (shown.length > 7) 40f else 50f, p.text, bold = true, topMargin = 8))

        if (timeMs > 0L) {
            val clock = DateFormat.getTimeFormat(this).format(Date(timeMs))
            root.addView(text(clock, 22f, p.accent, bold = true, topMargin = 2))
        }

        root.addView(text(body, 16f, p.textSub, topMargin = 18).apply {
            setPadding(dp(8), 0, dp(8), 0)
            setLineSpacing(dp(4).toFloat(), 1f)
        })

        root.addView(dismissButton(p))
        root.addView(text(SalahReminderStore.label(this, "hint", "Alarm stops when you dismiss"), 12.5f, p.textMuted, topMargin = 16))

        return root
    }

    /**
     * The app icon itself: the Kaaba on its stone tile, so the screen is
     * recognisably DeenQuest at a glance, half asleep.
     */
    private fun logoTile(p: Palette): View {
        val size = dp(112)
        return ImageView(this).apply {
            // The adaptive-icon foreground keeps the mark inside the 66% safe
            // zone, which is exactly the breathing room a round tile needs.
            setImageResource(R.mipmap.ic_launcher_foreground)
            scaleType = ImageView.ScaleType.FIT_CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor(p.tile))
                setStroke(dp(1), Color.parseColor(p.tileEdge))
            }
            layoutParams = LinearLayout.LayoutParams(size, size)
        }
    }

    /** A flat pill in the accent colour, like the app's main buttons. */
    private fun dismissButton(p: Palette): View {
        return TextView(this).apply {
            text = SalahReminderStore.label(this@SalahAlarmActivity, "dismiss", "Dismiss")
            setTextColor(Color.parseColor(p.onAccent))
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 18f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            isAllCaps = false
            background = GradientDrawable().apply {
                cornerRadius = dp(999).toFloat()
                setColor(Color.parseColor(p.accent))
            }
            minWidth = dp(220)
            setPadding(dp(56), dp(18), dp(56), dp(18))
            isClickable = true
            isFocusable = true
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ).apply { setMargins(0, dp(44), 0, 0) }
            setOnClickListener { dismissAlarm() }
        }
    }

    private fun dismissAlarm() {
        // Stopping the service is what silences it; this screen is only a
        // remote control for that.
        SalahRingService.dismiss(this)
        finish()
    }

    /**
     * Back must not silently leave the alarm ringing behind a closed screen, so
     * treat it as Dismiss.
     */
    @Deprecated("Minimal Activity without the AndroidX back callback; intentional")
    override fun onBackPressed() {
        dismissAlarm()
    }
}
