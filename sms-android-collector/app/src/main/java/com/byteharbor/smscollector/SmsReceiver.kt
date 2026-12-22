package com.byteharbor.smscollector

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony
import androidx.work.Constraints
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager

class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val prefs = context.getSharedPreferences("sms_collector_settings", Context.MODE_PRIVATE)
        if (!prefs.getBoolean("owner_consent", false) || SecureVault.token() == null) return
        val messages = Telephony.Sms.Intents.getMessagesFromIntent(intent)
        messages.groupBy { it.originatingAddress.orEmpty() }.forEach { (sender, parts) ->
            val body = parts.joinToString("") { it.messageBody.orEmpty() }
            val timestamp = parts.minOfOrNull { it.timestampMillis } ?: System.currentTimeMillis()
            if (sender.isNotBlank() && body.isNotBlank()) SmsStore(context).use { it.enqueue(sender, body, timestamp) }
        }
        val request = OneTimeWorkRequestBuilder<SmsSyncWorker>()
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(context).enqueueUniqueWork("sms-sync-now", ExistingWorkPolicy.KEEP, request)
    }
}
