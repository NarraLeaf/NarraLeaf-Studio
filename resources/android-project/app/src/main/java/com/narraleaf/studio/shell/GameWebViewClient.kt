package com.narraleaf.studio.shell

import android.net.Uri
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import java.io.File
import java.io.FileInputStream
import java.io.IOException

class GameWebViewClient(
    private val contentRoot: File,
    private val config: GameConfig,
    private val onFatal: (String) -> Unit,
    private val onPageVisible: () -> Unit = {},
) : WebViewClient() {
    override fun onPageCommitVisible(view: WebView?, url: String?) {
        super.onPageCommitVisible(view, url)
        onPageVisible()
    }
    override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest): Boolean {
        val uri = request.url
        if (uri.scheme == "https" && uri.host == HOST) return !isGameEntry(uri)
        if (uri.scheme == "http" || uri.scheme == "https") {
            try {
                val intent = android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
                view?.context?.startActivity(intent)
            } catch (_: Throwable) {
                // No browser: refuse the navigation rather than loading it in the game's WebView.
            }
        }
        return true
    }

    override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest): WebResourceResponse? {
        val uri = request.url
        if (uri.scheme != "https" || uri.host != HOST) return null
        return try {
            respond(uri, request.method ?: "GET", request.requestHeaders ?: emptyMap())
        } catch (_: IOException) {
            emptyResponse(404, "Not Found")
        } catch (_: SecurityException) {
            emptyResponse(403, "Forbidden")
        }
    }

    override fun onReceivedError(view: WebView?, request: WebResourceRequest?, error: WebResourceError?) {
        if (request?.isForMainFrame == true) {
            onFatal("The game could not be loaded.\n\n" + (error?.description ?: "WebView error"))
        }
    }

    override fun onRenderProcessGone(view: WebView?, detail: android.webkit.RenderProcessGoneDetail?): Boolean {
        onFatal("The game view stopped unexpectedly. Tap Retry to start it again.")
        return true
    }

    private fun isGameEntry(uri: Uri): Boolean {
        val path = uri.encodedPath ?: return false
        return path.isEmpty() || path == "/" || path == "/index.html"
    }

    private fun respond(uri: Uri, method: String, headers: Map<String, String>): WebResourceResponse {
        if (method != "GET" && method != "HEAD") return emptyResponse(405, "Method Not Allowed")
        val encoded = uri.encodedPath ?: "/"
        if (encoded.contains("%2f", true) || encoded.contains("%5c", true) || encoded.contains("\\") || encoded.contains("%00", true)) {
            return emptyResponse(400, "Bad Request")
        }
        val decoded = Uri.decode(encoded)
        var relative = decoded.removePrefix("/")
        if (relative.isEmpty()) relative = "index.html"
        if (relative.endsWith("/")) relative += "index.html"
        if (!isSafeRelativePath(relative)) return emptyResponse(403, "Forbidden")
        val root = contentRoot.canonicalFile
        val file = File(root, relative).canonicalFile
        if (file != root && !file.path.startsWith(root.path + File.separator)) return emptyResponse(403, "Forbidden")
        if (!file.isFile) return emptyResponse(404, "Not Found")

        val length = file.length()
        val mime = mimeType(relative)
        val encoding = if (mime.startsWith("text/") || mime == "application/json" || mime == "image/svg+xml") "utf-8" else null
        val range = headers.entries.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
        if (range != null) {
            val parsed = ByteRange.parse(range, length)
            if (parsed == null) {
                return WebResourceResponse(
                    mime, encoding, 416, "Range Not Satisfiable",
                    mapOf("Content-Range" to "bytes */" + length, "Accept-Ranges" to "bytes"),
                    emptyStream(),
                )
            }
            val stream = if (method == "HEAD") emptyStream() else openRange(file, parsed.first, parsed.count)
            return WebResourceResponse(
                mime, encoding, 206, "Partial Content",
                mapOf(
                    "Content-Type" to mime,
                    "Content-Length" to parsed.count.toString(),
                    "Content-Range" to "bytes " + parsed.first + "-" + (parsed.first + parsed.count - 1) + "/" + length,
                    "Accept-Ranges" to "bytes",
                    "Cache-Control" to "no-cache",
                ),
                stream,
            )
        }
        val stream = if (method == "HEAD") emptyStream() else FileInputStream(file)
        return WebResourceResponse(
            mime, encoding, 200, "OK",
            mapOf(
                "Content-Type" to mime,
                "Content-Length" to length.toString(),
                "Accept-Ranges" to "bytes",
                "Cache-Control" to "no-cache",
            ),
            stream,
        )
    }

    private fun openRange(file: File, start: Long, count: Long): java.io.InputStream {
        val input = FileInputStream(file)
        input.channel.position(start)
        return BoundedInputStream(input, count)
    }

    private fun emptyResponse(status: Int, reason: String): WebResourceResponse =
        WebResourceResponse("text/plain", "utf-8", status, reason, emptyMap(), emptyStream())

    private fun emptyStream(): java.io.InputStream = java.io.ByteArrayInputStream(ByteArray(0))

    private fun mimeType(path: String): String {
        val extension = path.substringAfterLast('.', "").lowercase()
        return when (extension) {
            "html", "htm" -> "text/html"
            "js", "mjs" -> "text/javascript"
            "css" -> "text/css"
            "json" -> "application/json"
            "svg" -> "image/svg+xml"
            "png" -> "image/png"
            "jpg", "jpeg" -> "image/jpeg"
            "webp" -> "image/webp"
            "gif" -> "image/gif"
            "ico" -> "image/x-icon"
            "woff" -> "font/woff"
            "woff2" -> "font/woff2"
            "ttf" -> "font/ttf"
            "otf" -> "font/otf"
            "mp3" -> "audio/mpeg"
            "ogg", "oga" -> "audio/ogg"
            "wav" -> "audio/wav"
            "m4a", "aac" -> "audio/mp4"
            "mp4", "m4v" -> "video/mp4"
            "webm" -> "video/webm"
            "wasm" -> "application/wasm"
            "txt" -> "text/plain"
            "xml" -> "application/xml"
            "map" -> "application/json"
            "webmanifest" -> "application/manifest+json"
            else -> "application/octet-stream"
        }
    }

    private fun isSafeRelativePath(name: String): Boolean {
        if (name.isEmpty() || name.startsWith("/") || name.contains("\\") || name.contains('\u0000')) return false
        if (name.contains(':')) return false
        val segments = name.split('/')
        return segments.none { it.isEmpty() || it == "." || it == ".." }
    }

    private class BoundedInputStream(private val inner: java.io.InputStream, private var remaining: Long) : java.io.InputStream() {
        override fun read(): Int {
            if (remaining <= 0) return -1
            val value = inner.read()
            if (value >= 0) remaining -= 1
            return value
        }
        override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
            if (remaining <= 0) return -1
            val allowed = minOf(length.toLong(), remaining).toInt()
            val read = inner.read(buffer, offset, allowed)
            if (read > 0) remaining -= read
            return read
        }
        override fun close() = inner.close()
    }

    data class ByteRange(val first: Long, val count: Long) {
        companion object {
            fun parse(header: String, size: Long): ByteRange? {
                if (!header.startsWith("bytes=") || size <= 0) return null
                val spec = header.removePrefix("bytes=").trim()
                if (spec.contains(',')) return null
                val dash = spec.indexOf('-')
                if (dash < 0) return null
                val left = spec.substring(0, dash).trim()
                val right = spec.substring(dash + 1).trim()
                val start: Long
                var end: Long
                if (left.isEmpty()) {
                    val suffix = right.toLongOrNull() ?: return null
                    if (suffix <= 0) return null
                    val take = minOf(suffix, size)
                    start = size - take
                    end = size - 1
                } else {
                    start = left.toLongOrNull() ?: return null
                    if (start < 0 || start >= size) return null
                    end = if (right.isEmpty()) size - 1 else (right.toLongOrNull() ?: return null)
                    if (end < start) return null
                    if (end >= size) end = size - 1
                }
                return ByteRange(start, end - start + 1)
            }
        }
    }

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val ENTRY_URL = "https://appassets.androidplatform.net/index.html"
    }
}
