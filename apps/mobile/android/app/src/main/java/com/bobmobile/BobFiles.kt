package com.bobmobile

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.provider.MediaStore
import android.provider.DocumentsContract
import android.content.ContentUris
import androidx.core.content.FileProvider
import com.facebook.react.bridge.*
import java.io.File
import java.io.InputStream
import java.io.OutputStream
import java.net.HttpURLConnection
import java.net.URI
import java.net.URLEncoder
import java.util.UUID

/** Streams original bytes through Android's document picker; never persists bearer credentials. */
class BobFiles(private val context: ReactApplicationContext) : ReactContextBaseJavaModule(context) {
    private class UploadHttpError(val status: Int, val retryAfterMs: Double?) : Exception("Upload rejected (HTTP $status)")
    private data class Operation(val url: String, val token: String, val identity: String, val promise: Promise, val limit: Long)
    private class Transfer(val id: String) {
        val cancelled = java.util.concurrent.atomic.AtomicBoolean(false)
        @Volatile var connection: HttpURLConnection? = null
    }
    private val transfers = java.util.concurrent.ConcurrentHashMap<String, Transfer>()
    private var upload: Operation? = null
    private var download: Operation? = null
    private var agentPhotoPromise: Promise? = null
    private var markdownPromise: Promise? = null
    private var folderPromise: Promise? = null
    private var camera: Triple<File, Long, Promise>? = null
    private var selection: Pair<Long, Promise>? = null
    private val staged = java.util.concurrent.ConcurrentHashMap<String, Triple<File, String, String>>()
    override fun getName() = "BobFiles"
    init {
        context.addActivityEventListener(object : BaseActivityEventListener() {
            override fun onActivityResult(activity: Activity, code: Int, result: Int, data: Intent?) {
                if (code == 2707) {
                    val promise = agentPhotoPromise ?: return; agentPhotoPromise = null
                    val uri = data?.data
                    if (result != Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
                    Thread {
                        try { promise.resolve(readAgentPhoto(uri)) }
                        catch (e: Exception) { promise.reject("agent_photo", e.message ?: "Cannot read agent picture") }
                    }.start()
                    return
                }
                if (code == 2705) {
                    val promise = folderPromise ?: return; folderPromise = null
                    val uri = data?.data
                    if (result != Activity.RESULT_OK || uri == null) { promise.resolve(null); return }
                    try {
                        context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                        context.getSharedPreferences("attachment-library", 0).edit().putString("folder", uri.toString()).apply()
                        promise.resolve(uri.toString())
                    } catch (e: Exception) { promise.reject("folder", e.message) }
                    return
                }
                if (code == 2706) {
                    val pending = camera ?: return; camera = null
                    if (result != Activity.RESULT_OK) { pending.first.delete(); pending.third.resolve(null); return }
                    Thread {
                        try { pending.third.resolve(stageContent(Uri.fromFile(pending.first), pending.second, "Camera.jpg", "image/jpeg")) }
                        catch (e: Exception) { pending.third.reject("camera", e.message) }
                        finally { pending.first.delete() }
                    }.start()
                    return
                }
                if (code == 2704) {
                    val pending = selection ?: return; selection = null
                    val uri = data?.data
                    if (result != Activity.RESULT_OK || uri == null) { pending.second.resolve(null); return }
                    Thread {
                        try { pending.second.resolve(stageContent(uri, pending.first)) }
                        catch (e: Exception) { pending.second.reject("selection", e.message ?: "Cannot attach file") }
                    }.start()
                    return
                }
                if (code == 2703) {
                    val pending = markdownPromise ?: return; markdownPromise = null
                    val uri = data?.data
                    if (result != Activity.RESULT_OK || uri == null) { pending.reject("cancelled", "Import cancelled"); return }
                    Thread {
                        try {
                            var name = ""
                            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) name = it.getString(0) }
                            require(listOf(".md", ".markdown", ".txt").any { name.lowercase().endsWith(it) }) { "Choose a Markdown or text file" }
                            val output = java.io.ByteArrayOutputStream()
                            context.contentResolver.openInputStream(uri)!!.use { copy(it, output, 128000) }
                            val bytes = output.toByteArray(); require(!bytes.contains(0.toByte())) { "Binary file cannot be a skill" }
                            val decoder = Charsets.UTF_8.newDecoder().onMalformedInput(java.nio.charset.CodingErrorAction.REPORT).onUnmappableCharacter(java.nio.charset.CodingErrorAction.REPORT)
                            pending.resolve(decoder.decode(java.nio.ByteBuffer.wrap(bytes)).toString())
                        } catch (e: Exception) { pending.reject("import", e.message ?: "Cannot import Markdown") }
                    }.start()
                    return
                }
                val operation = when (code) { 2701 -> upload.also { upload = null }; 2702 -> download.also { download = null }; else -> null } ?: return
                val uri = data?.data
                if (result != Activity.RESULT_OK || uri == null) { operation.promise.reject("cancelled", "Document selection cancelled"); return }
                Thread {
                    try {
                        if (code == 2701) send(uri, operation) else {
                            context.contentResolver.openOutputStream(uri, "wt")!!.use { receive(operation, it) }
                            operation.promise.resolve("Saved original bytes")
                        }
                    } catch (e: Exception) { operation.promise.reject("transfer", e.message ?: "Transfer failed") }
                }.start()
            }
        })
    }
    private fun connection(op: Operation): HttpURLConnection {
        val uri = URI(op.url)
        require(uri.userInfo == null && uri.fragment == null && AttachmentTransportPolicy.acceptsQuery(uri.path, uri.rawQuery))
        require((uri.scheme == "https" && uri.host?.endsWith(".ts.net") == true) ||
            (BuildConfig.DEBUG && uri.scheme == "http" && uri.host == "127.0.0.1" && uri.port in 1..65535)) { "Verified paired transport required" }
        require(uri.path.startsWith("/v1/chats/") || Regex("^/v1/updates/[A-Za-z0-9_-]{1,128}/apk$").matches(uri.path))
        return (uri.toURL().openConnection() as HttpURLConnection).apply {
            instanceFollowRedirects = false
            connectTimeout = 15000; readTimeout = 60000
            setRequestProperty("Authorization", "Bearer ${op.token}")
            setRequestProperty("x-bob-backend", op.identity)
        }
    }
    private fun copy(input: InputStream, output: OutputStream, limit: Long, progress: ((Long) -> Unit)? = null, cancelled: (() -> Boolean)? = null) {
        AttachmentUploadStream.copy(input, output, limit, progress, cancelled)
    }
    private fun operation(url: String, token: String, identity: String, limit: Double, promise: Promise) =
        Operation(url, token, identity, promise, limit.toLong().also { require(it in 1..1073741824) })
    private fun send(uri: Uri, op: Operation, stagedName: String? = null, stagedMime: String? = null, transfer: Transfer? = null) {
        var name = "attachment"
        if (stagedName == null) context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
            if (it.moveToFirst()) {
                name = it.getString(0)
                if (!it.isNull(1)) require(it.getLong(1) <= op.limit) { "Attachment exceeds configured limit" }
            }
        }
        if (stagedName != null) name = stagedName
        val connection = connection(op)
        try {
            transfer?.connection = connection
            check(transfer?.cancelled?.get() != true) { "Attachment transfer interrupted" }
            connection.requestMethod = "POST"; connection.doOutput = true; connection.setChunkedStreamingMode(65536)
            connection.setRequestProperty("Content-Type", stagedMime ?: context.contentResolver.getType(uri) ?: "application/octet-stream")
            connection.setRequestProperty("x-file-name", URLEncoder.encode(name, "UTF-8").replace("+", "%20"))
            val total = if (uri.scheme == "file") File(requireNotNull(uri.path)).length() else -1L
            var lastReport = 0L
            fun report(bytes: Long, force: Boolean = false) {
                if (transfer == null || transfer.cancelled.get()) return
                val now = android.os.SystemClock.elapsedRealtime()
                if (!force && now - lastReport < 100 && bytes != total) return
                lastReport = now
                context.getJSModule(com.facebook.react.modules.core.DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
                    .emit("BobAttachmentUploadProgress", Arguments.createMap().apply {
                        putString("transferId", transfer.id); putDouble("bytes", bytes.toDouble())
                        if (total > 0) putDouble("total", total.toDouble())
                    })
            }
            report(0, true)
            context.contentResolver.openInputStream(uri)!!.use { input -> connection.outputStream.use {
                copy(input, it, op.limit, { bytes -> report(bytes) }, { transfer?.cancelled?.get() == true })
            } }
            check(transfer?.cancelled?.get() != true) { "Attachment transfer interrupted" }
            if (connection.responseCode !in 200..299) {
                val header = connection.getHeaderField("Retry-After")
                val retryMs = header?.toDoubleOrNull()?.times(1000) ?: try {
                    header?.let { (java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss z", java.util.Locale.US).parse(it)!!.time - System.currentTimeMillis()).toDouble().coerceAtLeast(0.0) }
                } catch (_: Exception) { null }
                throw UploadHttpError(connection.responseCode, retryMs)
            }
            op.promise.resolve(connection.inputStream.bufferedReader().use { it.readText().take(16384) })
        } finally { connection.disconnect() }
    }
    private fun receive(op: Operation, output: OutputStream) {
        val connection = connection(op)
        try {
            require(connection.responseCode == 200) { "Download rejected (HTTP ${connection.responseCode})" }
            require(connection.contentLengthLong <= op.limit) { "Attachment exceeds configured limit" }
            connection.inputStream.use { copy(it, output, op.limit) }
        } finally { connection.disconnect() }
    }
    override fun getConstants(): MutableMap<String, Any> {
        val version = InstalledAppVersion.get(context)
        return mutableMapOf("versionCode" to version.code, "versionName" to version.name)
    }
    private fun updateStatus(value: UpdateStatus): WritableMap = Arguments.createMap().apply {
        putString("state", value.state); putString("message", value.message)
    }
    @ReactMethod fun getUpdateStatus(sha256: String, expectedSize: Double, promise: Promise) {
        try { promise.resolve(updateStatus(UpdateDownloads.status(context, sha256, UpdateDownloadPolicy.artifact(sha256, expectedSize)))) }
        catch (_: Exception) { promise.reject("update", "Update status unavailable. Reopen Bob and try again.") }
    }
    @ReactMethod fun installUpdate(url: String, token: String, identity: String, sha256: String, expectedSize: Double, promise: Promise) {
        val size = try { UpdateDownloadPolicy.validate(url, sha256, expectedSize, BuildConfig.DEBUG) }
        catch (_: Exception) { promise.reject("update", "Invalid update metadata or paired transport"); return }
        UiThreadUtil.runOnUiThread {
            val activity = context.currentActivity
            if (context.lifecycleState != com.facebook.react.common.LifecycleState.RESUMED || activity == null || activity.isFinishing || activity.isDestroyed) {
                promise.reject("foreground", "Open Bob and tap Install to start the update"); return@runOnUiThread
            }
            try {
                val status = UpdateDownloads.status(context, sha256, size)
                if (status.state == "ready") {
                    activity.startActivity(Intent(activity, BobUpdateInstallActivity::class.java).putExtra("sha", sha256))
                    promise.resolve(updateStatus(UpdateStatus("ready", "Android installer opening. Confirm there; your app data is retained.")))
                } else promise.resolve(updateStatus(UpdateDownloads.start(context, url, token, identity, sha256, size)))
            } catch (_: Exception) { promise.reject("update", "Cannot open the update. Reopen Bob and tap Install to try again.") }
        }
    }
    @ReactMethod fun importMarkdown(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || markdownPromise != null) { promise.reject("busy", "Document picker unavailable"); return }
        try {
            markdownPromise = promise
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { type = "*/*"; addCategory(Intent.CATEGORY_OPENABLE) }, 2703)
        } catch (e: Exception) { markdownPromise = null; promise.reject("picker", e) }
    }
    private fun stageContent(uri: Uri, limit: Long, suppliedName: String? = null, suppliedMime: String? = null): WritableMap {
        var file: File? = null
        try {
            require(limit in 1..1073741824)
            var name = suppliedName ?: "attachment"
            if (suppliedName == null) context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use {
                if (it.moveToFirst()) {
                    name = it.getString(0) ?: "attachment"
                    if (!it.isNull(1)) require(it.getLong(1) <= limit) { "Attachment exceeds configured limit" }
                }
            }
            val mime = suppliedMime ?: context.contentResolver.getType(uri) ?: "application/octet-stream"
            val id = UUID.randomUUID().toString()
            val selectedFile = File(File(context.filesDir, "bob-drafts").apply { mkdirs() }, id).canonicalFile
            file = selectedFile
            selectedFile.outputStream().use { output -> context.contentResolver.openInputStream(uri)!!.use { copy(it, output, limit) }; output.fd.sync() }
            staged[id] = Triple(selectedFile, name, mime)
            return Arguments.createMap().apply { putString("id", id); putString("uri", Uri.fromFile(selectedFile).toString()); putString("name", name); putString("mime", mime) }
        } catch (e: Exception) { file?.delete(); throw e }
    }
    @ReactMethod fun stageLibraryItem(value: String, limit: Double, promise: Promise) {
        Thread {
            try {
                val uri = Uri.parse(value); require(uri.scheme == "content") { "Choose an on-device item" }
                promise.resolve(stageContent(uri, limit.toLong()))
            } catch (e: Exception) { promise.reject("selection", e.message) }
        }.start()
    }
    @ReactMethod fun galleryPage(before: String?, promise: Promise) {
        Thread {
            try {
                val items = Arguments.createArray()
                val collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                var last: String? = null; var more = false
                val supported = "mime_type IN ('image/jpeg','image/png','image/gif')"
                context.contentResolver.query(collection, arrayOf("_id", "_display_name", "mime_type", "_size"), supported + if (before == null) "" else " AND _id < ?", before?.let { arrayOf(it.toLong().toString()) }, "_id DESC")?.use { cursor ->
                    var count = 0
                    while (cursor.moveToNext()) {
                        if (count++ == 80) { more = true; break }
                        val id = cursor.getLong(0); last = id.toString()
                        items.pushMap(Arguments.createMap().apply {
                            putString("uri", ContentUris.withAppendedId(collection, id).toString()); putString("name", cursor.getString(1) ?: "Image")
                            putString("mime", cursor.getString(2) ?: "image/jpeg"); putDouble("size", cursor.getLong(3).toDouble()); putBoolean("directory", false)
                        })
                    }
                }
                promise.resolve(Arguments.createMap().apply { putArray("items", items); putString("next", if (more) last else null) })
            } catch (e: Exception) { promise.reject("gallery", e.message ?: "Photo access unavailable") }
        }.start()
    }
    @ReactMethod fun savedAttachmentFolder(promise: Promise) { promise.resolve(context.getSharedPreferences("attachment-library", 0).getString("folder", null)) }
    @ReactMethod fun chooseAttachmentFolder(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || folderPromise != null) { promise.reject("busy", "Folder picker unavailable"); return }
        try {
            folderPromise = promise
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION), 2705)
        } catch (e: Exception) { folderPromise = null; promise.reject("folder", e.message) }
    }
    @ReactMethod fun folderPage(treeValue: String, documentValue: String?, offset: Double, promise: Promise) {
        Thread {
            try {
                require(offset >= 0 && offset <= 1000000 && offset % 1.0 == 0.0)
                val tree = Uri.parse(treeValue)
                require(context.contentResolver.persistedUriPermissions.any { it.uri == tree && it.isReadPermission }) { "Choose this folder again to grant access" }
                val documentId = documentValue ?: DocumentsContract.getTreeDocumentId(tree)
                val children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, documentId)
                val items = Arguments.createArray(); var seen = 0; var more = false
                context.contentResolver.query(children, arrayOf("document_id", "_display_name", "mime_type", "_size"), null, null, null)?.use { cursor ->
                    while (cursor.moveToNext()) {
                        if (seen++ < offset.toInt()) continue
                        if (items.size() == 80) { more = true; break }
                        val id = cursor.getString(0); val mime = cursor.getString(2) ?: "application/octet-stream"
                        items.pushMap(Arguments.createMap().apply {
                            putString("uri", DocumentsContract.buildDocumentUriUsingTree(tree, id).toString()); putString("documentId", id)
                            putString("name", cursor.getString(1) ?: "File"); putString("mime", mime); putDouble("size", if (cursor.isNull(3)) 0.0 else cursor.getLong(3).toDouble())
                            putBoolean("directory", mime == DocumentsContract.Document.MIME_TYPE_DIR)
                        })
                    }
                }
                promise.resolve(Arguments.createMap().apply { putArray("items", items); putBoolean("more", more) })
            } catch (e: Exception) { promise.reject("folder", e.message ?: "Folder unavailable") }
        }.start()
    }
    @ReactMethod fun captureAttachment(limit: Double, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || camera != null) { promise.reject("busy", "Camera unavailable"); return }
        var file: File? = null
        try {
            require(limit >= 1 && limit <= 1073741824)
            val output = File(File(context.cacheDir, "bob-previews").apply { mkdirs() }, "camera-" + UUID.randomUUID() + ".jpg"); file = output
            val uri = FileProvider.getUriForFile(context, context.packageName + ".files", output)
            camera = Triple(output, limit.toLong(), promise)
            activity.startActivityForResult(Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri).apply {
                addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
                clipData = android.content.ClipData.newRawUri("Camera photo", uri)
            }, 2706)
        } catch (e: Exception) { camera = null; file?.delete(); promise.reject("camera", e.message ?: "No camera app available") }
    }
    /** Read grant stays in this operation. Only a bounded, metadata-free PNG leaves native code. */
    @ReactMethod fun chooseAgentPhoto(promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || agentPhotoPromise != null) { promise.reject("busy", "Picture picker unavailable"); return }
        try {
            agentPhotoPromise = promise
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                type = "image/*"; addCategory(Intent.CATEGORY_OPENABLE)
            }, 2707)
        } catch (e: Exception) { agentPhotoPromise = null; promise.reject("agent_photo", e.message) }
    }
    private fun readAgentPhoto(uri: Uri): String {
        require(uri.scheme == "content") { "Choose a picture from the system picker" }
        val input = java.io.ByteArrayOutputStream()
        context.contentResolver.openInputStream(uri)!!.use { copy(it, input, 10L * 1024 * 1024) }
        val bytes = input.toByteArray()
        val options = android.graphics.BitmapFactory.Options().apply { inJustDecodeBounds = true }
        android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        require(options.outWidth > 0 && options.outHeight > 0 && options.outWidth.toLong() * options.outHeight <= 32000000) { "Choose an image up to 32 megapixels and 10 MB" }
        var sample = 1
        while (maxOf(options.outWidth, options.outHeight) / sample > 768) sample *= 2
        options.inJustDecodeBounds = false; options.inSampleSize = sample
        val source = android.graphics.BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: error("Unsupported picture")
        val target = android.graphics.Bitmap.createBitmap(192, 192, android.graphics.Bitmap.Config.ARGB_8888)
        try {
            val edge = minOf(source.width, source.height)
            val x = (source.width - edge) / 2; val y = (source.height - edge) / 2
            android.graphics.Canvas(target).drawBitmap(source, android.graphics.Rect(x, y, x + edge, y + edge), android.graphics.Rect(0, 0, 192, 192), android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
            // Encode only IHDR/IDAT/IEND: no EXIF, filenames, text or original bytes.
            val png = java.io.ByteArrayOutputStream()
            val out = java.io.DataOutputStream(png)
            out.write(byteArrayOf(0x89.toByte(), 80, 78, 71, 13, 10, 26, 10))
            fun chunk(type: String, payload: ByteArray) {
                val tag = type.toByteArray(Charsets.US_ASCII)
                out.writeInt(payload.size); out.write(tag); out.write(payload)
                val crc = java.util.zip.CRC32(); crc.update(tag); crc.update(payload); out.writeInt(crc.value.toInt())
            }
            val header = java.io.ByteArrayOutputStream()
            java.io.DataOutputStream(header).apply { writeInt(192); writeInt(192); write(byteArrayOf(8, 6, 0, 0, 0)) }
            chunk("IHDR", header.toByteArray())
            val compressed = java.io.ByteArrayOutputStream()
            java.util.zip.DeflaterOutputStream(compressed).use { deflater ->
                val row = IntArray(192)
                for (yRow in 0 until 192) {
                    target.getPixels(row, 0, 192, 0, yRow, 192, 1); deflater.write(0)
                    for (pixel in row) { deflater.write(pixel ushr 16 and 255); deflater.write(pixel ushr 8 and 255); deflater.write(pixel and 255); deflater.write(pixel ushr 24 and 255) }
                }
            }
            chunk("IDAT", compressed.toByteArray()); chunk("IEND", byteArrayOf())
            val result = png.toByteArray(); require(result.size <= 160000) { "Picture is too large" }
            return "data:image/png;base64," + android.util.Base64.encodeToString(result, android.util.Base64.NO_WRAP)
        } finally { source.recycle(); target.recycle() }
    }
    @ReactMethod fun chooseAttachment(limit: Double, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || selection != null) { promise.reject("busy", "Document picker unavailable"); return }
        try {
            require(limit >= 1 && limit <= 1073741824)
            selection = Pair(limit.toLong(), promise)
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { type = "*/*"; addCategory(Intent.CATEGORY_OPENABLE) }, 2704)
        } catch (e: Exception) { selection = null; promise.reject("picker", e) }
    }
    @ReactMethod fun stageDataUri(id: String, dataUri: String, name: String, limit: Double, promise: Promise) {
        Thread {
            try {
                require(Regex("^[A-Za-z0-9._-]{1,120}$").matches(name)) { "Invalid drawing name" }
                val prefix = "data:image/png;base64,"
                require(dataUri.startsWith(prefix) && dataUri.length <= (limit.toLong() * 4 / 3 + 128)) { "Invalid or oversized drawing" }
                val bytes = android.util.Base64.decode(dataUri.removePrefix(prefix), android.util.Base64.DEFAULT)
                require(bytes.isNotEmpty() && bytes.size <= limit.toLong()) { "Drawing exceeds attachment size limit" }
                val file = File(context.filesDir, "bob-drafts/$id").apply { parentFile?.mkdirs(); writeBytes(bytes) }
                staged[id] = Triple(file, name, "image/png")
                promise.resolve(Arguments.createMap().apply { putString("id", id); putString("uri", Uri.fromFile(file).toString()); putString("name", name); putString("mime", "image/png") })
            } catch (e: Exception) { promise.reject("attachment", e.message ?: "Cannot stage drawing") }
        }.start()
    }
    @ReactMethod fun removeAttachment(id: String, promise: Promise) {
        try {
            val files = AttachmentTransportPolicy.draftCandidates(context.filesDir, context.cacheDir, id)
            staged.remove(id)?.first?.delete()
            files.forEach { it.delete() }
            promise.resolve(null)
        } catch (e: Exception) { promise.reject("attachment", e.message ?: "Attachment unavailable") }
    }
    @ReactMethod fun restoreAttachment(id: String, uri: String, name: String, mime: String, promise: Promise) {
        try {
            // Android may expose the same private file through /data/data and
            // /data/user/0 aliases. Compare canonical files, not URI spelling;
            // still restrict restoration to this UUID's private draft locations.
            val requested = Uri.parse(uri)
            require(requested.scheme == "file" && requested.authority.isNullOrEmpty() && requested.query == null && requested.fragment == null) { "Invalid attachment URI" }
            val requestedFile = File(requireNotNull(requested.path)).canonicalFile
            val file = AttachmentTransportPolicy.draftCandidates(context.filesDir, context.cacheDir, id)
                .firstOrNull { it == requestedFile && it.isFile }
                ?: throw IllegalArgumentException("Queued attachment is no longer available; choose it again")
            staged[id] = Triple(file, name, mime)
            promise.resolve(null)
        } catch (e: Exception) { promise.reject("attachment", e.message ?: "Attachment unavailable") }
    }
    @ReactMethod fun cancelAttachmentUpload(transferId: String) {
        transfers[transferId]?.let { it.cancelled.set(true); it.connection?.disconnect() }
    }
    @ReactMethod fun uploadAttachmentWithProgress(id: String, url: String, token: String, identity: String, limit: Double, transferId: String, promise: Promise) {
        if (!Regex("^[A-Za-z0-9-]{1,120}$").matches(transferId)) { promise.reject("attachment", "Invalid transfer identity"); return }
        val transfer = Transfer(transferId)
        if (transfers.putIfAbsent(transferId, transfer) != null) { promise.reject("attachment", "Transfer already active"); return }
        uploadStaged(id, url, token, identity, limit, promise, transfer)
    }
    @ReactMethod fun uploadAttachment(id: String, url: String, token: String, identity: String, limit: Double, promise: Promise) {
        uploadStaged(id, url, token, identity, limit, promise, null)
    }
    private fun uploadStaged(id: String, url: String, token: String, identity: String, limit: Double, promise: Promise, transfer: Transfer?) {
        Thread {
            try {
                val item = staged[id] ?: error("Attachment is no longer available; choose it again")
                send(Uri.fromFile(item.first), operation(url, token, identity, limit, promise), item.second, item.third, transfer)
            } catch (e: UploadHttpError) {
                promise.reject("http_${e.status}", e.message, Arguments.createMap().apply {
                    putInt("httpStatus", e.status)
                    e.retryAfterMs?.takeIf { it.isFinite() && it >= 0 }?.let { putDouble("retryAfterMs", it) }
                })
            } catch (e: IllegalArgumentException) { promise.reject("attachment", e.message ?: "Attachment unavailable") }
            catch (e: Exception) { promise.reject("transfer", "Attachment transfer failed or interrupted") }
            finally { transfer?.let { transfers.remove(it.id, it) } }
        }.start()
    }
    @ReactMethod fun chooseUpload(url: String, token: String, identity: String, limit: Double, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || upload != null) { promise.reject("busy", "Document picker unavailable"); return }
        try {
            upload = operation(url, token, identity, limit, promise)
            activity.startActivityForResult(Intent(Intent.ACTION_OPEN_DOCUMENT).apply { type = "*/*"; addCategory(Intent.CATEGORY_OPENABLE) }, 2701)
        } catch (e: Exception) { upload = null; promise.reject("picker", e) }
    }
    @ReactMethod fun save(url: String, token: String, identity: String, name: String, mime: String, limit: Double, promise: Promise) {
        val activity = context.currentActivity
        if (activity == null || download != null) { promise.reject("busy", "Document picker unavailable"); return }
        try {
            download = operation(url, token, identity, limit, promise)
            activity.startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply { type = mime; addCategory(Intent.CATEGORY_OPENABLE); putExtra(Intent.EXTRA_TITLE, name) }, 2702)
        } catch (e: Exception) { download = null; promise.reject("picker", e) }
    }
    @ReactMethod fun preview(url: String, token: String, identity: String, mime: String, limit: Double, promise: Promise) {
        Thread {
            var file: File? = null
            try {
                val dir = File(context.cacheDir, "bob-previews").apply { mkdirs() }
                // This directory also owns camera staging and verified APKs. Its
                // previews may still be held by an Activity or external viewer;
                // age is not proof of disposal ownership. Only this call's failed
                // download is removed below; never sweep the shared directory.
                file = File(dir, UUID.randomUUID().toString())
                file.outputStream().use { receive(operation(url, token, identity, limit, promise), it) }
                val intent = if (mime.startsWith("text/") || mime.startsWith("image/") || mime == "application/pdf") {
                    Intent(context, BobPreviewActivity::class.java).putExtra("path", file.absolutePath).putExtra("mime", mime)
                } else {
                    val uri = FileProvider.getUriForFile(context, context.packageName + ".files", file)
                    Intent.createChooser(Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Open original attachment")
                }
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); promise.resolve("Opened")
            } catch (e: Exception) { file?.delete(); promise.reject("preview", e.message ?: "Cannot open attachment") }
        }.start()
    }
}
