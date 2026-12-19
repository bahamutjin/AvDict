package local.javer.portal

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.edit
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.WebViewAssetLoader
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.io.InputStream

private const val HOST = WebViewAssetLoader.DEFAULT_DOMAIN   // appassets.androidplatform.net
private const val HOME = "https://$HOST/assets/index.html"
private const val DEFAULT_BASE = "/storage/emulated/0/.imgback"
private const val KEY_BASE = "base"

class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val prefs by lazy { getSharedPreferences("portal", MODE_PRIVATE) }   // 기준 경로만 저장한다.
    private val base: String get() = prefs.getString(KEY_BASE, null) ?: DEFAULT_BASE

    // 안드로이드 8~10의 저장소 읽기 권한. 다시 묻지 않게 거절했으면 앱 설정 화면을 연다.
    private val readPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (!granted && !shouldShowRequestPermissionRationale(Manifest.permission.READ_EXTERNAL_STORAGE)) {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, packageUri()))
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        web = WebView(this).apply {
            setBackgroundColor(getColor(R.color.background))
            settings.javaScriptEnabled = true
            settings.allowFileAccess = false
            settings.allowContentAccess = false
            settings.mediaPlaybackRequiresUserGesture = false   // 움짤(소리 없음) 자동 재생
            webViewClient = PortalClient()
            addJavascriptInterface(Phone(), "Phone")   // 다른 출처는 열리지 않는다(PortalClient)
        }
        val root = FrameLayout(this).apply {
            setBackgroundColor(getColor(R.color.background))
            addView(web)
        }
        setContentView(root)
        // 상태 표시줄·내비게이션 바·카메라 구멍·키보드에 가리지 않게 화면 둘레를 비운다.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val edge = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime(),
            )
            view.setPadding(edge.left, edge.top, edge.right, edge.bottom)
            WindowInsetsCompat.CONSUMED
        }
        // 사진 창 → 펼친 본문 → 이전 탭 차례로 닫고, 닫을 것이 없으면 앱을 끝낸다.
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("Boolean(window.portalBack && window.portalBack())") { handled ->
                    if (handled != "true") finish()
                }
            }
        })
        web.loadUrl(HOME)
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        // 권한과 자료 파일을 다시 확인한다. 첫 화면을 읽는 중이면 함수가 아직 없어 아무 일도 하지 않는다.
        web.evaluateJavascript("window.portalResume && window.portalResume()", null)
    }

    override fun onPause() {
        web.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        (web.parent as? FrameLayout)?.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    private fun packageUri() = Uri.fromParts("package", packageName, null)

    private fun hasAccess(): Boolean =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) Environment.isExternalStorageManager()
        else checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED

    private fun askAccess() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            readPermission.launch(Manifest.permission.READ_EXTERNAL_STORAGE)
            return
        }
        try {
            startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, packageUri()))
        } catch (_: ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        }
    }

    // 화면(assets/app.js)이 부르는 함수. 화면 쪽 이름은 window.Phone
    private inner class Phone {
        @JavascriptInterface
        fun base(): String = base

        // 바꿨으면 true. 절대 경로가 아니거나 맨 위 폴더면 그대로 둔다.
        @JavascriptInterface
        fun setBase(path: String): Boolean {
            val next = path.trim().trimEnd('/')
            if (!next.startsWith("/")) return false
            prefs.edit { putString(KEY_BASE, next) }
            return true
        }

        @JavascriptInterface
        fun hasAccess(): Boolean = this@MainActivity.hasAccess()

        @JavascriptInterface
        fun askAccess() = runOnUiThread { this@MainActivity.askAccess() }

        // portal.json의 수정 시각과 크기. 파일이 없으면 ''
        @JavascriptInterface
        fun dataStamp(): String = findFile(base, DATA_FILE)?.let { "${it.lastModified()}-${it.length()}" } ?: ""
    }

    private inner class PortalClient : WebViewClient() {
        private val assetLoader = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this@MainActivity))
            .build()

        // 모든 요청을 여기서 끝낸다. 앱 안의 화면·자료·사진이 아니면 404
        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val url = request.url
            val path = url.path.orEmpty()   // %를 한 번만 푼 값
            if (url.scheme != "https" || url.host != HOST) return empty(404, "Not Found")
            return when {
                path.startsWith("/assets/") -> assetLoader.shouldInterceptRequest(url)
                path == "/data/portal.json" -> findFile(base, DATA_FILE)?.let { send(it, "application/json", "utf-8", null) }
                path.startsWith("/img/") -> media(path.removePrefix("/img/"), request)
                else -> null
            } ?: empty(404, "Not Found")
        }

        private fun media(relative: String, request: WebResourceRequest): WebResourceResponse? {
            val type = mediaType(relative) ?: return null
            val file = findFile(base, relative) ?: return null
            val range = request.requestHeaders.entries.firstOrNull { it.key.equals("Range", ignoreCase = true) }?.value
            return send(file, type, null, range)
        }

        private fun send(file: File, type: String, encoding: String?, rangeHeader: String?): WebResourceResponse? {
            val size = file.length()
            val headers = mutableMapOf("Cache-Control" to "no-store", "Accept-Ranges" to "bytes")
            val range = rangeHeader?.let { rangeOf(it, size) ?: return empty(416, "Range Not Satisfiable") }
            if (range != null) headers["Content-Range"] = "bytes ${range.first}-${range.last}/$size"
            // 범위 요청이어도 파일 처음부터 넘긴다. WebView가 Range 머리글을 보고 스스로 앞부분을 건너뛰므로,
            // 여기서 미리 옮기면 두 번 건너뛰게 된다(Capacitor의 WebViewLocalServer도 같은 방식).
            val stream: InputStream = try {
                file.inputStream()
            } catch (_: IOException) {
                return null
            }
            return if (range != null) WebResourceResponse(type, encoding, 206, "Partial Content", headers, stream)
            else WebResourceResponse(type, encoding, 200, "OK", headers, stream)
        }

        private fun empty(status: Int, reason: String) =
            WebResourceResponse("text/plain", "utf-8", status, reason, emptyMap(), ByteArrayInputStream(ByteArray(0)))

        // 앱 화면 말고는 열지 않는다. 누른 http·https 링크만 외부 브라우저로 넘긴다.
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url
            if (url.toString() == HOME) return false
            if (request.isForMainFrame && request.hasGesture() && url.host != HOST && url.scheme?.lowercase() in setOf("http", "https")) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE))
                } catch (_: ActivityNotFoundException) {
                    // 브라우저가 없는 기기에서는 아무 일도 하지 않는다.
                }
            }
            return true
        }

        // 메모리가 모자라 화면 프로세스가 죽으면 앱이 꺼지지 않게 화면을 새로 만든다.
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            recreate()
            return true
        }
    }
}
