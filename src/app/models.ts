export type Role = 'user' | 'assistant';

export interface Message {
  id: string;
  role: Role;
  text: string;
  at: number;
  /** Assistant turn that failed — rendered with a Retry affordance and
   *  never fed back to the model as context. */
  failed?: boolean;
  /** Assistant turn that is a generated image: path of the PNG relative to
   *  the app data directory (see ImageStoreService). */
  image?: string;
  /** User turn that asked for an image. Image turns are kept out of the
   *  text model's context — it can't see them and they only confuse it. */
  imagePrompt?: boolean;
  /** User turn that asked for a timer, alarm or calendar event. Like image
   *  turns, action turns are kept out of the text model's context. */
  actionPrompt?: boolean;
  /** Assistant turn that reports a phone action (see phone-actions.ts). */
  action?: PhoneActionRecord;
}

/** What Taciva did on the phone, kept so the chat can offer Cancel. */
export interface PhoneActionRecord {
  kind: 'timer' | 'alarm' | 'event' | 'reminder' | 'message' | 'call' | 'directions' | 'alarms' | 'info' | 'ask';
  /** AlarmKit id of a timer or alarm. */
  alarmId?: string;
  /** Reminders-app id of a reminder Taciva added. */
  reminderId?: string;
  /** When the timer or alarm rings, or the reminder is due (ms). */
  at?: number;
  cancelled?: boolean;
  /** A "show my alarms" answer: the alarms it listed, each with its own Cancel. */
  alarms?: { id: string; at: number; cancelled?: boolean }[];
}

export interface Chat {
  id: string;
  title: string;
  /** True once the model has written a proper title (otherwise `title` is
   *  just the opening message, clipped). */
  titled?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
