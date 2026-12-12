export type Role = 'user' | 'assistant';

export interface Message {
  id: string;
  role: Role;
  text: string;
  at: number;
  /** Assistant turn that failed — rendered with a Retry affordance and
   *  never fed back to the model as context. */
  failed?: boolean;
  /** Assistant turn that is a generated image: path of the PNG relative to
   *  the app data directory (see ImageStoreService). */
  image?: string;
  /** User turn that asked for an image. Image turns are kept out of the
   *  text model's context — it can't see them and they only confuse it. */
  imagePrompt?: boolean;
}

export interface Chat {
  id: string;
  title: string;
  /** True once the model has written a proper title (otherwise `title` is
   *  just the opening message, clipped). */
  titled?: boolean;
  createdAt: number;
  updatedAt: number;
  messages: Message[];
}

export const uid = (): string =>
  Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
