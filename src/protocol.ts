// What the two halves of the plugin agree on: the settings, and what the page sends to and gets from the main process.

/** The plugin's config: the fields of the settings form, plus what the panel remembers. */
export type Settings = {
  baseUrl: string;
  model: string;
  promptDir: string;
  count: number;
  contextMessages: number;
  temperature: number;
  maxTokens: number;
  thinking: boolean;
  timeoutSeconds: number;
  /** The persona card picked last in the panel; empty for none. */
  persona: string;
};

/**
 * Whether the model server can be asked: `ready` when it answers, `loading` when it is there but turns requests down
 * (as while it loads its model), `down` when nothing answers at its address.
 */
export type ModelState = 'ready' | 'loading' | 'down';

/** One message of the chat as the model reads it. */
export interface ChatLine {
  name: string;
  /** Sent by the signed-in account. */
  me: boolean;
  text: string;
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
