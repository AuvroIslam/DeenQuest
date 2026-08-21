package com.deenquest.mobile.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.media.RingtoneManager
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
 * Rings the adhan alarm until the user dismisses it.
 *
 * Uses the phone's own default ALARM ringtone rather than a bundled clip, so it
 * sounds like every other alarm the user has already chosen to wake up to — and
 * it plays on the alarm stream, which stays audible with the ringer silenced.
 *
 * Started only from SalahReminderReceiver, which is woken by an exact alarm.
 * That exact-alarm provenance is what lets a background foreground-service
 * start succeed on Android 12+; when exact alarms are not permitted the start
 * is refused and the receiver falls back to a plain notification instead.
 */
class SalahRingService : Service() {
    companion object {
        private const val TAG = "SalahReminder"
        const val CHANNEL_ID = "salah-ring-v1"
        const val ACTION_DISMISS = "com.deenquest.mobile.alarm.RING_DISMISS"
        private const val NOTIFICATION_ID = 8200

        /**
         * A prayer alarm nobody is present to hear must not run the battery
         * flat. Long enough to be genuinely alarming, short enough to be safe.
         */
        private const val MAX_RING_MS = 5L * 60L * 1000L

        private val VIBRATE_PATTERN = longArrayOf(0, 500, 250, 500, 250, 500, 250, 500)

        /** The user's own alarm sound, with sensible fallbacks. */
        fun alarmUri(): Uri? =
            RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE)
                ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
    }

    private var mediaPlayer: MediaPlayer? = null
    private var vibrator: Vibrator? = null
    private var audioManager: AudioManager? = null
    private var focusRequest: AudioFocusRequest? = null
    private val handler = Handler(Looper.getMainLooper())
    private val ringTimeout = Runnable { stopSelf() }
    private var ringing = false

    override fun onCreate() {
        super.onCreate()
        ensureChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_DISMISS) {
            dismiss()
            return START_NOT_STICKY
        }

        val name = intent?.getStringExtra("name") ?: "Salah"
        val body = intent?.getStringExtra("body") ?: "It's time to pray."
        val timeMs = intent?.getLongExtra("timeMs", 0L) ?: 0L

        startForeground(NOTIFICATION_ID, buildNotification(name, body, timeMs))

        // A second prayer landing while we are already ringing refreshes the
        // notification rather than stacking a second MediaPlayer on the first.
        if (!ringing) {
            ringing = true
            startRinging()
            startVibration()
            handler.postDelayed(ringTimeout, MAX_RING_MS)
        }
        return START_NOT_STICKY
    }

    private fun dismiss() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE)
        } else {
            @Suppress("DEPRECATION")
            stopForeground(true)
        }
        stopSelf()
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
        val launch = Intent(this, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("screen", "Salah")
        val contentIntent = PendingIntent.getActivity(
            this, 0, launch,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val dismissIntent = Intent(this, SalahRingService::class.java).setAction(ACTION_DISMISS)
        val dismissPending = PendingIntent.getService(
            this, 1, dismissIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        // The full-screen alarm, shown over the lock screen like a clock app.
        // Android falls back to the heads-up notification on its own when it
        // declines to launch this (permission not granted, or screen in use),
        // so the alarm is still dismissable either way.
        val fullScreen = Intent(this, SalahAlarmActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            .putExtra("name", name)
            .putExtra("body", body)
            .putExtra("timeMs", timeMs)
        val fullScreenPending = PendingIntent.getActivity(
            this, 2, fullScreen,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, CHANNEL_ID)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(this)
        }

        return builder
            .setContentTitle("$name — time to pray")
            .setContentText(body)
            .setSmallIcon(R.drawable.notification_icon)
            .setContentIntent(contentIntent)
            .setDeleteIntent(dismissPending)
            .setFullScreenIntent(fullScreenPending, true)
            .setAutoCancel(false)
            // Ongoing: swiping it away would leave the alarm ringing with no
            // visible way to stop it. Dismiss is the single off switch.
            .setOngoing(true)
            .setCategory(Notification.CATEGORY_ALARM)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(R.drawable.notification_icon, "Dismiss", dismissPending)
            .build()
    }

    private fun startRinging() {
        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        requestFocus(attrs)

        val uri = alarmUri()
        if (uri == null) {
            Log.w(TAG, "No alarm ringtone available on this device")
            stopSelf()
            return
        }

        try {
            mediaPlayer = MediaPlayer().apply {
                setDataSource(this@SalahRingService, uri)
                setAudioAttributes(attrs)
                // Keeps the CPU alive across the loop with the screen off;
                // without it playback can stall once the device settles.
                setWakeMode(this@SalahRingService, PowerManager.PARTIAL_WAKE_LOCK)
                isLooping = true
                setOnErrorListener { _, what, extra ->
                    Log.e(TAG, "MediaPlayer error $what/$extra")
                    stopSelf()
                    true
                }
                prepare()
                start()
            }
            Log.d(TAG, "Ringing salah alarm with $uri")
        } catch (e: Exception) {
            Log.e(TAG, "Failed to ring alarm", e)
            stopSelf()
        }
    }

    private fun requestFocus(attrs: AudioAttributes) {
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

        val attrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()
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
        handler.removeCallbacks(ringTimeout)
        ringing = false
        mediaPlayer?.let {
            if (it.isPlaying) it.stop()
            it.release()
        }
        mediaPlayer = null
        abandonFocus()
        vibrator?.cancel()
        vibrator = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null
}
