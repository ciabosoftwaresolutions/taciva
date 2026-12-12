import { Injectable, NgZone, inject, signal } from '@angular/core';
import { App } from '@capacitor/app';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { I18nService } from './i18n.service';

/** App-local native plugin (ios/App/App/ImagePlaygroundPlugin.swift). */
interface BackgroundTaskPlugin {
  begin(): Promise<{ remaining: number }>;
  end(): Promise<void>;
}
const BackgroundTask = registerPlugin<BackgroundTaskPlugin>('BackgroundTask');

const CHANNEL = 'replies';
const ID_READY = 1;
const ID_CONTINUE = 2;
/** Fire the "open the app" fallback a little before iOS's ~30 s grace ends. */
const CONTINUE_LEAD_S = 5;

/**
 * Lets a reply survive the user leaving the app, as far as each OS allows —
 * all with local notifications created on the device (nothing is sent
 * anywhere):
 *
 * - iOS keeps running for ~30 s after backgrounding (via a background task).
 *   If the reply lands in time → "Your reply is ready". A "Open Taciva to
 *   continue" notification is pre-scheduled for just before the grace
 *   period ends (and cancelled if the reply makes it), because once iOS
 *   suspends the app no code runs to post it.
 * - Android cancels on-device inference the moment the app leaves the
 *   foreground, so it immediately posts "Return to Taciva to finish your
 *   reply", and the interrupted reply restarts on return.
 */
@Injectable({ providedIn: 'root' })
export class BackgroundReplyService {
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(I18nService);
  private readonly native = Capacitor.isNativePlatform();
  private readonly ios = Capacitor.getPlatform() === 'ios';

  readonly inBackground = signal(false);
  /** Chat whose reply is generating right now (null when idle). */
  private generatingChat: string | null = null;
  /** Called when the app comes back and a reply was cut off while away. */
  onResumeRetry?: (chatId: string) => void;
  /** Called when the user taps one of our notifications. */
  onOpenChat?: (chatId: string) => void;
  private interruptedChat: string | null = null;
  private permissionAsked = false;

  async init(): Promise<void> {
    if (!this.native) return;
    if (!this.ios) {
      await LocalNotifications.createChannel({
        id: CHANNEL,
        name: this.i18n.t('notifChannel'),
        importance: 4,
      }).catch(() => {});
    }
    await App.addListener('appStateChange', ({ isActive }) =>
      this.zone.run(() => (isActive ? this.onForeground() : this.onBackground())),
    );
    await LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) =>
      this.zone.run(() => {
        const chatId = notification.extra?.chatId;
        if (chatId) this.onOpenChat?.(chatId);
      }),
    );
  }

  /** Asks once, the first time the user sends a message — so the prompt
   *  never interrupts them later, mid-reply. */
  async ensurePermission(): Promise<void> {
    if (!this.native || this.permissionAsked) return;
    this.permissionAsked = true;
    try {
      const { display } = await LocalNotifications.checkPermissions();
      if (display === 'prompt' || display === 'prompt-with-rationale') await LocalNotifications.requestPermissions();
    } catch {
      /* notifications are a nicety — never block chatting */
    }
  }

  started(chatId: string): void {
    this.generatingChat = chatId;
    this.interruptedChat = null;
  }

  /** Reply landed. If the user is away (iOS grace period), tell them. */
  async finished(chatId: string, replyText: string): Promise<void> {
    this.generatingChat = null;
    // It made it after all (e.g. Android only briefly lost the foreground to
    // the notification shade or a permission prompt) — nothing to retry.
    if (this.interruptedChat === chatId) this.interruptedChat = null;
    if (!this.native || !this.inBackground()) return;
    await this.cancel(ID_CONTINUE);
    await this.post(ID_READY, chatId, this.i18n.t('notifReadyTitle'), preview(replyText));
    if (this.ios) await BackgroundTask.end().catch(() => {});
  }

  /** Reply failed. Returns true if it was because the app was backgrounded
   *  — the caller should then hold off showing an error; it's retried on
   *  return instead. */
  failed(chatId: string): boolean {
    this.generatingChat = null;
    if (!this.inBackground()) return false;
    this.interruptedChat = chatId;
    if (this.ios) BackgroundTask.end().catch(() => {});
    return true;
  }

  private async onBackground(): Promise<void> {
    this.inBackground.set(true);
    const chatId = this.generatingChat;
    if (!chatId) return;

    if (this.ios) {
      const { remaining } = await BackgroundTask.begin().catch(() => ({ remaining: 30 }));
      const seconds = Math.max(1, Math.min(remaining, 30) - CONTINUE_LEAD_S);
      await this.post(ID_CONTINUE, chatId, this.i18n.t('notifContinueTitle'), this.i18n.t('notifContinueBody'),
        new Date(Date.now() + seconds * 1000));
    } else {
      // Android stops on-device AI as soon as the app isn't in front.
      this.interruptedChat = chatId;
      await this.post(ID_CONTINUE, chatId, this.i18n.t('notifReturnTitle'), this.i18n.t('notifReturnBody'));
    }
  }

  private async onForeground(): Promise<void> {
    this.inBackground.set(false);
    await this.cancel(ID_CONTINUE);
    if (this.native) await LocalNotifications.removeAllDeliveredNotifications().catch(() => {});
    if (this.ios) await BackgroundTask.end().catch(() => {});
    // A reply that was cut off while away picks up again now — unless it
    // actually managed to finish (Android may complete just before cancelling).
    const chatId = this.interruptedChat;
    this.interruptedChat = null;
    if (chatId && this.generatingChat === null) this.onResumeRetry?.(chatId);
  }

  private async post(id: number, chatId: string, title: string, body: string, at?: Date): Promise<void> {
    try {
      const { display } = await LocalNotifications.checkPermissions();
      if (display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: [{
          id,
          title,
          body,
          extra: { chatId },
          channelId: this.ios ? undefined : CHANNEL,
          ...(at ? { schedule: { at, allowWhileIdle: true } } : {}),
          // Immediate notifications only — never send the user to the
          // Android "Alarms & reminders" permission screen.
          isExactNotification: false,
        }],
      });
    } catch (err) {
      console.error('[Taciva] notification failed', (err as Error)?.message);
    }
  }

  private async cancel(id: number): Promise<void> {
    if (!this.native) return;
    await LocalNotifications.cancel({ notifications: [{ id }] }).catch(() => {});
  }
}

function preview(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 110 ? t.slice(0, 108).trimEnd() + '…' : t;
}
