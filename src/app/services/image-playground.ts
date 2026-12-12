import { registerPlugin } from '@capacitor/core';

/** App-local native plugin (ios/App/App/ImagePlaygroundPlugin.swift) that
 *  presents Apple's Image Playground sheet. iOS only. */
export interface ImagePlaygroundPlugin {
  isAvailable(): Promise<{ available: boolean }>;
  /** Resolves with a base64 PNG, or `{ cancelled: true }` if the user closed the sheet. */
  create(options: { prompt?: string }): Promise<{ base64?: string; cancelled?: boolean }>;
}

export const ImagePlayground = registerPlugin<ImagePlaygroundPlugin>('ImagePlayground');
