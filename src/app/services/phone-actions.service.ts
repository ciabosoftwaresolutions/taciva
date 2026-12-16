import { Injectable, inject } from '@angular/core';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { PhoneActionRecord } from '../models';
import { ActionRequest, CallRequest, MessageRequest, ReminderRequest, formatDuration } from '../phone-actions';
import { I18nService, StringKey } from './i18n.service';
import { LlmService } from './llm.service';

/** App-local native plugin (PhoneActionsPlugin in
 *  ios/App/App/ImagePlaygroundPlugin.swift). iOS only. */
interface PhoneActionsPlugin {
  /** Schedules an AlarmKit alarm at `at` (ms). */
  schedule(options: { at: number; title: string; stopLabel: string }): Promise<{ id: string }>;
  cancel(options: { id: string }): Promise<void>;
  /** Opens the system New Event sheet; `saved` is false if the user cancelled. */
  addEvent(options: { title: string; start: number; end: number; allDay: boolean }): Promise<{ saved: boolean }>;
  /** Saves to the Reminders app; rejects with code DENIED without access. */
  addReminder(options: { title: string; due?: number }): Promise<{ id: string }>;
  removeReminder(options: { id: string }): Promise<void>;
  /** System contact picker, phone numbers only. */
  pickPhone(): Promise<{ phone?: string; name?: string; cancelled?: boolean }>;
  /** Pre-filled Messages sheet; the user taps Send. */
  composeMessage(options: { recipients: string[]; body: string }): Promise<{ result: 'sent' | 'cancelled' | 'failed' }>;
  /** tel:, maps: and sms: links only. */
  openURL(options: { url: string }): Promise<{ opened: boolean }>;
  /** Timers and alarms Taciva scheduled that haven't rung yet, soonest first. */
  listAlarms(): Promise<{ alarms: { id: string; at: number }[] }>;
}

const PhoneActions = registerPlugin<PhoneActionsPlugin>('PhoneActions');

export interface ActionOutcome {
  text: string;
  action: PhoneActionRecord;
  /** Alarms cancelled by a "cancel my alarms" request, to mark in the chats. */
  cancelledIds?: string[];
}

/** Does what a detected request asks (see phone-actions.ts) and words the
 *  reply. AlarmKit for timers and alarms, the system's New Event sheet for
 *  the calendar, the Reminders app, the contact picker + Messages sheet for
 *  texts, the Phone app for calls and Apple Maps for directions. Taciva
 *  itself sends nothing anywhere: texts are sent by the user in Messages. */
@Injectable({ providedIn: 'root' })
export class PhoneActionsService {
  private readonly i18n = inject(I18nService);
  private readonly llm = inject(LlmService);

  /** Real native calls only on iOS; `ng serve` pretends so the UI can be built. */
  private readonly native = Capacitor.getPlatform() === 'ios';
  /** `ng serve` stand-in for AlarmKit's list. */
  private mockAlarms: { id: string; at: number }[] = [];

  async run(req: ActionRequest): Promise<ActionOutcome> {
    try {
      if (req.kind === 'timer') {
        if (!req.seconds) return { text: this.t('askDuration'), action: { kind: 'ask' } };
        const at = Date.now() + req.seconds * 1000;
        const id = await this.schedule(at, req.label ?? this.t('timerTitle'));
        const text = this.fill('timerSet', { d: formatDuration(req.seconds), t: this.when(at) });
        return { text: text + this.labelNote(req.label), action: { kind: 'timer', alarmId: id, at } };
      }
      if (req.kind === 'alarm') {
        if (!req.at) return { text: this.t('askTime'), action: { kind: 'ask' } };
        const at = req.at.getTime();
        const id = await this.schedule(at, req.label ?? this.t('alarmTitle'));
        return { text: this.fill('alarmSet', { t: this.when(at) }) + this.labelNote(req.label), action: { kind: 'alarm', alarmId: id, at } };
      }
      if (req.kind === 'listAlarms') {
        const { alarms } = await this.listAlarms();
        if (!alarms.length) return { text: this.t('noAlarms'), action: { kind: 'ask' } };
        const list = alarms.map(a => `- ${this.when(a.at)}`).join('\n');
        return { text: `${this.t('alarmsList')}\n\n${list}\n\n${this.t('alarmsListNote')}`, action: { kind: 'alarms', alarms } };
      }
      if (req.kind === 'cancelAlarms') {
        const { alarms } = await this.listAlarms();
        const want = req.at;
        const hit = alarms.filter(a => {
          if (!want) return true;
          const d = new Date(a.at);
          if (d.getMinutes() !== want.minute) return false;
          return want.either ? d.getHours() % 12 === want.hour % 12 : d.getHours() === want.hour;
        });
        if (!hit.length) return { text: this.t(alarms.length ? 'noAlarmAtTime' : 'noAlarms'), action: { kind: 'ask' } };
        const done: typeof hit = [];
        for (const a of hit) {
          try {
            await this.cancel({ kind: 'alarm', alarmId: a.id });
            done.push(a);
          } catch {
            /* reported below */
          }
        }
        if (!done.length) return { text: this.t('cancelFailed'), action: { kind: 'ask' } };
        let text =
          done.length === 1
            ? this.fill('alarmCancelledOne', { t: this.when(done[0].at) })
            : this.fill('alarmsCancelled', { n: String(done.length) });
        if (done.length < hit.length) text += ' ' + this.t('cancelFailed');
        return { text, action: { kind: 'ask' }, cancelledIds: done.map(a => a.id) };
      }
      if (req.kind === 'reminder') return await this.reminder(req);
      if (req.kind === 'message') return await this.message(req);
      if (req.kind === 'call') return await this.call(req);
      if (req.kind === 'directions') {
        const url = `maps://?daddr=${encodeURIComponent(req.place)}&dirflg=d`;
        if (this.native) await PhoneActions.openURL({ url });
        return { text: this.fill('directionsOpened', { l: req.place }), action: { kind: 'directions' } };
      }
      const ev = await this.llm.extractEvent(req.text);
      const start = ev.start.getTime();
      const end = start + (ev.allDay ? 24 * 60 : ev.minutes) * 60_000;
      const { saved } = this.native
        ? await PhoneActions.addEvent({ title: ev.title, start, end, allDay: ev.allDay })
        : { saved: true };
      return {
        text: saved ? this.fill('eventSaved', { l: ev.title }) : this.t('eventDismissed'),
        action: { kind: 'event' },
      };
    } catch (err: any) {
      const denied = err?.code === 'DENIED' || /DENIED/.test(String(err?.message));
      const key: StringKey = !denied ? 'actionFailed' : req.kind === 'reminder' ? 'remindersDenied' : 'alarmsDenied';
      return { text: this.t(key), action: { kind: 'ask' } };
    }
  }

  private async reminder(req: ReminderRequest): Promise<ActionOutcome> {
    let title = req.title;
    let due = req.due?.getTime();
    if (req.needsDate) {
      // "on Friday at 10": the model reads the day; 9:00 when no time is given.
      const ev = await this.llm.extractEvent(req.text);
      due = ev.allDay ? new Date(ev.start).setHours(9, 0, 0, 0) : ev.start.getTime();
      title ??= ev.title;
    }
    if (!title) return { text: this.t('askReminder'), action: { kind: 'ask' } };
    const id = this.native ? (await PhoneActions.addReminder({ title, due })).id : `mock-${Date.now()}`;
    const text = due ? this.fill('reminderSetDue', { l: title, t: this.when(due) }) : this.fill('reminderSet', { l: title });
    return { text, action: { kind: 'reminder', reminderId: id, at: due } };
  }

  /** A number the user typed, or the one they tap in the contact picker. */
  private async phoneFor(to: string | null): Promise<{ phone: string; name: string } | null> {
    if (to && (to.match(/\d/g)?.length ?? 0) >= 3) return { phone: to.replace(/[^\d+]/g, ''), name: to };
    if (!this.native) return { phone: '5550100', name: to ?? 'Ana' };
    const picked = await PhoneActions.pickPhone();
    return picked.phone ? { phone: picked.phone, name: picked.name || to || picked.phone } : null;
  }

  private async message(req: MessageRequest): Promise<ActionOutcome> {
    const who = await this.phoneFor(req.to);
    if (!who) return { text: this.t('messageNotSent'), action: { kind: 'message' } };
    const { result } = this.native
      ? await PhoneActions.composeMessage({ recipients: [who.phone], body: req.body })
      : { result: 'sent' as const };
    const key: StringKey = result === 'sent' ? 'messageSent' : result === 'cancelled' ? 'messageNotSent' : 'actionFailed';
    return { text: this.fill(key, { l: who.name }), action: { kind: 'message' } };
  }

  private async call(req: CallRequest): Promise<ActionOutcome> {
    const who = await this.phoneFor(req.to);
    if (!who) return { text: this.t('callNotMade'), action: { kind: 'call' } };
    if (this.native) {
      const { opened } = await PhoneActions.openURL({ url: `tel:${who.phone.replace(/[^\d+]/g, '')}` });
      if (!opened) return { text: this.t('actionFailed'), action: { kind: 'call' } };
    }
    return { text: this.fill('calling', { l: who.name }), action: { kind: 'call' } };
  }

  /** Opens a web page (the GitHub repo) in Safari / the browser. */
  async openLink(url: string): Promise<void> {
    if (this.native) await PhoneActions.openURL({ url });
    else window.open(url, '_blank', 'noopener');
  }

  /** Cancels a timer or alarm, or deletes a reminder Taciva added. */
  private async listAlarms(): Promise<{ alarms: { id: string; at: number }[] }> {
    if (this.native) return PhoneActions.listAlarms();
    return { alarms: this.mockAlarms.filter(a => a.at > Date.now()).sort((a, b) => a.at - b.at) };
  }

  async cancel(record: PhoneActionRecord): Promise<void> {
    if (!this.native) {
      this.mockAlarms = this.mockAlarms.filter(a => a.id !== record.alarmId);
      return;
    }
    if (record.alarmId) await PhoneActions.cancel({ id: record.alarmId });
    if (record.reminderId) await PhoneActions.removeReminder({ id: record.reminderId });
  }

  private async schedule(at: number, title: string): Promise<string> {
    if (!this.native) {
      const id = `mock-${at}-${Math.random()}`;
      this.mockAlarms.push({ id, at });
      return id;
    }
    const { id } = await PhoneActions.schedule({ at, title, stopLabel: this.t('stop') });
    return id;
  }

  /** "3:42 PM", or "tomorrow at 7:00 AM" / "Friday at …" when not today. */
  when(at: number): string {
    const lang = this.i18n.lang();
    const d = new Date(at);
    const time = d.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' });
    const today = new Date();
    const days = Math.round(
      (new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() -
        new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000,
    );
    if (days === 0) return time;
    const day = days === 1 ? this.t('tomorrow') : d.toLocaleDateString(lang, { weekday: 'long' });
    return this.fill('dayAt', { day, t: time });
  }

  private labelNote(label: string | null): string {
    return label ? ` ${this.fill('labelNote', { l: label })}` : '';
  }

  private t(key: StringKey): string {
    return this.i18n.t(key);
  }

  private fill(key: StringKey, values: Record<string, string>): string {
    return this.t(key).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? '');
  }
}
