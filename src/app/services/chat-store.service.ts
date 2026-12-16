import { Injectable, computed, signal } from '@angular/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Chat, Message, uid } from '../models';

const FILE = 'taciva/chats.json';

/** All conversations, persisted as one JSON file in the app's private data
 *  directory. Nothing ever leaves the device. */
@Injectable({ providedIn: 'root' })
export class ChatStoreService {
  readonly chats = signal<Chat[]>([]);
  readonly activeId = signal<string | null>(null);
  readonly loaded = signal(false);

  readonly active = computed(() => this.chats().find(c => c.id === this.activeId()) ?? null);
  /** Newest first, empty drafts hidden. */
  readonly history = computed(() =>
    this.chats().filter(c => c.messages.length > 0).sort((a, b) => b.updatedAt - a.updatedAt),
  );

  private saveTimer?: ReturnType<typeof setTimeout>;

  async load(): Promise<void> {
    try {
      const { data } = await Filesystem.readFile({ path: FILE, directory: Directory.Data, encoding: Encoding.UTF8 });
      const parsed = JSON.parse(data as string);
      if (Array.isArray(parsed)) this.chats.set(parsed);
    } catch {
      /* first launch — no file yet */
    }
    // Cold start always opens a fresh chat; past ones are in the drawer.
    this.activeId.set(null);
    this.loaded.set(true);
  }

  newChat(): void {
    this.activeId.set(null);
  }

  open(id: string): void {
    this.activeId.set(id);
  }

  /** Appends to `chatId` (a no-op if it was deleted meanwhile), or to the
   *  active chat — creating it on the first message. */
  append(msg: Omit<Message, 'id' | 'at'>, chatId?: string): Message {
    const m: Message = { ...msg, id: uid(), at: Date.now() };
    if (chatId) {
      this.mutate(chatId, c => ({ ...c, messages: [...c.messages, m], updatedAt: m.at }));
      return m;
    }
    let id = this.activeId();
    if (!id) {
      id = uid();
      const chat: Chat = { id, title: titleFrom(m.text), createdAt: m.at, updatedAt: m.at, messages: [] };
      this.chats.update(list => [...list, chat]);
      this.activeId.set(id);
    }
    this.mutate(id, c => ({ ...c, messages: [...c.messages, m], updatedAt: m.at }));
    return m;
  }

  rename(chatId: string, title: string): void {
    this.mutate(chatId, c => ({ ...c, title, titled: true }));
  }

  patchMessage(chatId: string, messageId: string, patch: Partial<Message>): void {
    this.mutate(chatId, c => ({ ...c, messages: c.messages.map(m => (m.id === messageId ? { ...m, ...patch } : m)) }));
  }

  /** Marks timers/alarms as cancelled wherever they were set, in any chat. */
  markAlarmsCancelled(ids: string[]): void {
    const set = new Set(ids);
    const hit = (m: Message) =>
      (!!m.action?.alarmId && set.has(m.action.alarmId)) || !!m.action?.alarms?.some(a => set.has(a.id));
    const mark = (m: Message): Message => {
      const a = m.action!;
      return {
        ...m,
        action: {
          ...a,
          cancelled: a.alarmId ? a.cancelled || set.has(a.alarmId) : a.cancelled,
          alarms: a.alarms?.map(x => (set.has(x.id) ? { ...x, cancelled: true } : x)),
        },
      };
    };
    this.chats.update(list =>
      list.map(c => (c.messages.some(hit) ? { ...c, messages: c.messages.map(m => (hit(m) ? mark(m) : m)) } : c)),
    );
    this.scheduleSave();
  }

  removeMessage(chatId: string, messageId: string): void {
    this.mutate(chatId, c => ({ ...c, messages: c.messages.filter(m => m.id !== messageId) }));
  }

  delete(id: string): void {
    this.chats.update(list => list.filter(c => c.id !== id));
    if (this.activeId() === id) this.activeId.set(this.history()[0]?.id ?? null);
    this.scheduleSave();
  }

  deleteAll(): void {
    this.chats.set([]);
    this.activeId.set(null);
    this.scheduleSave();
  }

  private mutate(id: string, fn: (c: Chat) => Chat): void {
    this.chats.update(list => list.map(c => (c.id === id ? fn(c) : c)));
    this.scheduleSave();
  }

  private scheduleSave(): void {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.save(), 300);
  }

  private async save(): Promise<void> {
    try {
      await Filesystem.writeFile({
        path: FILE,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
        data: JSON.stringify(this.chats()),
      });
    } catch (err) {
      console.error('[Taciva] failed to save chats', err);
    }
  }
}

function titleFrom(text: string): string {
  const t = text.replace(/\s+/g, ' ').trim();
  return t.length > 42 ? t.slice(0, 40).trimEnd() + '…' : t || 'New chat';
}
