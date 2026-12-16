# Taciva

A free, private AI chat that runs entirely on your iPhone. There is no account, no server and no
cloud model: every reply comes from Apple Intelligence on the device, and chats never leave it.

> **Source available for transparency and review only.** This code is published so anyone can check
> what the app does with their data. All rights reserved: it is not licensed for reuse, modification or
> redistribution.

## Checking the privacy claims

The app's whole promise is "nothing leaves your device". These are the files that back it up:

| Claim | Where to look |
|---|---|
| Replies come from the on-device model, never a cloud service | `src/app/services/llm.service.ts`: every reply goes through `@capacitor/local-llm` (Apple's Foundation Models framework) and there is no other path |
| The app makes no network requests | `src/`: there is no `fetch`, `HttpClient`, `XMLHttpRequest`, `WebSocket` or server URL anywhere in the app code |
| Chats are stored only on the device | `src/app/services/chat-store.service.ts`: one JSON file in the app's private data folder. Generated images are PNG files beside it (`image-store.service.ts`) |
| Dictation is transcribed on the device | `@ciabosoftwaresolutions/capacitor-on-device-dictation` sets `requiresOnDeviceRecognition = true`, so audio is never sent to Apple. The reasons iOS shows for microphone and speech access are in `ios/App/App/Info.plist` |
| No tracking or data collection | `ios/App/App/PrivacyInfo.xcprivacy`: `NSPrivacyTracking` is false and no tracking domains or collected data types are declared |
| Images come from Apple's Image Playground, not from Taciva | `ios/App/App/ImagePlaygroundPlugin.swift` only opens Apple's Image Playground sheet and receives the finished image. Image Playground needs an internet connection, which Apple makes itself; it's the one feature that doesn't work offline |
| Phone tasks stay on the phone and only do what you asked | `src/app/phone-actions.ts` (recognises the request) and `src/app/services/phone-actions.service.ts`, with the native side in `ios/App/App/ImagePlaygroundPlugin.swift` (`PhoneActionsPlugin`): timers and alarms through AlarmKit; calendar events through the system's New Event sheet, so the app has no calendar access; reminders are written to the Reminders app (it asks for access) and never read back; texts and calls use the system contact picker, so the app sees only the number you tap, and texts are sent by you in the Messages sheet; directions open Apple Maps |
| Notifications are local only | `src/app/services/background-reply.service.ts`: local notifications, with no push service |
| Exports and sharing only happen when you ask | `src/app/services/export.service.ts`, `src/app/message-export.ts`: files are written on the device and handed to the system share sheet |

The Privacy Policy and Terms shown inside the app are in `src/app/legal/legal-content.ts`.

## Platforms

Taciva is on **iPhone** for now (iOS 26+). It needs Apple Intelligence, so iPhone 15 Pro, iPhone 15 Pro Max
and every iPhone 16 or newer. The same build also runs on iPads and Apple Silicon Macs with Apple
Intelligence. On a device without it, the app explains why and you can still read and export saved chats.

The `android/` project is kept but switched off in the app (`platformSupported` in `llm.service.ts`):
Gemini Nano, the Android equivalent, is on too few phones so far. Its manifest already removes the
`INTERNET` permission (`android/app/src/main/AndroidManifest.xml`), so the Android app cannot reach the
network at all.

## Building

This repository **won't build as-is**. The UI components come from `@ciabosoftwaresolutions/ui-library`,
a private package that isn't published publicly. It's here to be read, not built. For reference, the stack
is Angular 20 + Capacitor 8:

```bash
npm install            # needs access to the private ui-library package
npm start              # web dev server on :4292; replies are mocked, since there's no model in a browser
npm run start:ios      # build, sync, open Xcode
```

## Layout (`src/app/`)

| File | Role |
|---|---|
| `app.component.*` | The single chat screen: message list, composer, history drawer, actions menu |
| `phone-actions.ts`, `services/phone-actions.service.ts` | Timers, alarms, reminders, calendar events, texts, calls and directions |
| `services/llm.service.ts` | Model availability, system instructions, response styles, history trimming, streaming replies |
| `services/chat-store.service.ts` | All chats in one JSON file on the device |
| `services/speech.service.ts` | Read replies aloud with on-device voices; dictation |
| `services/background-reply.service.ts` | Local "your reply is ready" notifications |
| `services/export.service.ts`, `message-export.ts` | Share as text, export .md / CSV / PDF on the device |
| `services/settings.service.ts`, `i18n.service.ts`, `theme.service.ts` | Assistant name, response style, English/Spanish, light/dark |
| `markdown.ts` | Small, safe Markdown → HTML renderer for replies |

## Support Taciva

Taciva is free, with no ads, tracking or purchases. If you find it useful, you can
[buy me a coffee](https://buymeacoffee.com/ciabosoftwaresolutions) ☕

© Ciabo Software Solutions. All rights reserved.
