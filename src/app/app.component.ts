import { Component, ElementRef, afterRenderEffect, computed, effect, inject, signal, viewChild, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Preferences } from '@capacitor/preferences';
import {
  CiabAppHeaderComponent,
  CiabBottomSheetComponent,
  CiabButtonComponent,
  CiabDialogComponent,
  CiabLoadingComponent,
  CiabMenuItem,
  CiabMorphMenuComponent,
  CiabSideNavItem,
  CiabSidenavComponent,
  CiabSnackbarService,
  HapticsService,
} from '@ciabosoftwaresolutions/ui-library';
import { GlassIconButtonComponent } from './glass-icon-button.component';
import { ChatStoreService } from './services/chat-store.service';
import { ExportService } from './services/export.service';
import { LlmService, isSmallTalk } from './services/llm.service';
import { ThemeService } from './services/theme.service';
import { Message } from './models';
import { codeBlocks, renderMarkdown } from './markdown';
import { SettingsService, detectRename } from './services/settings.service';
import { I18nService } from './services/i18n.service';
import { LEGAL, LEGAL_UPDATED, LegalDocId } from './legal/legal-content';
import { SettingsControlsComponent } from './settings-controls.component';
import { VoicePickerComponent } from './voice-picker.component';
import { PanelComponent } from './panel.component';
import { NgTemplateOutlet } from '@angular/common';
import { KeyboardService } from './services/keyboard.service';
import { BackgroundReplyService } from './services/background-reply.service';
import { ImageStoreService } from './services/image-store.service';
import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { isMac, zoomViewport } from './services/app-env';
import { SpeechService } from './services/speech.service';
import { shareFile, slug } from './services/export.service';
import { toCsv, toPdf } from './message-export';
import { ActionRequest, detectAction, isCapabilitiesQuestion } from './phone-actions';
import { PhoneActionsService } from './services/phone-actions.service';

const MAX_INPUT = 2000;
/** Pause after dictation ends before the message sends by itself. */
const AUTO_SEND_MS = 1500;
/** Mac window width (px) from which the chat list stays open as a sidebar. */
const DOCK_MIN_WIDTH = 650;
/**
 * A screen whose short side is at least this wide is a big one — a foldable's
 * inner screen (Galaxy Fold, iPhone Duo open) or a tablet — where the chat list
 * also stays open as a sidebar. Phones are well under it.
 */
const LARGE_SCREEN_MIN_SIDE = 600;
/** How much bigger than macOS's default 77% iPad-app scale Taciva draws on a Mac. */
const MAC_ZOOM = 1.2;
/** …and from which the chat's images get their own panel on the right. */
const OUTPUTS_MIN_WIDTH = 1000;

/** The welcome shows on the very first launch only (tracked by
 *  WELCOMED_KEY). Set to true to see it on every launch while testing. */
const WELCOME_EVERY_LAUNCH = false;
const SOURCE_URL = 'https://github.com/ciabosoftwaresolutions/taciva';
const WELCOMED_KEY = 'taciva-welcomed';

@Component({
  selector: 'app-root',
  standalone: true,
  host: {
    '[class.with-outputs]': 'showOutputs()', '[class.docked]': 'docked()',
    // Folding / unfolding / rotating changes whether the chat list docks.
    '(window:resize)': 'largeScreen.set(isLargeScreen())',
  },
  imports: [
    FormsModule,
    CiabAppHeaderComponent,
    CiabBottomSheetComponent,
    CiabButtonComponent,
    CiabDialogComponent,
    CiabLoadingComponent,
    CiabMorphMenuComponent,
    CiabSidenavComponent,
    GlassIconButtonComponent,
    SettingsControlsComponent,
    VoicePickerComponent,
    PanelComponent,
    NgTemplateOutlet,
  ],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.scss',
})
export class AppComponent {
  protected readonly llm = inject(LlmService);
  private readonly phone = inject(PhoneActionsService);
  protected readonly store = inject(ChatStoreService);
  protected readonly theme = inject(ThemeService);
  protected readonly settings = inject(SettingsService);
  protected readonly i18n = inject(I18nService);
  private readonly keyboard = inject(KeyboardService);
  private readonly bgReply = inject(BackgroundReplyService);
  protected readonly images = inject(ImageStoreService);
  private readonly exporter = inject(ExportService);
  private readonly snackbar = inject(CiabSnackbarService);
  private readonly haptics = inject(HapticsService);
  protected readonly speech = inject(SpeechService);

  protected readonly maxInput = MAX_INPUT;
  /** Glass blur (px) for the morph menu and the side nav, kept equal so both
   *  surfaces match. iOS gets more: the default 2px left the chat readable
   *  through them. */
  protected readonly glassBlurPx = Capacitor.getPlatform() === 'ios' ? 10 : 2;
  protected readonly draft = signal('');
  /** Chat currently waiting on the model — one generation at a time. */
  private readonly generatingId = signal<string | null>(null);
  /** A timer, alarm or event is being set up (the event sheet may be open). */
  protected readonly actionBusy = signal(false);
  protected readonly thinking = computed(() => this.generatingId() !== null || this.actionBusy());
  protected readonly typingHere = computed(() => {
    const id = this.generatingId();
    return id !== null && id === this.store.activeId();
  });
  protected readonly drawerOpen = signal(false);
  /** Running on a Mac: from DOCK_MIN_WIDTH the chat list is a permanent
   *  sidebar, and from OUTPUTS_MIN_WIDTH the chat's images get a panel on
   *  the right. */
  protected readonly desktop = signal(false);
  /** A foldable's inner screen or a tablet (LARGE_SCREEN_MIN_SIDE): the chat list docks there too. */
  protected readonly largeScreen = signal(this.isLargeScreen());

  protected isLargeScreen(): boolean {
    return typeof window !== 'undefined'
      && Math.min(window.innerWidth, window.innerHeight) >= LARGE_SCREEN_MIN_SIDE;
  }
  protected readonly dockMinWidth = DOCK_MIN_WIDTH;
  protected readonly docked = signal(false);
  private readonly roomForOutputs = signal(false);
  protected readonly showOutputs = computed(() => this.desktop() && this.roomForOutputs());
  /** The "can make mistakes" note under the composer gives way to the keyboard. */
  protected readonly showAiNote = computed(() => this.keyboard.height() === 0);
  protected readonly outputs = computed(() => this.messages().filter(m => !!m.image).reverse());
  /** Apple's Image Playground sheet is open. */
  protected readonly creatingImage = signal(false);
  protected readonly settingsOpen = signal(false);
  /** Privacy Policy / Terms of Use sheet — bundled in the app so it reads offline. */
  protected readonly legalOpen = signal<LegalDocId | null>(null);
  protected readonly legalDoc = computed(() => {
    const id = this.legalOpen();
    return id ? LEGAL[this.i18n.lang()][id] : null;
  });
  protected readonly legalUpdated = computed(() => LEGAL_UPDATED[this.i18n.lang()]);
  protected legalTitle(id: LegalDocId): string {
    return LEGAL[this.i18n.lang()][id].title;
  }
  protected readonly welcomeOpen = signal(false);
  protected readonly welcomeStep = signal<0 | 1>(0);
  /** Shown once per launch, after the welcome, when the on-device model
   *  can't be used: not ready yet, device not eligible or Apple Intelligence
   *  off, or Android (iPhone-only for now). The inline notice stays behind
   *  it. Closes by itself if the model becomes available. */
  protected readonly aiDialogOpen = signal(false);
  private aiDialogShown = false;
  protected readonly aiMissing = computed(
    () => Capacitor.isNativePlatform() && this.llm.status() !== null && !this.llm.available(),
  );

  protected readonly confirmDelete = signal<'chat' | 'all' | null>(null);

  /** Assistant reply currently being "typed" out. The on-device model
   *  returns the whole reply at once (no streaming API), so the full text is
   *  stored immediately and only the rendering is revealed progressively. */
  protected readonly writing = signal<{ id: string; shown: number } | null>(null);
  private writeRaf = 0;

  protected readonly messages = computed(() => this.store.active()?.messages ?? []);
  /** The newest reply in this chat — it gets a 🔊 button under it. */
  protected readonly lastReplyId = computed(() => {
    const m = this.messages().at(-1);
    return m?.role === 'assistant' && !m.failed && !m.image ? m.id : null;
  });
  /** Empty message box → the send button becomes a mic. */
  protected readonly showMic = computed(
    () => this.speech.listening() || (this.speech.canDictate() && this.llm.available() && !this.thinking() && !this.draft().trim()),
  );
  protected readonly canSend = computed(
    () => this.llm.available() && !this.thinking() && this.draft().trim().length > 0,
  );

  /** Chat history for the side drawer, grouped under date headings. */
  protected readonly drawerItems = computed<CiabSideNavItem[]>(() => {
    let lastSection = '';
    return this.store.history().map(c => {
      const section = this.i18n.t(dayBucket(c.updatedAt));
      const item: CiabSideNavItem = { id: c.id, label: c.title };
      if (section !== lastSection) item.section = lastSection = section;
      return item;
    });
  });

  protected readonly menuItems = computed<CiabMenuItem[]>(() => {
    const noChat = !this.store.active();
    const t = (k: Parameters<I18nService['t']>[0]) => this.i18n.t(k);
    return [
      { id: 'new', label: t('newChat'), emoji: '✏️' },
      { id: 'share', label: t('menuShare'), emoji: '📤', disabled: noChat },
      { id: 'export', label: t('menuExport'), emoji: '📄', disabled: noChat },
      // `divider` draws a rule ABOVE the item it's set on.
      { id: 'settings', label: t('menuSettings'), emoji: '⚙️', divider: true },
      { id: 'delete', label: t('menuDelete'), emoji: '🗑️', danger: true, disabled: noChat, divider: true },
    ];
  });

  private readonly thread = viewChild<ElementRef<HTMLElement>>('thread');
  private readonly input = viewChild<ElementRef<HTMLTextAreaElement>>('input');

  constructor() {
    void this.store.load();
    // Dictation is offered only for languages the device recognises locally.
    effect(() => {
      this.i18n.lang();
      void this.speech.refreshDictation();
    });
    void isMac().then(mac => {
      this.desktop.set(mac);
      if (mac) {
        this.keyboard.hideAccessoryBar();
        zoomViewport(MAC_ZOOM);
      }
    });
    const wide = matchMedia(`(min-width: ${OUTPUTS_MIN_WIDTH}px)`);
    this.roomForOutputs.set(wide.matches);
    wide.addEventListener('change', e => this.roomForOutputs.set(e.matches));
    void this.maybeWelcome();
    void this.llm.init();
    effect(() => {
      if (!this.aiMissing()) return this.aiDialogOpen.set(false);
      if (this.welcomeOpen() || this.aiDialogShown) return;
      this.aiDialogShown = true;
      this.aiDialogOpen.set(true);
    });
    // Replies interrupted by leaving the app restart on return; tapping a
    // "reply ready / come back" notification opens its chat.
    this.bgReply.onResumeRetry = chatId => void this.generate(chatId);
    this.bgReply.onOpenChat = chatId => {
      this.store.open(chatId);
      this.drawerOpen.set(false);
    };
    void this.bgReply.init();
    this.keyboard.init();

    // Keep the newest message in view whenever the thread grows.
    afterRenderEffect(() => {
      this.messages().length;
      this.typingHere();
      const el = this.thread()?.nativeElement;
      el?.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
    });

    // Keyboard opening shrinks the message list — keep the latest in view.
    afterRenderEffect(() => {
      if (this.keyboard.height() === 0) return;
      const el = this.thread()?.nativeElement;
      if (el) setTimeout(() => el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }), 260);
    });

    // Follow the typewriter as it writes — unless the user scrolled up to
    // read something earlier.
    afterRenderEffect(() => {
      if (!this.writing()) return;
      const el = this.thread()?.nativeElement;
      if (el && el.scrollHeight - el.scrollTop - el.clientHeight < 120) el.scrollTop = el.scrollHeight;
    });
  }

  // ── Welcome ──────────────────────────────────────────────────

  private async maybeWelcome(): Promise<void> {
    if (!WELCOME_EVERY_LAUNCH) {
      const { value } = await Preferences.get({ key: WELCOMED_KEY }).catch(() => ({ value: null }));
      if (value) return;
    }
    this.welcomeStep.set(0);
    this.welcomeOpen.set(true);
  }

  protected finishWelcome(): void {
    this.welcomeOpen.set(false);
    void Preferences.set({ key: WELCOMED_KEY, value: '1' });
  }

  // ── Chat ─────────────────────────────────────────────────────

  protected async send(text = this.draft()): Promise<void> {
    const prompt = text.trim().slice(0, MAX_INPUT);
    if (!prompt || this.thinking() || !this.llm.available()) return;

    this.haptics.light();
    this.finishWriting();
    void this.speech.stopDictation();
    this.cancelAutoSend();
    this.draft.set('');
    this.resetInputHeight();
    // "Call yourself Nova" — remember it everywhere, before the reply, so
    // the model already answers under its new name.
    const newName = detectRename(prompt);
    if (newName && newName !== this.settings.assistantName()) {
      this.settings.setAssistantName(newName);
      this.toast(`${this.i18n.t('nameSaved')} ${newName}`);
    }
    // First send only: ask for notification permission BEFORE generating —
    // the system prompt briefly takes the app out of the foreground, which
    // would otherwise interrupt this very reply.
    // Timers, alarms, calendar events and "what can you do?" are answered
    // by the app, not the model.
    // "Cancel all of them" only means alarms right after alarms were set or listed.
    const last = [...(this.store.active()?.messages ?? [])].reverse().find(m => m.role === 'assistant');
    const alarmsInView = ['timer', 'alarm', 'alarms'].includes(last?.action?.kind ?? '');
    const action = detectAction(prompt, new Date(), alarmsInView);
    if (action || isCapabilitiesQuestion(prompt)) {
      await this.runAction(prompt, action);
      return;
    }
    await this.bgReply.ensurePermission();
    this.store.append({ role: 'user', text: prompt });
    await this.generate();
  }

  private async runAction(prompt: string, req: ActionRequest | null): Promise<void> {
    this.store.append({ role: 'user', text: prompt, actionPrompt: true });
    const id = this.store.activeId() ?? undefined;
    this.actionBusy.set(true);
    try {
      const out = req ? await this.phone.run(req) : { text: this.i18n.t('capabilities'), action: { kind: 'info' as const } };
      if ('cancelledIds' in out && out.cancelledIds?.length) this.store.markAlarmsCancelled(out.cancelledIds);
      const reply = this.store.append({ role: 'assistant', text: out.text, action: out.action }, id);
      if (out.action.alarmId || out.action.reminderId) this.haptics.success(); else this.haptics.selection();
      this.typewrite(reply);
      if (id) void this.nameChat(id);
    } finally {
      this.actionBusy.set(false);
    }
  }

  /** One alarm in a "show my alarms" list, or all of them (id = null). */
  protected async cancelListed(m: Message, id: string | null): Promise<void> {
    const ids = (m.action?.alarms ?? []).filter(a => !a.cancelled && (id === null || a.id === id)).map(a => a.id);
    if (!ids.length) return;
    this.haptics.light();
    const done: string[] = [];
    for (const one of ids) {
      try {
        await this.phone.cancel({ kind: 'alarm', alarmId: one });
        done.push(one);
      } catch {
        /* toast below */
      }
    }
    if (done.length) this.store.markAlarmsCancelled(done);
    if (done.length < ids.length) this.toast(this.i18n.t('cancelFailed'), 'error');
  }

  protected isUpcoming(at: number): boolean {
    return at > Date.now();
  }

  protected alarmTime(at: number): string {
    return this.phone.when(at);
  }

  protected hasOpenAlarms(m: Message): boolean {
    return (m.action?.alarms ?? []).filter(a => !a.cancelled && a.at > Date.now()).length > 1;
  }

  /** A timer or alarm that hasn't rung yet, or a reminder Taciva added. */
  protected canCancel(m: Message): boolean {
    const a = m.action;
    if (!a || a.cancelled) return false;
    if (a.reminderId) return true;
    return !!a.alarmId && (a.at ?? 0) > Date.now();
  }

  protected async cancelAction(m: Message): Promise<void> {
    const chatId = this.store.activeId();
    if (!m.action || !chatId) return;
    this.haptics.light();
    try {
      await this.phone.cancel(m.action);
    } catch {
      this.toast(this.i18n.t('cancelFailed'), 'error');
      return;
    }
    this.store.patchMessage(chatId, m.id, { action: { ...m.action, cancelled: true } });
  }

  /** Drops a failed assistant turn and asks again. */
  protected async retry(messageId: string): Promise<void> {
    const chat = this.store.active();
    if (!chat || this.thinking()) return;
    const failed = chat.messages.find(m => m.id === messageId);
    this.store.removeMessage(chat.id, messageId);
    if (failed?.imagePrompt) {
      const ask = [...chat.messages].reverse().find(m => m.role === 'user' && m.imagePrompt);
      await this.openImageSheet(ask?.text ?? '');
      return;
    }
    await this.generate();
  }

  // ── Images (iOS) ─────────────────────────────────────────────

  /** 🖼 → Apple's Image Playground sheet, pre-filled with whatever is typed.
   *  The image only lands in the chat if the user taps Done; closing the
   *  sheet leaves the draft untouched. */
  protected async openImageSheet(seed = this.draft()): Promise<void> {
    if (this.thinking() || !this.llm.canCreateImages()) return;
    const prompt = seed.trim().slice(0, MAX_INPUT);
    this.haptics.light();
    this.finishWriting();
    this.creatingImage.set(true);
    try {
      const png = await this.llm.createImage(prompt);
      if (!png) return; // cancelled
      const path = await this.images.save(png);
      if (prompt) {
        this.store.append({ role: 'user', text: prompt, imagePrompt: true });
        if (seed === this.draft()) { this.draft.set(''); this.resetInputHeight(); }
      }
      this.store.append({ role: 'assistant', text: prompt || this.i18n.t('imageAlt'), image: path }, this.store.activeId() ?? undefined);
      this.haptics.success();
      const id = this.store.activeId();
      if (id && prompt) void this.nameChat(id);
    } catch (err: any) {
      this.toast(err?.message ?? this.i18n.t('errImage'), 'error');
      this.haptics.error();
    } finally {
      this.creatingImage.set(false);
    }
  }

  /** Tap an image → system share sheet (Save Image, Messages, AirDrop…). */
  protected async shareImage(path: string): Promise<void> {
    try {
      if (Capacitor.isNativePlatform()) {
        await Share.share({ files: [await this.images.fileUri(path)], dialogTitle: this.i18n.t('shareImage') });
      } else {
        const a = Object.assign(document.createElement('a'), { href: this.images.src(path), download: 'taciva-image.png' });
        a.click();
      }
    } catch (err: any) {
      if (!/cancel/i.test(String(err?.message))) this.toast(this.i18n.t('shareFailed'), 'error');
    }
  }

  /** Replies to the active chat, or to `chatId` (used to resume a reply
   *  that was cut off while the app was in the background). */
  private async generate(chatId = this.store.activeId()): Promise<void> {
    const chat = this.store.chats().find(c => c.id === chatId);
    if (!chat || this.thinking()) return;
    const id = chat.id;
    this.generatingId.set(id);
    this.bgReply.started(id);
    try {
      const text = await this.llm.reply(id, chat.messages);
      // Target the chat that asked, even if the user switched away meanwhile.
      const reply = this.store.append({ role: 'assistant', text }, id);
      this.haptics.selection();
      this.typewrite(reply);
      void this.bgReply.finished(id, text);
      void this.nameChat(id);
    } catch (err: any) {
      // Cut off because the app went to the background — no error bubble;
      // it restarts automatically when the user comes back.
      if (this.bgReply.failed(id)) return;
      this.store.append({ role: 'assistant', text: err?.message ?? this.i18n.t('errGeneric'), failed: true }, id);
      this.haptics.error();
    } finally {
      this.generatingId.set(null);
    }
  }

  /** Swaps the placeholder title (the clipped first message) for a short
   *  model-written one after a successful reply. Small talk ("Hello",
   *  "thanks") says nothing about the chat, so it's skipped — the title is
   *  written from the first real message instead, even if that comes later,
   *  and a chat already titled from small talk gets a new one then. */
  private async nameChat(chatId: string): Promise<void> {
    const chat = this.store.chats().find(c => c.id === chatId);
    if (!chat || (chat.titled && !isSmallTalk(chat.title))) return;
    const first = chat.messages.find(m => m.role === 'user' && !m.imagePrompt && !m.actionPrompt && !isSmallTalk(m.text));
    if (!first) return;
    const title = await this.llm.title(first.text);
    if (title && !isSmallTalk(title)) this.store.rename(chatId, title);
  }

  // ── Typewriter ───────────────────────────────────────────────

  /** All toasts drop in at the top, under the header: green for
   *  confirmations, red for errors. */
  private toast(message: string, kind: 'success' | 'error' = 'success'): void {
    this.snackbar.show({ message, variant: kind, position: 'top' });
  }

  /** Assistant replies render basic Markdown (escaped, fixed tag set). */
  protected md(text: string): string {
    return renderMarkdown(text, this.i18n.t('copy'));
  }

  protected shownText(m: Message): string {
    const w = this.writing();
    return w && w.id === m.id ? m.text.slice(0, w.shown) : m.text;
  }

  private typewrite(m: Message): void {
    this.finishWriting();
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // Steady ~55 chars/s, compressed so even a max-length reply finishes in
    // under 4s, and never faster than 0.6s for short ones.
    const total = m.text.length;
    const duration = Math.min(Math.max(total * 18, 600), 4000);
    const start = performance.now();
    this.writing.set({ id: m.id, shown: 0 });

    const step = (now: number) => {
      const p = Math.min((now - start) / duration, 1);
      if (p >= 1) {
        this.writing.set(null);
        return;
      }
      this.writing.set({ id: m.id, shown: Math.round(total * p) });
      this.writeRaf = requestAnimationFrame(step);
    };
    this.writeRaf = requestAnimationFrame(step);
  }

  /** Jump straight to the full reply (tap on the bubble, or a new send). */
  protected finishWriting(): void {
    cancelAnimationFrame(this.writeRaf);
    this.writing.set(null);
  }

  protected onKeydown(e: KeyboardEvent): void {
    // Enter sends on hardware keyboards; Shift+Enter inserts a newline.
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      void this.send();
    }
  }

  /** Back to one line after sending. Can't just call resizeInput(): ngModel
   *  hasn't cleared the textarea yet, so it would measure the old text. */
  private resetInputHeight(): void {
    const el = this.input()?.nativeElement;
    if (el) el.style.height = '';
  }

  // ── Long-press a message → Copy / Share ──────────────────────

  /** Message whose action sheet is open. */
  protected readonly actionMsg = signal<Message | null>(null);
  /** Where the native-style edit menu sits: centred over the pressed bubble,
   *  above it — or below when there's no room above (under the header). */
  protected readonly actionPos = signal<{ x: number; y: number; below: boolean }>({ x: 0, y: 0, below: false });
  private pressTimer?: ReturnType<typeof setTimeout>;
  private pressStart?: { x: number; y: number };

  protected pressStartOn(m: Message, e: PointerEvent): void {
    if (m.failed) return;
    const bubble = e.currentTarget as HTMLElement;
    this.pressStart = { x: e.clientX, y: e.clientY };
    clearTimeout(this.pressTimer);
    this.pressTimer = setTimeout(() => {
      this.pressStart = undefined;
      this.haptics.medium();
      this.finishWriting();
      const r = bubble.getBoundingClientRect();
      const topLimit = 110; // floating header + safe area
      const below = r.top - 56 < topLimit;
      const centre = r.left + r.width / 2;
      const clampX = (w: number) => Math.min(Math.max(centre, w / 2 + 8), window.innerWidth - w / 2 - 8);
      this.actionPos.set({ x: clampX(m.role === 'assistant' ? 290 : 150), y: below ? Math.min(r.bottom + 10, window.innerHeight - 140) : r.top - 10, below });
      this.actionMsg.set(m);
      // Re-centre once the menu's real width is known, so it never runs off-screen.
      requestAnimationFrame(() => {
        const w = document.querySelector<HTMLElement>('.edit-menu')?.offsetWidth;
        if (w) this.actionPos.update(p => ({ ...p, x: clampX(w) }));
      });
    }, 450);
  }

  /** Scrolling (or any real movement) isn't a long-press. */
  protected pressMove(e: PointerEvent): void {
    if (!this.pressStart) return;
    if (Math.hypot(e.clientX - this.pressStart.x, e.clientY - this.pressStart.y) > 10) this.pressEnd();
  }

  protected pressEnd(): void {
    clearTimeout(this.pressTimer);
    this.pressStart = undefined;
  }

  protected async copyMessage(): Promise<void> {
    const m = this.actionMsg();
    this.actionMsg.set(null);
    if (!m) return;
    await this.copyText(m.text);
    this.haptics.light();
    this.toast(this.i18n.t('copied'));
  }

  private async copyText(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older WebViews: fall back to a temporary textarea + execCommand.
      const ta = Object.assign(document.createElement('textarea'), { value: text });
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
  }

  protected async shareMessage(): Promise<void> {
    const m = this.actionMsg();
    this.actionMsg.set(null);
    if (!m) return;
    try {
      if (Capacitor.isNativePlatform()) await Share.share({ text: m.text, dialogTitle: this.i18n.t('shareTitle') });
      else if (navigator.share) await navigator.share({ text: m.text });
    } catch (err: any) {
      if (!/cancel/i.test(String(err?.message))) this.toast(this.i18n.t('shareFailed'), 'error');
    }
  }

  /** Tap on a reply: Copy on a code block copies just that code; otherwise
   *  a tap while it's being typed out skips to the end. */
  protected async onReplyClick(m: Message, e: MouseEvent): Promise<void> {
    const copy = (e.target as HTMLElement).closest<HTMLElement>('.md-code__copy');
    if (!copy) {
      if (this.writing()?.id === m.id) this.finishWriting();
      return;
    }
    e.stopPropagation();
    const bubble = e.currentTarget as HTMLElement;
    const index = Array.from(bubble.querySelectorAll('.md-code__copy')).indexOf(copy);
    const code = codeBlocks(m.text)[index];
    if (code === undefined) return;
    await this.copyText(code);
    this.haptics.light();
    copy.textContent = this.i18n.t('copied');
    copy.classList.add('done');
    setTimeout(() => {
      copy.textContent = this.i18n.t('copy');
      copy.classList.remove('done');
    }, 1600);
  }

  /** Long-press → Listen / Stop. */
  protected listenMessage(): void {
    const m = this.actionMsg();
    this.actionMsg.set(null);
    if (m) void this.speech.toggleSpeak(m);
  }

  /** Mic button: dictation fills the message box live. When it ends, the
   *  message sends after AUTO_SEND_MS unless the user types, taps the mic
   *  again, or sends it themselves. */
  protected async toggleDictation(): Promise<void> {
    this.cancelAutoSend();
    if (this.speech.listening()) return this.speech.stopDictation();
    this.haptics.light();
    const before = this.draft().trim();
    const result = await this.speech.startDictation(
      text => {
        this.draft.set(before ? `${before} ${text}` : text);
        this.resizeInput();
      },
      heard => {
        if (heard && this.draft().trim()) this.armAutoSend();
      },
    );
    if (result === 'denied') this.toast(this.i18n.t('dictationDenied'), 'error');
    else if (result === 'failed') this.toast(this.i18n.t('dictationFailed'), 'error');
  }

  /** Counting down to an automatic send after dictation (drives the ring). */
  protected readonly autoSending = signal(false);
  private autoSendTimer?: ReturnType<typeof setTimeout>;

  private armAutoSend(): void {
    this.cancelAutoSend();
    this.autoSending.set(true);
    this.autoSendTimer = setTimeout(() => {
      this.autoSending.set(false);
      void this.send();
    }, AUTO_SEND_MS);
  }

  protected cancelAutoSend(): void {
    clearTimeout(this.autoSendTimer);
    this.autoSending.set(false);
  }

  /** Long-press → PDF / CSV: one reply as a file, made on the device. */
  protected async saveMessage(kind: 'pdf' | 'csv'): Promise<void> {
    const m = this.actionMsg();
    this.actionMsg.set(null);
    if (!m) return;
    const chat = this.store.active();
    const title = chat?.title || this.i18n.t('appName');
    const date = new Date(m.at);
    const name = `${slug(title)}-${date.toISOString().slice(0, 10)}.${kind}`;
    try {
      const data = kind === 'pdf'
        ? await toPdf(m.text, {
            title,
            subtitle: `${m.role === 'assistant' ? `${this.i18n.t('replyFrom')} ${this.settings.assistantName()} · ` : ''}${date.toLocaleString(this.i18n.lang())}`,
            footer: this.i18n.t('pdfFooter'),
          })
        : new Blob([toCsv(m.text, { item: this.i18n.t('csvItem'), detail: this.i18n.t('csvDetail'), text: this.i18n.t('csvText') })], { type: 'text/csv' });
      await shareFile(name, data, this.i18n.t('exportTitle'));
    } catch (err: any) {
      if (!/cancel/i.test(String(err?.message))) this.toast(this.i18n.t('saveFailed'), 'error');
    }
  }

  protected resizeInput(): void {
    const el = this.input()?.nativeElement;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }

  protected newChat(): void {
    void this.speech.stopSpeaking();
    this.store.newChat();
    this.drawerOpen.set(false);
    this.input()?.nativeElement.focus();
  }

  protected openChat(item: CiabSideNavItem): void {
    if (item.id !== this.store.activeId()) void this.speech.stopSpeaking();
    this.store.open(item.id);
  }

  protected onMenu(item: CiabMenuItem): void {
    switch (item.id) {
      case 'settings': this.settingsOpen.set(true); break;
      case 'new':    this.newChat(); break;
      case 'share':  void this.share(); break;
      case 'export': void this.exportFile(); break;
      case 'delete': this.askDelete('chat'); break;
    }
  }

  /** Opens a legal document, first closing whichever sheet/drawer it was
   *  tapped from so the two don't stack. */
  protected openLegal(id: LegalDocId): void {
    const fromSheet = this.settingsOpen();
    this.settingsOpen.set(false);
    this.drawerOpen.set(false);
    setTimeout(() => this.legalOpen.set(id), fromSheet ? 320 : 0);
  }

  /** The public GitHub repo, so anyone can check the privacy claims. */
  protected openSource(): void {
    void this.phone.openLink(SOURCE_URL);
  }

  // ── Actions ──────────────────────────────────────────────────

  protected async share(): Promise<void> {
    const chat = this.store.active();
    if (!chat) return;
    try {
      await this.exporter.shareText(chat);
    } catch (err: any) {
      if (!/cancel/i.test(String(err?.message))) this.toast(this.i18n.t('shareFailed'), 'error');
    }
  }

  protected async exportFile(): Promise<void> {
    const chat = this.store.active();
    if (!chat) return;
    try {
      await this.exporter.exportFile(chat);
    } catch (err: any) {
      if (!/cancel/i.test(String(err?.message))) this.toast(this.i18n.t('exportFailed'), 'error');
    }
  }

  protected askDelete(kind: 'chat' | 'all'): void {
    this.drawerOpen.set(false);
    this.confirmDelete.set(kind);
  }

  protected doDelete(): void {
    const kind = this.confirmDelete();
    const id = this.store.activeId();
    const imagesOf = (chats: { messages: Message[] }[]) =>
      chats.flatMap(c => c.messages.map(m => m.image).filter((p): p is string => !!p));
    if (kind === 'chat' && id) {
      this.llm.forget(id);
      void this.images.remove(imagesOf(this.store.chats().filter(c => c.id === id)));
      this.store.delete(id);
    }
    if (kind === 'all') {
      this.llm.forgetAll();
      void this.images.remove(imagesOf(this.store.chats()));
      this.store.deleteAll();
    }
    this.confirmDelete.set(null);
    this.toast(this.i18n.t(kind === 'all' ? 'allDeleted' : 'chatDeleted'));
  }
}

function dayBucket(ts: number): 'today' | 'yesterday' | 'thisWeek' | 'earlier' {
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const day = 86_400_000;
  if (ts >= startOfToday) return 'today';
  if (ts >= startOfToday - day) return 'yesterday';
  if (ts >= startOfToday - 7 * day) return 'thisWeek';
  return 'earlier';
}
