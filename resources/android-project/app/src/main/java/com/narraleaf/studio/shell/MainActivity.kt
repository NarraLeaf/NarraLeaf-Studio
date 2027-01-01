package com.narraleaf.studio.shell

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import java.util.concurrent.Executors

class MainActivity : ComponentActivity() {
    private var webView: WebView? = null
    private var root: FrameLayout? = null
    private var config: GameConfig? = null
    private var contentRoot: java.io.File? = null
    private val io = Executors.newSingleThreadExecutor()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val loaded = try {
            GameConfig.load(assets)
        } catch (error: Throwable) {
            showFatal("The game configuration could not be read.\n\n" + (error.message ?: "Unknown error"))
            return
        }
        config = loaded
        applyWindow(loaded)
        configureBack()
        showLoading()
        io.execute {
            try {
                val installed = GameContentInstaller.ensureInstalled(assets, filesDir, loaded.contentId)
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        contentRoot = installed
                        showGame()
                    }
                }
            } catch (error: Throwable) {
                runOnUiThread {
                    if (!isFinishing && !isDestroyed) {
                        showFatal("The game content could not be prepared.\n\n" + (error.message ?: "Unknown error"))
                    }
                }
            }
        }
    }

    private fun applyWindow(cfg: GameConfig) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        window.addFlags(android.view.WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        requestedOrientation = when (cfg.orientation) {
            "portrait" -> android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_PORTRAIT
            "landscape" -> android.content.pm.ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            else -> android.content.pm.ActivityInfo.SCREEN_ORIENTATION_FULL_SENSOR
        }
        val background = try { Color.parseColor(cfg.backgroundColor) } catch (_: Throwable) { Color.BLACK }
        window.decorView.setBackgroundColor(background)
        window.statusBarColor = Color.TRANSPARENT
        window.navigationBarColor = Color.TRANSPARENT
    }

    private fun configureBack() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // The running game owns no history here: Back always leaves the app.
                finish()
            }
        })
    }

    private fun setRoot(view: View) {
        val container = root
        if (container != null) {
            container.removeAllViews()
            container.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
            return
        }
        val created = FrameLayout(this)
        created.setBackgroundColor(Color.BLACK)
        created.addView(view, FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        root = created
        setContentView(created)
    }

    private fun showLoading() {
        val label = TextView(this).apply {
            text = "Loading game…"
            setTextColor(Color.WHITE)
            textSize = 16f
            gravity = Gravity.CENTER
        }
        setRoot(label)
    }

    private fun showFatal(message: String) {
        webView?.destroy()
        webView = null
        val column = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(48, 48, 48, 48)
            setBackgroundColor(Color.BLACK)
        }
        val label = TextView(this).apply {
            text = message
            setTextColor(Color.WHITE)
            textSize = 15f
            gravity = Gravity.CENTER
        }
        val retry = Button(this).apply {
            text = "Retry"
            setOnClickListener {
                showLoading()
                recreate()
            }
        }
        column.addView(label)
        if (config != null) column.addView(retry)
        setRoot(column)
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun showGame() {
        val cfg = config ?: return
        val installed = contentRoot ?: return
        val view = WebView(this)
        view.setBackgroundColor(Color.BLACK)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.databaseEnabled = true
        view.settings.allowFileAccess = false
        view.settings.allowContentAccess = false
        view.settings.allowFileAccessFromFileURLs = false
        view.settings.allowUniversalAccessFromFileURLs = false
        view.settings.javaScriptCanOpenWindowsAutomatically = false
        view.settings.setSupportMultipleWindows(false)
        view.settings.mediaPlaybackRequiresUserGesture = false
        view.settings.builtInZoomControls = false
        view.settings.displayZoomControls = false
        view.settings.setSupportZoom(false)
        view.settings.textZoom = 100
        view.settings.mixedContentMode = android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW
        view.settings.cacheMode = android.webkit.WebSettings.LOAD_NO_CACHE
        val debuggable = this.applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
        if (debuggable) WebView.setWebContentsDebuggingEnabled(true)
        view.webViewClient = GameWebViewClient(installed, cfg, ::showFatal) {
            view.visibility = View.VISIBLE
        }
        view.webChromeClient = object : android.webkit.WebChromeClient() {
            override fun onConsoleMessage(message: android.webkit.ConsoleMessage): Boolean {
                if (debuggable) {
                    android.util.Log.d("NarraLeafWeb", message.message() + " (" + message.sourceId() + ":" + message.lineNumber() + ")")
                }
                return true
            }
        }
        view.visibility = View.INVISIBLE
        view.layoutParams = FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        view.loadUrl(GameWebViewClient.ENTRY_URL)
        webView?.destroy()
        webView = view
        setRoot(view)
    }

    override fun onPause() {
        webView?.onPause()
        super.onPause()
    }

    override fun onResume() {
        super.onResume()
        webView?.onResume()
    }

    override fun onDestroy() {
        io.shutdownNow()
        webView?.destroy()
        webView = null
        super.onDestroy()
    }
}
