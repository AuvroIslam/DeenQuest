package com.deenquest.mobile.alarm

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.InsetDrawable
import android.graphics.drawable.LayerDrawable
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
 * Colours and the button's 4dp "depth" edge mirror src/theme.ts so the alarm
 * looks like the rest of DeenQuest rather than a bare system screen.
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

        // Mirrors DARK_COLORS in src/theme.ts.
        const val BG = "#0F0A1E"
        const val SURFACE = "#1E1060"      // primaryBg
        const val PRIMARY = "#7C3AED"
        const val PRIMARY_DARK = "#5B21B6" // DEPTH.button border
        const val PRIMARY_LIGHT = "#A78BFA"
        const val TEXT = "#F0EEFF"
        const val TEXT_SUB = "#B8B0F0"
        const val TEXT_MUTED = "#6B64A8"
    }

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
        window.statusBarColor = Color.parseColor(BG)
        window.navigationBarColor = Color.parseColor(BG)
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
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setBackgroundColor(Color.parseColor(BG))
            setPadding(dp(32), dp(56), dp(32), dp(56))
        }

        root.addView(logoBadge())
        root.addView(text("DEENQUEST", 11f, TEXT_MUTED, topMargin = 28))
        // Localised ("ফজর" in Bangla): JS hands the labels down with the schedule.
        val shown = SalahReminderStore.displayName(this, name)
        // Long names (Tahajjud, তাহাজ্জুদ) step down a size rather than wrap.
        root.addView(text(shown, if (shown.length > 7) 38f else 46f, TEXT, bold = true, topMargin = 10))

        if (timeMs > 0L) {
            val clock = DateFormat.getTimeFormat(this).format(Date(timeMs))
            root.addView(text(clock, 20f, PRIMARY_LIGHT, topMargin = 2))
        }

        root.addView(text(body, 15f, TEXT_SUB, topMargin = 18).apply {
            setPadding(dp(8), 0, dp(8), 0)
            setLineSpacing(dp(4).toFloat(), 1f)
        })

        root.addView(dismissButton())
        root.addView(text(SalahReminderStore.label(this, "hint", "Alarm stops when you dismiss"), 11.5f, TEXT_MUTED, topMargin = 16))

        return root
    }

    /** The notification mark in a soft circular well, echoing the app's icon wells. */
    private fun logoBadge(): View {
        val size = dp(124)
        val badge = ImageView(this).apply {
            setImageResource(R.drawable.notification_icon)
            setColorFilter(Color.parseColor(PRIMARY_LIGHT))
            // Tight padding: the mark should read as the subject of the circle,
            // not float in the middle of it.
            val pad = dp(14)
            setPadding(pad, pad, pad, pad)
            scaleType = ImageView.ScaleType.FIT_CENTER
            background = GradientDrawable().apply {
                shape = GradientDrawable.OVAL
                setColor(Color.parseColor(SURFACE))
                setStroke(dp(1), Color.parseColor(PRIMARY_DARK))
            }
            layoutParams = LinearLayout.LayoutParams(size, size)
        }
        return badge
    }

    /**
     * The app's signature button: a pill with a darker 4dp lower edge, matching
     * DEPTH.button in the theme.
     */
    private fun dismissButton(): View {
        val radius = dp(999).toFloat()
        val shadow = GradientDrawable().apply {
            cornerRadius = radius
            setColor(Color.parseColor(PRIMARY_DARK))
        }
        val face = InsetDrawable(
            GradientDrawable().apply {
                cornerRadius = radius
                setColor(Color.parseColor(PRIMARY))
            },
            0, 0, 0, dp(4)
        )

        return TextView(this).apply {
            text = SalahReminderStore.label(this@SalahAlarmActivity, "dismiss", "Dismiss")
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 17f)
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.CENTER
            isAllCaps = false
            background = LayerDrawable(arrayOf(shadow, face))
            setPadding(dp(56), dp(18), dp(56), dp(20))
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
