package com.deenquest.mobile.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.media.ToneGenerator
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Log
import com.deenquest.mobile.MainActivity
import com.deenquest.mobile.R

/**
 * Rings the alarm until a person dismisses it. There is no timeout.
 *
 * Built so that no single failure leaves the phone silent:
 *   - **Sound.** The user's own alarm tone first, then their ringtone, then a
 *     tone bundled in the app, then a generated beep. A tone set to "None", a
 *     custom file we cannot read, or storage still locked after a reboot all
 *     fall through to the next rather than to silence.
 *   - **Volume.** An alarm stream turned (nearly) all the way down is raised to a floor
 *     for the ring, and put back afterwards.
 *   - **Staying alive.** A health check restarts playback that stalls. If the
 *     process itself is killed, the persisted ringing state plus the watchdog
 *     alarm (see SalahReminderScheduler.armWatchdog) start it again.
 *
 * Plays on the alarm stream, which stays audible with the ringer silenced.
 */
class SalahRingService : Service() {
    companion object {
        private const val TAG = "SalahReminder"
        const val CHANNEL_ID = "salah-ring-v1"
        const val ACTION_DISMISS = "com.deenquest.mobile.alarm.RING_DISMISS"
        private const val NOTIFICATION_ID = 8200

        /** How often playback is checked and, if stalled, restarted. */
        private const val HEALTH_CHECK_MS = 5_000L

        /**
         * An alarm stream below this share of its maximum is raised to it for
         * the ring. Low on purpose: it exists to stop an alarm going off at a
         * volume nobody can hear, not to overrule someone who likes quiet ones.
         */
        private const val VOLUME_FLOOR = 0.2f

        private val VIBRATE_PATTERN = longArrayOf(0, 500, 250, 500, 250, 500, 250, 500)

        /** True while a ringer is up in this process; read by the watchdog. */
        @Volatile var running = false
            private set

        /** The user's own alarm sound, with sensible fallbacks. */
        fun alarmUri(): Uri? =
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)

        /** Stop the alarm from anywhere in the app. */
        fun dismiss(context: Context) {
            val ctx = context.applicationContext
            // Cleared first: from here on nothing may bring the alarm back.
            SalahReminderStore.clearRinging(ctx)
            SalahReminderScheduler.cancelWatchdog(ctx)
            SalahNotifier.cancelAlarmFallback(ctx)
            ctx.stopService(Intent(ctx, SalahRingService::class.java))
            SalahAlarmActivity.closeAll()
        }
    }

    private val attrs: AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    private var mediaPlayer: MediaPlayer? = null
    private var tone: ToneGenerator? = null
    private var vibrator: Vibrator? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private var wakeLock: PowerManager.WakeLock? = null
    private var raisedVolumeFrom: Int? = null
    private var raisedVolumeTo: Int = -1
    private val handler = Handler(Looper.getMainLooper())
    private var ringing = false

    /** Sound sources still to try, in order. */
    private var candidates: MutableList<Uri> = mutableListOf()

    private val healthCheck = object : Runnable {
        override fun run() {
            if (!ringing) return
            val playing = try { mediaPlayer?.isPlaying == true } catch (e: Exception) { false }
            if (!playing && tone == null) {
                Log.w(TAG, "Alarm sound stalled — restarting it")
                startSound()
            }
            handler.postDelayed(this, HEALTH_CHECK_MS)
        }
    }

    override fun onCreate() {
        super.onCreate()
        ensureChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISMISS) {
            dismiss(this)
            return START_NOT_STICKY
        }

        // A null intent is Android restarting us after killing the process;
        // the persisted state says what was ringing. None means it was dismissed.
        val saved = SalahReminderStore.ringing(this)
        val name = intent?.getStringExtra("name") ?: saved?.name
        if (name == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        val body = intent?.getStringExtra("body") ?: saved?.body ?: "It's time to pray."
        val timeMs = intent?.getLongExtra("timeMs", 0L)?.takeIf { it > 0L } ?: saved?.timeMs ?: 0L
        SalahReminderStore.setRinging(this, SalahReminderStore.Ringing(name, body, timeMs))

        try {
            val notification = buildNotification(name, body, timeMs)
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (e: Exception) {
            // Refused (background-start rules). The ringing state and watchdog
            // stay in place; the insistent notification carries it from here.
            Log.w(TAG, "Foreground start refused; handing over to the loud notification", e)
            SalahNotifier.notifyAlarmFallback(this, name, timeMs)
            stopSelf()
            return START_NOT_STICKY
        }
        running = true
        SalahNotifier.cancelAlarmFallback(this)

        // A second prayer landing while we are already ringing refreshes the
        // notification rather than stacking a second player on the first.
        if (!ringing) {
            ringing = true
            acquireWakeLock()
            raiseVolume()
            requestFocus()
            candidates = soundCandidates()
            startSound()
            startVibration()
            handler.postDelayed(healthCheck, HEALTH_CHECK_MS)
            SalahReminderScheduler.armWatchdog(this)
        }
        // STICKY: if Android kills us to reclaim memory it restarts us, and the
        // persisted state above tells the restart what to ring.
        return START_STICKY
    }

    private fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID, "Salah Alarm", NotificationManager.IMPORTANCE_HIGH
        )
        channel.description = "The ringing alarm at each prayer time"
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        // The service owns sound and vibration so they can loop until
        // dismissed; letting the channel fire too would double up on every ring.
        channel.setSound(null, null)
        channel.enableVibration(false)
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(name: String, body: String, timeMs: Long): Notification {
        // A broadcast, not a service start: a receiver can always be reached,
        // whereas a background service start can be refused.
        val dismissPending = SalahReminderReceiver.dismissIntent(this)

        // The full-screen alarm, shown over the lock screen like a clock app.
        // Android falls back to the heads-up notification on its own when it
        // declines to launch this (permission not granted, or screen in use),
        // so the alarm is still dismissable either way. Tapping the heads-up
        // opens the same screen.
        val fullScreenPending = PendingIntent.getActivity(
            this, 2, SalahAlarmActivity.intent(this, name, body, timeMs, startRing = false),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle(SalahReminderStore.alarmTitle(this, name))
            .setContentText(body)
            .setSmallIcon(R.drawable.notification_icon)
            .setColor(0xFF0F5A50.toInt()) // verdigris, src/theme.ts
            .setContentIntent(fullScreenPending)
            // Android 14+ lets a person swipe even an ongoing notification away.
            // That is a person acting on the alarm, so it counts as a dismiss.
            .setDeleteIntent(dismissPending)
            .setFullScreenIntent(fullScreenPending, true)
            .setAutoCancel(false)
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(R.drawable.notification_icon, SalahReminderStore.label(this, "dismiss", "Dismiss"), dismissPending)
            .build()
    }

    // ── sound ────────────────────────────────────────────────────────

    /**
     * Every sound worth trying, best first. The *actual* URIs are resolved
     * rather than the settings indirection, so "None" shows up as a missing
     * entry here instead of a player that prepares and then plays nothing.
     */
    private fun soundCandidates(): MutableList<Uri> {
        val out = mutableListOf<Uri>()
        fun add(uri: Uri?) { if (uri != null && uri !in out) out.add(uri) }
        for (type in listOf(RingtoneManager.TYPE_ALARM, RingtoneManager.TYPE_RINGTONE)) {
            try { add(RingtoneManager.getActualDefaultRingtoneUri(this, type)) } catch (e: Exception) {}
        }
        // Ships inside the APK: readable before the first unlock and whatever
        // the user has done to their sound settings.
        add(Uri.parse("android.resource://$packageName/${R.raw.salah_alarm}"))
        return out
    }

    /** Play the next candidate that works; a generated tone when none does. */
    private fun startSound() {
        releasePlayer()
        while (candidates.isNotEmpty()) {
            val uri = candidates.first()
            // Held locally until it is playing: a player that throws half-way
            // through set-up must still be released, or every failed sound
            // leaks one.
            val player = MediaPlayer()
            try {
                player.apply {
                    setDataSource(this@SalahRingService, uri)
                    setAudioAttributes(attrs)
                    isLooping = true
                    setOnErrorListener { _, what, extra ->
                        Log.e(TAG, "MediaPlayer error $what/$extra on $uri — trying the next sound")
                        candidates.remove(uri)
                        handler.post { if (ringing) startSound() }
                        true
                    }
                    prepare()
                    start()
                }
                mediaPlayer = player
                Log.d(TAG, "Ringing salah alarm with $uri")
                return
            } catch (e: Exception) {
                Log.w(TAG, "Could not play $uri — trying the next sound", e)
                player.release()
                candidates.remove(uri)
            }
        }
        startTone()
    }

    /** Last resort: a beep synthesised on the alarm stream. Cannot fail to load. */
    private fun startTone() {
        if (tone != null) return
        try {
            tone = ToneGenerator(AudioManager.STREAM_ALARM, ToneGenerator.MAX_VOLUME).also {
                // A continuous, repeating alert pattern; -1 means until stopped.
                it.startTone(ToneGenerator.TONE_CDMA_EMERGENCY_RINGBACK, -1)
            }
            Log.w(TAG, "No playable alarm sound — using the generated tone")
        } catch (e: Exception) {
            Log.e(TAG, "Even the generated tone failed; vibration only", e)
        }
    }

    private fun releasePlayer() {
        mediaPlayer?.let {
            try { if (it.isPlaying) it.stop() } catch (e: Exception) {}
            it.release()
        }
        mediaPlayer = null
    }

    /** Holds the CPU across the loop with the screen off. Released on dismiss. */
    private fun acquireWakeLock() {
        if (wakeLock != null) return
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "DeenQuest:SalahAlarm").apply {
            setReferenceCounted(false)
            acquire()
        }
    }

    private fun raiseVolume() {
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        try {
            val max = am.getStreamMaxVolume(AudioManager.STREAM_ALARM)
            val floor = maxOf(1, kotlin.math.ceil(max * VOLUME_FLOOR).toInt())
            val current = am.getStreamVolume(AudioManager.STREAM_ALARM)
            if (current < floor) {
                am.setStreamVolume(AudioManager.STREAM_ALARM, floor, 0)
                raisedVolumeFrom = current
                raisedVolumeTo = floor
                Log.d(TAG, "Alarm volume $current/$max raised to $floor for the ring")
            }
        } catch (e: Exception) {
            Log.w(TAG, "Could not raise alarm volume", e)
        }
    }

    private fun restoreVolume() {
        val from = raisedVolumeFrom ?: return
        raisedVolumeFrom = null
        val am = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        try {
            // Leave it alone if the user changed it themselves while ringing.
            if (am.getStreamVolume(AudioManager.STREAM_ALARM) == raisedVolumeTo) {
                am.setStreamVolume(AudioManager.STREAM_ALARM, from, 0)
            }
        } catch (e: Exception) {}
    }

    private fun requestFocus() {
        audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        val am = audioManager ?: return
        // Best effort — an alarm rings regardless, but asking pauses whatever
        // media is playing over it.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                .setAudioAttributes(attrs)
                .build()
            focusRequest?.let { am.requestAudioFocus(it) }
        } else {
            @Suppress("DEPRECATION")
            am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
        }
    }

    private fun abandonFocus() {
        val am = audioManager ?: return
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            focusRequest?.let { am.abandonAudioFocusRequest(it) }
            focusRequest = null
        } else {
            @Suppress("DEPRECATION")
            am.abandonAudioFocus(null)
        }
        audioManager = null
    }

    private fun startVibration() {
        vibrator = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            (getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager)?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
        val v = vibrator ?: return
        if (!v.hasVibrator()) return

        // Repeat index 0 — the pattern restarts until cancelled, matching the
        // looping tone.
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            v.vibrate(VibrationEffect.createWaveform(VIBRATE_PATTERN, 0), attrs)
        } else {
            @Suppress("DEPRECATION")
            v.vibrate(VIBRATE_PATTERN, 0, attrs)
        }
    }

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        ringing = false
        running = false
        releasePlayer()
        tone?.let { it.stopTone(); it.release() }
        tone = null
        abandonFocus()
        restoreVolume()
        vibrator?.cancel()
        vibrator = null
        wakeLock?.let { if (it.isHeld) it.release() }
        wakeLock = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
