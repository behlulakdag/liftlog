package com.behlul.liftlog.web

/** Which file inside the APK answers a request to the site. */
object BundledSite {
    const val HOST = "liftlog-web.onrender.com"
    const val ORIGIN = "https://$HOST"

    private val MIME_TYPES = mapOf(
        "html" to "text/html",
        "js" to "text/javascript",
        "css" to "text/css",
        "svg" to "image/svg+xml",
        "png" to "image/png",
        "ico" to "image/x-icon",
        "woff2" to "font/woff2",
        "woff" to "font/woff",
        "wasm" to "application/wasm",
        "json" to "application/json",
    )

    /** Addresses such as /workouts/7 are pages of the web app, which all start from index.html. */
    fun assetFor(path: String): String {
        val name = path.trimStart('/')
        return if (name.substringAfterLast('/').contains('.')) name else "index.html"
    }

    fun mimeType(asset: String): String = MIME_TYPES[asset.substringAfterLast('.')] ?: "application/octet-stream"

    fun isText(mimeType: String): Boolean = mimeType.startsWith("text/") || mimeType == "application/json" || mimeType.endsWith("+xml")
}
