package com.bobmobile

import android.content.Context
import androidx.work.*
import com.google.android.gms.tasks.Tasks
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.TimeUnit

/** Independent of transient polling watches and RemoteInput drafts. No tokens in
 * WorkManager Data or logs. Keychain remains the foreground pairing authority. */
internal object BobPushStore : EncryptedNotificationStore("push-registrations-encrypted-v1")
internal object BobPush {
    fun activate(context: Context, identity: String, endpoint: String, credential: String) {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) return
        synchronized(BobPushStore) {
            val prior = BobPushStore.read(context, identity)
            val changed = prior == null || !prior.optBoolean("paired") || ConversationNotificationPolicy.changedPairing(prior.optString("endpoint"), prior.optString("token"), endpoint, credential)
            BobPushStore.update(context, identity) {
                it.put("endpoint", endpoint).put("token", credential).put("paired", true)
                if (changed) it.put("revision", UUID.randomUUID().toString()).put("registered", false)
            }
            schedule(context, identity)
        }
    }
    fun schedule(context: Context, identity: String) {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) return
        val request = OneTimeWorkRequestBuilder<BobPushRegistrationWorker>()
            .setInputData(Data.Builder().putString("identity", identity).build())
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS).build()
        // Do not cancel an in-flight HTTP mutation and race its replacement. Each
        // worker reads the latest encrypted pairing/token when its turn begins.
        WorkManager.getInstance(context).enqueueUniqueWork("bob-push:$identity", ExistingWorkPolicy.APPEND_OR_REPLACE, request)
    }
    fun refresh(context: Context) {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) return
        // The SDK durably owns the current FCM token. Workers obtain its latest
        // value instead of racing callbacks with an obsolete plaintext copy.
        try { BobPushStore.identities(context).forEach { schedule(context, it) } } catch (_: Exception) {}
    }
    fun retainPaired(context: Context, identities: Set<String>) {
        synchronized(NotificationWatchStore) {
            synchronized(BobPushStore) {
                for (identity in BobPushStore.identities(context).filter { it !in identities }) {
                    BobPushStore.update(context, identity) {
                        it.put("paired", false).put("registered", false).put("revision", UUID.randomUUID().toString())
                    }
                    AttentionNotifications.clearBackend(context, identity)
                    schedule(context, identity) // Offline DELETE never grants local display permission.
                }
            }
        }
    }
    fun registered(context: Context): Set<String> = try {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) emptySet() else BobPushStore.identities(context).filter { identity ->
            BobPushStore.read(context, identity)?.let { it.optBoolean("registered") && it.optBoolean("paired") } == true
        }.toSet()
    } catch (_: Exception) { emptySet() }

}

/** FCM data-only wake-up callback: never carries message text through FCM.
 * Immediately fetches bounded preview directly over Tailscale to render rich
 * MessagingStyle + Quick Reply notifications, falling back to generic notice if offline. */
class BobMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) { BobPush.refresh(applicationContext) }
    override fun onMessageReceived(message: RemoteMessage) {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) return
        if (!AttentionNotificationPolicy.accepts(message.data, message.from, getString(R.string.gcm_defaultSenderId), message.notification != null, BobPush.registered(applicationContext))) return
        val identity = message.data.getValue("backendId")
        val sources = AttentionNotificationPolicy.sources(message.data.getValue("sources")) ?: return
        val targets = message.data["context"]?.let { AttentionNotificationPolicy.targets(it) } ?: sources.map { AttentionNotificationPolicy.Target(it, 0) }
        val isCurrent = { identity in BobPush.registered(applicationContext) }
        targets.groupBy { it.chat }.forEach { (chat, rows) ->
            val categories = rows.map { it.source }.toSet()
            // Skip background app-update notification spam; in-app update UI handles updates.
            if (chat == 0L && categories == setOf("update")) return@forEach
            val activeCategories = categories - "update"
            if (activeCategories.isEmpty()) return@forEach
            if (!AttentionNotifications.sourcesEnabled(applicationContext, activeCategories)) return@forEach
            if (chat > 0L && NotificationRuntime.viewing(identity, chat)) return@forEach
            if (chat > 0L && postRichFromBackend(identity, chat, activeCategories, isCurrent)) return@forEach
            AttentionNotifications.post(applicationContext, identity, chat, updates = false, current = isCurrent, sources = activeCategories)
        }
    }

    private fun postRichFromBackend(identity: String, chat: Long, categories: Set<String>, current: () -> Boolean): Boolean {
        val preview = fetchPreview(identity, chat) ?: return false
        if (!current()) return false
        val title = preview.optString("conversationTitle").takeIf { it.isNotBlank() }
        val now = System.currentTimeMillis()
        val question = preview.optJSONObject("question")
        val schedule = preview.optJSONObject("schedule")
        val reply = preview.optJSONObject("reply")
        val (event, channel, allowReply, questionPending) = when {
            "question" in categories && question != null && question.optString("text").isNotBlank() ->
                Quad(ConversationNotice("q:${question.optString("id").ifBlank { "$chat:$now" }}", question.optString("text"), now), ConversationNotifications.CHANNEL_ATTENTION, false, true)
            "schedule" in categories && schedule != null && schedule.optString("text").isNotBlank() -> {
                val sTitle = schedule.optString("title").trim()
                val sText = schedule.optString("text").trim()
                val body = if (sTitle.isNotBlank() && sTitle != sText) "$sTitle: $sText" else sText
                Quad(ConversationNotice("s:${schedule.optLong("id", now)}", body, now), ConversationNotifications.CHANNEL_SCHEDULES, true, false)
            }
            "reply" in categories && reply != null && reply.optString("text").isNotBlank() ->
                Quad(ConversationNotice("r:${reply.optLong("id", now)}", reply.optString("text"), now), ConversationNotifications.CHANNEL_REPLIES_QUIET, true, false)
            else -> return false
        }
        val result = ConversationNotifications.post(applicationContext, identity, chat, event, title, channel, allowReply, current, questionPending)
        return result != ConversationPostResult.RETRY
    }

    private fun fetchPreview(identity: String, chat: Long): JSONObject? {
        return try {
            val pushConfig = BobPushStore.read(applicationContext, identity) ?: return null
            if (!pushConfig.optBoolean("paired") || !pushConfig.optBoolean("registered")) return null
            val endpoint = PhoneLocationPolicy.endpoint(pushConfig.getString("endpoint"), BuildConfig.DEBUG)
            val credential = pushConfig.getString("token"); require(credential.matches(Regex("[A-Za-z0-9_-]{32,128}")))
            // Ensure NotificationWatchStore has this pairing so ConversationNotifications and Quick Reply work immediately.
            synchronized(NotificationWatchStore) {
                val watch = NotificationWatchStore.read(applicationContext, identity)
                if (watch == null || ConversationNotificationPolicy.changedPairing(watch.optString("endpoint"), watch.optString("token"), endpoint, credential)) {
                    NotificationWatchStore.update(applicationContext, identity) {
                        it.put("endpoint", endpoint).put("token", credential)
                        if (it.optString("revision").isBlank()) it.put("revision", UUID.randomUUID().toString())
                    }
                }
            }
            val request = Request.Builder().url("$endpoint/v1/chats/$chat/notification-preview")
                .header("Authorization", "Bearer $credential").header("x-bob-backend", identity).header("Accept", "application/json").build()
            previewClient.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return null
                val body = response.body ?: return null
                val bytes = body.byteStream().use { input ->
                    val output = java.io.ByteArrayOutputStream(); val buffer = ByteArray(4096)
                    while (true) { val n = input.read(buffer); if (n < 0) break; require(output.size() + n <= 65536); output.write(buffer, 0, n) }
                    output.toByteArray()
                }
                JSONObject(String(bytes, Charsets.UTF_8))
            }
        } catch (_: Exception) { null }
    }

    private data class Quad(val event: ConversationNotice, val channel: String, val allowReply: Boolean, val questionPending: Boolean?)

    companion object {
        private val previewClient = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectTimeout(3500, TimeUnit.MILLISECONDS).readTimeout(3500, TimeUnit.MILLISECONDS).callTimeout(6, TimeUnit.SECONDS).build()
    }
}

/** Idempotent registration is safe to retry after ambiguous network failure. Uses
 * the same clean Tailscale origin, pinned backend UUID, platform TLS and explicit
 * redirect/replay prohibitions as the existing native paired transports. */
class BobPushRegistrationWorker(context: Context, parameters: WorkerParameters) : Worker(context, parameters) {
    @Volatile private var activeCall: okhttp3.Call? = null
    override fun onStopped() { activeCall?.cancel(); super.onStopped() }
    override fun doWork(): Result {
        if (!BuildConfig.BOB_PUSH_CONFIGURED) return Result.success()
        val identity = inputData.getString("identity") ?: return Result.failure()
        val value = BobPushStore.read(applicationContext, identity) ?: return Result.success()
        val revision = value.optString("revision")
        fun current() = !isStopped && BobPushStore.read(applicationContext, identity)?.optString("revision") == revision
        // Bound each registration cycle; later activation/token refresh can start
        // another one without an old failed prerequisite blocking the chain.
        fun retry() = if (isStopped || runAttemptCount >= 4) Result.success() else Result.retry()
        try {
            UUID.fromString(identity)
            val endpoint = PhoneLocationPolicy.endpoint(value.getString("endpoint"), BuildConfig.DEBUG)
            val credential = value.getString("token"); require(credential.matches(Regex("[A-Za-z0-9_-]{32,128}")))
            val enabled = value.optBoolean("paired") && AttentionNotifications.enabled(applicationContext)
            val token = if (enabled) Tasks.await(FirebaseMessaging.getInstance().token, 20, TimeUnit.SECONDS) else null
            if (!current()) return Result.success()
            val request = Request.Builder().url("$endpoint/v1/push/register")
                .header("Authorization", "Bearer $credential").header("x-bob-backend", identity).header("Accept", "application/json")
            if (token != null) request.post(JSONObject().put("token", token).put("contextVersion", 1).toString().toRequestBody("application/json; charset=utf-8".toMediaType()))
            else request.delete()
            val call = client.newCall(request.build()); activeCall = call
            if (!current()) { call.cancel(); return Result.success() }
            var response = call.execute()
            if (response.code == 400 && token != null && current()) {
                response.close()
                val legacy = client.newCall(request.post(JSONObject().put("token", token).toString().toRequestBody("application/json; charset=utf-8".toMediaType())).build())
                activeCall = legacy
                if (!current()) { legacy.cancel(); return Result.success() }
                response = legacy.execute()
            }
            response.use { response ->
                if (response.code in listOf(401, 403, 409)) {
                    BobPushStore.ifCurrent(applicationContext, identity, revision) { BobPushStore.update(applicationContext, identity) { it.put("registered", false) } }
                    return Result.success() // Fresh pairing/activation is required; never spin on revoked credentials.
                }
                if (response.code == 404 || response.code == 405) return Result.success() // Old backend; retry on activation/refresh.
                if (response.code == 429 || response.code >= 500) return retry()
                if (!response.isSuccessful) return Result.failure()
                if (token != null) {
                    val body = response.body ?: return retry()
                    val bytes = body.byteStream().use { input ->
                        val output = java.io.ByteArrayOutputStream(); val buffer = ByteArray(1024)
                        while (true) { val n = input.read(buffer); if (n < 0) break; require(output.size() + n <= 4096); output.write(buffer, 0, n) }
                        output.toByteArray()
                    }
                    require(bytes.size <= 4096 && JSONObject(String(bytes, Charsets.UTF_8)).optBoolean("registered"))
                }
                BobPushStore.ifCurrent(applicationContext, identity, revision) {
                    if (!isStopped) {
                        if (!value.optBoolean("paired")) BobPushStore.remove(applicationContext, identity)
                        else BobPushStore.update(applicationContext, identity) { it.put("registered", token != null) }
                    }
                }
                return Result.success()
            }
        } catch (_: Exception) { return retry() }
        finally { activeCall = null }
    }
    companion object {
        private val client = OkHttpClient.Builder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
            .connectionPool(ConnectionPool(0, 1, TimeUnit.SECONDS)).connectTimeout(10, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS).writeTimeout(15, TimeUnit.SECONDS).callTimeout(25, TimeUnit.SECONDS).build()
    }
}
