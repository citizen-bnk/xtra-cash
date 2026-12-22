import ExpoModulesCore
import UIKit

public final class XtraFoldModule: Module {
  private var timer: Timer?
  private var previous: CGRect?

  public func definition() -> ModuleDefinition {
    Name("XtraFold")
    Events("onFoldChange")

    OnStartObserving { [weak self] in
      DispatchQueue.main.async { self?.start() }
    }

    OnStopObserving { [weak self] in
      DispatchQueue.main.async { self?.stop() }
    }

    OnDestroy { [weak self] in
      DispatchQueue.main.async { self?.stop() }
    }
  }

  private func start() {
    #if XTRA_RESERVED_REGIONS
    if #available(iOS 27.1, *) {
      stop()
      let observation = Timer(timeInterval: 0.25, repeats: true) { [weak self] timer in
        guard let self else { timer.invalidate(); return }
        self.updateRegion()
      }
      timer = observation
      RunLoop.main.add(observation, forMode: .common)
      updateRegion()
    }
    #endif
  }

  private func stop() {
    timer?.invalidate()
    timer = nil
    previous = nil
  }

  #if XTRA_RESERVED_REGIONS
  @available(iOS 27.1, *)
  private func updateRegion() {
    guard UIApplication.shared.applicationState == .active else { return }
    let window = UIApplication.shared.connectedScenes
      .compactMap { $0 as? UIWindowScene }
      .filter { $0.activationState == .foregroundActive }
      .compactMap { $0.windows.first(where: \.isKeyWindow) }
      .first
    let frame = window?.reservedRegions(kind: .division).first?.frame
    guard frame != previous else { return }
    previous = frame
    var region: Any = NSNull()
    if let frame {
      let vertical = frame.height >= frame.width
      region = [
        "axis": vertical ? "vertical" : "horizontal",
        "start": vertical ? frame.minX : frame.minY,
        "size": vertical ? frame.width : frame.height
      ] as [String: Any]
    }
    sendEvent("onFoldChange", ["region": region])
  }
  #endif
}
