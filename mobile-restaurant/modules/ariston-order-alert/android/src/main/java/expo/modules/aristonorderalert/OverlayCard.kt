package expo.modules.aristonorderalert

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView

/**
 * The new-order card shown on top of other apps: a green header with the countdown, the order details and the buttons.
 * Delivery: Reject / Accept. Restaurant: Mute / View / Accept.
 */
class OverlayCard(
  private val app: Context,
  private val alert: Alert,
  private val actions: Actions,
) {
  interface Actions {
    fun accept()
    fun reject()
    fun mute()
    fun view()
    fun expired()
  }

  private val handler = Handler(Looper.getMainLooper())
  private val windowManager = app.getSystemService(Context.WINDOW_SERVICE) as WindowManager
  private var root: LinearLayout? = null
  private var countdown: TextView? = null
  private var acceptButton: TextView? = null
  private var busy = false

  private val tick = object : Runnable {
    override fun run() {
      val left = ((alert.endsAt - System.currentTimeMillis() + 999) / 1000).toInt()
      if (left <= 0) {
        actions.expired()
        return
      }
      countdown?.text = "${left}s"
      handler.postDelayed(this, 1000)
    }
  }

  @Suppress("DEPRECATION")
  fun show() {
    val view = build()
    root = view
    val metrics = app.resources.displayMetrics
    val statusBar = app.resources.getIdentifier("status_bar_height", "dimen", "android").let { if (it > 0) app.resources.getDimensionPixelSize(it) else dp(24) }
    val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE
    val params = WindowManager.LayoutParams(
      metrics.widthPixels - dp(24),
      WindowManager.LayoutParams.WRAP_CONTENT,
      type,
      // not focusable: the app underneath keeps its keyboard and focus; touches outside the card go straight to it
      WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL or WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
      android.graphics.PixelFormat.TRANSLUCENT,
    )
    params.gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
    params.y = statusBar + dp(6)
    windowManager.addView(view, params)

    view.translationY = -dp(160).toFloat()
    view.alpha = 0f
    view.animate().translationY(0f).alpha(1f).setDuration(220).start()
    if (alert.hasCountdown) tick.run() else handler.postDelayed({ actions.expired() }, (alert.endsAt - System.currentTimeMillis()).coerceAtLeast(1_000))
  }

  fun setBusy(value: Boolean) {
    busy = value
    acceptButton?.text = if (value) "…" else "Accept"
    root?.alpha = if (value) 0.8f else 1f
  }

  fun dismiss() {
    handler.removeCallbacksAndMessages(null)
    root?.let {
      try {
        windowManager.removeView(it)
      } catch (_: Throwable) {
        // already gone
      }
    }
    root = null
  }

  // ---------------------------------------------------------------- layout

  private fun build(): LinearLayout {
    val card = LinearLayout(app).apply {
      orientation = LinearLayout.VERTICAL
      background = rounded(Color.WHITE, 20)
      elevation = dp(12).toFloat()
      clipToOutline = true
      outlineProvider = ViewOutlineProvider.BACKGROUND
    }
    card.addView(header())

    val body = LinearLayout(app).apply {
      orientation = LinearLayout.VERTICAL
      setPadding(dp(16), dp(14), dp(16), dp(14))
    }
    if (alert.isDelivery) deliveryBody(body) else restaurantBody(body)
    body.addView(buttons(), params(top = 14, full = true))
    card.addView(body)
    return card
  }

  private fun header(): View {
    val bar = LinearLayout(app).apply {
      orientation = LinearLayout.HORIZONTAL
      gravity = Gravity.CENTER_VERTICAL
      setPadding(dp(16), dp(10), dp(12), dp(10))
      background = GradientDrawable(GradientDrawable.Orientation.LEFT_RIGHT, intArrayOf(Color.parseColor("#059669"), Color.parseColor("#10B981")))
    }
    bar.addView(text(alert.title, 13f, Color.WHITE, bold = true).apply { letterSpacing = 0.05f }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    if (alert.hasCountdown) {
      val pill = text("", 13f, Color.WHITE, bold = true).apply {
        background = rounded(Color.parseColor("#33FFFFFF"), 50)
        setPadding(dp(12), dp(4), dp(12), dp(4))
      }
      countdown = pill
      bar.addView(pill)
    }
    return bar
  }

  private fun deliveryBody(body: LinearLayout) {
    val top = LinearLayout(app).apply { orientation = LinearLayout.HORIZONTAL }
    val left = LinearLayout(app).apply { orientation = LinearLayout.VERTICAL }
    left.addView(text(alert.amount, 30f, Color.parseColor("#111827"), bold = true))
    if (alert.amountLabel.isNotBlank()) left.addView(text(alert.amountLabel, 13f, Color.parseColor("#6B7280"), bold = true))
    top.addView(left, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))

    val right = LinearLayout(app).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.END }
    if (alert.distance.isNotBlank()) right.addView(text(alert.distance, 13f, Color.parseColor("#6B7280"), bold = true))
    if (alert.badge.isNotBlank()) {
      right.addView(
        text(alert.badge, 12f, Color.parseColor("#92400E"), bold = true).apply {
          background = rounded(Color.parseColor("#FEF3C7"), 50)
          setPadding(dp(10), dp(3), dp(10), dp(3))
        },
        params(top = 4),
      )
    }
    top.addView(right)
    body.addView(top)

    // pickup -> drop, joined by a line between a green and a red dot
    val route = LinearLayout(app).apply { orientation = LinearLayout.HORIZONTAL }
    val rail = LinearLayout(app).apply { orientation = LinearLayout.VERTICAL; gravity = Gravity.CENTER_HORIZONTAL }
    rail.addView(dot("#059669"), LinearLayout.LayoutParams(dp(10), dp(10)).apply { topMargin = dp(4) })
    rail.addView(View(app).apply { setBackgroundColor(Color.parseColor("#D1D5DB")) }, LinearLayout.LayoutParams(dp(2), 0, 1f).apply { topMargin = dp(2); bottomMargin = dp(2) })
    rail.addView(dot("#EF4444"), LinearLayout.LayoutParams(dp(10), dp(10)).apply { bottomMargin = dp(26) })
    route.addView(rail, LinearLayout.LayoutParams(dp(14), ViewGroup.LayoutParams.MATCH_PARENT))

    val places = LinearLayout(app).apply { orientation = LinearLayout.VERTICAL; setPadding(dp(10), 0, 0, 0) }
    places.addView(text("PICKUP", 11f, Color.parseColor("#6B7280"), bold = false))
    places.addView(text(listOf(alert.pickupName, alert.pickupAddress).filter { it.isNotBlank() }.joinToString(", "), 16f, Color.parseColor("#111827"), bold = true))
    places.addView(text("DROP", 11f, Color.parseColor("#6B7280"), bold = false), params(top = 8))
    places.addView(text(alert.dropAddress.ifBlank { "Drop location in the app" }, 16f, Color.parseColor("#111827"), bold = true))
    route.addView(places, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
    body.addView(route, params(top = 14, full = true))
  }

  private fun restaurantBody(body: LinearLayout) {
    body.addView(text(alert.amount, 30f, Color.parseColor("#111827"), bold = true))
    if (alert.subtitle.isNotBlank()) body.addView(text(alert.subtitle, 13f, Color.parseColor("#6B7280"), bold = true), params(top = 2))
    if (alert.items.isNotBlank()) body.addView(text(alert.items, 15f, Color.parseColor("#111827"), bold = true), params(top = 8))
  }

  private fun buttons(): View {
    val row = LinearLayout(app).apply { orientation = LinearLayout.HORIZONTAL }
    fun add(button: TextView, weight: Float, first: Boolean = false) {
      row.addView(button, LinearLayout.LayoutParams(0, dp(46), weight).apply { if (!first) marginStart = dp(8) })
    }
    val accept = button("Accept", filled = true) { if (!busy) actions.accept() }
    acceptButton = accept
    if (alert.isDelivery) {
      add(button("Reject", filled = false) { if (!busy) actions.reject() }, 1f, first = true)
      add(accept, 1.4f)
    } else {
      add(button("Mute", filled = false) { actions.mute() }, 1f, first = true)
      add(button("View", filled = false) { if (!busy) actions.view() }, 1f)
      add(accept, 1.4f)
    }
    return row
  }

  // ---------------------------------------------------------------- small helpers

  private fun button(label: String, filled: Boolean, onClick: () -> Unit) = text(label, 15f, if (filled) Color.WHITE else Color.parseColor("#374151"), bold = true).apply {
    gravity = Gravity.CENTER
    background = GradientDrawable().apply {
      cornerRadius = dp(14).toFloat()
      if (filled) setColor(Color.parseColor("#059669")) else { setColor(Color.WHITE); setStroke(dp(1), Color.parseColor("#D1D5DB")) }
    }
    setOnClickListener { onClick() }
  }

  private fun text(value: String, sp: Float, color: Int, bold: Boolean) = TextView(app).apply {
    text = value
    setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    setTextColor(color)
    typeface = if (bold) Typeface.DEFAULT_BOLD else Typeface.DEFAULT
    includeFontPadding = false
  }

  private fun dot(color: String) = View(app).apply { background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(Color.parseColor(color)) } }

  private fun rounded(color: Int, radius: Int) = GradientDrawable().apply { setColor(color); cornerRadius = dp(radius).toFloat() }

  private fun params(top: Int, full: Boolean = false) =
    LinearLayout.LayoutParams(if (full) ViewGroup.LayoutParams.MATCH_PARENT else ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { topMargin = dp(top) }

  private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), app.resources.displayMetrics).toInt()
}
