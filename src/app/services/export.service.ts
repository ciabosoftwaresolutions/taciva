import { Injectable, inject } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Chat } from '../models';
import { I18nService } from './i18n.service';
import { SettingsService } from './settings.service';

@Injectable({ providedIn: 'root' })
export class ExportService {
  private readonly i18n = inject(I18nService);
  private readonly settings = inject(SettingsService);

  toMarkdown(chat: Chat): string {
    const date = new Date(chat.createdAt).toLocaleString(this.i18n.lang());
    const body = chat.messages
      .filter(m => !m.failed)
      .map(m => `**${m.role === 'user' ? this.i18n.t('exportYou') : this.settings.assistantName()}:**\n${m.image ? `🖼️ _${this.i18n.t('imageAlt')}: ${m.text}_` : m.text}`)
      .join('\n\n');
    return `# ${chat.title}\n_${date} · ${this.i18n.t('exportFooter')}_\n\n${body}\n`;
  }

  /** Opens the system share sheet with the conversation as plain text. */
  async shareText(chat: Chat): Promise<void> {
    const text = this.toMarkdown(chat);
    if (Capacitor.isNativePlatform()) {
      await Share.share({ title: chat.title, text, dialogTitle: this.i18n.t('shareTitle') });
    } else if (navigator.share) {
      await navigator.share({ title: chat.title, text });
    } else {
      await navigator.clipboard.writeText(text);
    }
  }

  /** Writes the conversation to a .md file and hands it to the share sheet
   *  (Save to Files, Drive, email…). On web it downloads directly. */
  async exportFile(chat: Chat): Promise<void> {
    const text = this.toMarkdown(chat);
    const name = `${slug(chat.title)}-${new Date(chat.createdAt).toISOString().slice(0, 10)}.md`;

    if (!Capacitor.isNativePlatform()) {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      a.click();
      URL.revokeObjectURL(url);
      return;
    }

    const { uri } = await Filesystem.writeFile({
      path: name,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      data: text,
    });
    await Share.share({ title: chat.title, files: [uri], dialogTitle: this.i18n.t('exportTitle') });
  }
}

/** Saves a file into the cache and opens the share sheet (Save to Files,
 *  AirDrop, Mail…). On the web it downloads directly. */
export async function shareFile(name: string, data: Blob, dialogTitle: string): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(data);
    const a = Object.assign(document.createElement('a'), { href: url, download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return;
  }
  const { uri } = await Filesystem.writeFile({ path: name, directory: Directory.Cache, data: await toBase64(data) });
  await Share.share({ title: name, files: [uri], dialogTitle });
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'chat';
}
