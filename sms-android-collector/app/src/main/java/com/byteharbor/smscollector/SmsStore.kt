package com.byteharbor.smscollector

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import java.util.UUID

data class QueuedSms(val id: String, val phone: String, val body: String, val timestamp: Long)

class SmsStore(context: Context) : SQLiteOpenHelper(context, "sms_queue.db", null, 1) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE queue (id TEXT PRIMARY KEY, phone TEXT NOT NULL, body_cipher TEXT NOT NULL, body_iv TEXT NOT NULL, message_time INTEGER NOT NULL, created_at INTEGER NOT NULL)")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) = Unit
    fun enqueue(phone: String, body: String, timestamp: Long): Boolean {
        val id = UUID.randomUUID().toString()
        val (cipher, iv) = SecureVault.seal(body)
        val values = ContentValues().apply {
            put("id", id); put("phone", phone.take(40)); put("body_cipher", cipher); put("body_iv", iv)
            put("message_time", timestamp); put("created_at", System.currentTimeMillis())
        }
        return writableDatabase.insertWithOnConflict("queue", null, values, SQLiteDatabase.CONFLICT_IGNORE) != -1L
    }
    fun pending(limit: Int = 50): List<QueuedSms> {
        val result = mutableListOf<QueuedSms>()
        readableDatabase.rawQuery("SELECT id,phone,body_cipher,body_iv,message_time FROM queue ORDER BY created_at LIMIT ?", arrayOf(limit.toString())).use { c ->
            while (c.moveToNext()) result += QueuedSms(c.getString(0), c.getString(1), SecureVault.open(c.getString(2), c.getString(3)), c.getLong(4))
        }
        return result
    }
    fun remove(id: String) { writableDatabase.delete("queue", "id=?", arrayOf(id)) }
}
