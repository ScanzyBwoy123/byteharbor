package com.byteharbor.smscollector

import android.Manifest
import android.app.Activity
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.TextView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

class MainActivity : Activity() {
    private lateinit var runtime: EditText
    private lateinit var code: EditText
    private lateinit var consent: CheckBox
    private lateinit var status: TextView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding(28, 36, 28, 24) }
        root.addView(TextView(this).apply {
            text = "ByteHarbor SMS Collector\n\nPair this phone with your ByteHarbor SMS Monitor. Incoming SMS is encrypted on this device and queued until internet is available."
            textSize = 18f
        })
        runtime = EditText(this).apply { hint = "SMS Runtime URL (https://...)"; setSingleLine(true); setText(getPreferences(0).getString("runtime_url", "")) }
        root.addView(runtime)
        code = EditText(this).apply { hint = "8-character pairing code"; setSingleLine(true) }
        root.addView(code)
        consent = CheckBox(this).apply {
            text = "I own this phone or have the phone owner's explicit permission. I consent to capture and sync incoming SMS on this device."
            isChecked = getSharedPreferences("sms_collector_settings", 0).getBoolean("owner_consent", false)
        }
        root.addView(consent)
        status = TextView(this).apply { text = "Not paired"; textSize = 14f }
        root.addView(status)
        root.addView(Button(this).apply { text = "Pair device"; setOnClickListener { pairDevice() } })
        root.addView(Button(this).apply { text = "Enable incoming SMS capture"; setOnClickListener { enableCapture() } })
        root.addView(Button(this).apply {
            text = "Stop capture and unpair"
            setOnClickListener {
                getSharedPreferences("sms_collector_settings", 0).edit().putBoolean("owner_consent", false).apply()
                SecureVault.clearToken(); status.text = "Capture stopped. Device token removed."
            }
        })
        setContentView(root)
        status.text = if (SecureVault.token() != null) "Paired. Capture is " + (if (consent.isChecked) "enabled" else "not enabled") + "." else "Not paired"
    }

    private fun pairDevice() {
        val base = runtime.text.toString().trim().trimEnd('/')
        val pairingCode = code.text.toString().trim().uppercase()
        if (!base.startsWith("https://") || pairingCode.length != 8) { status.text = "Enter a valid HTTPS runtime URL and 8-character code."; return }
        status.text = "Pairing…"
        Thread {
            try {
                val connection = URL("$base/api/device/pair").openConnection() as HttpURLConnection
                connection.requestMethod = "POST"; connection.connectTimeout = 15000; connection.readTimeout = 15000; connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { it.write(JSONObject().put("code", pairingCode).toString().toByteArray()) }
                val httpStatus = connection.responseCode
                val stream = if (httpStatus in 200..299) connection.inputStream else connection.errorStream
                val response = stream.bufferedReader().use { it.readText() }
                if (httpStatus !in 200..299) throw IllegalStateException(JSONObject(response).optString("error", "Pairing failed"))
                SecureVault.saveToken(JSONObject(response).getString("deviceToken"))
                getSharedPreferences("sms_collector_settings", 0).edit().putString("runtime_url", base).apply()
                runOnUiThread { status.text = "Paired securely. Confirm consent, then enable capture." }
                connection.disconnect()
            } catch (e: Exception) {
                runOnUiThread { status.text = "Pairing failed: " + (e.message ?: "network error") }
            }
        }.start()
    }

    private fun enableCapture() {
        if (!consent.isChecked) { status.text = "Owner consent is required."; return }
        if (SecureVault.token() == null) { status.text = "Pair this device first."; return }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECEIVE_SMS) != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECEIVE_SMS), 41); return
        }
        activateCapture()
    }

    private fun activateCapture() {
        getSharedPreferences("sms_collector_settings", 0).edit().putBoolean("owner_consent", true)
            .putString("runtime_url", runtime.text.toString().trim().trimEnd('/')).apply()
        val request = PeriodicWorkRequestBuilder<SmsSyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()).build()
        WorkManager.getInstance(this).enqueueUniquePeriodicWork("sms-periodic-sync", ExistingPeriodicWorkPolicy.KEEP, request)
        status.text = "Incoming SMS capture enabled. Messages queue offline and sync when connected."
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == 41 && grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED && consent.isChecked) activateCapture()
        else if (requestCode == 41) status.text = "SMS permission was not granted. Capture remains off."
    }
}
