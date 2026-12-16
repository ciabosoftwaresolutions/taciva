import AlarmKit
import Capacitor
import Contacts
import ContactsUI
import EventKit
import EventKitUI
import ImagePlayground
import MessageUI
import SwiftUI
import UIKit

/// Registers app-local plugins with the Capacitor bridge. Main.storyboard
/// uses this class instead of the stock CAPBridgeViewController.
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ImagePlaygroundPlugin())
        bridge?.registerPluginInstance(BackgroundTaskPlugin())
        bridge?.registerPluginInstance(AppEnvPlugin())
        bridge?.registerPluginInstance(PhoneActionsPlugin())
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


/// Phone tasks Taciva does for the user, all on the phone.
///
/// - Timers and alarms go through AlarmKit (iOS 26), so they ring like the
///   Clock app's, even in Silent mode or Focus. A timer is an alarm at
///   "now + duration".
/// - Events open the system's New Event sheet, pre-filled. It runs outside
///   the app, so Taciva needs no calendar access and never reads the
///   calendar: the user checks the event and taps Add.
/// - Reminders are saved to the Reminders app (needs Reminders access; asked
///   the first time). Taciva only writes the one it was asked for.
/// - Texts and calls: the system contact picker (runs outside the app, no
///   Contacts access) returns only the number the user taps; the Messages
///   sheet is pre-filled and the user taps Send. Calls open the Phone app.
/// - Directions open Apple Maps.
@objc(PhoneActionsPlugin)
public class PhoneActionsPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "PhoneActionsPlugin"
    public let jsName = "PhoneActions"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "schedule", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addEvent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "addReminder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "removeReminder", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickPhone", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "composeMessage", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openURL", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listAlarms", returnType: CAPPluginReturnPromise),
    ]

    private let eventStore = EKEventStore()
    private var pendingEventCall: CAPPluginCall?
    private var pendingPickCall: CAPPluginCall?
    private var pendingMessageCall: CAPPluginCall?

    /// `{ title, due?: ms }` → `{ id }`. Rejects with DENIED without access.
    @objc func addReminder(_ call: CAPPluginCall) {
        let title = call.getString("title") ?? ""
        let due = call.getDouble("due")
        Task {
            do {
                let granted = try await eventStore.requestFullAccessToReminders()
                guard granted else {
                    call.reject("Reminders aren't allowed for Taciva.", "DENIED")
                    return
                }
                let reminder = EKReminder(eventStore: eventStore)
                reminder.title = title
                reminder.calendar = eventStore.defaultCalendarForNewReminders()
                if let due {
                    let date = Date(timeIntervalSince1970: due / 1000)
                    reminder.dueDateComponents = Calendar.current.dateComponents([.year, .month, .day, .hour, .minute], from: date)
                    reminder.addAlarm(EKAlarm(absoluteDate: date))
                }
                try eventStore.save(reminder, commit: true)
                call.resolve(["id": reminder.calendarItemIdentifier])
            } catch {
                call.reject(error.localizedDescription, "FAILED")
            }
        }
    }

    @objc func removeReminder(_ call: CAPPluginCall) {
        guard let id = call.getString("id") else {
            call.reject("Missing id.", "BAD_REQUEST")
            return
        }
        if let reminder = eventStore.calendarItem(withIdentifier: id) as? EKReminder {
            try? eventStore.remove(reminder, commit: true)
        }
        call.resolve()
    }

    /// Shows the system contact picker, phone numbers only. Resolves
    /// `{ phone, name }`, or `{ cancelled: true }`.
    @objc func pickPhone(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingPickCall == nil else {
                call.reject("The contact picker is already open.", "BUSY")
                return
            }
            let picker = CNContactPickerViewController()
            picker.delegate = self
            picker.displayedPropertyKeys = [CNContactPhoneNumbersKey]
            picker.predicateForEnablingContact = NSPredicate(format: "phoneNumbers.@count > 0")
            // One number: pick the contact straight away; several: the user taps one.
            picker.predicateForSelectionOfContact = NSPredicate(format: "phoneNumbers.@count == 1")
            self.pendingPickCall = call
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    /// `{ recipients, body }` → `{ result: sent | cancelled | failed }`.
    @objc func composeMessage(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard MFMessageComposeViewController.canSendText() else {
                call.reject("This device can't send messages.", "UNAVAILABLE")
                return
            }
            guard self.pendingMessageCall == nil else {
                call.reject("A message is already open.", "BUSY")
                return
            }
            let sheet = MFMessageComposeViewController()
            sheet.messageComposeDelegate = self
            sheet.recipients = call.getArray("recipients", String.self) ?? []
            sheet.body = call.getString("body") ?? ""
            self.pendingMessageCall = call
            self.presentWhenFree(sheet)
        }
    }

    /// The Messages sheet loses its recipients and text if it's presented
    /// while the contact picker is still animating away (both are system
    /// views hosted outside the app), so wait until nothing is on screen.
    private func presentWhenFree(_ controller: UIViewController, attempts: Int = 30) {
        guard let host = bridge?.viewController else { return }
        if host.presentedViewController != nil && attempts > 0 {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { self.presentWhenFree(controller, attempts: attempts - 1) }
            return
        }
        // A short beat after the picker is gone, so its remote view has torn down.
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { host.present(controller, animated: true) }
    }

    /// The timers and alarms Taciva has scheduled that haven't rung yet:
    /// `{ alarms: [{ id, at (ms) }] }`, soonest first. They don't appear in
    /// the Clock app, so this is how the user can see them.
    @objc func listAlarms(_ call: CAPPluginCall) {
        do {
            let list: [[String: Any]] = try AlarmManager.shared.alarms.compactMap { alarm in
                guard case .fixed(let date)? = alarm.schedule, date > Date() else { return nil }
                return ["id": alarm.id.uuidString, "at": date.timeIntervalSince1970 * 1000]
            }
            .sorted { ($0["at"] as? Double ?? 0) < ($1["at"] as? Double ?? 0) }
            call.resolve(["alarms": list])
        } catch {
            call.reject(error.localizedDescription, "FAILED")
        }
    }

    /// Opens `tel:` and `maps:` links (and `sms:` as a fallback), plus the
    /// app's GitHub page from Settings.
    @objc func openURL(_ call: CAPPluginCall) {
        guard let raw = call.getString("url"), let url = URL(string: raw),
              let scheme = url.scheme?.lowercased(),
              ["tel", "maps", "sms"].contains(scheme) || (scheme == "https" && url.host == "github.com") else {
            call.reject("Unsupported link.", "BAD_REQUEST")
            return
        }
        DispatchQueue.main.async {
            UIApplication.shared.open(url) { opened in call.resolve(["opened": opened]) }
        }
    }

    /// `{ at: ms since 1970, title }` → `{ id }`. Rejects with DENIED when
    /// the user said no to alarms.
    @objc func schedule(_ call: CAPPluginCall) {
        guard let at = call.getDouble("at") else {
            call.reject("Missing time.", "BAD_REQUEST")
            return
        }
        let title = call.getString("title") ?? "Taciva"
        let stopLabel = call.getString("stopLabel") ?? "Stop"
        Task {
            do {
                let manager = AlarmManager.shared
                var state = manager.authorizationState
                if state == .notDetermined { state = try await manager.requestAuthorization() }
                guard state == .authorized else {
                    call.reject("Alarms aren't allowed for Taciva.", "DENIED")
                    return
                }
                let alert = AlarmPresentation.Alert(
                    title: LocalizedStringResource(stringLiteral: title),
                    stopButton: AlarmButton(text: LocalizedStringResource(stringLiteral: stopLabel), textColor: .white, systemImageName: "stop.circle")
                )
                let attributes = AlarmAttributes<TacivaAlarmMetadata>(
                    presentation: AlarmPresentation(alert: alert),
                    tintColor: Color(red: 0.49, green: 0.42, blue: 0.95)
                )
                let id = UUID()
                let date = Date(timeIntervalSince1970: at / 1000)
                let config = AlarmManager.AlarmConfiguration<TacivaAlarmMetadata>(
                    schedule: .fixed(date),
                    attributes: attributes
                )
                _ = try await manager.schedule(id: id, configuration: config)
                call.resolve(["id": id.uuidString])
            } catch {
                call.reject(error.localizedDescription, "FAILED")
            }
        }
    }

    @objc func cancel(_ call: CAPPluginCall) {
        guard let raw = call.getString("id"), let id = UUID(uuidString: raw) else {
            call.reject("Missing id.", "BAD_REQUEST")
            return
        }
        let manager = AlarmManager.shared
        var lastError: Error?
        do { try manager.cancel(id: id) } catch { lastError = error }
        // Only report success once the alarm is really gone (or already rang):
        // the chat then shows "Cancelled", so it has to be true.
        if Self.isScheduled(id) {
            do { try manager.stop(id: id) } catch { lastError = error }
            if Self.isScheduled(id) { do { try manager.cancel(id: id) } catch { lastError = error } }
        }
        if Self.isScheduled(id) {
            call.reject(lastError?.localizedDescription ?? "The alarm is still set.", "FAILED")
        } else {
            call.resolve()
        }
    }

    /// True while the alarm is still waiting to ring.
    private static func isScheduled(_ id: UUID) -> Bool {
        guard let alarm = (try? AlarmManager.shared.alarms)?.first(where: { $0.id == id }) else { return false }
        if case .fixed(let date)? = alarm.schedule { return date > Date() }
        return true
    }

    /// `{ title, start, end (ms), allDay }` → `{ saved }`, once the user taps
    /// Add or Cancel in the system sheet.
    @objc func addEvent(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.pendingEventCall == nil else {
                call.reject("The event sheet is already open.", "BUSY")
                return
            }
            let event = EKEvent(eventStore: self.eventStore)
            event.title = call.getString("title") ?? ""
            if let start = call.getDouble("start") { event.startDate = Date(timeIntervalSince1970: start / 1000) }
            if let end = call.getDouble("end") { event.endDate = Date(timeIntervalSince1970: end / 1000) }
            event.isAllDay = call.getBool("allDay") ?? false
            let sheet = EKEventEditViewController()
            sheet.eventStore = self.eventStore
            sheet.event = event
            sheet.editViewDelegate = self
            self.pendingEventCall = call
            self.bridge?.viewController?.present(sheet, animated: true)
        }
    }
}

extension PhoneActionsPlugin: EKEventEditViewDelegate {
    public func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        controller.dismiss(animated: true)
        pendingEventCall?.resolve(["saved": action == .saved])
        pendingEventCall = nil
    }
}

extension PhoneActionsPlugin: CNContactPickerDelegate {
    public func contactPicker(_ picker: CNContactPickerViewController, didSelect contact: CNContact) {
        resolvePick(contact: contact, number: contact.phoneNumbers.first?.value)
    }

    public func contactPicker(_ picker: CNContactPickerViewController, didSelect contactProperty: CNContactProperty) {
        resolvePick(contact: contactProperty.contact, number: contactProperty.value as? CNPhoneNumber)
    }

    public func contactPickerDidCancel(_ picker: CNContactPickerViewController) {
        pendingPickCall?.resolve(["cancelled": true])
        pendingPickCall = nil
    }

    private func resolvePick(contact: CNContact, number: CNPhoneNumber?) {
        guard let call = pendingPickCall else { return }
        pendingPickCall = nil
        guard let number else {
            call.resolve(["cancelled": true])
            return
        }
        let name = CNContactFormatter.string(from: contact, style: .fullName) ?? ""
        call.resolve(["phone": number.stringValue, "name": name])
    }
}

extension PhoneActionsPlugin: MFMessageComposeViewControllerDelegate {
    public func messageComposeViewController(_ controller: MFMessageComposeViewController, didFinishWith result: MessageComposeResult) {
        controller.dismiss(animated: true)
        let value: String
        switch result {
        case .sent: value = "sent"
        case .cancelled: value = "cancelled"
        default: value = "failed"
        }
        pendingMessageCall?.resolve(["result": value])
        pendingMessageCall = nil
    }
}

/// AlarmKit wants a metadata type; Taciva has nothing extra to attach.
struct TacivaAlarmMetadata: AlarmMetadata {}
