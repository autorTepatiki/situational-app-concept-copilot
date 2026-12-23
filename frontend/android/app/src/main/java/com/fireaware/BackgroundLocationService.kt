package com.fireaware

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import kotlin.math.atan2
import kotlin.math.cos
import kotlin.math.sin
import kotlin.math.sqrt

class BackgroundLocationService : Service(), LocationListener {
  private lateinit var locationManager: LocationManager
  private var centerLatitude = 0.0
  private var centerLongitude = 0.0
  private var radiusKm = 50.0
  private var warnedOutside = false

  override fun onCreate() {
    super.onCreate()
    locationManager = getSystemService(Context.LOCATION_SERVICE) as LocationManager
    createNotificationChannel()
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopSelf()
      return START_NOT_STICKY
    }
    centerLatitude = intent?.getDoubleExtra(EXTRA_LATITUDE, centerLatitude) ?: centerLatitude
    centerLongitude = intent?.getDoubleExtra(EXTRA_LONGITUDE, centerLongitude) ?: centerLongitude
    radiusKm = intent?.getDoubleExtra(EXTRA_RADIUS_KM, radiusKm) ?: radiusKm
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, buildNotification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    } else {
      startForeground(NOTIFICATION_ID, buildNotification())
    }
    try {
      var requested = false
      if (locationManager.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        locationManager.requestLocationUpdates(LocationManager.GPS_PROVIDER, 30_000L, 0f, this)
        requested = true
      }
      if (locationManager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) {
        locationManager.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 30_000L, 0f, this)
        requested = true
      }
      if (!requested) {
        showLocationFailure()
        stopSelf()
      }
    } catch (error: SecurityException) {
      showLocationFailure()
      stopSelf()
    } catch (error: IllegalArgumentException) {
      showLocationFailure()
      stopSelf()
    }
    return START_NOT_STICKY
  }

  override fun onLocationChanged(location: Location) {
    val distance = haversineKm(location.latitude, location.longitude, centerLatitude, centerLongitude)
    if (distance > radiusKm + 5.0 && !warnedOutside) {
      warnedOutside = true
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.notify(NOTIFICATION_ID + 1, NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
        .setSmallIcon(android.R.drawable.ic_dialog_map)
        .setContentTitle("Fuera de la región de incidente")
        .setContentText("Tu ubicación está fuera del radio de 50 km.")
        .setPriority(NotificationCompat.PRIORITY_HIGH)
        .setAutoCancel(true)
        .build())
    } else if (distance <= radiusKm + 5.0) {
      warnedOutside = false
    }
  }

  @Deprecated("Deprecated in Android")
  override fun onStatusChanged(provider: String?, status: Int, extras: android.os.Bundle?) = Unit
  override fun onProviderEnabled(provider: String) = Unit
  override fun onProviderDisabled(provider: String) = Unit

  override fun onDestroy() {
    if (::locationManager.isInitialized) locationManager.removeUpdates(this)
    super.onDestroy()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL_ID, "Ubicación en segundo plano", NotificationManager.IMPORTANCE_LOW),
      )
      manager.createNotificationChannel(
        NotificationChannel(ALERT_CHANNEL_ID, "Alertas de FireAware", NotificationManager.IMPORTANCE_HIGH),
      )
    }
  }

  private fun buildNotification(): Notification =
    NotificationCompat.Builder(this, CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setContentTitle("FireAware · seguimiento activo")
      .setContentText("La ubicación se usa solo para avisar si sales de tu región.")
      .setOngoing(true)
      .setPriority(NotificationCompat.PRIORITY_LOW)
      .build()

  private fun showLocationFailure() {
    val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    manager.notify(NOTIFICATION_ID + 1, NotificationCompat.Builder(this, ALERT_CHANNEL_ID)
      .setSmallIcon(android.R.drawable.ic_dialog_alert)
      .setContentTitle("Seguimiento de FireAware detenido")
      .setContentText("Verifica el permiso de ubicación y vuelve a activar el seguimiento en Ajustes.")
      .setPriority(NotificationCompat.PRIORITY_HIGH)
      .setAutoCancel(true)
      .build())
  }

  private fun haversineKm(lat1: Double, lon1: Double, lat2: Double, lon2: Double): Double {
    val latDelta = Math.toRadians(lat2 - lat1)
    val lonDelta = Math.toRadians(lon2 - lon1)
    val a = sin(latDelta / 2) * sin(latDelta / 2) +
      cos(Math.toRadians(lat1)) * cos(Math.toRadians(lat2)) *
      sin(lonDelta / 2) * sin(lonDelta / 2)
    return 6371.0088 * 2 * atan2(sqrt(a), sqrt(1 - a))
  }

  companion object {
    const val ACTION_START = "com.fireaware.location.START"
    const val ACTION_STOP = "com.fireaware.location.STOP"
    const val EXTRA_LATITUDE = "latitude"
    const val EXTRA_LONGITUDE = "longitude"
    const val EXTRA_RADIUS_KM = "radiusKm"
    private const val CHANNEL_ID = "fireaware-location"
    private const val ALERT_CHANNEL_ID = "fireaware-alerts"
    private const val NOTIFICATION_ID = 8401
  }
}
