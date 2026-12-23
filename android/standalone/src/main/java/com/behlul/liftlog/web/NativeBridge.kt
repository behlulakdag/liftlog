package com.behlul.liftlog.web

import android.content.ContentValues
import android.content.Intent
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.widget.Toast
import java.io.File
import java.io.IOException

/**
 * What a browser would do for the page and a WebView does not: the share sheet, downloads and keeping the screen on.
 * The page's side is web/src/lib/androidShell.ts. Called on a WebView thread, never on the main one.
 */
class NativeBridge(private val activity: MainActivity) {

    @JavascriptInterface
    fun share(text: String) {
        val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        activity.runOnUiThread { activity.startActivity(Intent.createChooser(send, null)) }
    }

    @JavascriptInterface
    fun keepScreenOn(on: Boolean) {
        activity.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    @JavascriptInterface
    fun saveFile(name: String, mimeType: String, base64: String) {
        // Only a file name, never a path out of Downloads
        val fileName = File(name).name
        val message = try {
            write(fileName, mimeType, Base64.decode(base64, Base64.DEFAULT))
            activity.getString(R.string.saved_to_downloads, fileName)
        } catch (_: IOException) {
            activity.getString(R.string.save_failed)
        }
        activity.runOnUiThread { Toast.makeText(activity, message, Toast.LENGTH_LONG).show() }
    }

    private fun write(name: String, mimeType: String, bytes: ByteArray) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            @Suppress("DEPRECATION")
            val downloads = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS)
            downloads.mkdirs()
            File(downloads, name).writeBytes(bytes)
            return
        }
        val values = ContentValues().apply {
            put(MediaStore.Downloads.DISPLAY_NAME, name)
            put(MediaStore.Downloads.MIME_TYPE, mimeType)
        }
        val resolver = activity.contentResolver
        val uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) ?: throw IOException("no entry in Downloads")
        resolver.openOutputStream(uri)?.use { it.write(bytes) } ?: throw IOException("Downloads entry cannot be written")
    }
}
