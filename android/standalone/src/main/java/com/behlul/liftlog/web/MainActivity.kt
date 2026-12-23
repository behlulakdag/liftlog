package com.behlul.liftlog.web

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.webkit.PermissionRequest
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.addCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import java.io.IOException

/**
 * LiftLog with everything it needs inside the APK: no browser and no server to open it. The web app's files are
 * served from the APK under the site's own address, so the API accepts its requests like those of the site.
 */
class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private var pendingPhoto: ValueCallback<Array<Uri>>? = null
    private var pendingCamera: PermissionRequest? = null

    private val photoPicker = registerForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        pendingPhoto?.onReceiveValue(if (uri == null) null else arrayOf(uri))
        pendingPhoto = null
    }

    private val cameraPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        pendingCamera?.run { if (granted) grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else deny() }
        pendingCamera = null
    }

    private val storagePermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    // Only the files in the APK run here (see shouldOverrideUrlLoading), so the page may use the bridge
    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        webView = WebView(this).apply {
            setBackgroundColor(getColor(R.color.background))
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            // The rest timer beeps on its own
            settings.mediaPlaybackRequiresUserGesture = false
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            addJavascriptInterface(NativeBridge(this@MainActivity), "LiftLogAndroid")
            webViewClient = SiteClient()
            webChromeClient = ChromeClient()
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.background))
            addView(webView)
        }
        setContentView(root)
        keepClearOfSystemBars(root)

        onBackPressedDispatcher.addCallback(this) {
            if (webView.canGoBack()) webView.goBack() else finish()
        }
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q && !allowed(Manifest.permission.WRITE_EXTERNAL_STORAGE)) {
            storagePermission.launch(Manifest.permission.WRITE_EXTERNAL_STORAGE)
        }
        if (savedInstanceState == null || webView.restoreState(savedInstanceState) == null) webView.loadUrl(addressOf(intent))
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.data != null) webView.loadUrl(addressOf(intent))
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        webView.saveState(outState)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    /** An invite link opens its page; anything else opens the start page. */
    private fun addressOf(intent: Intent): String =
        intent.data?.takeIf { it.scheme == "https" && it.host == BundledSite.HOST }?.toString() ?: "${BundledSite.ORIGIN}/"

    /** The page ends above the keyboard and between the system bars, on every Android version alike. */
    private fun keepClearOfSystemBars(root: FrameLayout) {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowCompat.getInsetsController(window, root).run {
            isAppearanceLightStatusBars = false
            isAppearanceLightNavigationBars = false
        }
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val space = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(space.left, space.top, space.right, space.bottom)
            WindowInsetsCompat.CONSUMED
        }
    }

    private fun allowed(permission: String) = checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    private inner class SiteClient : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
            if (request.url.host != BundledSite.HOST) return null
            val asset = BundledSite.assetFor(request.url.path.orEmpty())
            val mimeType = BundledSite.mimeType(asset)
            return try {
                WebResourceResponse(mimeType, if (BundledSite.isText(mimeType)) "utf-8" else null, assets.open(asset))
            } catch (_: IOException) {
                // Never the live site's file: it may belong to another version
                WebResourceResponse("text/plain", "utf-8", 404, "Not in the app", emptyMap(), null)
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            if (request.url.host == BundledSite.HOST) return false
            try {
                startActivity(Intent(Intent.ACTION_VIEW, request.url).addCategory(Intent.CATEGORY_BROWSABLE))
            } catch (_: ActivityNotFoundException) {
                // No app for this link; staying on the page is all there is to do
            }
            return true
        }
    }

    private inner class ChromeClient : WebChromeClient() {
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            pendingPhoto?.onReceiveValue(null)
            pendingPhoto = callback
            photoPicker.launch("image/*")
            return true
        }

        override fun onPermissionRequest(request: PermissionRequest) {
            val wantsCamera = PermissionRequest.RESOURCE_VIDEO_CAPTURE in request.resources
            when {
                !wantsCamera || request.origin.host != BundledSite.HOST -> request.deny()
                allowed(Manifest.permission.CAMERA) -> request.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE))
                else -> {
                    pendingCamera = request
                    cameraPermission.launch(Manifest.permission.CAMERA)
                }
            }
        }
    }
}
