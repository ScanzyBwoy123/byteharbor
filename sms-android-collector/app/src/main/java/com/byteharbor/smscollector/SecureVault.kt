package com.byteharbor.smscollector

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

object SecureVault {
    private const val ALIAS = "byteharbor_sms_local_key"
    private const val PREFS = "sms_collector_secure"
    private const val TOKEN = "device_token"
    private const val IV = "device_token_iv"

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        generator.init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setRandomizedEncryptionRequired(true).build())
        return generator.generateKey()
    }
    fun seal(value: String): Pair<String, String> {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        return Base64.encodeToString(cipher.doFinal(value.toByteArray(Charsets.UTF_8)), Base64.NO_WRAP) to
            Base64.encodeToString(cipher.iv, Base64.NO_WRAP)
    }
    fun open(cipherText: String, ivText: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(ivText, Base64.NO_WRAP)))
        return cipher.doFinal(Base64.decode(cipherText, Base64.NO_WRAP)).toString(Charsets.UTF_8)
    }
    fun saveToken(token: String) {
        val (encrypted, iv) = seal(token)
        prefs().edit().putString(TOKEN, encrypted).putString(IV, iv).apply()
    }
    fun token(): String? = runCatching {
        val p = prefs()
        val encrypted = p.getString(TOKEN, null) ?: return null
        open(encrypted, p.getString(IV, null) ?: return null)
    }.getOrNull()
    fun clearToken() { prefs().edit().remove(TOKEN).remove(IV).apply() }
    private fun prefs() = App.instance.getSharedPreferences(PREFS, 0)
}
