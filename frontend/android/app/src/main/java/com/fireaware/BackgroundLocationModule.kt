package com.fireaware

import android.content.Intent
import android.os.Build
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class BackgroundLocationModule(
  private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context) {
  override fun getName() = "BackgroundLocation"

  @ReactMethod
  fun start(latitude: Double, longitude: Double, radiusKm: Double, promise: Promise) {
    try {
      val intent = Intent(context, BackgroundLocationService::class.java).apply {
        action = BackgroundLocationService.ACTION_START
        putExtra(BackgroundLocationService.EXTRA_LATITUDE, latitude)
        putExtra(BackgroundLocationService.EXTRA_LONGITUDE, longitude)
        putExtra(BackgroundLocationService.EXTRA_RADIUS_KM, radiusKm)
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) context.startForegroundService(intent)
      else context.startService(intent)
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("background_location_start_failed", "No se pudo iniciar el seguimiento en segundo plano.", error)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      context.stopService(Intent(context, BackgroundLocationService::class.java))
      promise.resolve(null)
    } catch (error: Exception) {
      promise.reject("background_location_stop_failed", "No se pudo detener el seguimiento.", error)
    }
  }
}
