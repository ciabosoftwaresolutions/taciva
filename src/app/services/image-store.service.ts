import { Injectable, signal } from '@angular/core';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { uid } from '../models';

const DIR = 'taciva/images';

/**
 * Generated images live as PNG files in the app's private data directory —
 * never inlined into chats.json, which would balloon with base64. Messages
 * store only the relative path; `src()` resolves it to something an <img>
 * can load (a capacitor:// file URL natively, a data: URL on web).
 */
@Injectable({ providedIn: 'root' })
export class ImageStoreService {
  private readonly urls = signal<Record<string, string>>({});
  private readonly pending = new Set<string>();

  /** Saves a base64 PNG and returns its relative path. */
  async save(base64Png: string): Promise<string> {
    const path = `${DIR}/${uid()}.png`;
    await Filesystem.writeFile({ path, data: base64Png, directory: Directory.Data, recursive: true });
    return path;
  }

  /** Display URL for a stored image, or '' while it's still resolving. */
  src(path: string): string {
    const known = this.urls()[path];
    if (known !== undefined) return known;
    if (!this.pending.has(path)) {
      this.pending.add(path);
      void this.resolve(path);
    }
    return '';
  }

  /** A file:// URI the native share sheet can attach. */
  async fileUri(path: string): Promise<string> {
    return (await Filesystem.getUri({ path, directory: Directory.Data })).uri;
  }

  async remove(paths: string[]): Promise<void> {
    await Promise.all(
      paths.map(path => Filesystem.deleteFile({ path, directory: Directory.Data }).catch(() => {})),
    );
  }

  private async resolve(path: string): Promise<void> {
    let url = '';
    try {
      if (Capacitor.isNativePlatform()) {
        url = Capacitor.convertFileSrc(await this.fileUri(path));
      } else {
        const { data } = await Filesystem.readFile({ path, directory: Directory.Data });
        url = `data:image/png;base64,${data}`;
      }
    } catch {
      /* missing file — render nothing */
    }
    this.urls.update(u => ({ ...u, [path]: url }));
    this.pending.delete(path);
  }
}
