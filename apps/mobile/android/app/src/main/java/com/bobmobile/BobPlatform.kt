package com.bobmobile

import android.app.Activity
import android.content.Intent
import android.net.Uri
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import com.google.zxing.integration.android.IntentIntegrator
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.util.UUID

class BobPlatform(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private val fullscreenListener = object : com.facebook.react.interfaces.ExtraWindowEventListener {
        override fun onExtraWindowCreate(window: android.view.Window) { BobFullscreen.attach(window); BobHaptics.attach(window) }
        override fun onExtraWindowDestroy(window: android.view.Window) { BobFullscreen.detach(window); BobHaptics.detach(window) }
    }
    private var scanPromise: Promise? = null
    private var notificationTarget: WritableMap? = null
    private val oauthLoopbackSockets = mutableMapOf<String, ServerSocket>()
    private val oauthLoopbackTimeoutMs = 300_000
    private fun target(intent: Intent?): WritableMap? {
        val raw = intent?.data ?: return null
        if (raw.scheme != "bob" || raw.query != null || raw.fragment != null) return null
        if (raw.authority in listOf("updates", "sessions") && raw.pathSegments.size == 1) return try {
            val identity = raw.pathSegments[0]; java.util.UUID.fromString(identity)
            intent.data = null
            Arguments.createMap().apply { putString("backendId", identity); putString("screen", raw.authority) }
        } catch (_: Exception) { null }
        if (raw.authority != "work" || raw.pathSegments.size != 2) return null
        return try {
            val identity = raw.pathSegments[0]; java.util.UUID.fromString(identity)
            val chat = raw.pathSegments[1].toLong(); require(chat in 1..9007199254740991L)
            intent.data = null
            Arguments.createMap().apply { putString("backendId", identity); putDouble("conversationId", chat.toDouble()) }
        } catch (_: Exception) { null }
    }
    init {
        context.addExtraWindowEventListener(fullscreenListener)
        context.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onNewIntent(intent: Intent) {
                val selected = target(intent) ?: return
                synchronized(this@BobPlatform) { notificationTarget = selected }
                context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java).emit("BobNotificationOpen", null)
            }
            override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
                val result = IntentIntegrator.parseActivityResult(requestCode, resultCode, data) ?: return
                val pending = scanPromise ?: return
                scanPromise = null
                if (result.contents == null) pending.reject("cancelled", "QR scan cancelled")
                else pending.resolve(result.contents)
            }
        })
    }
    override fun invalidate() {
        closeAllOAuthLoopbacks()
        context.removeExtraWindowEventListener(fullscreenListener)
        UiThreadUtil.runOnUiThread { BobHaptics.clear() }
        super.invalidate()
    }
    private fun closeAllOAuthLoopbacks() {
        val sockets = synchronized(oauthLoopbackSockets) {
            val copy = oauthLoopbackSockets.values.toList()
            oauthLoopbackSockets.clear()
            copy
        }
        for (socket in sockets) {
            try { socket.close() } catch (_: Exception) {}
        }
    }
    private fun closeOAuthLoopback(sessionId: String) {
        val socket = synchronized(oauthLoopbackSockets) { oauthLoopbackSockets.remove(sessionId) }
        if (socket != null) {
            try { socket.close() } catch (_: Exception) {}
        }
    }
    override fun getName() = "BobPlatform"
    override fun getConstants(): Map<String, Any> = mapOf("loopbackTesting" to BuildConfig.DEBUG, "initialAppearance" to BobAppearance.preference(context))
    @ReactMethod fun selectionHaptic() { BobHaptics.selection(context) }
    @ReactMethod fun setAppearance(mode: String, promise: Promise) {
        if (mode != "light" && mode != "dark" && mode != "system") {
            promise.reject("appearance", "Appearance must be light, dark, or system"); return
        }
        com.facebook.react.bridge.UiThreadUtil.runOnUiThread {
            try {
                BobAppearance.set(context, mode)
                context.currentActivity?.window?.let { BobFullscreen.apply(it) }
                promise.resolve(null)
            } catch (e: Exception) { promise.reject("appearance", "Unable to apply appearance", e) }
        }
    }
    @ReactMethod fun recordDiagnosticEvent(event: String, promise: Promise) {
        AppDiagnostics.record(context, event)
        promise.resolve(null)
    }
    @ReactMethod(isBlockingSynchronousMethod = true)
    fun recordJsFault(payload: String): Boolean = RuntimeDiagnostics.fault(context, payload)
    @ReactMethod fun recordStreamSample(values: ReadableMap, promise: Promise) {
        try {
            val safe = org.json.JSONObject()
            for (key in listOf("updates", "lastChars", "maxChars", "maxCallbackMs", "loadedEntries")) {
                if (values.hasKey(key) && values.getType(key) == ReadableType.Number) safe.put(key, values.getDouble(key))
            }
            RuntimeDiagnostics.sample(context, safe)
        } catch (_: Throwable) {}
        promise.resolve(null)
    }
    @ReactMethod fun approvedDiagnostics(promise: Promise) {
        // Called only after the native chat consent control receives approval.
        try { promise.resolve(ApprovedDiagnostics.report(context)) }
        catch (_: Exception) { promise.reject("diagnostics", "Diagnostic capture unavailable") }
    }
    private var startupSlot: Int? = null
    @ReactMethod fun recordStartupTrace(payload: String, promise: Promise) {
        try { startupSlot = AppDiagnostics.startup(context, payload, startupSlot) } catch (_: Exception) {}
        promise.resolve(null)
    }
    @ReactMethod fun appDiagnostics(promise: Promise) {
        Thread {
            try { promise.resolve(AppDiagnostics.report(context)) }
            catch (e: Exception) { promise.reject("diagnostics", "Unable to read app diagnostics", e) }
        }.start()
    }
    @ReactMethod fun downloadedCacheSnapshot(promise: Promise) {
        Thread {
            try {
                val result = Arguments.createArray()
                for (row in DownloadedCacheSnapshot.read(context)) result.pushMap(Arguments.createMap().apply {
                    putString("key", row.key); putDouble("bytes", row.bytes.toDouble())
                })
                promise.resolve(result)
            } catch (e: Exception) { promise.reject("cache_measurement", "Unable to measure downloaded cache", e) }
        }.start()
    }
    @ReactMethod fun copyText(text: String, promise: Promise) {
        try {
            val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as android.content.ClipboardManager
            val clip = android.content.ClipData.newPlainText("Bob", text)
            // Do not expose conversation contents in Android's clipboard preview.
            if (android.os.Build.VERSION.SDK_INT >= 24) clip.description.extras = android.os.PersistableBundle().apply {
                putBoolean("android.content.extra.IS_SENSITIVE", true)
            }
            clipboard.setPrimaryClip(clip)
            promise.resolve(null)
        } catch (e: Exception) { promise.reject("clipboard", "Unable to copy content", e) }
    }
    @ReactMethod fun takeNotificationTarget(promise: Promise) {
        synchronized(this) {
            val selected = notificationTarget ?: target(context.currentActivity?.intent)
            notificationTarget = null
            promise.resolve(selected)
        }
    }
    @ReactMethod fun startOAuthLoopback(promise: Promise) {
        try {
            closeAllOAuthLoopbacks()
            val socket = ServerSocket(0, 4, InetAddress.getByName("127.0.0.1")).apply {
                soTimeout = oauthLoopbackTimeoutMs
            }
            val sessionId = UUID.randomUUID().toString()
            synchronized(oauthLoopbackSockets) { oauthLoopbackSockets[sessionId] = socket }
            val result = Arguments.createMap().apply {
                putString("sessionId", sessionId)
                putString("redirectUrl", "http://127.0.0.1:${socket.localPort}/callback")
            }
            promise.resolve(result)
        } catch (e: Exception) {
            promise.reject("OAUTH_LOOPBACK_START", "Unable to start OAuth loopback listener", e)
        }
    }
    @ReactMethod fun awaitOAuthLoopback(sessionId: String, promise: Promise) {
        Thread {
            val serverSocket = synchronized(oauthLoopbackSockets) { oauthLoopbackSockets[sessionId] }
            if (serverSocket == null || serverSocket.isClosed) {
                promise.reject("OAUTH_CANCELLED", "OAuth loopback session is not active")
                return@Thread
            }
            val deadline = System.currentTimeMillis() + oauthLoopbackTimeoutMs
            try {
                while (true) {
                    val remaining = (deadline - System.currentTimeMillis()).toInt()
                    if (remaining <= 0) throw SocketTimeoutException("OAuth loopback timed out")
                    serverSocket.soTimeout = remaining
                    val client = serverSocket.accept()
                    val callbackResult = try {
                        client.soTimeout = 10_000
                        val reader = BufferedReader(InputStreamReader(client.getInputStream(), Charsets.UTF_8))
                        val requestLine = reader.readLine()
                        if (requestLine.isNullOrBlank()) {
                            null
                        } else {
                            // Consume headers so the browser receives our response cleanly.
                            while (true) {
                                val header = reader.readLine()
                                if (header.isNullOrEmpty()) break
                            }
                            val parts = requestLine.split(" ")
                            val rawPath = if (parts.size >= 2) parts[1] else ""
                            val uri = Uri.parse("http://127.0.0.1$rawPath")
                            val out = client.getOutputStream()
                            if (uri.path != "/callback") {
                                val notFound = "Not Found".toByteArray(Charsets.UTF_8)
                                val resp = "HTTP/1.1 404 Not Found\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${notFound.size}\r\nConnection: close\r\n\r\n"
                                out.write(resp.toByteArray(Charsets.UTF_8))
                                out.write(notFound)
                                out.flush()
                                null
                            } else {
                                val code = uri.getQueryParameter("code")
                                val state = uri.getQueryParameter("state")
                                val iss = uri.getQueryParameter("iss")
                                val error = uri.getQueryParameter("error")
                                val errorDescription = uri.getQueryParameter("error_description")
                                val message = if (error != null) {
                                    "Authorization cancelled — you can return to Bob."
                                } else {
                                    "Authorization received — you can return to Bob."
                                }
                                val html = "<!doctype html><html><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Bob</title><style>:root{color-scheme:light dark}body{font-family:system-ui,-apple-system,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;padding:24px;text-align:center}p{font-size:17px;line-height:1.5;max-width:340px}</style></head><body><p>$message</p><script>window.close()</script></body></html>"
                                val bodyBytes = html.toByteArray(Charsets.UTF_8)
                                val resp = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bodyBytes.size}\r\nConnection: close\r\n\r\n"
                                out.write(resp.toByteArray(Charsets.UTF_8))
                                out.write(bodyBytes)
                                out.flush()
                                Arguments.createMap().apply {
                                    if (code != null) putString("code", code) else putNull("code")
                                    if (state != null) putString("state", state) else putNull("state")
                                    if (iss != null) putString("iss", iss) else putNull("iss")
                                    if (error != null) putString("error", error) else putNull("error")
                                    if (errorDescription != null) putString("errorDescription", errorDescription) else putNull("errorDescription")
                                }
                            }
                        }
                    } catch (_: Exception) {
                        null
                    } finally {
                        try { client.close() } catch (_: Exception) {}
                    }
                    if (callbackResult != null) {
                        closeOAuthLoopback(sessionId)
                        promise.resolve(callbackResult)
                        return@Thread
                    }
                }
            } catch (_: SocketTimeoutException) {
                closeOAuthLoopback(sessionId)
                promise.reject("OAUTH_TIMEOUT", "OAuth authorization timed out")
            } catch (_: SocketException) {
                closeOAuthLoopback(sessionId)
                promise.reject("OAUTH_CANCELLED", "OAuth authorization cancelled")
            } catch (e: Exception) {
                closeOAuthLoopback(sessionId)
                promise.reject("OAUTH_CANCELLED", "OAuth authorization failed", e)
            }
        }.start()
    }
    @ReactMethod fun cancelOAuthLoopback(sessionId: String?, promise: Promise) {
        if (sessionId.isNullOrEmpty()) closeAllOAuthLoopbacks() else closeOAuthLoopback(sessionId)
        promise.resolve(true)
    }
    @ReactMethod fun scanPairing(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || scanPromise != null) { promise.reject("unavailable", "Scanner unavailable"); return }
        scanPromise = promise
        activity.runOnUiThread {
            try {
                IntentIntegrator(activity).setDesiredBarcodeFormats(IntentIntegrator.QR_CODE)
                    .setCaptureActivity(BobCaptureActivity::class.java)
                    .setPrompt("Scan Bob's short-lived backend invitation")
                    .setBeepEnabled(false).setOrientationLocked(true).initiateScan()
            } catch (e: Exception) { scanPromise = null; promise.reject("scan", "Unable to open camera", e) }
        }
    }
}
class BobPlatformPackage : ReactPackage {
    override fun createNativeModules(context: ReactApplicationContext): List<NativeModule> = listOf(BobPlatform(context), BobFiles(context), BobLocation(context), BobConnection(context), BobPhoneTools(context), BobNotifications(context), BobInteractive(context), BobKeyboard(context), BobSpeech(context))
    override fun createViewManagers(context: ReactApplicationContext): List<ViewManager<*, *>> = listOf(BobInlineSurfaceManager(), BobImeLayoutManager())
}
