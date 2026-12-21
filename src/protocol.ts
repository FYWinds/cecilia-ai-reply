// What the two halves of the plugin agree on: the settings, and what the page sends to and gets from the main process.

/** Which wire protocol the configured model server speaks. */
export type ApiProtocol = 'openai-chat-completions' | 'openai-responses' | 'anthropic-messages' | 'google-generative-ai';

/**
 * The plugin's config: the fields of the settings form, plus what the panel remembers. The API key is not among them:
 * Cecilia keeps it encrypted, for the main process alone.
 */
export type Settings = {
  protocol: ApiProtocol;
  baseUrl: string;
  model: string;
  /** The folder of the prompt files; empty for the one Cecilia keeps for the plugin. */
  promptDir: string;
  count: number;
  contextMessages: number;
  temperature: number;
  maxTokens: number;
  thinking: boolean;
  timeoutSeconds: number;
  /** Whether the model is shown the pictures of the chat. */
  vision: boolean;
  /** Whether stickers are among the pictures shown. */
  visionStickers: boolean;
  /** How many pictures one round shows at most; the newest ones. */
  maxImages: number;
  /** The persona card picked last in the panel; empty for none. */
  persona: string;
};

/**
 * Whether the model server can be asked: `ready` when it answers, `loading` when it is there but turns requests down
 * (as while it loads its model), `denied` when it turns the API key down, `down` when nothing answers at its address.
 */
export type ModelState = 'ready' | 'loading' | 'denied' | 'down';

/** Stands in a line's text right after the placeholder of each picture the model is shown. */
export const imageMark = '\uFFFC';

/** A picture of the chat for the model to see. */
export interface ChatImage {
  /** Cecilia's id of the file, the same for as long as the message is. */
  id: string;
  /** Where to download it; good for a while only. */
  url: string;
}

/** One message of the chat as the model reads it. */
export interface ChatLine {
  name: string;
  /** Sent by the signed-in account. */
  me: boolean;
  /** Holds one `imageMark` for each of `images`, in their order. */
  text: string;
  images: ChatImage[];
}

/** The open chat, as much of it as the model is given. */
export interface ChatExcerpt {
  title: string;
  group: boolean;
  /** The signed-in account's nickname; empty when unknown. */
  self: string;
  /** Oldest first. */
  lines: ChatLine[];
}

/** Input of `generate`, which answers with the candidate replies. */
export interface GenerateInput {
  /** Name of a persona card; empty for none. */
  persona: string;
  /** What the user asks of this round of replies; empty for nothing. */
  hint: string;
  chat: ChatExcerpt;
}

/** What `generate` answers with: the candidate replies, or why there are none, in words for the user. */
export type GenerateOutput = { replies: string[] } | { failure: string };
