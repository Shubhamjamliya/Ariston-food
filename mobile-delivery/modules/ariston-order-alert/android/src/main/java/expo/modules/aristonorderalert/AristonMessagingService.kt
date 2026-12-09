package expo.modules.aristonorderalert

import android.util.Log
import com.google.firebase.messaging.RemoteMessage
import expo.modules.notifications.service.ExpoFirebaseMessagingService

/**
 * Receives every push first. A "new order" push that arrives while the app is not on screen is turned into the overlay
 * (phone unlocked) or a ringing notification (phone locked) right here, even when the app was closed.
 * Everything else, and every push while the app is open, goes to Expo exactly as before.
 */
class AristonMessagingService : ExpoFirebaseMessagingService() {
  override fun onMessageReceived(remoteMessage: RemoteMessage) {
    val handled = try {
      OrderAlertController.handle(applicationContext, remoteMessage.data)
    } catch (error: Throwable) {
      Log.e(OrderAlertController.TAG, "Order alert failed, passing the push to Expo", error)
      false
    }
    // Handled here: Expo must not also show its own copy of the same order.
    if (!handled) super.onMessageReceived(remoteMessage)
  }
}
