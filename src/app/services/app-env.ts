import { Capacitor, registerPlugin } from '@capacitor/core';

/** App-local native plugin (ios/App/App/ImagePlaygroundPlugin.swift). */
interface AppEnvPlugin {
  get(): Promise<{ mac: boolean }>;
}
const AppEnv = registerPlugin<AppEnvPlugin>('AppEnv');

/** True when the iOS app is running on an Apple Silicon Mac. On the web,
 *  a desktop browser counts as a Mac so the desktop layout can be previewed. */
export async function isMac(): Promise<boolean> {
  if (Capacitor.getPlatform() === 'ios') return AppEnv.get().then(r => r.mac).catch(() => false);
  if (!Capacitor.isNativePlatform()) return !matchMedia('(pointer: coarse)').matches;
  return false;
}

/** macOS shows iPhone/iPad apps at 77% of their size, which makes Taciva
 *  look zoomed out next to native Mac apps. Scaling the viewport (the way
 *  iOS zooms a page) brings it back up: the layout is `width ÷ zoom` CSS px
 *  wide and drawn at `zoom`×, so it still fills the window exactly — unlike
 *  WKWebView.pageZoom, which leaves 100dvh and fixed elements at the
 *  unzoomed size and pushes the bottom of the app out of the window.
 *  Re-applied whenever the window is resized. */
export function zoomViewport(zoom: number): void {
  const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta) return;
  const base = meta.content;
  const apply = () => {
    const vv = visualViewport;
    const deviceWidth = vv ? vv.width * vv.scale : innerWidth;
    const width = Math.round(deviceWidth / zoom);
    meta.content = `${base.replace(/(^|,)\s*(width|initial-scale|minimum-scale|maximum-scale)=[^,]*/g, '')}, width=${width}, initial-scale=${zoom}, minimum-scale=${zoom}, maximum-scale=${zoom}`
      .replace(/^,\s*/, '');
  };
  apply();
  let t: ReturnType<typeof setTimeout>;
  addEventListener('resize', () => { clearTimeout(t); t = setTimeout(apply, 120); });
}
