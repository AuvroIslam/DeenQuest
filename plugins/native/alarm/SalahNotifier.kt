package com.deenquest.mobile.alarm

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.os.Build
import android.text.format.DateFormat
import android.util.Log
import com.deenquest.mobile.MainActivity
import com.deenquest.mobile.R
import java.util.Date

/**
 * The two notification paths, which deliberately behave very differently.
 *
 * `notifyPrayer` is the reminder when a prayer's own time arrives: silent, with
 * a short vibration. It is information, not a summons.
 *
 * `notifyAlarmFallback` stands in for an alarm the user set when we could not
 * ring it — Android 12+ only permits a background foreground-service start off
 * the back of an *exact* alarm, so a user who declined that permission lands
 * here. It must be as loud as the ring it replaces, so it carries their own
 * alarm ringtone on the ALARM stream.
 */
object SalahNotifier {
    private const val TAG = "SalahReminder"

    /** Prayer-time reminder. Silent — bump the suffix if the definition changes. */
    const val CHANNEL_ID = "prayer-times-v4"
    private val LEGACY_CHANNELS =
        listOf("prayer-times", "prayer-times-v2", "prayer-times-v3", "salah-alarm-fallback")

    /** Stand-in for a user's alarm that could not ring. Loud. */
    private const val FALLBACK_CHANNEL_ID = "salah-alarm-fallback-v2"

    private const val NOTIFICATION_ID = 8100

    /** One fixed id, so the ringer can take the fallback down once it is up. */
    private const val FALLBACK_NOTIFICATION_ID = 8300

    fun ensureChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        for (old in LEGACY_CHANNELS) manager.deleteNotificationChannel(old)
        if (manager.getNotificationChannel(CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            CHANNEL_ID, "Prayer Times", NotificationManager.IMPORTANCE_HIGH
        )
        channel.description = "A reminder when each prayer's time arrives"
        channel.lightColor = 0xFF7C3AED.toInt()
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        // Silent by design. A prayer's own time is a reminder, not an alarm —
        // the vibration and the heads-up banner are enough to notice, and a
        // tone here would be a second, quieter alarm nobody asked for. Alarms
        // the user sets themselves still ring: see SalahRingService.
        channel.setSound(null, null)
        channel.enableVibration(true)
        channel.vibrationPattern = longArrayOf(0, 220, 120, 220)
        manager.createNotificationChannel(channel)
    }

    private fun ensureFallbackChannel(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java) ?: return
        if (manager.getNotificationChannel(FALLBACK_CHANNEL_ID) != null) return

        val channel = NotificationChannel(
            FALLBACK_CHANNEL_ID, "Salah Alarms", NotificationManager.IMPORTANCE_HIGH
        )
        channel.description = "Alarms you set, when DeenQuest could not ring them"
        channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        channel.enableVibration(true)
        channel.vibrationPattern = longArrayOf(0, 500, 250, 500, 250, 500)
        SalahRingService.alarmUri()?.let { uri ->
            channel.setSound(
                uri,
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build()
            )
        }
        manager.createNotificationChannel(channel)
    }

    /** The quiet reminder at a prayer's own time. */
    fun notifyPrayer(context: Context, name: String, timeMs: Long) {
        ensureChannel(context)
        val title = "${SalahReminderStore.displayName(context, name)} — ${clock(context, timeMs)}"
        post(context, name, timeMs, CHANNEL_ID, title, insistent = false)
    }

    /**
     * The loud stand-in for an alarm we could not ring. Its full-screen intent
     * opens the alarm screen, which starts the real ringer from the foreground.
     */
    fun notifyAlarmFallback(context: Context, name: String, timeMs: Long) {
        ensureFallbackChannel(context)
        post(context, name, timeMs, FALLBACK_CHANNEL_ID, SalahReminderStore.alarmTitle(context, name), insistent = true)
    }

    fun cancelAlarmFallback(context: Context) {
        context.getSystemService(NotificationManager::class.java)?.cancel(FALLBACK_NOTIFICATION_ID)
    }

    private fun clock(context: Context, timeMs: Long): String =
        DateFormat.getTimeFormat(context).format(Date(timeMs))

    private fun post(
        context: Context,
        name: String,
        timeMs: Long,
        channelId: String,
        title: String,
        insistent: Boolean,
    ) {
        val manager = context.getSystemService(NotificationManager::class.java) ?: return

        val launch = Intent(context, MainActivity::class.java)
            .setFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            // Read on the JS side to jump straight to the Salah screen.
            .putExtra("screen", "Salah")
        val body = SalahReminderStore.bodyFor(context, name) ?: "It's time for $name."

        val contentIntent = if (insistent) {
            PendingIntent.getActivity(
                context, 4, SalahAlarmActivity.intent(context, name, body, timeMs, startRing = true),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        } else {
            PendingIntent.getActivity(
                context, 0, launch,
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
            )
        }

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(context, channelId)
        } else {
            @Suppress("DEPRECATION")
            Notification.Builder(context)
        }

        builder.setContentTitle(title)
            .setContentText(body)
            .setStyle(Notification.BigTextStyle().bigText(body))
            .setSmallIcon(R.drawable.notification_icon)
            .setColor(0xFF0F5A50.toInt()) // verdigris, src/theme.ts
            .setContentIntent(contentIntent)
            .setAutoCancel(!insistent)
            .setCategory(if (insistent) Notification.CATEGORY_ALARM else Notification.CATEGORY_REMINDER)
            .setWhen(timeMs)
            .setShowWhen(true)

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            @Suppress("DEPRECATION")
            builder.setPriority(Notification.PRIORITY_HIGH)
        }

        if (insistent) {
            // Over the lock screen it becomes the alarm screen; swiping it away
            // is a person acting on it, so that dismisses the alarm for good.
            builder.setFullScreenIntent(contentIntent, true)
            builder.setDeleteIntent(SalahReminderReceiver.dismissIntent(context))
        }

        val notification = builder.build()
        // A missed alarm should keep sounding until acknowledged; a prayer
        // reminder should not.
        if (insistent) notification.flags = notification.flags or Notification.FLAG_INSISTENT

        try {
            // A distinct id per prayer so Fajr does not overwrite an unread Isha,
            // but stable per prayer so the same one can never stack up.
            manager.notify(
                if (insistent) FALLBACK_NOTIFICATION_ID else NOTIFICATION_ID + prayerSlot(name),
                notification
            )
            Log.d(TAG, "Posted $name ${if (insistent) "alarm fallback" else "reminder"}")
        } catch (e: SecurityException) {
            // POST_NOTIFICATIONS not granted — the scheduling loop must continue
            // regardless, so the user starts seeing reminders the moment they
            // grant it rather than having to re-enable the feature.
            Log.w(TAG, "Notification permission missing; reminder suppressed", e)
        }
    }

    private fun prayerSlot(name: String): Int = when (name) {
        "Fajr" -> 0
        "Dhuhr" -> 1
        "Asr" -> 2
        "Maghrib" -> 3
        "Isha" -> 4
        "Tahajjud" -> 5
        else -> 6
    }
}
