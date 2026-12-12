import { Injectable, NgZone, inject, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Keyboard, KeyboardStyle } from '@capacitor/keyboard';

/**
 * iOS runs with Keyboard resize mode 'none' (see capacitor.config.ts): the
 * web view never shrinks, so nothing behind the keyboard's rounded corners
 * is ever black. Instead the keyboard height is published as `--kb` on
 * <html>, and the layout lifts only the composer — the fixed header stays
 * put and the flex message list absorbs the difference.
 *
 * Android keeps its default adjustResize (the window itself shrinks and the
 * system draws around the keyboard), so this is iOS-only.
 */
@Injectable({ providedIn: 'root' })
export class KeyboardService {
  private readonly zone = inject(NgZone);
  readonly height = signal(0);

  init(): void {
    if (Capacitor.getPlatform() !== 'ios') return;
    const set = (h: number) =>
      this.zone.run(() => {
        this.height.set(h);
        document.documentElement.style.setProperty('--kb', `${h}px`);
      });
    // "Will" events so the composer rises in step with the keyboard.
    void Keyboard.addListener('keyboardWillShow', info => set(info.keyboardHeight));
    void Keyboard.addListener('keyboardWillHide', () => set(0));
  }

  /** Mac: no on-screen keyboard, so the ‹ › Done bar would just sit over
   *  the bottom of the window whenever the message box has focus. */
  hideAccessoryBar(): void {
    if (Capacitor.getPlatform() !== 'ios') return;
    Keyboard.setAccessoryBarVisible({ isVisible: false }).catch(() => {});
  }

  /** Keeps the keyboard's own appearance in line with the app theme. */
  setDark(dark: boolean): void {
    if (Capacitor.getPlatform() !== 'ios') return;
    Keyboard.setStyle({ style: dark ? KeyboardStyle.Dark : KeyboardStyle.Light }).catch(() => {});
  }
}
