package com.byteharbor.smscollector
import android.app.Application
class App : Application() {
    override fun onCreate() { super.onCreate(); instance = this }
    companion object { lateinit var instance: App; private set }
}
