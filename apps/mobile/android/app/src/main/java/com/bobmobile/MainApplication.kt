package com.bobmobile

import android.app.Application
import com.facebook.react.PackageList
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeApplicationEntryPoint.loadReactNative
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.modules.network.OkHttpClientProvider

class MainApplication : Application(), ReactApplication {

  override val reactHost: ReactHost by lazy {
    getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here, for example:
          add(BobPlatformPackage())
          add(BobVoiceInputPackage())
          add(BobVoiceModelsPackage())
          add(BobOutboxPackage())
          add(BobMediaPackage())
          add(BobImageGesturePackage())
          add(BobTerminalPackage())
        },
    )
  }

  override fun onTrimMemory(level: Int) {
    RuntimeDiagnostics.pressure(this, level)
    super.onTrimMemory(level)
  }
  @Suppress("DEPRECATION")
  override fun onLowMemory() {
    RuntimeDiagnostics.pressure(this, 100)
    super.onLowMemory()
  }
  override fun onCreate() {
    super.onCreate()
    com.facebook.react.common.assets.ReactFontManager.getInstance().addCustomFont(this, "Nunito", R.font.nunito)
    com.facebook.react.common.assets.ReactFontManager.getInstance().addCustomFont(this, "Nordwand Mono", R.font.nordwand_mono)
    CrashDiagnostics.install(this)
    BobFullscreen.install(this)
    // Pairing, authenticated fetch and SSE must never forward credentials through a redirect or replay a mutation.
    OkHttpClientProvider.setOkHttpClientFactory {
      OkHttpClientProvider.createClientBuilder().followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        // Evict idle sockets before Node's 5s default keepAliveTimeout so retryOnConnectionFailure(false) never hits a half-closed socket.
        .connectionPool(okhttp3.ConnectionPool(5, 4, java.util.concurrent.TimeUnit.SECONDS))
        .eventListener(object : okhttp3.EventListener() {
          override fun callFailed(call: okhttp3.Call, ioe: java.io.IOException) {
            if (BuildConfig.DEBUG) android.util.Log.w("BobNetwork", "${ioe.javaClass.simpleName}: ${ioe.message?.take(200)}")
          }
        }).build()
    }
    loadReactNative(this)
  }
}
