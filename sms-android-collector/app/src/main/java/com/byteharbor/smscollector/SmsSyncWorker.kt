package com.byteharbor.smscollector

import android.content.Context
import androidx.work.Worker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

class SmsSyncWorker(context: Context, params: WorkerParameters) : Worker(context, params) {
    override fun doWork(): Result {
        val token = SecureVault.token() ?: return Result.failure()
        val base = applicationContext.getSharedPreferences("sms_collector_settings", Context.MODE_PRIVATE)
            .getString("runtime_url", null)?.trim()?.trimEnd('/') ?: return Result.retry()
        if (!base.startsWith("https://")) return Result.failure()

        return try {
            val heartbeat = URL("$base/api/device/heartbeat").openConnection() as HttpURLConnection
            heartbeat.requestMethod = "POST"
            heartbeat.connectTimeout = 15000
            heartbeat.readTimeout = 15000
            heartbeat.setRequestProperty("X-Device-Token", token)
            val heartbeatStatus = heartbeat.responseCode
            heartbeat.disconnect()
            if (heartbeatStatus !in 200..299) {
                return if (heartbeatStatus in 400..499) Result.failure() else Result.retry()
            }

            SmsStore(applicationContext).use { store ->
                for (sms in store.pending(50)) {
                    val payload = JSONObject().apply {
                        put("messageId", sms.id)
                        put("direction", "inbound")
                        put("phoneNumber", sms.phone)
                        put("body", sms.body)
                        put("timestamp", sms.timestamp)
                        put("consentConfirmed", true)
                    }
                    val connection = URL("$base/api/device/messages").openConnection() as HttpURLConnection
                    connection.requestMethod = "POST"
                    connection.connectTimeout = 15000
                    connection.readTimeout = 15000
                    connection.doOutput = true
                    connection.setRequestProperty("Content-Type", "application/json")
                    connection.setRequestProperty("X-Device-Token", token)
                    connection.outputStream.use { it.write(payload.toString().toByteArray(Charsets.UTF_8)) }
                    val status = connection.responseCode
                    connection.disconnect()
                    if (status in 200..299) store.remove(sms.id)
                    else return if (status in 400..499) Result.failure() else Result.retry()
                }
            }
            Result.success()
        } catch (_: Exception) {
            Result.retry()
        }
    }
}
