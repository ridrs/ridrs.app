package org.ridrs.app

import android.content.Context
import android.net.wifi.WifiManager
import android.os.Bundle
import android.view.View
import androidx.activity.SystemBarStyle
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat

class MainActivity : TauriActivity() {
  private var multicastLock: WifiManager.MulticastLock? = null

  override fun onCreate(savedInstanceState: Bundle?) {
    val dark = SystemBarStyle.dark(0xff07090e.toInt())
    enableEdgeToEdge(statusBarStyle = dark, navigationBarStyle = dark)
    super.onCreate(savedInstanceState)
    // Keep the entire WebView, including fixed dialogs, clear of the bars and camera cutout.
    val content = findViewById<View>(android.R.id.content)
    content.setBackgroundColor(0xff07090e.toInt())
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val types = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()
      val safe = insets.getInsets(types)
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      WindowInsetsCompat.Builder(insets).setInsets(types, androidx.core.graphics.Insets.NONE).build()
    }
    ViewCompat.requestApplyInsets(content)
    // Android 17 local network protection: needed to find and reach a companion phone.
    ActivityCompat.requestPermissions(this, arrayOf("android.permission.ACCESS_LOCAL_NETWORK"), 1)
  }

  // Without a multicast lock Android drops most mDNS answers (spike: discovery took 7-63 s).
  override fun onResume() {
    super.onResume()
    val wifi = applicationContext.getSystemService(Context.WIFI_SERVICE) as WifiManager
    multicastLock = wifi.createMulticastLock("ridrs-mdns").apply {
      setReferenceCounted(false)
      acquire()
    }
  }

  override fun onPause() {
    multicastLock?.release()
    super.onPause()
  }
}
