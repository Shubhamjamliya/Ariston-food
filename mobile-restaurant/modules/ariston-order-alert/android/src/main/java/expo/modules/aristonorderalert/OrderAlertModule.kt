package expo.modules.aristonorderalert

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.PowerManager
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** What the app's JavaScript can ask of the order overlay. */
class OrderAlertModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("The app is not ready")

  private fun open(intent: Intent) {
    context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
  }

  override fun definition() = ModuleDefinition {
    Name("AristonOrderAlert")

    Function("canDrawOverlays") { Settings.canDrawOverlays(context) }

    Function("openOverlaySettings") {
      open(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:${context.packageName}")))
    }

    Function("isBatteryOptimized") {
      val power = context.getSystemService(Context.POWER_SERVICE) as PowerManager
      power.isIgnoringBatteryOptimizations(context.packageName).not()
    }

    Function("openBatterySettings") {
      open(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
    }

    // The overlay's Accept / Reject call the server themselves, so they need the current login and server address.
    Function("setSession") { token: String?, apiBase: String? -> AlertStore.save(context, token, apiBase) }

    Function("dismissAll") { OrderAlertController.dismissAll(context) }

    Function("showTest") { role: String -> OrderAlertController.showTest(context, role) }
  }
}
