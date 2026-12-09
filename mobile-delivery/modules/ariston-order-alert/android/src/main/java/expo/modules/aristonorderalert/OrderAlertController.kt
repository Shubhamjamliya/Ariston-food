package expo.modules.aristonorderalert

import android.app.ActivityManager
import android.app.KeyguardManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.util.Log
import android.widget.Toast
import androidx.core.app.NotificationCompat
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.util.concurrent.TimeUnit

/**
 * Decides what a new order looks like while the app is not on screen:
 *  - phone unlocked and "display over other apps" allowed -> the card on top of the current app, with sound
 *  - phone locked (or no permission)                      -> a notification that keeps ringing, nothing else
 * While the app itself is open the in-app popup does the job, so nothing happens here.
 */
object OrderAlertController {
  const val TAG = "AristonOrderAlert"
  private const val NOTIFICATION_TAG = "ariston-order"
  private const val DEFAULT_PREP_MINUTES = 11

  private val main = Handler(Looper.getMainLooper())
  private val http by lazy {
    OkHttpClient.Builder().connectTimeout(10, TimeUnit.SECONDS).readTimeout(15, TimeUnit.SECONDS).build()
  }
  private var card: OverlayCard? = null
  private var ringer: Ringer? = null

  /** True when the push was a new order that this class took over (the caller must not pass it on to Expo). */
  fun handle(context: Context, data: Map<String, String>): Boolean {
    if (data["type"] != "new_order" || data["alertRole"].isNullOrEmpty()) return false
    if (isAppOnScreen(context)) return false
    val alert = Alert.from(data) ?: return false
    if (alert.endsAt <= System.currentTimeMillis()) return true // too late to act on it
    present(context.applicationContext, alert)
    return true
  }

  fun showTest(context: Context, role: String) {
    val delivery = role == "delivery"
    present(
      context.applicationContext,
      Alert(
        role = role, orderId = "TEST", mongoId = "000000000000000000000000",
        title = if (delivery) "NEW FOOD DELIVERY" else "NEW FOOD ORDER",
        amount = if (delivery) "₹12" else "₹138", amountLabel = if (delivery) "Your earning" else "",
        distance = if (delivery) "0.5 km drop" else "", badge = if (delivery) "Collect cash" else "",
        pickupName = "Test restaurant", pickupAddress = "Corporate house, Indore", dropAddress = "City Centre, Indore",
        subtitle = if (delivery) "" else "#TEST  ·  1 item  ·  Customer", items = if (delivery) "" else "1 x Pasta",
        timeoutSeconds = 60, endsAt = System.currentTimeMillis() + 60_000,
      ),
    )
  }

  private fun present(app: Context, alert: Alert) {
    main.post {
      try {
        if (!isLockedOrScreenOff(app) && Settings.canDrawOverlays(app)) showOverlay(app, alert) else postRingingNotification(app, alert)
      } catch (error: Throwable) {
        Log.e(TAG, "Overlay failed, using a notification", error)
        try {
          postRingingNotification(app, alert)
        } catch (second: Throwable) {
          Log.e(TAG, "Notification failed too", second)
        }
      }
    }
  }

  fun dismissAll(context: Context) {
    main.post {
      closeOverlay()
      (context.applicationContext.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).let { nm ->
        nm.activeNotifications.filter { it.tag == NOTIFICATION_TAG }.forEach { nm.cancel(it.tag, it.id) }
      }
    }
  }

  // ---------------------------------------------------------------- state checks

  private fun isAppOnScreen(context: Context): Boolean {
    val am = context.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
    val mine = am.runningAppProcesses?.firstOrNull { it.pid == android.os.Process.myPid() } ?: return false
    return mine.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }

  private fun isLockedOrScreenOff(context: Context): Boolean {
    val keyguard = context.getSystemService(Context.KEYGUARD_SERVICE) as KeyguardManager
    val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return keyguard.isKeyguardLocked || !power.isInteractive
  }

  // ---------------------------------------------------------------- overlay

  private fun showOverlay(app: Context, alert: Alert) {
    closeOverlay()
    ringer = Ringer(app).also { it.start() }
    card = OverlayCard(app, alert, object : OverlayCard.Actions {
      override fun accept() = respond(app, alert, accept = true)
      override fun reject() = respond(app, alert, accept = false)
      override fun mute() { ringer?.stop() }
      override fun view() {
        closeOverlay()
        openApp(app, alert, if (alert.isDelivery) "food/delivery/feed" else "food/restaurant/orders/${alert.mongoId}")
      }
      override fun expired() = closeOverlay()
    }).also { it.show() }
  }

  private fun closeOverlay() {
    card?.dismiss()
    card = null
    ringer?.stop()
    ringer = null
  }

  /** Accept / Reject straight from the card: the server is called here, so the app does not have to open first. */
  private fun respond(app: Context, alert: Alert, accept: Boolean) {
    card?.setBusy(true)
    Thread {
      val ok = try {
        callServer(app, alert, accept)
      } catch (error: Throwable) {
        Log.e(TAG, "Server call failed", error)
        false
      }
      main.post {
        closeOverlay()
        when {
          ok && accept && alert.isDelivery -> openApp(app, alert, "food/delivery/orders")
          ok && accept -> toast(app, "Order accepted")
          ok -> toast(app, "Order rejected")
          // not logged in here, token expired, or no network: the app has the full flow, so hand over to it
          else -> {
            toast(app, if (accept) "Open the app to accept this order" else "Open the app to reject this order")
            openApp(app, alert, if (alert.isDelivery) "food/delivery/feed" else "food/restaurant/orders/${alert.mongoId}")
          }
        }
      }
    }.start()
  }

  private fun callServer(app: Context, alert: Alert, accept: Boolean): Boolean {
    val token = AlertStore.token(app) ?: return false
    val base = AlertStore.apiBase(app) ?: return false
    if (alert.orderId == "TEST") return true
    if (alert.isDelivery) {
      return patch(base, "/food/delivery/orders/${alert.mongoId}/${if (accept) "accept" else "reject"}", token, "{}")
    }
    val path = "/food/restaurant/orders/${alert.mongoId}/status"
    if (!accept) {
      return patch(base, path, token, """{"orderStatus":"cancelled_by_restaurant","note":"Rejected by restaurant","onlyIfPending":true}""")
    }
    // same as the app: "preparing", and some servers only take "confirmed" as the accept action
    return patch(base, path, token, """{"orderStatus":"preparing","preparationTime":$DEFAULT_PREP_MINUTES}""") ||
      patch(base, path, token, """{"orderStatus":"confirmed","preparationTime":$DEFAULT_PREP_MINUTES}""")
  }

  private fun patch(base: String, path: String, token: String, json: String): Boolean {
    val request = Request.Builder()
      .url(base + path)
      .header("Authorization", "Bearer $token")
      .patch(json.toRequestBody("application/json".toMediaType()))
      .build()
    http.newCall(request).execute().use { return it.isSuccessful }
  }

  // ---------------------------------------------------------------- ringing notification (phone locked)

  private fun postRingingNotification(app: Context, alert: Alert) {
    val nm = app.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
    val channelId = if (alert.isDelivery) "delivery_orders" else "restaurant_orders"
    ensureChannel(app, nm, channelId)

    val path = if (alert.isDelivery) "food/delivery/feed" else "food/restaurant/orders/${alert.mongoId}"
    val open = PendingIntent.getActivity(
      app, alert.mongoId.hashCode(), appIntent(app, alert, path), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val icon = app.resources.getIdentifier("notification_icon", "drawable", app.packageName).takeIf { it != 0 } ?: app.applicationInfo.icon
    val text = listOf(alert.amount, alert.pickupName.ifBlank { alert.subtitle }).filter { it.isNotBlank() }.joinToString("  ·  ")
    val builder = NotificationCompat.Builder(app, channelId)
      .setSmallIcon(icon)
      .setContentTitle(alert.title.lowercase().replaceFirstChar { it.uppercase() })
      .setContentText(text)
      .setCategory(NotificationCompat.CATEGORY_ALARM)
      .setPriority(NotificationCompat.PRIORITY_MAX)
      .setAutoCancel(true)
      .setContentIntent(open)
      .setTimeoutAfter((alert.endsAt - System.currentTimeMillis()).coerceAtLeast(1_000))
    soundUri(app)?.let { builder.setSound(it) }
    val notification = builder.build()
    // INSISTENT: the channel's sound repeats until the notification is opened, swiped away or times out
    notification.flags = notification.flags or Notification.FLAG_INSISTENT
    nm.notify(NOTIFICATION_TAG, alert.mongoId.hashCode(), notification)
  }

  private fun ensureChannel(app: Context, nm: NotificationManager, id: String) {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || nm.getNotificationChannel(id) != null) return
    val channel = NotificationChannel(id, if (id == "delivery_orders") "New delivery orders" else "New orders", NotificationManager.IMPORTANCE_HIGH)
    channel.enableVibration(true)
    channel.setSound(
      soundUri(app),
      AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build(),
    )
    nm.createNotificationChannel(channel)
  }

  private fun soundResource(app: Context): Int = app.resources.getIdentifier("restaurant_alert", "raw", app.packageName)

  private fun soundUri(app: Context): Uri? {
    val id = soundResource(app)
    return if (id != 0) Uri.parse("android.resource://${app.packageName}/$id") else RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
  }

  // ---------------------------------------------------------------- opening the app

  private fun scheme(alert: Alert) = if (alert.isDelivery) "ariston-delivery" else "ariston-cafe-restaurant"

  private fun appIntent(app: Context, alert: Alert, path: String): Intent =
    Intent(Intent.ACTION_VIEW, Uri.parse("${scheme(alert)}://$path"))
      .setPackage(app.packageName)
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)

  private fun openApp(app: Context, alert: Alert, path: String) {
    try {
      app.startActivity(appIntent(app, alert, path))
    } catch (error: Throwable) {
      Log.w(TAG, "Deep link failed, opening the app normally", error)
      app.packageManager.getLaunchIntentForPackage(app.packageName)?.let {
        app.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    }
  }

  private fun toast(app: Context, message: String) = Toast.makeText(app, message, Toast.LENGTH_LONG).show()

  // ---------------------------------------------------------------- sound and vibration while the card is up

  private class Ringer(private val app: Context) {
    private var player: MediaPlayer? = null
    private var vibrator: Vibrator? = null

    fun start() {
      try {
        val attributes = AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
        player = MediaPlayer().apply {
          setAudioAttributes(attributes)
          val id = app.resources.getIdentifier("restaurant_alert", "raw", app.packageName)
          if (id != 0) {
            app.resources.openRawResourceFd(id).use { setDataSource(it.fileDescriptor, it.startOffset, it.length) }
          } else {
            setDataSource(app, RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM))
          }
          isLooping = true
          prepare()
          start()
        }
      } catch (error: Throwable) {
        Log.w(TAG, "Could not play the order sound", error)
      }
      try {
        vibrator = app.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          vibrator?.vibrate(VibrationEffect.createWaveform(longArrayOf(0, 600, 400), 0))
        } else {
          @Suppress("DEPRECATION") vibrator?.vibrate(longArrayOf(0, 600, 400), 0)
        }
      } catch (error: Throwable) {
        Log.w(TAG, "Could not vibrate", error)
      }
    }

    fun stop() {
      try { player?.stop() } catch (_: Throwable) {}
      try { player?.release() } catch (_: Throwable) {}
      player = null
      try { vibrator?.cancel() } catch (_: Throwable) {}
      vibrator = null
    }
  }
}
