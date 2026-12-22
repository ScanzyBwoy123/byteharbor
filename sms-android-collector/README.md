# ByteHarbor Android SMS Collector

A separate Android companion app for devices whose owners explicitly authorize SMS collection. It does not modify existing ByteHarbor services.

## Implemented in 0.1.0
- One-time pairing with the isolated sms-runtime API.
- Device token encrypted with an Android Keystore AES-GCM key.
- Incoming SMS capture after explicit consent and Android RECEIVE_SMS permission.
- Message bodies encrypted locally before entering a private SQLite queue.
- HTTPS sync when connectivity returns, plus periodic WorkManager retries.
- Original SMS timestamps and stable record IDs are sent to the runtime.
- Stop capture and unpair removes the local device token.

## Build
Open this folder in Android Studio with JDK 17 and Android SDK Platform 35. Sync Gradle and build the debug APK. Gradle command: `gradle :app:assembleDebug`.

## Setup
1. Deploy and configure the separate sms-runtime service.
2. Generate an Android pairing code from the ByteHarbor SMS Monitor dashboard.
3. Install this app on the phone whose owner is authorizing collection.
4. Enter the runtime HTTPS URL and one-time pairing code.
5. Confirm owner consent, pair, grant RECEIVE_SMS, and enable capture.

Carrier SMS can arrive without mobile data. Records remain encrypted locally until the phone reconnects.

## Limitations
- Version 0.1.0 captures incoming SMS only.
- Reliable outgoing capture requires a complete default SMS app implementation and Android's user-selected default-app role. It is not enabled in this version.
- OEM battery restrictions, Android versions, dual-SIM behavior, and permission policies require real-device testing.
- Google Play restricts SMS permissions; review distribution eligibility before any Play release.
- Never install on another person's device without informed, explicit permission.
- Unpairing stops new capture and deletes the local token. Existing queued records remain encrypted locally until app data is cleared or the app is uninstalled.

## Backend
Uses `POST /api/device/pair` and `POST /api/device/messages`. Deploy the runtime over HTTPS. Never embed Supabase service-role credentials in this app.
