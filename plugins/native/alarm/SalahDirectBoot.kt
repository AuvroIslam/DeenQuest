package com.deenquest.mobile.alarm

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.util.Log

/**
 * Lets the alarm run before the phone's first unlock after a reboot.
 *
 * The alarm's receiver, ringer and screen are direct-boot aware, so Android may
 * start DeenQuest's process while the phone is still locked — and that runs
 * MainApplication.onCreate. React Native and the Expo modules expect
 * credential-protected storage, which does not exist yet, so their start-up is
 * held back until the user unlocks. Nothing needs them before then: the alarm
 * is plain Android code, and the app's UI cannot open on a locked phone.
 */
object SalahDirectBoot {
    private const val TAG = "SalahReminder"

    fun runWhenUnlocked(context: Context, init: () -> Unit) {
        val app = context.applicationContext
        if (SalahReminderStore.isUserUnlocked(app)) {
            init()
            return
        }
        Log.d(TAG, "Started before first unlock — deferring app start-up")
        app.registerReceiver(object : BroadcastReceiver() {
            override fun onReceive(c: Context, intent: Intent) {
                try { app.unregisterReceiver(this) } catch (e: Exception) {}
                init()
            }
        }, IntentFilter(Intent.ACTION_USER_UNLOCKED))
    }
}
