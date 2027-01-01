package com.narraleaf.studio.shell

import android.content.res.AssetManager
import org.json.JSONObject

data class GameConfig(
    val schemaVersion: Int,
    val contentId: String,
    val orientation: String,
    val backgroundColor: String,
) {
    companion object {
        fun load(assets: AssetManager): GameConfig {
            val text = assets.open("game-info.json").bufferedReader(Charsets.UTF_8).use { it.readText() }
            val json = JSONObject(text)
            val schema = json.getInt("schemaVersion")
            require(schema == 1) { "Unsupported game-info schema: " + schema }
            val contentId = json.getString("contentId").lowercase()
            require(contentId.matches(Regex("[0-9a-f]{64}"))) { "Invalid contentId" }
            val orientation = json.optString("orientation", "auto")
            require(orientation == "auto" || orientation == "landscape" || orientation == "portrait") {
                "Invalid orientation: " + orientation
            }
            val background = json.optString("backgroundColor", "#000000")
            return GameConfig(schema, contentId, orientation, background)
        }
    }
}
