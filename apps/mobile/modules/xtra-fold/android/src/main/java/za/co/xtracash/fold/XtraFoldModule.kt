package za.co.xtracash.fold

import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

class XtraFoldModule : Module() {
  private var trackerJob: Job? = null
  private var observing = false

  override fun definition() = ModuleDefinition {
    Name("XtraFold")
    Events("onFoldChange")

    OnStartObserving {
      runOnMain {
        observing = true
        trackActivity()
      }
    }
    OnStopObserving {
      runOnMain {
        observing = false
        trackerJob?.cancel()
        trackerJob = null
      }
    }
    OnActivityEntersForeground {
      runOnMain { if (observing) trackActivity() }
    }
    OnActivityDestroys {
      runOnMain {
        trackerJob?.cancel()
        trackerJob = null
      }
    }
  }

  private fun runOnMain(action: () -> Unit) {
    CoroutineScope(Dispatchers.Main.immediate).launch { action() }
  }

  private fun trackActivity() {
    trackerJob?.cancel()
    val activity = appContext.currentActivity ?: return
    trackerJob = CoroutineScope(Dispatchers.Main.immediate).launch {
      WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { info ->
        val feature = info.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull { it.isSeparating }
        val region = feature?.let {
          val vertical = it.orientation == FoldingFeature.Orientation.VERTICAL
          val density = activity.resources.displayMetrics.density
          mapOf(
            "axis" to if (vertical) "vertical" else "horizontal",
            "start" to (if (vertical) it.bounds.left else it.bounds.top) / density,
            "size" to (if (vertical) it.bounds.width() else it.bounds.height()) / density
          )
        }
        sendEvent("onFoldChange", mapOf("region" to region))
      }
    }
  }
}
