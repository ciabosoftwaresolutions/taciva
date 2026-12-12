import { Injectable, NgZone, computed, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { OnDeviceDictation } from '@ciabosoftwaresolutions/capacitor-on-device-dictation';
import { TextToSpeech } from '@capacitor-community/text-to-speech';
import { Message } from '../models';
import { isMac } from './app-env';
import { I18nService, Lang } from './i18n.service';
import { SettingsService } from './settings.service';
import { detectLang } from './llm.service';

const LOCALES: Record<Lang, string> = { en: 'en-US', es: 'es-ES' };
const SAMPLE: Record<Lang, string> = {
  en: 'Hi! This is how I’ll sound reading your replies out loud.',
  es: '¡Hola! Así sonaré leyendo tus respuestas en voz alta.',
};
/** Apple's novelty voices (Bells, Bubbles, Zarvox…) — fun, but not for reading replies. */
const NOVELTY = /\b(bahh|bells|bubbles|bad news|good news|boing|cellos|jester|organ|superstar|trinoids|whisper|wobble|zarvox|albert|fred|junior|kathy|ralph)\b/i;
const QUALITY = { premium: 2, enhanced: 1, standard: 0 } as const;

interface Voice { lang: string; name: string; voiceURI: string; localService: boolean; default: boolean }

export interface VoiceOption {
  /** Index into the engine's voice list (what `speak` takes). */
  index: number;
  /** Stable id, saved in settings. */
  uri: string;
  label: string;
  /** e.g. "American English". */
  accent: string;
  quality: 'premium' | 'enhanced' | 'standard';
}
/** Android's TTS engine refuses longer inputs (getMaxSpeechInputLength ≈ 4000). */
const CHUNK = 3500;
/** iOS keeps listening until told to stop — end after this much quiet once
 *  the user has spoken, or after FIRST_WORDS_MS if they never start.
 *  Android detects the end of speech itself (and plays its own end tone),
 *  so no timer there: stopping it early makes its start and end tones
 *  play back to back. */
const SILENCE_MS = 1500;
const FIRST_WORDS_MS = 5000;
const OWN_ENDPOINTING = Capacitor.getPlatform() === 'android';
const MAX_LISTEN_MS = 60_000;

/**
 * Voice in and out, both entirely on the device:
 * - Read aloud: the system's speech synthesiser (AVSpeechSynthesizer /
 *   Android TextToSpeech), preferring the best installed voice.
 * - Dictation: on-device-only speech recognition — where a language can't be
 *   recognised locally, the mic button simply doesn't appear.
 */
@Injectable({ providedIn: 'root' })
export class SpeechService {
  private readonly zone = inject(NgZone);
  private readonly i18n = inject(I18nService);
  private readonly settings = inject(SettingsService);

  // ── Read aloud ───────────────────────────────────────────────

  /** Message currently being read aloud. */
  readonly speakingId = signal<string | null>(null);
  private voices?: Promise<Voice[]>;
  private speakRun = 0;

  async toggleSpeak(m: Message): Promise<void> {
    if (this.speakingId() === m.id) return this.stopSpeaking();
    await this.stopSpeaking();
    const run = ++this.speakRun;
    spokenLang = detectLang(m.text) ?? this.i18n.lang();
    const text = forSpeech(m.text);
    if (!text) return;
    const lang = LOCALES[detectLang(text) ?? this.i18n.lang()];
    const voice = await this.bestVoice(lang);
    this.speakingId.set(m.id);
    try {
      for (const chunk of chunks(text)) {
        if (run !== this.speakRun) return;
        await TextToSpeech.speak({ text: chunk, lang, voice, rate: 1.0, pitch: 1.0, volume: 1.0, category: 'playback' });
      }
    } catch {
      /* stopped, or no voice for this language */
    } finally {
      if (run === this.speakRun) this.zone.run(() => this.speakingId.set(null));
    }
  }

  async stopSpeaking(): Promise<void> {
    this.speakRun++;
    this.speakingId.set(null);
    this.previewing.set(null);
    await TextToSpeech.stop().catch(() => {});
  }

  /** The user's chosen voice for this language, if still installed —
   *  otherwise the nicest on-device one. */
  private async bestVoice(lang: string): Promise<number | undefined> {
    const voices = await this.allVoices();
    const chosen = this.settings.voices()[lang.slice(0, 2)];
    if (chosen) {
      const i = voices.findIndex(v => v.voiceURI === chosen && v.localService);
      if (i >= 0) return i;
    }
    return (await this.voiceOptions(lang.slice(0, 2) as Lang))[0]?.index;
  }

  private allVoices(): Promise<Voice[]> {
    this.voices ??= TextToSpeech.getSupportedVoices().then(r => r.voices).catch(() => []);
    return this.voices;
  }

  /** On-device voices for a language, best first, labelled for people:
   *  Apple's names are kept ("Ava"), Android's codes ("en-us-x-iob-local")
   *  become "Voice 1, 2…" — each with its accent and quality. */
  async voiceOptions(lang: Lang): Promise<VoiceOption[]> {
    const voices = await this.allVoices();
    const ui = this.i18n.lang();
    const region = (tag: string) => {
      try {
        return new Intl.DisplayNames([ui], { type: 'language' }).of(tag.replace('_', '-')) ?? tag;
      } catch {
        return tag;
      }
    };
    const preferred = LOCALES[lang].toLowerCase();
    const options = voices
      .map((v, index) => ({ v, index }))
      .filter(({ v }) => v.localService && v.lang.toLowerCase().replace('_', '-').startsWith(lang) && !NOVELTY.test(v.name))
      .map(({ v, index }) => {
        const quality: VoiceOption['quality'] = /premium/i.test(v.name) ? 'premium' : /enhanced|mejorada/i.test(v.name) ? 'enhanced' : 'standard';
        // Android's plugin reports every voice's name as just its language
        // ("English United States"), with the real id ("en-us-x-iob-local")
        // in voiceURI — so there the voices are numbered instead.
        const coded = Capacitor.getPlatform() === 'android' || /^[a-z]{2,3}[-_][a-z]{2}(-x-|#)/i.test(v.name) || v.name.includes('-x-');
        const name = v.name
          .replace(/\s*\((premium|enhanced|mejorada)\)\s*/i, '')
          // "Eddy (English (United States))" — the accent is shown separately.
          .replace(/\s*\([^()]*(\([^()]*\))?[^()]*\)\s*$/, '')
          .trim();
        return { index, uri: v.voiceURI, name: coded ? '' : name, accent: region(v.lang), quality, home: v.lang.toLowerCase().replace('_', '-') === preferred, isDefault: v.default };
      })
      .sort((a, b) =>
        QUALITY[b.quality] - QUALITY[a.quality] ||
        Number(b.home) - Number(a.home) ||
        Number(b.isDefault) - Number(a.isDefault) ||
        a.accent.localeCompare(b.accent) ||
        a.name.localeCompare(b.name));
    let n = 0;
    return options.map(o => ({
      index: o.index,
      uri: o.uri,
      label: o.name || `${this.i18n.t('voiceNumbered')} ${++n}`,
      accent: o.accent,
      quality: o.quality,
    }));
  }

  /** ▶︎ in the voice picker. */
  readonly previewing = signal<string | null>(null);

  async preview(option: VoiceOption, lang: Lang): Promise<void> {
    const same = this.previewing() === option.uri;
    await this.stopSpeaking();
    this.previewing.set(null);
    if (same) return;
    const run = this.speakRun;
    this.previewing.set(option.uri);
    try {
      await TextToSpeech.speak({ text: SAMPLE[lang], lang: LOCALES[lang], voice: option.index, rate: 1.0, category: 'playback' });
    } catch {
      /* stopped */
    } finally {
      if (run === this.speakRun) this.zone.run(() => this.previewing.set(null));
    }
  }

  // ── Dictation ────────────────────────────────────────────────

  readonly listening = signal(false);
  private readonly dictationLangOk = signal(false);
  readonly canDictate = computed(() => this.dictationLangOk());
  private onText?: (text: string) => void;
  private onEnd?: (heard: boolean) => void;
  private heard = false;
  private silenceTimer?: ReturnType<typeof setTimeout>;
  private maxTimer?: ReturnType<typeof setTimeout>;
  private listenersReady = false;
  private toneEnded = false;

  /** Re-check whenever the app language changes. */
  async refreshDictation(): Promise<void> {
    // Macs: the iPad app can't reliably open the microphone for on-device
    // recognition, so dictation is iPhone/iPad/Android only (Read aloud
    // still works everywhere).
    if (!Capacitor.isNativePlatform() || (await isMac())) return this.dictationLangOk.set(false);
    const { available } = await OnDeviceDictation.isAvailable({ language: LOCALES[this.i18n.lang()] })
      .catch(() => ({ available: false }));
    this.dictationLangOk.set(available);
  }

  /** Starts listening; `onText` receives the running transcript. Resolves
   *  'denied' when the user hasn't allowed the mic / speech recognition. */
  async startDictation(onText: (text: string) => void, onEnd?: (heard: boolean) => void): Promise<'ok' | 'denied' | 'failed'> {
    await this.stopSpeaking();
    let perms = await OnDeviceDictation.checkPermissions();
    if (perms.microphone !== 'granted' || perms.speechRecognition !== 'granted') {
      perms = await OnDeviceDictation.requestPermissions();
      if (perms.microphone !== 'granted' || perms.speechRecognition !== 'granted') return 'denied';
    }
    await this.ensureListeners();
    // Our own start tone, right on the tap. iOS has no system tones, and on
    // Android the plugin streams the mic itself so Google's recogniser (which
    // plays its sounds late, when the mic closes) stays silent. A short
    // pause keeps the tone out of the recording.
    await tone('start');
    this.toneEnded = false;
    this.onText = onText;
    this.onEnd = onEnd;
    this.heard = false;
    try {
      await OnDeviceDictation.start({ language: LOCALES[this.i18n.lang()], partialResults: true });
    } catch {
      return 'failed';
    }
    this.listening.set(true);
    this.armSilence(FIRST_WORDS_MS);
    clearTimeout(this.maxTimer);
    this.maxTimer = setTimeout(() => void this.stopDictation(), MAX_LISTEN_MS);
    return 'ok';
  }

  async stopDictation(): Promise<void> {
    clearTimeout(this.silenceTimer);
    clearTimeout(this.maxTimer);
    if (!this.listening()) return;
    await OnDeviceDictation.stop().catch(() => {});
  }

  private armSilence(ms = SILENCE_MS): void {
    clearTimeout(this.silenceTimer);
    if (OWN_ENDPOINTING) return;
    this.silenceTimer = setTimeout(() => void this.stopDictation(), ms);
  }

  private endTone(): void {
    if (this.toneEnded) return;
    this.toneEnded = true;
    void tone('end');
  }

  private async ensureListeners(): Promise<void> {
    if (this.listenersReady) return;
    this.listenersReady = true;
    await OnDeviceDictation.addListener('result', ({ text }) =>
      this.zone.run(() => {
        if (!this.listening()) return;
        if (text.trim()) this.heard = true;
        this.onText?.(text);
        this.armSilence(this.heard ? SILENCE_MS : FIRST_WORDS_MS);
      }),
    );
    // Android reports the end of speech a moment before the final result.
    await OnDeviceDictation.addListener('speechEnd', () => this.endTone());
    await OnDeviceDictation.addListener('end', () =>
      this.zone.run(() => {
        this.endTone();
        clearTimeout(this.silenceTimer);
        clearTimeout(this.maxTimer);
        this.listening.set(false);
        this.onText = undefined;
        const onEnd = this.onEnd;
        this.onEnd = undefined;
        onEnd?.(this.heard);
      }),
    );
  }
}

/** Reply text as it should be spoken: no Markdown symbols, table pipes or
 *  emoji, list items as separate sentences. */
function forSpeech(md: string): string {
  return md
    .replace(/\r\n?/g, '\n')
    // Code isn't read out symbol by symbol.
    .replace(/^\s*(```|~~~)[^\n]*\n[\s\S]*?(?:^\s*\1\s*$|$(?![\s\S]))/gm, () => `\n${codeSpoken()}\n`)
    .replace(/^\s*\|?\s*:?-{2,}.*$/gm, '')
    .replace(/\|/g, ', ')
    .replace(/^\s*#{1,6}\s+/gm, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/gm, (_, item: string) => (/[.!?:;]$/.test(item.trim()) ? item : `${item}.`))
    .replace(/\*\*|__|`/g, '')
    .replace(/(^|\s)[*_]([^*_\n]+)[*_]/g, '$1$2')
    .replace(/\p{Extended_Pictographic}/gu, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

let spokenLang: Lang = 'en';
function codeSpoken(): string {
  return spokenLang === 'es' ? '(Ejemplo de código.)' : '(Code example.)';
}

function chunks(text: string): string[] {
  if (text.length <= CHUNK) return [text];
  const out: string[] = [];
  let cur = '';
  for (const sentence of text.split(/(?<=[.!?\n])\s+/)) {
    if (cur && cur.length + sentence.length + 1 > CHUNK) {
      out.push(cur);
      cur = '';
    }
    cur = cur ? `${cur} ${sentence}` : sentence;
  }
  if (cur) out.push(cur);
  return out;
}

let audio: AudioContext | undefined;

/** Dictation tones: a soft rising pair to start, falling to finish.
 *  Synthesised with Web Audio — no sound files. Resolves once played. */
async function tone(kind: 'start' | 'end'): Promise<void> {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') await audio.resume();
    const notes = kind === 'start' ? [880, 1318.5] : [1318.5, 880];
    const t0 = audio.currentTime + 0.01;
    notes.forEach((freq, i) => {
      const osc = audio!.createOscillator();
      const gain = audio!.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      const at = t0 + i * 0.09;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.18, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
      osc.connect(gain).connect(audio!.destination);
      osc.start(at);
      osc.stop(at + 0.18);
    });
    await new Promise(r => setTimeout(r, 280));
  } catch {
    /* no audio — dictation still works */
  }
}
