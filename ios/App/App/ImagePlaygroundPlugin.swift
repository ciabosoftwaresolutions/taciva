import Capacitor
import ImagePlayground
import UIKit

/// Registers app-local plugins with the Capacitor bridge. Main.storyboard
/// uses this class instead of the stock CAPBridgeViewController.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ImagePlaygroundPlugin())
        bridge?.registerPluginInstance(BackgroundTaskPlugin())
        bridge?.registerPluginInstance(AppEnvPlugin())
        CAPLog.print("[Taciva] registered ImagePlayground plugin")
        hideKeyboardBarsOnMac()
    }

    /// On a Mac there's no on-screen keyboard, but focusing a text box
    /// still makes UIKit put up the keyboard's host with its frosted
    /// backdrop (`UIKBInputBackdropView`) — an empty bar along the bottom of
    /// the window, over the message box. Hide it whenever the "keyboard"
    /// shows. (The ‹ › Done accessory bar is hidden from JS via the Keyboard
    /// plugin.)
    private func hideKeyboardBarsOnMac() {
        let info = ProcessInfo.processInfo
        guard info.isiOSAppOnMac || info.isMacCatalystApp else { return }
        for name in [UIResponder.keyboardWillShowNotification,
                     UIResponder.keyboardDidShowNotification,
                     UIResponder.keyboardWillChangeFrameNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
                self?.hideKeyboardBackdrop()
                DispatchQueue.main.async { self?.hideKeyboardBackdrop() }
            }
        }
    }

    private func hideKeyboardBackdrop() {
        let windows = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap(\.windows)
            .filter { String(describing: type(of: $0)).contains("TextEffectsWindow") }
        func walk(_ v: UIView) {
            if String(describing: type(of: v)).hasPrefix("UIKB") && String(describing: type(of: v)).hasSuffix("BackdropView") {
                v.isHidden = true
                return
            }
            v.subviews.forEach(walk)
        }
        windows.forEach(walk)
    }
}

/// Presents Apple's Image Playground sheet and returns the image the user
/// creates as base64 PNG.
///
/// This replaces `ImageCreator` (used by @capacitor/local-llm's
/// generateImage), which Apple disabled in iOS 27: programmatic generation now
/// always throws `notSupported`, and the system sheet is the supported path.
/// Everything still runs on-device.
@objc(ImagePlaygroundPlugin)
public class ImagePlaygroundPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ImagePlaygroundPlugin"
    public let jsName = "ImagePlayground"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "create", returnType: CAPPluginReturnPromise),
    ]

    private var pendingCall: CAPPluginCall?

    @objc func isAvailable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if #available(iOS 18.1, *) {
                call.resolve(["available": ImagePlaygroundViewController.isAvailable])
            } else {
                call.resolve(["available": false])
            }
        }
    }

    /// Opens the sheet, pre-filled with `prompt` when given. Resolves with
    /// `{ base64 }` once the user taps Done, or `{ cancelled: true }`.
    @objc func create(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard #available(iOS 18.1, *), ImagePlaygroundViewController.isAvailable else {
                call.reject("Image Playground is not available on this device.", "UNAVAILABLE")
                return
            }
            guard self.pendingCall == nil else {
                call.reject("Image Playground is already open.", "BUSY")
                return
            }
            let sheet = ImagePlaygroundViewController()
            sheet.delegate = self
            if let prompt = call.getString("prompt")?.trimmingCharacters(in: .whitespacesAndNewlines), !prompt.isEmpty {
                sheet.concepts = [.text(prompt)]
            }
            self.pendingCall = call
            self.bridge?.viewController?.present(sheet, animated: true)
        }
    }
}

@available(iOS 18.1, *)
extension ImagePlaygroundPlugin: ImagePlaygroundViewController.Delegate {
    public func imagePlaygroundViewController(_ controller: ImagePlaygroundViewController, didCreateImageAt imageURL: URL) {
        controller.dismiss(animated: true)
        guard let call = pendingCall else { return }
        pendingCall = nil
        // The sheet hands back a temporary file (often HEIC) — normalise to PNG.
        guard let image = UIImage(contentsOfFile: imageURL.path), let png = image.pngData() else {
            call.reject("Couldn't read the created image.", "READ_FAILED")
            return
        }
        call.resolve(["base64": png.base64EncodedString()])
    }

    public func imagePlaygroundViewControllerDidCancel(_ controller: ImagePlaygroundViewController) {
        controller.dismiss(animated: true)
        pendingCall?.resolve(["cancelled": true])
        pendingCall = nil
    }
}

/// Keeps Taciva running for the short grace period iOS allows (~30 s) after
/// the user leaves mid-reply, so the on-device model can finish and the app
/// can post a local "reply ready" notification. Purely local — no network.
@objc(BackgroundTaskPlugin)
public class BackgroundTaskPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "BackgroundTaskPlugin"
    public let jsName = "BackgroundTask"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "begin", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "end", returnType: CAPPluginReturnPromise),
    ]

    private var taskId: UIBackgroundTaskIdentifier = .invalid

    /// Starts (or keeps) a background task. Resolves with the seconds iOS
    /// currently grants, so JS can time its "open the app" fallback.
    @objc func begin(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.taskId == .invalid {
                self.taskId = UIApplication.shared.beginBackgroundTask(withName: "TacivaReply") { [weak self] in
                    // Time's up: tell JS (if it's still running) and release the task.
                    self?.notifyListeners("expired", data: [:])
                    self?.endTask()
                }
            }
            let remaining = UIApplication.shared.backgroundTimeRemaining
            call.resolve(["remaining": remaining.isFinite ? remaining : 30])
        }
    }

    @objc func end(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.endTask()
            call.resolve()
        }
    }

    private func endTask() {
        guard taskId != .invalid else { return }
        UIApplication.shared.endBackgroundTask(taskId)
        taskId = .invalid
    }
}

/// Tells the web layer where it's running — the same iPhone/iPad binary also
/// runs on Apple Silicon Macs, where the app uses a desktop layout.
@objc(AppEnvPlugin)
public class AppEnvPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "AppEnvPlugin"
    public let jsName = "AppEnv"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "get", returnType: CAPPluginReturnPromise),
    ]

    @objc func get(_ call: CAPPluginCall) {
        let info = ProcessInfo.processInfo
        call.resolve(["mac": info.isiOSAppOnMac || info.isMacCatalystApp])
    }
}

