package com.narraleaf.studio.shell

import android.content.res.AssetManager
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.zip.ZipInputStream

object GameContentInstaller {
    private const val ARCHIVE = "game.zip"
    private const val MAX_ENTRIES = 100_000
    private const val MAX_BYTES = 64L * 1024 * 1024 * 1024

    fun ensureInstalled(assets: AssetManager, filesDir: File, expected: String): File {
        val root = File(filesDir, "game")
        if (!root.mkdirs() && !root.isDirectory) throw IOException("Cannot create the game content directory")
        val target = File(root, expected)
        val marker = File(root, ".ready-" + expected)
        if (target.isDirectory && marker.isFile && marker.readText(Charsets.UTF_8).trim() == expected) return target

        val digest = digest(assets, ARCHIVE)
        if (!digest.equals(expected, ignoreCase = true)) {
            throw IOException("Game archive digest does not match game-info.json")
        }
        val staging = File(root, ".staging-" + expected + "-" + System.nanoTime())
        try {
            extract(assets, staging)
            if (target.exists() && !target.deleteRecursively()) throw IOException("Cannot replace incomplete content")
            if (!staging.renameTo(target)) throw IOException("Cannot activate the installed game content")
            marker.writeText(expected, Charsets.UTF_8)
        } catch (error: Throwable) {
            staging.deleteRecursively()
            throw error
        }
        root.listFiles()?.forEach { child ->
            if (child.name != expected && child.name != marker.name) child.deleteRecursively()
        }
        return target
    }

    private fun digest(assets: AssetManager, name: String): String {
        val md = MessageDigest.getInstance("SHA-256")
        assets.open(name).use { input ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val read = input.read(buffer)
                if (read < 0) break
                md.update(buffer, 0, read)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
    }

    private fun extract(assets: AssetManager, into: File) {
        if (!into.mkdirs() && !into.isDirectory) throw IOException("Cannot create a staging directory")
        val root = into.canonicalFile
        var count = 0
        var total = 0L
        ZipInputStream(BufferedInputStream(assets.open(ARCHIVE))).use { zip ->
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val entry = zip.nextEntry ?: break
                count += 1
                if (count > MAX_ENTRIES) throw IOException("Game archive has too many entries")
                val name = entry.name
                if (!isSafeRelativePath(name)) throw IOException("Unsafe path in game archive: " + name)
                val destination = File(root, name).canonicalFile
                if (destination != root && !destination.path.startsWith(root.path + File.separator)) {
                    throw IOException("Unsafe path in game archive: " + name)
                }
                if (entry.isDirectory) {
                    if (!destination.mkdirs() && !destination.isDirectory) throw IOException("Cannot create " + name)
                } else {
                    val parent = destination.parentFile
                    if (parent != null && !parent.mkdirs() && !parent.isDirectory) throw IOException("Cannot create " + name)
                    FileOutputStream(destination).use { output ->
                        while (true) {
                            val read = zip.read(buffer)
                            if (read < 0) break
                            total += read
                            if (total > MAX_BYTES) throw IOException("Game content is too large")
                            output.write(buffer, 0, read)
                        }
                    }
                }
                zip.closeEntry()
            }
        }
    }

    private fun isSafeRelativePath(name: String): Boolean {
        if (name.isEmpty() || name.startsWith("/") || name.contains("\\") || name.contains('\u0000')) return false
        if (name.contains(':')) return false
        val body = if (name.endsWith("/")) name.dropLast(1) else name
        if (body.isEmpty()) return false
        val segments = body.split('/')
        return segments.none { it.isEmpty() || it == "." || it == ".." }
    }
}
