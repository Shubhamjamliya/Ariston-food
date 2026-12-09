package expo.modules.aristonorderalert

import android.content.Context

/** Login and server address saved for the overlay buttons (set by the app after every login / token refresh). */
object AlertStore {
  private const val FILE = "ariston_order_alert"

  fun save(context: Context, token: String?, apiBase: String?) {
    context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit()
      .putString("token", token?.takeIf { it.isNotBlank() })
      .putString("apiBase", apiBase?.trim()?.trimEnd('/')?.takeIf { it.isNotBlank() })
      .apply()
  }

  fun token(context: Context): String? = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("token", null)
  fun apiBase(context: Context): String? = context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString("apiBase", null)
}

/** One incoming order, read from the push data the server builds in Backend/src/core/notifications/orderAlertPayload.js. */
data class Alert(
  val role: String,
  val orderId: String,
  val mongoId: String,
  val title: String,
  val amount: String,
  val amountLabel: String,
  val distance: String,
  val badge: String,
  val pickupName: String,
  val pickupAddress: String,
  val dropAddress: String,
  val subtitle: String,
  val items: String,
  val timeoutSeconds: Int,
  /** When the countdown ends (epoch ms). An order with no time limit is hidden after [NO_LIMIT_MS]. */
  val endsAt: Long,
) {
  val isDelivery get() = role == "delivery"
  val hasCountdown get() = timeoutSeconds > 0

  companion object {
    private const val NO_LIMIT_MS = 3 * 60 * 1000L

    fun from(data: Map<String, String>): Alert? {
      val role = data["alertRole"] ?: return null
      val mongoId = data["orderMongoId"] ?: data["orderId"] ?: return null
      val timeout = data["alertTimeoutSeconds"]?.toIntOrNull() ?: 0
      val expires = data["alertExpiresAt"]?.toLongOrNull() ?: 0L
      return Alert(
        role = role,
        orderId = data["orderId"] ?: mongoId,
        mongoId = mongoId,
        title = data["alertTitle"] ?: "NEW ORDER",
        amount = data["alertAmount"] ?: "",
        amountLabel = data["alertAmountLabel"] ?: "",
        distance = data["alertDistance"] ?: "",
        badge = data["alertBadge"] ?: "",
        pickupName = data["alertPickupName"] ?: "",
        pickupAddress = data["alertPickupAddress"] ?: "",
        dropAddress = data["alertDropAddress"] ?: "",
        subtitle = data["alertSubtitle"] ?: "",
        items = data["alertItems"] ?: "",
        timeoutSeconds = timeout,
        endsAt = if (expires > 0) expires else System.currentTimeMillis() + NO_LIMIT_MS,
      )
    }
  }
}
