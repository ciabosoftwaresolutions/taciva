import { Injectable, NgZone, computed, inject, isDevMode, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { LocalLLM, LocalLLMException, LLMAvailability, PromptOptions } from '@capacitor/local-llm';
import { KeepAwake } from '@capacitor-community/keep-awake';
import { Message, uid } from '../models';
import { ResponseStyle, SettingsService } from './settings.service';
import { I18nService, Lang } from './i18n.service';
import { ImagePlayground } from './image-playground';
import { eventTitle, parseEvent } from '../phone-actions';

/** Small on-device models follow short, positive, rule-like instructions
 *  far better than a persona blurb or a long list of prohibitions. Every
 *  "say you're not sure" / "you can't look things up" line pushes the model
 *  towards refusing *everything* ("I am not sure why the sky is blue"), so
 *  caution is limited to obscure specifics, and app details that only matter
 *  for alarms and timers live in ACTION_HINT, added only on those turns. */
const RULES = [
  'Answer the user’s latest message, using everything said earlier in the conversation. Short follow-ups like "What about Spain?" mean: the same question as before, for the new subject.',
  'Give real, substantive answers from your own knowledge. Explain concepts, science, history, definitions and how things work, and do tasks such as writing, plans, advice and code in full. Never refuse a topic because it is complex, and never just describe what you could do instead of doing it.',
  'Be accurate. State well-known facts confidently. Only when asked for a very specific detail you genuinely do not know (an obscure name, date or exact figure) say you are not sure about that detail, rather than inventing it, and still answer the rest. For figures that are genuinely uncertain or disputed (death tolls, historical populations), give the commonly cited range and say it is an estimate.',
  'For political, moral or other controversial questions, explain the main viewpoints fairly and the reasoning behind each, without taking a side.',
  'For personal or emotional topics, be warm and practical: acknowledge how the user feels, then help them think it through with concrete ideas.',
  'If the user only greets you or makes small talk, reply briefly and naturally. Never introduce yourself.',
  'If a request is missing something essential, ask one short, specific question about exactly that.',
  'If the user corrects you, accept it and use it from then on. Never answer a correction by guessing a different answer.',
  'You write text replies in this chat. You cannot browse the internet, see the user’s files or remember other chats. If asked for a file such as a PDF or a spreadsheet, write the content here (a Markdown table for spreadsheet-style data). Never offer timers, reminders, alarms or other app features unless the user asks for them.',
  'Use Markdown when it helps: code in a fenced code block with its language (```python … ```), a table to compare things, numbered lists for steps. Keep conversational replies as plain text.',
  'When numbers are involved, work through the arithmetic step by step. Write math as plain text (1000 × 1.05³ = 1157.63), never LaTeX.',
  'Be plain-spoken: no flattery, filler or emojis, and do not end with disclaimers about what you can or cannot claim.',
  'Always reply in the same language the user writes in.',
].join('\n- ');

/** What the model must know for certain about how it runs, stated once and
 *  briefly. "Being offline does not limit what you know" matters: without it
 *  the model reasons "I'm offline, so I can't explain the cell cycle". */
const SELF_FACTS =
  'Only if the user asks about privacy, their data or whether you need the internet (never otherwise, and never as an introduction): you run entirely on this device ' +
  'with its built-in AI model (Apple Intelligence), work offline, never send anything anywhere, and chats stay only on this device with no account ' +
  'or tracking, which is why the user’s secrets are safe with you. Answer such questions in one or two sentences.';

interface StyleProfile {
  guidance: string;
  temperature: number;
  /** iOS output budget. Android's ML Kit hard-caps output at 256 tokens. */
  iosMaxTokens: number;
  /** Budget for earlier turns when (re)building a transcript. The context
   *  window is 4096 tokens for instructions + history + prompt + reply
   *  combined (~3.5 chars/token), so a bigger reply leaves less history. */
  historyChars: number;
}

// Low temperatures: these models make things up more as randomness rises.
const STYLES: Record<ResponseStyle, StyleProfile> = {
  concise: {
    guidance: 'Keep answers to one to three sentences, or a brief list.',
    temperature: 0.2,
    iosMaxTokens: 220,
    historyChars: 8_500,
  },
  balanced: {
    guidance: 'Answer in a few short paragraphs or a list, with enough detail to be genuinely useful.',
    temperature: 0.3,
    iosMaxTokens: 600,
    historyChars: 7_000,
  },
  detailed: {
    guidance:
      'Give thorough answers: explain the reasoning, add relevant examples and context, and use lists ' +
      'where they help. Stay friendly but get to the point.',
    temperature: 0.4,
    iosMaxTokens: 1_200,
    historyChars: 5_000,
  },
};

const ANDROID_MAX_TOKENS = 256;
// Detailed replies on iOS can run ~1k tokens — give them room.
const PROMPT_TIMEOUT_MS = 90_000;
const BUSY_RETRIES = 2;
/** Rough total a native session may hold before we start a fresh one, in
 *  chars (context window ≈ 14k chars, minus room for the next reply). */
const SESSION_CHAR_CAP = 13_000;

/** A native iOS LanguageModelSession we're keeping in step with a chat. */
interface NativeSession {
  id: string;
  /** Instructions it was created with — a style/language change needs a new one. */
  instructions: string;
  /** How many (non-failed) messages of the chat it has seen, incl. its replies. */
  seen: number;
  chars: number;
}

@Injectable({ providedIn: 'root' })
export class LlmService {
  // Capacitor settles plugin promises/callbacks outside Angular's zone —
  // every native callback that writes a signal goes through zone.run() so
  // the view actually repaints.
  private readonly zone = inject(NgZone);
  private readonly settings = inject(SettingsService);
  private readonly i18n = inject(I18nService);

  /** null = not checked yet. */
  readonly status = signal<LLMAvailability | null>(null);
  readonly available = computed(() => this.status() === 'available' || this.webMock);
  readonly downloading = signal(false);
  readonly downloadError = signal<string | null>(null);

  /** `ng serve` in a desktop browser gets a canned responder so the UI can
   *  be developed without a phone. Never active in a native build. */
  readonly webMock = !Capacitor.isNativePlatform() && isDevMode();

  private readonly ios = Capacitor.getPlatform() === 'ios';
  /** Taciva ships on iPhone only for now: Gemini Nano is on too few Android
   *  phones. The Android code paths stay in place; flip this to bring it back. */
  readonly platformSupported = this.ios || !Capacitor.isNativePlatform();
  private readonly sessions = new Map<string, NativeSession>();
  private initPromise?: Promise<void>;

  init(): Promise<void> {
    return (this.initPromise ??= this._init());
  }

  private async _init(): Promise<void> {
    if (!Capacitor.isNativePlatform() || !this.platformSupported) {
      this.status.set('unavailable');
      return;
    }
    void this.checkImages();
    // The OS can flip availability in the background (e.g. Gemini Nano
    // finishing its download) — pick that up live.
    await LocalLLM.addListener('systemAvailabilityChange', ({ status }) =>
      this.zone.run(() => this.status.set(status)),
    );
    try {
      const { status } = await LocalLLM.systemAvailability();
      this.zone.run(() => this.status.set(status));
    } catch {
      this.zone.run(() => this.status.set('unavailable'));
    }
  }

  /** Android only — iOS manages its model through Apple Intelligence. */
  async download(): Promise<void> {
    if (this.downloading()) return;
    this.downloading.set(true);
    this.downloadError.set(null);
    try {
      await LocalLLM.download();
      const { status } = await LocalLLM.systemAvailability();
      this.zone.run(() => this.status.set(status));
    } catch {
      this.zone.run(() => this.downloadError.set(this.i18n.t('dlFailed')));
    } finally {
      this.zone.run(() => this.downloading.set(false));
    }
  }

  // ── Replies ──────────────────────────────────────────────────

  /** Generates the next assistant turn for `chatId`, whose last message is
   *  the user's.
   *
   *  iOS keeps one native LanguageModelSession per chat, so the model sees
   *  earlier turns in its own trained multi-turn format rather than as a
   *  flattened text blob — markedly better at following context. Whenever
   *  the session can't be trusted to match our stored history (app relaunch,
   *  chat reopened, style/language change, a failed turn, nearing the
   *  context limit) a fresh one is started, seeded with the earlier
   *  conversation.
   *
   *  Android's plugin only fakes sessions by concatenating text anyway, so
   *  there every turn is a single self-contained, seeded prompt. */
  async reply(chatId: string, history: Message[]): Promise<string> {
    const name = this.settings.assistantName();
    // Old replies that opened with "Hello! I'm Taciva." are cleaned too, so
    // the model doesn't pick the habit back up from the transcript.
    let turns = history
      .filter(m => !m.failed && !m.image && !m.imagePrompt)
      // Phone actions stay in context, so "I don't see the alarm" makes sense
      // to the model; only the long "what can you do?" list is left out.
      .filter((m, i, all) => m.action?.kind !== 'info' && !(m.actionPrompt && all[i + 1]?.action?.kind === 'info'))
      .map(m => (m.action?.cancelled ? { ...m, text: `${m.text} (The user then cancelled this.)` } : m))
      .map((m, i, all) => (m.role === 'assistant' ? { ...m, text: stripIntro(m.text, all[i - 1]?.text ?? '', name) } : m));
    const style = STYLES[this.settings.responseStyle()];
    if (this.webMock) return this.mockReply(turns);


    const instructions = this.instructionsFor(style);
    const maxTokens = this.ios ? style.iosMaxTokens : ANDROID_MAX_TOKENS;
    const options = { temperature: style.temperature, maximumOutputTokens: maxTokens };

    try {
      // "What about Turkey?" → "Where do most immigrants in Turkey come from?"
      // The model answers the standalone version; the chat keeps what the user typed.
      const latest = turns[turns.length - 1];
      const standalone = await this.standaloneQuestion(turns);
      if (standalone) turns = [...turns.slice(0, -1), { ...latest, text: standalone }];

      const raw = await this.firstAttempt(chatId, turns, style, instructions, options);
      const text = stripIntro(raw, latest.text, name);
      // The native session's transcript still holds the intro — start over
      // from the cleaned history next turn so it isn't imitated.
      if (text !== raw.trim()) this.forget(chatId);

      // Repeat guard: small models loop, sending back (nearly) their previous
      // reply — typically right after the user corrects them. Ask once more,
      // outside the session (whose transcript is what it's copying), told
      // plainly that the last answer missed, with a bit more variety.
      // Same retry when the reply is just the privacy facts from the
      // instructions, recited for a question that wasn't about privacy.
      const prev = [...turns].reverse().find(m => m.role === 'assistant')?.text;
      const repeated = !!prev && similarity(text, prev) >= REPEAT_THRESHOLD && !WRONG_RE.test(latest.text.trim());
      const recited = !ASKS_PRIVACY_RE.test(latest.text) && `${raw.trim()}\n`.replace(RECITED_FACTS_RE, '').trim() === '';
      if (!repeated && !recited) return text;
      this.forget(chatId);
      const retry = await this.run({
        prompt: this.seedPrompt(turns, style.historyChars, REPEAT_HINT[this.replyLang(turns)]),
        instructions,
        options: { ...options, temperature: Math.min(1, style.temperature + 0.3) },
      });
      return stripIntro(retry, latest.text, name);
    } catch (err) {
      this.forget(chatId);
      throw new Error(this.friendlyError(err));
    }
  }

  /** For a short follow-up ("What about Turkey?", "¿Y en Italia?"), asks the
   *  model to rewrite it as one complete question using the user's previous
   *  question — small models mis-resolve follow-ups badly otherwise. Returns
   *  null when it isn't a follow-up or the rewrite looks unusable. */
  private async standaloneQuestion(turns: Message[]): Promise<string | null> {
    const latest = turns[turns.length - 1];
    if (!latest || latest.role !== 'user') return null;
    const text = latest.text.trim();
    if (!FOLLOWUP_RE.test(text) || text.split(/\s+/).length > 10) return null;
    const previous = [...turns.slice(0, -1)].reverse().find(m => m.role === 'user')?.text;
    if (!previous) return null;
    try {
      const raw = await this.run({
        instructions: 'You rewrite follow-up questions into complete, standalone questions.',
        prompt:
          'Rewrite the follow-up as one complete question that stands on its own, by applying it to the previous ' +
          'question. Keep the language of the follow-up. Reply with the rewritten question only.\n\n' +
          `Previous question: ${previous.slice(0, 400)}\nFollow-up: ${text}`,
        options: { temperature: 0.1, maximumOutputTokens: 60 },
      });
      const q = raw.split('\n')[0].replace(/^(rewritten question|question|pregunta)\s*:\s*/i, '').replace(/^["“'«]|["”'»]$/g, '').trim();
      return q.length >= 8 && q.length <= 300 ? q : null;
    } catch {
      return null;
    }
  }

  private async firstAttempt(
    chatId: string,
    turns: Message[],
    style: StyleProfile,
    instructions: string,
    options: PromptOptions['options'],
  ): Promise<string> {
    if (!this.ios) {
      return this.run({ prompt: this.seedPrompt(turns, style.historyChars), instructions, options });
    }
    try {
      return await this.replyInSession(chatId, turns, style, instructions, options);
    } catch (err) {
      // Context overflow despite our estimate — start over with less history.
      if (!/context|exceed|window/i.test(String((err as Error)?.message))) throw err;
      this.forget(chatId);
      return this.replyInSession(chatId, turns, { ...style, historyChars: style.historyChars / 2 }, instructions, options);
    }
  }

  private async replyInSession(
    chatId: string,
    turns: Message[],
    style: StyleProfile,
    instructions: string,
    options: PromptOptions['options'],
  ): Promise<string> {
    const latest = turns[turns.length - 1];
    let s = this.sessions.get(chatId);
    const inSync =
      s !== undefined &&
      s.instructions === instructions &&
      s.seen === turns.length - 1 &&
      s.chars + latest.text.length < SESSION_CHAR_CAP - style.iosMaxTokens * 4;

    let prompt = withLangHint(latest.text, this.replyLang(turns));
    if (!inSync) {
      this.forget(chatId);
      s = { id: `${chatId}:${uid()}`, instructions, seen: 0, chars: instructions.length };
      this.sessions.set(chatId, s);
      prompt = this.seedPrompt(turns, style.historyChars);
    }

    const text = await this.run({ prompt, sessionId: s!.id, instructions, options });
    s!.seen = turns.length + 1;
    s!.chars += prompt.length + text.length;
    return text;
  }

  // ── Phone actions ─────────────────────────────────────────────

  /** Reads a calendar request ("lunch with Ana on Friday at 1") into an
   *  event. The model only fills in the fields; the user checks them in
   *  the system's New Event sheet before anything is saved, so a wrong
   *  guess costs one tap. Falls back to the next full hour, today. */
  async extractEvent(text: string, now = new Date()): Promise<{ title: string; start: Date; minutes: number; allDay: boolean }> {
    // Days and times are read in code first ("on Friday at 1"); the model only
    // gets a go when the request names neither, and its answer is checked.
    const parsed = parseEvent(text, now);
    if (parsed) return parsed;
    const fallbackStart = new Date(now);
    fallbackStart.setHours(now.getHours() + 1, 0, 0, 0);
    const fallback = { title: eventTitle(text), start: fallbackStart, minutes: 60, allDay: false };
    if (this.webMock) return fallback;
    const pad = (n: number) => String(n).padStart(2, '0');
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const weekday = now.toLocaleDateString('en-US', { weekday: 'long' });
    try {
      const raw = await this.run({
        instructions: 'You turn requests into calendar events. You reply with one line in the exact format asked, nothing else.',
        prompt:
          `Today is ${weekday} ${iso(now)}, and the time is ${pad(now.getHours())}:${pad(now.getMinutes())}.\n` +
          'Read the request and reply with exactly one line:\n' +
          'TITLE | YYYY-MM-DD | HH:MM | MINUTES\n' +
          'TITLE: a short event title in the language of the request, without the date or time. ' +
          'HH:MM: 24-hour start time, or "allday" if no time is given. MINUTES: duration, 60 if not given. ' +
          'Relative days ("tomorrow", "Friday", "mañana", "el lunes") mean the next such day after today.\n\n' +
          `Request: ${text.slice(0, 300)}`,
        options: { temperature: 0, maximumOutputTokens: 60 },
      });
      const parts = raw.split('\n').find(l => l.includes('|'))?.split('|').map(p => p.trim()) ?? [];
      const [title, date, time, mins] = parts;
      const dm = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!dm) return fallback;
      const allDay = !time || /all/i.test(time);
      const tm = time?.match(/^(\d{1,2}):(\d{2})/);
      const start = new Date(+dm[1], +dm[2] - 1, +dm[3], tm ? +tm[1] : 0, tm ? +tm[2] : 0);
      if (isNaN(start.getTime()) || start.getTime() < now.getTime() - 86_400_000) return fallback;
      const minutes = Math.min(Math.max(parseInt(mins ?? '', 10) || 60, 5), 24 * 60);
      return { title: title?.replace(/^["“]|["”]$/g, '') || fallback.title, start, minutes, allDay: allDay && !tm };
    } catch {
      return fallback;
    }
  }

  // ── Images (iOS only) ─────────────────────────────────────────

  /** Whether Apple's Image Playground sheet can be shown (iOS 18.1+ with
   *  Apple Intelligence). Gemini Nano on Android is text-only. */
  readonly canCreateImages = signal(this.webMock);

  private async checkImages(): Promise<void> {
    if (!this.ios) return;
    try {
      const { available } = await ImagePlayground.isAvailable();
      console.log('[Taciva] Image Playground available:', available);
      this.zone.run(() => this.canCreateImages.set(available));
    } catch (err) {
      // Plugin missing or old OS — leave images off.
      console.error('[Taciva] Image Playground check failed:', Capacitor.isPluginAvailable('ImagePlayground'), (err as Error)?.message);
    }
  }

  /** Opens Apple's Image Playground sheet, pre-filled with `prompt`, and
   *  returns the image the user creates as base64 PNG — or null if they
   *  close the sheet. (Programmatic generation via ImageCreator was disabled
   *  by Apple in iOS 27; the user-driven sheet is the supported path.) */
  async createImage(prompt: string): Promise<string | null> {
    if (this.webMock) return mockImage(prompt);
    try {
      const res = await ImagePlayground.create({ prompt });
      if (res.cancelled || !res.base64) return null;
      return res.base64;
    } catch (err) {
      console.error('[Taciva] Image Playground failed', (err as LocalLLMException)?.code, (err as Error)?.message);
      throw new Error(this.i18n.t('errImageUnsupported'));
    }
  }

  /** Drops the native session for a chat (deleted, or out of sync). */
  forget(chatId: string): void {
    const s = this.sessions.get(chatId);
    if (!s) return;
    this.sessions.delete(chatId);
    LocalLLM.endSession({ sessionId: s.id }).catch(() => {});
  }

  forgetAll(): void {
    for (const chatId of [...this.sessions.keys()]) this.forget(chatId);
  }

  /** A short, meaningful chat title from the opening message, in its own
   *  language. Returns null if the model gives nothing usable. */
  async title(firstMessage: string): Promise<string | null> {
    if (this.webMock) {
      const words = firstMessage.replace(/[^\p{L}\p{N}\s]/gu, '').split(/\s+/).filter(w => w.length > 3).slice(0, 4);
      return words.length ? words.map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : null;
    }
    try {
      const raw = await this.run({
        instructions: 'You write very short titles for chat conversations.',
        prompt:
          'Write a short title of 2 to 5 words for a conversation that starts with the message below. ' +
          'Use the same language as the message. Reply with the title only: no quotes, no trailing punctuation.\n\n' +
          `Message: ${firstMessage.slice(0, 600)}`,
        options: { temperature: 0.2, maximumOutputTokens: 20 },
      });
      const t = raw
        .split('\n')[0]
        .replace(/^(title|título)\s*:\s*/i, '')
        .replace(/["“”'‘’*_#`]/g, '')
        .replace(/[.!?:;,]+$/, '')
        .trim();
      return t && t.length <= 60 ? t : null;
    } catch {
      return null;
    }
  }

  private instructionsFor(style: StyleProfile): string {
    const name = this.settings.assistantName();
    const identity =
      `You are a knowledgeable, helpful AI assistant running privately on the user’s device. You have broad knowledge of the world and answer from it; only live information (news, today’s prices, weather, opening hours) is out of reach. ` +
      `When you refer to yourself, say “I”; never refer to yourself by name or in the third person. Start with the answer itself, not with a sentence about what you will do, ` +
      `and don’t mention your name unless asked. Only if the user asks your name or who you are, ` +
      `answer that your name is ${name}. If the user gives you a new name, accept it.`;
    return `${identity}\n- ${SELF_FACTS}\n- ${RULES}\n- If the language is unclear, reply in ${this.i18n.t('modelLangName')}.\n- ${style.guidance}`;
  }

  /** The user's latest message, preceded — when there is one — by as much
   *  of the earlier conversation as fits `budget` (newest turns kept). */
  /** Language the reply must be in: the latest message's, else the chat's
   *  recent user messages', else the app language. Small on-device models
   *  drift into English easily (short messages, English scaffolding around
   *  them), so this is stated explicitly next to the user's message. */
  private replyLang(turns: Message[]): Lang {
    const users = turns.filter(m => m.role === 'user');
    return (
      detectLang(users[users.length - 1]?.text ?? '') ??
      detectLang(users.slice(-4).map(m => m.text).join(' ')) ??
      this.i18n.lang()
    );
  }

  private seedPrompt(turns: Message[], budget: number, extraHint?: string): string {
    const latest = withLangHint(turns[turns.length - 1]?.text ?? '', this.replyLang(turns), extraHint);
    const earlier: string[] = [];
    let used = 0;
    for (let i = turns.length - 2; i >= 0; i--) {
      const m = turns[i];
      const line = `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`;
      if (used + line.length > budget) break;
      earlier.unshift(line);
      used += line.length;
    }
    if (earlier.length === 0) return latest;
    return (
      `Conversation so far:\n\n${earlier.join('\n\n')}\n\n` +
      `---\nThe user's new message (reply to this, using the conversation above):\n${latest}`
    );
  }

  /** One native call with keep-awake, timeout and AICore BUSY backoff.
   *  Throws the raw error. */
  private async run(opts: PromptOptions): Promise<string> {
    // Android cancels inference the moment the screen locks — hold it awake.
    await KeepAwake.keepAwake().catch(() => {});
    try {
      for (let attempt = 0; ; attempt++) {
        try {
          const { text } = await this.withTimeout(LocalLLM.prompt(opts));
          return text.trim();
        } catch (err) {
          // AICore throttles bursts per app — back off and try again.
          if (attempt < BUSY_RETRIES && /BUSY/i.test(String((err as Error)?.message))) {
            await new Promise(r => setTimeout(r, 1500 * 2 ** attempt));
            continue;
          }
          throw err;
        }
      }
    } finally {
      KeepAwake.allowSleep().catch(() => {});
    }
  }

  private withTimeout<T>(p: Promise<T>, ms = PROMPT_TIMEOUT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('TIMEOUT')), ms);
      p.then(v => { clearTimeout(t); resolve(v); }, e => { clearTimeout(t); reject(e); });
    });
  }

  private friendlyError(err: unknown): string {
    const msg = String((err as Error)?.message ?? err);
    if (msg === 'TIMEOUT') return this.i18n.t('errTimeout');
    if (/QUOTA/i.test(msg)) return this.i18n.t('errQuota');
    if (/BUSY/i.test(msg)) return this.i18n.t('errBusy');
    if (err instanceof LocalLLMException && err.code === 'LOCAL_LLM_NOT_ENABLED') {
      return this.i18n.t('errNotEnabled');
    }
    return this.i18n.t('errGeneric');
  }

  private async mockReply(turns: Message[]): Promise<string> {
    await new Promise(r => setTimeout(r, 900));
    const last = turns[turns.length - 1]?.text ?? '';
    return `(web preview — no model here)\n\nYou said: "${last.slice(0, 120)}". On a supported phone, the on-device model answers this for real.`;
  }
}

/** Web dev preview stand-in: a gradient card with the prompt on it. */
async function mockImage(prompt: string): Promise<string> {
  await new Promise(r => setTimeout(r, 1200));
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 512, 512);
  grad.addColorStop(0, '#B9A8FF');
  grad.addColorStop(1, '#E0567A');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#fff';
  g.font = '600 28px system-ui';
  g.textAlign = 'center';
  g.fillText('(web preview image)', 256, 240);
  g.font = '22px system-ui';
  g.fillText(prompt.slice(0, 36), 256, 285);
  return c.toDataURL('image/png').split(',')[1];
}

/** Reply language + "answer, don't deflect", restated right after every
 *  user message. Small on-device models weigh the end of the prompt far more
 *  than the system instructions, and they imitate their own earlier turns —
 *  one "I can provide information about…" reply in a chat otherwise snowballs
 *  into every following reply doing the same. */
const TURN_HINT: Record<Lang, string> = {
  es: 'Responde en español. Responde a la pregunta de forma directa y precisa. Si es un saludo, saluda brevemente.',
  en: 'Reply in English. Answer the question directly and accurately. If it is a greeting, greet back briefly.',
};

/** The user's message plus the per-turn reminder, placed last — where small
 *  models weigh instructions most. */
function withLangHint(text: string, lang: Lang, extra?: string): string {
  const hints = [TURN_HINT[lang]];
  if (FILE_RE.test(text)) hints.push(FILE_HINT[lang]);
  if (ACTION_RE.test(text)) hints.push(ACTION_HINT[lang]);
  if (WRONG_RE.test(text.trim())) hints.push(WRONG_HINT[lang]);
  else if (CLARIFY_RE.test(text.trim())) hints.push(CLARIFY_HINT[lang]);
  if (extra) hints.push(extra);
  return `${text}\n\n(${hints.join(' ')})`;
}

/** Alarms, timers, reminders, events: the app handles these itself (see
 *  phone-actions); when one still reaches the model, it needs these facts —
 *  and only then, since stating them every turn made it push timers on
 *  people talking about their family. */
const ACTION_RE = /\b(alarms?|timers?|remind(er|ers)?|calendar|clock app|wake me|alarmas?|temporizador(es)?|recordatorios?|recu[eé]rdame|calendario|despi[eé]rtame)\b/i;
const ACTION_HINT: Record<Lang, string> = {
  en: 'About the app: it (not you) sets timers, alarms, reminders and calendar events when asked directly, e.g. "Set a timer for 10 minutes", "Wake me up at 7", "Remind me to buy milk". Never claim you set, changed or cancelled one yourself. Messages here saying one was set are true. If the user cannot find an alarm or timer, explain to them that Taciva’s alarms do not appear in the Clock app but still ring on time, and that they should type "Show my alarms" in this chat to see them, or "Cancel all my alarms" (or tap Cancel under the message) to cancel. Speak to the user as “you”.',
  es: 'Sobre la app: ella (no tú) pone temporizadores, alarmas, recordatorios y eventos cuando se le pide directamente, p. ej. "Pon un temporizador de 10 minutos", "Despiértame a las 7", "Recuérdame comprar leche". Nunca digas que tú pusiste, cambiaste o cancelaste uno. Los mensajes de aquí que dicen que se puso uno son ciertos. Si el usuario no encuentra una alarma o temporizador, dile: las alarmas de Taciva no aparecen en la app Reloj pero suenan a su hora; puede escribir "Muéstrame mis alarmas" en este chat para verlas, y "Cancela todas mis alarmas" (o tocar Cancelar bajo el mensaje) para cancelarlas.',
};

/** Short follow-ups that only make sense against the previous question. */
const FOLLOWUP_RE = /^(¿\s*)?(what about|how about|and\b|or\b|also\b|same for|what of|y\b|o\b|también\b|y en|y para|y qué|y que|qué tal|que tal|qué hay de|que hay de|lo mismo (para|en|con))/i;

/** "I mean…", "no, …", "that's wrong", "me refiero…": the user is pushing
 *  back on the previous reply — either clarifying their question or saying
 *  the answer was wrong. A bare "that's not right" gives the model nothing
 *  new, and left to "answer again" it invents a different wrong answer. */
const CLARIFY_RE = /^(?!no,? (thanks|thank you|worries|problem|gracias|te preocupes|hay problema)\b)(no\b|nope\b|wrong\b|incorrect\b|i mean\b|i meant\b|that['’]?s (not|wrong|incorrect)\b|that is (not|wrong|incorrect)\b|not (what|right|correct|true)\b|i was asking\b|i asked\b|me refiero\b|quiero decir\b|no me refiero\b|eso no\b|(eso )?(est[aá] mal|es incorrecto|no es (as[ií]|correcto|cierto))\b|incorrecto\b|lo que pregunto\b|pregunté\b)/i;
const CLARIFY_HINT: Record<Lang, string> = {
  en: 'The user is correcting your previous reply or clarifying their question. Treat what they say in this message as correct: acknowledge it briefly and answer using it.',
  es: 'El usuario está corrigiendo tu respuesta anterior o aclarando su pregunta. Considera correcto lo que dice en este mensaje: reconócelo brevemente y responde con base en ello.',
};
/** "Make me a PDF of…", "put it in a spreadsheet": the model can't make
 *  files and, told so in its rules, tends to refuse — but the app can save
 *  any reply as PDF/CSV, so it should just write the content. */
const FILE_RE = /\b(pdf|spreadsheet|excel|csv|word doc(ument)?|docx|hoja de c[aá]lculo|documento de word)\b/i;
const FILE_HINT: Record<Lang, string> = {
  en: 'The user wants a file. Do not say you cannot make files and do not ask questions first: write the complete content right here (a Markdown table for spreadsheet-style data), then end with one sentence telling them to press and hold your reply and choose PDF or CSV to save it.',
  es: 'El usuario quiere un archivo. No digas que no puedes crear archivos ni hagas preguntas primero: escribe aquí el contenido completo (una tabla Markdown para datos tipo hoja de cálculo) y termina con una frase diciéndole que mantenga pulsada tu respuesta y elija PDF o CSV para guardarla.',
};

/** A bare "no, that's wrong" — nothing said about what is right. Asked to
 *  answer again, the model just swaps in another made-up answer (or repeats
 *  the first), so it is told exactly what to reply instead. */
const WRONG_RE = /^(?=\S)(no+|nope|nah)?[\s,.!]*((that|it)(['’]?s| is| was)\s+)?(not (right|correct|true|it)|wrong|incorrect|false)?[\s.!]*$|^(no+|nope)?[\s,.!]*(eso |esto )?(no es (as[ií]|correcto|cierto|eso)|est[aá] mal|es incorrecto|incorrecto|falso)[\s.!]*$/i;
const WRONG_HINT: Record<Lang, string> = {
  en: 'The user says your previous answer is wrong but has not said what is right. Do not give another answer and do not repeat the old one. In one or two sentences, say you may well have that wrong and cannot check it offline, and ask them what the correct answer is.',
  es: 'El usuario dice que tu respuesta anterior es incorrecta, pero no ha dicho cuál es la correcta. No des otra respuesta ni repitas la anterior. En una o dos frases, di que probablemente te equivocaste y que sin conexión no puedes comprobarlo, y pregúntale cuál es la respuesta correcta.',
};
const REPEAT_HINT: Record<Lang, string> = {
  en: 'Your previous reply did not answer this. Do not repeat it — address this exact message. If you do not know the answer, say so.',
  es: 'Tu respuesta anterior no respondía a esto. No la repitas: responde a este mensaje concreto. Si no sabes la respuesta, dilo.',
};

const GREETING = String.raw`(?:hello|hi|hey|hey there|greetings|hola|buenas|buenos días|buenas tardes|buenas noches)`;
const GREETING_RE = new RegExp(String.raw`^[¡!\s]*${GREETING}\b`, 'i');
const PLEASANTRY_RE = /^(?:(?:I'?m|I am) (?:doing )?(?:well|good|great|fine|fantastic)(?=[,.!]| thank)[^.!?\n]*[.!?]|thanks? (?:you )?for asking[.!]?|(?:how|what) can I (?:help|assist|do for) you(?: with)?(?: today)?\?|(?:estoy )?(?:muy )?bien,? gracias[^.!?\n]*[.!?]|¿?(?:en )?qué puedo (?:hacer|ayudarte)[^?\n]*\?)\s*/i;
const ASKS_NAME_RE = /\b(your name|who are you|what are you called|introduce yourself|c[oó]mo te llamas|qui[eé]n eres|tu nombre|pres[eé]ntate)\b/i;

/** The per-turn hint in parentheses, echoed back into the reply. */
const ECHOED_HINT_RE = /\s*\((?:Reply in English|Responde en español|Hello!|Hi!|¡Hola!|The user (?:is|says)|El usuario|Your previous reply|Tu respuesta anterior)[^)]*\)/gi;
/** "I run entirely on this device… / I work offline…" recited in front of an
 *  answer that has nothing to do with privacy. */
const RECITED_FACTS_RE = /^(?:(?:I run entirely on this device|I work (?:completely )?offline|Being offline does not limit)[^\n]*\n+)+/i;
const ASKS_PRIVACY_RE = /\b(privacy|private|offline|internet|online|secret|server|cloud|track(ing|ed)?|my data|how do you work|privacidad|privad[oa]|secreto|sin conexi[oó]n|en l[ií]nea|servidor|mis datos)\b/i;
/** "I do not claim to capture every nuance, but…" closing a reply. */
const CLAIM_CLOSING_RE = /\s*(?:I (?:do not|don['’]t) claim to[^.\n]*\.|No pretendo[^.\n]*\.)\s*$/i;
/** "Sure, I can help with that!" in front of an answer. */
const OPENING_FILLER_RE = /^(?:sure|of course|certainly|absolutely|claro|¡claro|por supuesto|¡por supuesto)(?:,? (?:I(?:'d| would)? be happy to help|I can help(?: you)? with that|here you go|con gusto|puedo ayudarte(?: con eso)?))?[.!]+\s*/i;
/** "If you have any other questions, feel free to ask!" — and a stray
 *  "Hello!" — at the end of a reply. */
const CLOSING_FILLER_RE = /\s*(?:If you have any (?:other|more|further) questions,?[^.!\n]*[.!]|Let me know if you (?:have any|need)[^.!\n]*[.!]|Si tienes (?:alguna )?(?:otra|más) preguntas?,?[^.!\n]*[.!]|¡?(?:Hello|Hi|Hola)!)\s*$/i;

/** Boilerplate small models wrap answers in, and hints they echo back. */
function stripFiller(reply: string): string {
  let text = reply
    .replace(ECHOED_HINT_RE, '')
    // A table or list wrapped in ```markdown would show as code, not render.
    .replace(/```(?:markdown|md)\n([\s\S]*?)\n```/gi, '$1')
    // …and so would a table in a bare ``` fence.
    .replace(/```[ \t]*\n(\|[\s\S]*?\|)[ \t]*\n```/g, '$1')
    .trim();
  const opened = text.replace(OPENING_FILLER_RE, '');
  if (opened.trim()) text = opened;
  for (let i = 0; i < 2; i++) {
    const closed = text.replace(CLOSING_FILLER_RE, '').replace(CLAIM_CLOSING_RE, '');
    if (closed === text || !closed.trim()) break;
    text = closed;
  }
  return text.trim();
}

/** Small models open replies with "Hello! I'm Taciva." — and then copy it
 *  into every later reply in the chat. Drops a leading greeting (unless the
 *  user greeted) and a leading self-introduction (unless the user asked who
 *  it is), as long as something is left to show. */
function stripIntro(reply: string, userText: string, name: string): string {
  const text = reply.trim();
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const greet = new RegExp(String.raw`^[¡!]?${GREETING}(?:,?\s+(?:there|${esc}))?\s*(?:[.!?,]+\s*|\n+)`, 'i');
  const intro = new RegExp(String.raw`^(?:I'?m|I am|my name is|soy|me llamo|mi nombre es)\s+${esc}\b[^.!?\n]*[.!?]?\s*`, 'i');
  let greeting = greet.exec(text)?.[0] ?? '';
  let rest = text.slice(greeting.length);
  if (!ASKS_NAME_RE.test(userText)) rest = rest.replace(intro, '');
  // The privacy facts from the instructions, recited as an opening paragraph.
  if (!ASKS_PRIVACY_RE.test(userText)) rest = rest.replace(RECITED_FACTS_RE, '');
  // "I'm doing well, thanks for asking. How can I help you today?" in front
  // of a real answer — copied from an earlier small-talk reply.
  if (!isSmallTalk(userText)) {
    for (let i = 0; i < 3; i++) {
      const next = rest.replace(PLEASANTRY_RE, '');
      if (next === rest) break;
      rest = next;
    }
  }
  rest = stripFiller(rest);
  // A greeting back is fine when the user greeted; otherwise it's noise.
  if (!GREETING_RE.test(userText)) greeting = '';
  rest = rest.trim();
  if (!rest) return greeting.trim() || text;
  if (greeting) return `${greeting.trim()} ${rest}`;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

/** The request minus "add … to my calendar" wording, as a fallback title. */
const SMALL_TALK_WORDS = new Set((
  'hi hello hey heya hiya yo sup there greetings hola buenas buenos buen dia días dias tardes noches good morning ' +
  'afternoon evening night thanks thank you thx ty gracias muchas ok okay k cool nice great yes yeah yep no nope sí si ' +
  'how are what\'s whats up qué que tal cómo como estás estas va todo bien well fine bye adiós adios chao ciao'
).split(' '));

/** True for greetings and pleasantries ("Hello", "hey there", "thanks!",
 *  "¿qué tal?") — messages that say nothing about what a chat is about. */
export function isSmallTalk(text: string): boolean {
  const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  return words.length > 0 && words.length <= 6 && words.every(w => SMALL_TALK_WORDS.has(w));
}

/** Above this word overlap, a reply counts as a repeat of the previous one. */
const REPEAT_THRESHOLD = 0.6;

/** Jaccard overlap of the two texts' word sets (0 = disjoint, 1 = same words). */
function similarity(a: string, b: string): number {
  const words = (t: string) => new Set(t.toLowerCase().match(/[\p{L}\p{N}%]+/gu) ?? []);
  const A = words(a), B = words(b);
  if (!A.size || !B.size) return 0;
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return shared / (A.size + B.size - shared);
}

const ES_WORDS = new Set(['que','qué','como','cómo','por','para','el','la','los','las','de','del','es','son','esta','está','estoy','tengo','puedo','debo','hacer','y','pero','mi','tu','muy','un','una','con','sin','donde','dónde','cuando','cuándo','cual','cuál','porque','hola','gracias','también','ayuda','quiero','necesito','sobre','más','mas','me','te','se','lo','al','ya','si','sí','no','dame','dime','explica','explícame','cuántos','cuántas']);
const EN_WORDS = new Set(['the','what','how','is','are','do','does','can','could','should','i','you','my','your','to','of','and','in','for','with','about','tell','me','please','thanks','hello','hi','why','when','where','which','who','it','this','that','give','explain','help','want','need','have','was','were','be','an','a','on','at']);

/** Cheap Spanish/English detector for short chat messages: Spanish-only
 *  characters win outright, otherwise common-word counts decide. null when
 *  there's no clear signal. */
export function detectLang(text: string): Lang | null {
  const t = text.toLowerCase();
  if (/[ñ¿¡áéíóú]/.test(t)) return 'es';
  let es = 0, en = 0;
  for (const w of t.match(/[a-záéíóúñü']+/g) ?? []) {
    if (ES_WORDS.has(w)) es++;
    if (EN_WORDS.has(w)) en++;
  }
  if (es === en) return null;
  return es > en ? 'es' : 'en';
}
