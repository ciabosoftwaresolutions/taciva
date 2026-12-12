import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Preferences } from '@capacitor/preferences';
import { StatusBar, Style } from '@capacitor/status-bar';
import { KeyboardService } from './keyboard.service';

export type ThemeMode = 'light' | 'dark' | 'system';

const THEME_KEY = 'taciva-theme';

@Injectable({ providedIn: 'root' })
export class ThemeService {
  readonly mode = signal<ThemeMode>('system');
  private readonly systemDark = signal(false);
  readonly isDark = computed(() => this.mode() === 'dark' || (this.mode() === 'system' && this.systemDark()));
  private hydrated = false;
  private readonly keyboard = inject(KeyboardService);

  constructor() {
    const mq = window.matchMedia?.('(prefers-color-scheme: dark)');
    if (mq) {
      this.systemDark.set(mq.matches);
      mq.addEventListener('change', e => this.systemDark.set(e.matches));
    }
    this.hydrate();
    effect(() => {
      const mode = this.mode();
      document.documentElement.dataset['theme'] = mode;
      if (this.hydrated) void Preferences.set({ key: THEME_KEY, value: mode });
    });
    effect(() => {
      const dark = this.isDark();
      this.keyboard.setDark(dark);
      if (Capacitor.isNativePlatform()) {
        StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {});
      }
    });
  }

  set(mode: ThemeMode): void {
    this.mode.set(mode);
  }

  private async hydrate(): Promise<void> {
    try {
      const { value } = await Preferences.get({ key: THEME_KEY });
      if (value === 'light' || value === 'dark' || value === 'system') this.mode.set(value);
    } catch {
      /* ignore */
    } finally {
      this.hydrated = true;
    }
  }
}
