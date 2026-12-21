// Wire-protocol adapters for OpenAI Chat Completions, OpenAI Responses, Anthropic Messages, and Google Generative AI.
import type { ApiProtocol, Settings } from './protocol.ts';
import { anthropicRepliesSchema, completionText, googleRepliesSchema, repliesSchema } from './replies.ts';

/** Current Anthropic REST API version header required by `/v1/messages` and `/v1/models`. */
const anthropicVersion = '2023-06-01';

/** A downloaded chat picture in raw base64 form so each protocol can wrap it in its own wire shape. */
export interface ImageData {
  mediaType: string;
  base64: string;
}

/** One piece of the user turn: either text or a picture standing right after its placeholder. */
export type ContentPart = { type: 'text'; text: string } | { type: 'image'; image: ImageData };

export interface GenerationRequest {
  system: string;
  parts: ContentPart[];
  count: number;
}

export interface HttpRequest {
  url: string;
  headers: Record<string, string>;
  body?: string;
}

/** Raised when a protocol cannot form a valid request from the current settings (e.g. Google without a model name). */
export class ConfigError extends Error {}

const supportedImages: Record<ApiProtocol, ReadonlySet<string>> = {
  'openai-chat-completions': new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/bmp']),
  'openai-responses': new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
  'anthropic-messages': new Set(['image/jpeg', 'image/png', 'image/gif', 'image/webp']),
  'google-generative-ai': new Set(['image/jpeg', 'image/png', 'image/webp']),
};

/** Falls back to `openai-chat-completions` when older persisted settings do not yet carry a `protocol` field. */
export function normalizeProtocol(value: unknown): ApiProtocol {
  switch (value) {
    case 'openai-chat-completions':
    case 'openai-responses':
    case 'anthropic-messages':
    case 'google-generative-ai':
      return value;
    default:
      return 'openai-chat-completions';
  }
}

/** Whether the selected protocol accepts a picture of the given MIME type. */
export function supportsImageType(protocol: ApiProtocol, mediaType: string): boolean {
  return supportedImages[protocol].has(mediaType);
}

/**
 * How long the status probe waits for the server to answer. A local server answers at once; a remote cloud endpoint
 * behind TLS or a proxy needs a few seconds so it is not falsely reported down.
 */
export function probeTimeoutMs(baseUrl: string): number {
  try {
    const { hostname } = new URL(baseUrl);
    if (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1' || hostname === '[::1]') {
      return 1000;
    }
  } catch {
    // Malformed URL fails immediately when fetched.
  }
  return 5000;
}

function stripTrailingSlashes(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function anthropicRoot(baseUrl: string): string {
  const base = stripTrailingSlashes(baseUrl);
  return /\/v\d+$/i.test(base) ? base : `${base}/v1`;
}

function googleRoot(baseUrl: string): string {
  const base = stripTrailingSlashes(baseUrl);
  return /\/v\d+(?:alpha|beta)?$/i.test(base) ? base : `${base}/v1beta`;
}

function dataUrl(image: ImageData): string {
  return `data:${image.mediaType};base64,${image.base64}`;
}

function authHeaders(protocol: ApiProtocol, apiKey: string | undefined): Record<string, string> {
  switch (protocol) {
    case 'openai-chat-completions':
    case 'openai-responses':
      return apiKey ? { authorization: `Bearer ${apiKey}` } : {};
    case 'anthropic-messages':
      return {
        'anthropic-version': anthropicVersion,
        ...(apiKey ? { 'x-api-key': apiKey } : {}),
      };
    case 'google-generative-ai':
      return apiKey ? { 'x-goog-api-key': apiKey } : {};
  }
}

/** Whether an HTTP error response means the server turned down the configured API key. */
export function isAuthError(protocol: ApiProtocol, status: number, bodyText = ''): boolean {
  if (status === 401 || status === 403) return true;
  // Google returns 400 with API_KEY_INVALID when an invalid x-goog-api-key is sent.
  return protocol === 'google-generative-ai' && status === 400 && /API_KEY_INVALID|API key not valid/i.test(bodyText);
}

/** Builds the lightweight GET request used to check whether the configured server is reachable and accepts the key. */
export function probeRequest(
  settings: Pick<Settings, 'protocol' | 'baseUrl'>,
  apiKey: string | undefined,
): HttpRequest {
  const protocol = normalizeProtocol(settings.protocol);
  const headers = authHeaders(protocol, apiKey);
  switch (protocol) {
    case 'openai-chat-completions':
    case 'openai-responses':
      return { url: `${stripTrailingSlashes(settings.baseUrl)}/models`, headers };
    case 'anthropic-messages':
      return { url: `${anthropicRoot(settings.baseUrl)}/models`, headers };
    case 'google-generative-ai':
      return { url: `${googleRoot(settings.baseUrl)}/models`, headers };
  }
}

/** Matches OpenAI reasoning model families that accept `reasoning.effort` and reject `temperature`. */
function isOpenAiReasoningModel(model: string): boolean {
  return /(?:^|\/)(?:o[134](?:[-.]|$)|gpt-5(?!-chat)(?:[-.]|$)|codex(?:[-.]|$))/i.test(model.trim());
}

/**
 * Maps the plugin's `thinking` toggle to Gemini's generation-specific `thinkingConfig`.
 * Gemini 2.5 uses `thinkingBudget` (and Pro rejects `0`), Gemini 3+ uses `thinkingLevel`, and older models reject
 * `thinkingConfig` altogether.
 */
function googleThinkingConfig(modelId: string, thinking: boolean): Record<string, unknown> | undefined {
  const isPro = /\bpro\b/i.test(modelId);
  if (/gemini-(?:[3-9]|[1-9]\d)(?:[.-]|$)/i.test(modelId)) {
    return thinking ? undefined : { thinkingLevel: isPro ? 'LOW' : 'MINIMAL' };
  }
  if (/gemini-2\.5/i.test(modelId)) {
    return thinking ? { thinkingBudget: -1 } : { thinkingBudget: isPro ? 128 : 0 };
  }
  return undefined;
}

function toOpenAiChatContent(parts: ContentPart[]) {
  if (parts.every((part) => part.type === 'text')) {
    return parts.map((part) => part.text).join('');
  }
  return parts.map((part) =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : { type: 'image_url', image_url: { url: dataUrl(part.image) } },
  );
}

function toOpenAiResponsesContent(parts: ContentPart[]) {
  return parts.map((part) =>
    part.type === 'text'
      ? { type: 'input_text', text: part.text }
      : { type: 'input_image', image_url: dataUrl(part.image) },
  );
}

function toAnthropicContent(parts: ContentPart[]) {
  if (parts.every((part) => part.type === 'text')) {
    return parts.map((part) => part.text).join('');
  }
  return parts.map((part) =>
    part.type === 'text'
      ? { type: 'text', text: part.text }
      : {
          type: 'image',
          source: { type: 'base64', media_type: part.image.mediaType, data: part.image.base64 },
        },
  );
}

function toGoogleParts(parts: ContentPart[]) {
  return parts.map((part) =>
    part.type === 'text'
      ? { text: part.text }
      : { inlineData: { mimeType: part.image.mediaType, data: part.image.base64 } },
  );
}

/** Builds the POST request that asks the model server for structured candidate replies. */
export function buildGenerateRequest(
  settings: Pick<Settings, 'protocol' | 'baseUrl' | 'model' | 'temperature' | 'maxTokens' | 'thinking'>,
  apiKey: string | undefined,
  { system, parts, count }: GenerationRequest,
): HttpRequest {
  const protocol = normalizeProtocol(settings.protocol);
  const model = settings.model.trim();
  const { temperature, maxTokens, thinking } = settings;
  const headers = { 'content-type': 'application/json', ...authHeaders(protocol, apiKey) };

  switch (protocol) {
    case 'openai-chat-completions':
      return {
        url: `${stripTrailingSlashes(settings.baseUrl)}/chat/completions`,
        headers,
        body: JSON.stringify({
          ...(model ? { model } : {}),
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: toOpenAiChatContent(parts) },
          ],
          temperature,
          max_tokens: maxTokens,
          // Where llama.cpp-style servers read it; they ignore a top-level `enable_thinking`.
          chat_template_kwargs: { enable_thinking: thinking },
          response_format: {
            type: 'json_schema',
            json_schema: { name: 'replies', strict: true, schema: repliesSchema(count) },
          },
          stream: false,
        }),
      };

    case 'openai-responses':
      return {
        url: `${stripTrailingSlashes(settings.baseUrl)}/responses`,
        headers,
        body: JSON.stringify({
          ...(model ? { model } : {}),
          instructions: system,
          input: [{ role: 'user', content: toOpenAiResponsesContent(parts) }],
          max_output_tokens: maxTokens,
          ...(isOpenAiReasoningModel(model)
            ? { reasoning: { effort: thinking ? 'medium' : 'low' } }
            : { temperature }),
          text: {
            format: {
              type: 'json_schema',
              name: 'replies',
              strict: true,
              schema: repliesSchema(count),
            },
          },
          store: false,
          stream: false,
        }),
      };

    case 'anthropic-messages': {
      // Extended thinking requires budget_tokens >= 1024 and max_tokens > budget_tokens (leaving room for the JSON).
      const enableThinking = thinking && maxTokens >= 1536;
      const budgetTokens = Math.min(4096, maxTokens - 512, Math.max(1024, Math.floor(maxTokens / 2)));
      return {
        url: `${anthropicRoot(settings.baseUrl)}/messages`,
        headers,
        body: JSON.stringify({
          ...(model ? { model } : {}),
          system,
          messages: [{ role: 'user', content: toAnthropicContent(parts) }],
          max_tokens: maxTokens,
          // Anthropic rejects temperature != 1 while extended thinking is enabled, and caps temperature at 1.
          ...(enableThinking
            ? { thinking: { type: 'enabled', budget_tokens: budgetTokens } }
            : { temperature: Math.min(Math.max(temperature, 0), 1) }),
          output_config: {
            format: {
              type: 'json_schema',
              schema: anthropicRepliesSchema(count),
            },
          },
          stream: false,
        }),
      };
    }

    case 'google-generative-ai': {
      const modelId = model.replace(/^models\//, '');
      if (!modelId) throw new ConfigError('使用 Google Generative AI 协议时，请在插件设置里填写模型名');
      const thinkingConfig = googleThinkingConfig(modelId, thinking);
      return {
        url: `${googleRoot(settings.baseUrl)}/models/${encodeURIComponent(modelId)}:generateContent`,
        headers,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: toGoogleParts(parts) }],
          generationConfig: {
            temperature,
            maxOutputTokens: maxTokens,
            responseMimeType: 'application/json',
            responseSchema: googleRepliesSchema(count),
            ...(thinkingConfig ? { thinkingConfig } : {}),
          },
        }),
      };
    }
  }
}

function responsesText(body: unknown): string {
  if (!body || typeof body !== 'object') return '';
  if ('output' in body && Array.isArray(body.output)) {
    const chunks: string[] = [];
    for (const item of body.output) {
      if (!item || typeof item !== 'object') continue;
      if ('type' in item && item.type !== 'message') continue;
      if (!('content' in item) || !Array.isArray(item.content)) continue;
      for (const part of item.content) {
        if (!part || typeof part !== 'object' || !('text' in part) || typeof part.text !== 'string') continue;
        if ('type' in part && part.type !== 'output_text' && part.type !== 'text') continue;
        chunks.push(part.text);
      }
    }
    if (chunks.length > 0) return chunks.join('');
  }
  if ('output_text' in body && typeof body.output_text === 'string') return body.output_text;
  return '';
}

function anthropicText(body: unknown): string {
  if (!body || typeof body !== 'object' || !('content' in body) || !Array.isArray(body.content)) return '';
  return body.content
    .filter(
      (block): block is { type: 'text'; text: string } =>
        Boolean(block) &&
        typeof block === 'object' &&
        'type' in block &&
        block.type === 'text' &&
        'text' in block &&
        typeof block.text === 'string',
    )
    .map((block) => block.text)
    .join('');
}

function googleText(body: unknown): string {
  if (!body || typeof body !== 'object' || !('candidates' in body) || !Array.isArray(body.candidates)) return '';
  const candidate: unknown = body.candidates[0];
  if (!candidate || typeof candidate !== 'object' || !('content' in candidate)) return '';
  const { content } = candidate;
  if (!content || typeof content !== 'object' || !('parts' in content) || !Array.isArray(content.parts)) return '';
  return content.parts
    .filter(
      (part): part is { text: string; thought?: unknown } =>
        Boolean(part) &&
        typeof part === 'object' &&
        'text' in part &&
        typeof part.text === 'string' &&
        (!('thought' in part) || part.thought !== true),
    )
    .map((part) => part.text)
    .join('');
}

/** Extracts the assistant's text answer from a decoded response body for the active protocol. */
export function extractText(protocol: ApiProtocol, body: unknown): string {
  switch (protocol) {
    case 'openai-chat-completions':
      return completionText(body);
    case 'openai-responses':
      return responsesText(body);
    case 'anthropic-messages':
      return anthropicText(body);
    case 'google-generative-ai':
      return googleText(body);
  }
}
