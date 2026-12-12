import { Injectable, computed, effect, signal } from '@angular/core';
import { Preferences } from '@capacitor/preferences';

export type ResponseStyle = 'concise' | 'balanced' | 'detailed';

const STYLE_KEY      = 'taciva-response-style';
const NAME_KEY       = 'taciva-assistant-name';
const VOICES_KEY     = 'taciva-voices';
export const DEFAULT_ASSISTANT_NAME = 'Taciva';
export const MAX_NAME_LENGTH = 24;

@Injectable({ providedIn: 'root' })
export class SettingsService {
  readonly responseStyle = signal<ResponseStyle>('balanced');
  /** What the user calls the assistant; '' means the default. */
  readonly assistantNameRaw = signal('');
  readonly assistantName = computed(() => this.assistantNameRaw().trim() || DEFAULT_ASSISTANT_NAME);
  /** Read-aloud voice per language (`voiceURI`); missing = automatic. */
  readonly voices = signal<Record<string, string>>({});
  private hydrated = false;

  constructor() {
    this.hydrate();
    effect(() => {
      const style  = this.responseStyle();
      const name   = this.assistantNameRaw().trim();
      const voices = this.voices();
      if (!this.hydrated) return;
      void Preferences.set({ key: STYLE_KEY,      value: style });
      void Preferences.set({ key: NAME_KEY,        value: name });
      void Preferences.set({ key: VOICES_KEY,      value: JSON.stringify(voices) });
    });
  }

  setAssistantName(name: string): void {
    this.assistantNameRaw.set(name.replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH));
  }

  setVoice(lang: string, voiceURI: string | null): void {
    this.voices.update(v => {
      const next = { ...v };
      if (voiceURI) next[lang] = voiceURI;
      else delete next[lang];
      return next;
    });
  }

  private async hydrate(): Promise<void> {
    try {
      const [{ value: style }, { value: name }, { value: voices }] = await Promise.all([
        Preferences.get({ key: STYLE_KEY }),
        Preferences.get({ key: NAME_KEY }),
        Preferences.get({ key: VOICES_KEY }),
      ]);
      if (voices) this.voices.set(JSON.parse(voices));
      if (style === 'concise' || style === 'balanced' || style === 'detailed') this.responseStyle.set(style);
      if (name) this.assistantNameRaw.set(name);
    } catch {
      /* ignore */
    } finally {
      this.hydrated = true;
    }
  }
}

const NOT_NAMES = new Set([
  'something', 'anything', 'else', 'what', 'that', 'this', 'it', 'now', 'please', 'maybe', 'later', 'back',
  'algo', 'otro', 'otra', 'como', 'cómo', 'eso', 'esto', 'ahora', 'después', 'luego',
]);

/** Spots "call yourself Nova" / "your name is Nova" / "te llamaré Nova" /
 *  "llámate Nova" in a user message and returns the name, or null. Questions
 *  ("what's your name?", "¿cómo te llamas?") don't match. */
export function detectRename(text: string): string | null {
  const patterns = [
    /\b(?:call yourself|i(?:'|’)ll call you|i will call you|i(?:'|’)m going to call you|from now on you(?:'|’)re|your name is(?: now)?|your new name is|rename yourself(?: to)?|you(?:'|’)re called|you are called|go by)\s+["“'‘]?([\p{L}][\p{L}\p{N}'’-]{0,23})/iu,
    /(?:te llamar[ée]|te voy a llamar|llámate|llamate|te vas a llamar|tu nombre (?:es|será|sera|ahora es)|tu nuevo nombre es|a partir de ahora te llamas|ahora te llamas)\s+["“'‘]?([\p{L}][\p{L}\p{N}'’-]{0,23})/iu,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (!m) continue;
    const name = m[1].replace(/['’-]+$/, '');
    if (NOT_NAMES.has(name.toLowerCase())) continue;
    return name[0].toUpperCase() + name.slice(1);
  }
  return null;
}
