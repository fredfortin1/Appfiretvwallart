package com.wallart.firetv

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.view.animation.AlphaAnimation
import android.widget.ImageView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.lifecycleScope
import coil.ImageLoader
import coil.request.ImageRequest
import coil.size.Size
import com.wallart.firetv.databinding.ActivityMainBinding
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject

class MainActivity : AppCompatActivity(), CommandClient.Listener {

    private lateinit var binding: ActivityMainBinding
    private lateinit var client: CommandClient
    private lateinit var imageLoader: ImageLoader
    private var frontView: ImageView? = null
    private var backView: ImageView? = null
    private var currentImage: String? = null
    private var fitMode: String = "cover"
    private var transition: String = "fade"
    private var transitionMs: Long = 1200

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        enterImmersive()

        frontView = binding.imageFront
        backView = binding.imageBack
        applyFitMode()

        imageLoader = ImageLoader.Builder(this)
            .respectCacheHeaders(false)
            .crossfade(false)
            .build()

        val prefs = getSharedPreferences("wallart", MODE_PRIVATE)
        val server = prefs.getString("server", null)
        if (server.isNullOrBlank()) {
            openSettings()
            return
        }
        binding.statusOverlay.text = getString(R.string.connecting_to, server)
        client = CommandClient("ws://$server/tv", this)
        client.start()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::client.isInitialized) client.stop()
    }

    private fun enterImmersive() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, binding.root).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
        binding.root.systemUiVisibility = (View.SYSTEM_UI_FLAG_FULLSCREEN
                or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY)
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) enterImmersive()
    }

    override fun onKeyDown(keyCode: Int, event: KeyEvent?): Boolean {
        if (keyCode == KeyEvent.KEYCODE_MENU || keyCode == KeyEvent.KEYCODE_DPAD_CENTER) {
            openSettings()
            return true
        }
        return super.onKeyDown(keyCode, event)
    }

    private fun openSettings() {
        startActivity(Intent(this, SettingsActivity::class.java))
    }

    private fun applyFitMode() {
        val scale = if (fitMode == "cover") ImageView.ScaleType.CENTER_CROP
                    else ImageView.ScaleType.FIT_CENTER
        frontView?.scaleType = scale
        backView?.scaleType = scale
    }

    override fun onConnected() {
        runOnUiThread { binding.statusOverlay.visibility = View.GONE }
    }

    override fun onDisconnected(reason: String) {
        runOnUiThread {
            binding.statusOverlay.visibility = View.VISIBLE
            binding.statusOverlay.text = getString(R.string.disconnected, reason)
        }
    }

    override fun onCommand(msg: JSONObject) {
        when (msg.optString("type")) {
            "show" -> handleShow(msg)
            "sleep" -> handleSleep()
            "state" -> {
                val state = msg.optJSONObject("state") ?: return
                fitMode = state.optString("fitMode", fitMode)
                transition = state.optString("transition", transition)
                transitionMs = state.optLong("transitionMs", transitionMs)
                runOnUiThread { applyFitMode() }
                val img = state.optString("current", "")
                if (img.isNotEmpty() && !state.optBoolean("sleeping", false)) {
                    val synthetic = JSONObject()
                        .put("image", img)
                        .put("fitMode", fitMode)
                        .put("transition", transition)
                        .put("transitionMs", transitionMs)
                    handleShow(synthetic)
                }
            }
        }
    }

    private fun handleSleep() {
        runOnUiThread {
            currentImage = null
            frontView?.setImageDrawable(null)
            backView?.setImageDrawable(null)
            binding.root.setBackgroundColor(0xFF000000.toInt())
        }
    }

    private fun handleShow(msg: JSONObject) {
        val image = msg.optString("image", "")
        if (image.isEmpty()) return
        fitMode = msg.optString("fitMode", fitMode)
        transition = msg.optString("transition", transition)
        transitionMs = msg.optLong("transitionMs", transitionMs)
        if (image == currentImage) return
        currentImage = image

        val serverUrl = client.httpBase
        val url = "$serverUrl/images/${Uri.encode(image)}"
        Log.d(TAG, "Loading $url (fit=$fitMode, tx=$transition/${transitionMs}ms)")

        lifecycleScope.launch {
            val drawable = withContext(Dispatchers.IO) {
                val request = ImageRequest.Builder(this@MainActivity)
                    .data(url)
                    .size(Size.ORIGINAL)
                    .allowHardware(true)
                    .build()
                runCatching { imageLoader.execute(request).drawable }.getOrNull()
            } ?: run {
                Log.w(TAG, "Failed to load $url")
                return@launch
            }

            applyFitMode()
            val incoming = backView ?: return@launch
            val outgoing = frontView ?: return@launch
            incoming.setImageDrawable(drawable)

            if (transition == "fade" && transitionMs > 0) {
                incoming.alpha = 0f
                incoming.visibility = View.VISIBLE
                incoming.animate().alpha(1f).setDuration(transitionMs).start()
                outgoing.animate().alpha(0f).setDuration(transitionMs).withEndAction {
                    outgoing.setImageDrawable(null)
                    outgoing.alpha = 1f
                    swapBuffers()
                }.start()
            } else {
                incoming.alpha = 1f
                incoming.visibility = View.VISIBLE
                outgoing.setImageDrawable(null)
                swapBuffers()
            }
        }
    }

    private fun swapBuffers() {
        val tmp = frontView
        frontView = backView
        backView = tmp
    }

    companion object {
        private const val TAG = "WallArt"
    }
}
