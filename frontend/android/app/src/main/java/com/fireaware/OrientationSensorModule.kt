package com.fireaware

import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.hardware.GeomagneticField
import android.content.Context
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.modules.core.DeviceEventManagerModule
import kotlin.math.acos
import kotlin.math.sqrt

class OrientationSensorModule(
  private val context: ReactApplicationContext,
) : ReactContextBaseJavaModule(context), SensorEventListener {
  private val sensorManager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val accelerometer = sensorManager.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
  private val magnetometer = sensorManager.getDefaultSensor(Sensor.TYPE_MAGNETIC_FIELD)
  private val gravity = FloatArray(3)
  private val magnetic = FloatArray(3)
  private var hasGravity = false
  private var hasMagnetic = false
  private var listenerCount = 0
  private var latitude = 0.0
  private var longitude = 0.0
  private var altitude = 0.0
  private var sensorAccuracy = SensorManager.SENSOR_STATUS_UNRELIABLE

  override fun getName() = "OrientationSensor"

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount += 1
  }

  @ReactMethod
  fun removeListeners(count: Int) {
    listenerCount = (listenerCount - count).coerceAtLeast(0)
  }

  @ReactMethod
  fun hasRequiredSensors(promise: Promise) {
    promise.resolve(accelerometer != null && magnetometer != null)
  }

  @ReactMethod
  fun start(latitude: Double, longitude: Double, altitude: Double, promise: Promise) {
    if (accelerometer == null || magnetometer == null) {
      promise.reject("sensors_unavailable", "No se encontraron acelerómetro y magnetómetro.")
      return
    }
    this.latitude = latitude
    this.longitude = longitude
    this.altitude = altitude
    val accelRegistered = sensorManager.registerListener(this, accelerometer, SensorManager.SENSOR_DELAY_GAME)
    val magneticRegistered = sensorManager.registerListener(this, magnetometer, SensorManager.SENSOR_DELAY_GAME)
    if (!accelRegistered || !magneticRegistered) {
      sensorManager.unregisterListener(this)
      promise.reject("sensor_registration_failed", "No se pudieron iniciar los sensores de orientación.")
      return
    }
    promise.resolve(null)
  }

  @ReactMethod
  fun stop(promise: Promise) {
    sensorManager.unregisterListener(this)
    promise.resolve(null)
  }

  @ReactMethod
  fun current(latitude: Double, longitude: Double, altitude: Double, promise: Promise) {
    try {
      promise.resolve(reading(latitude, longitude, altitude))
    } catch (error: IllegalStateException) {
      promise.reject("orientation_not_ready", error.message, error)
    }
  }

  override fun onSensorChanged(event: SensorEvent) {
    when (event.sensor.type) {
      Sensor.TYPE_ACCELEROMETER -> {
        event.values.copyInto(gravity)
        hasGravity = true
      }
      Sensor.TYPE_MAGNETIC_FIELD -> {
        event.values.copyInto(magnetic)
        hasMagnetic = true
      }
    }
    if (!hasGravity || !hasMagnetic || listenerCount == 0) return
    try {
      val value = reading(latitude, longitude, altitude)
      context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit("FireAwareOrientation", value)
    } catch (_: IllegalStateException) {
      return
    }
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {
    if (sensor?.type == Sensor.TYPE_MAGNETIC_FIELD) sensorAccuracy = accuracy
  }

  private fun reading(latitude: Double, longitude: Double, altitude: Double): com.facebook.react.bridge.WritableMap {
    if (!hasGravity || !hasMagnetic) throw IllegalStateException("Mueve el teléfono en forma de ocho para calibrar la brújula.")
    val rotation = FloatArray(9)
    val inclination = FloatArray(9)
    if (!SensorManager.getRotationMatrix(rotation, inclination, gravity, magnetic)) {
      throw IllegalStateException("No se pudo calcular la orientación. Recalibra los sensores.")
    }
    val orientation = FloatArray(3)
    SensorManager.getOrientation(rotation, orientation)
    val magneticHeading = ((Math.toDegrees(orientation[0].toDouble()) + 360.0) % 360.0)
    val geomagneticField = GeomagneticField(
      latitude.toFloat(),
      longitude.toFloat(),
      altitude.toFloat(),
      System.currentTimeMillis(),
    )
    val declination = geomagneticField.declination.toDouble()
    val trueHeading = (magneticHeading + declination + 360.0) % 360.0
    val gravityMagnitude = sqrt(
      gravity[0] * gravity[0] + gravity[1] * gravity[1] + gravity[2] * gravity[2],
    )
    if (gravityMagnitude < 0.1f) throw IllegalStateException("El acelerómetro aún no produjo una lectura estable.")
    val verticalRatio = (kotlin.math.abs(gravity[2]) / gravityMagnitude).coerceIn(0f, 1f)
    val tilt = Math.toDegrees(acos(verticalRatio.toDouble()))
    val result = Arguments.createMap()
    result.putDouble("trueHeading", trueHeading)
    result.putDouble("magneticHeading", magneticHeading)
    result.putDouble("declination", declination)
    result.putDouble("tiltDegrees", tilt)
    result.putInt("accuracy", sensorAccuracy)
    return result
  }
}
