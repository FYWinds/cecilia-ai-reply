// Main-process half: reads the prompt files and talks to the model server, neither of which the sandboxed page may do.
// Settings and prompt files are read on every call, so a change applies to the next generation.
import { cp, readdir, readFile, stat } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';

import { defineMainPlugin } from '@acidify/cecilia-plugin-sdk/main';
import { shell } from 'electron';

import {
  type ChatImage,
  type GenerateInput,
  type GenerateOutput,
  imageMark,
  type ModelState,
  type Settings,
} from './protocol.ts';
import { completionText, parseReplies, repliesSchema } from './replies.ts';

/** How long the server gets to show it is there. A local one answers at once; without one, this is the whole wait. */
const probeTimeoutMs = 1000;

/** The largest picture the model is sent. A server scales pictures down itself, but has to be sent all of one first. */
const maxImageBytes = 10 * 1024 * 1024;

/** The first bytes of the picture formats model servers read, by MIME type; `?` stands for any byte. */
const imageSignatures = {
  'image/jpeg': '\xFF\xD8\xFF',
  'image/png': '\x89PNG',
  'image/gif': 'GIF8',
  'image/webp': 'RIFF????WEBP',
  'image/bmp': 'BM',
};

/** What the bytes are a picture of, by how they begin; nothing for what a model server would turn down. */
function imageType(bytes: Buffer): string | undefined {
  const head = bytes.toString('latin1', 0, 12);
  for (const [type, signature] of Object.entries(imageSignatures)) {
    if ([...signature].every((byte, index) => byte === '?' || byte === head[index])) return type;
  }
  return undefined;
}

/**
 * Why a call has nothing to give, in words for the user. It goes back as a value: Cecilia replaces the message of
 * whatever a handler throws with a generic one, and logs it as an error.
 */
class Failure extends Error {}

export default defineMainPlugin({
  activate(ctx) {
    const settings = () => ctx.config.get<Settings>();
    const endpoint = (path: string) => `${settings().baseUrl.replace(/\/+$/, '')}${path}`;

    /** The API key as OpenAI-style servers take it; nothing without one. */
    const authorization = async (): Promise<Record<string, string>> => {
      const key = await ctx.secrets.get('apiKey');
      return key ? { authorization: `Bearer ${key}` } : {};
    };

    /**
     * The folder of the prompt files: the one the settings name, else one Cecilia keeps for the plugin, which starts
     * out as a copy of the prompts the plugin comes with. One look at a time, so nothing reads a half-made folder.
     */
    let seeding: Promise<unknown> | undefined;
    const promptDir = async () => {
      const named = settings().promptDir;
      if (named) return named;
      const dir = join(ctx.cache.dir, 'prompts');
      seeding ??= stat(dir)
        .catch(() => cp(join(import.meta.dirname, 'prompts'), dir, { recursive: true }))
        .finally(() => {
          seeding = undefined;
        });
      try {
        await seeding;
      } catch {
        throw new Failure(`建不了提示词文件夹 ${dir}`);
      }
      return dir;
    };

    const readPrompt = async (dir: string, file: string) => {
      const path = join(dir, file);
      try {
        return (await readFile(path, 'utf8')).trim();
      } catch {
        throw new Failure(`读不到 ${path}，检查插件设置里的提示词文件夹`);
      }
    };

    /** The picture as a data URL; nothing for one that cannot be had, is no picture a model reads, or is too large. */
    const download = async ({ url }: ChatImage, signal: AbortSignal) => {
      try {
        // Cecilia's fetch takes no data URL, which is what its mock account gives for a picture.
        const response = await (url.startsWith('data:') ? fetch(url, { signal }) : ctx.net.fetch(url, { signal }));
        if (!response.ok) {
          await response.body?.cancel();
          return undefined;
        }
        const bytes = Buffer.from(await response.arrayBuffer());
        const type = imageType(bytes);
        return type && bytes.length <= maxImageBytes ? `data:${type};base64,${bytes.toString('base64')}` : undefined;
      } catch {
        return undefined;
      }
    };

    // The pictures of the last round, by id: the next round is as a rule about the same stretch of the same chat.
    let pictures = new Map<string, string>();

    /** Asks the model for replies to a chat. The chat goes to the configured server and nowhere else. */
    const generate = async ({ persona, hint, chat }: GenerateInput, cancelled: AbortSignal) => {
      const { count, model, temperature, maxTokens, thinking, timeoutSeconds } = settings();
      const dir = await promptDir();
      const [prompt, card] = await Promise.all([
        readPrompt(dir, 'system-prompt.md'),
        persona ? readPrompt(dir, join('personas', `${persona}.md`)) : '',
      ]);
      const system = [
        prompt,
        card && `# 人设\n\n写回复时扮演下面这个人设：\n\n${card}`,
        `# 输出格式\n\n只输出一个 JSON 对象：{"replies": ["…"]}，replies 里是 ${count} 个字符串，每个字符串是一条回复。不要输出其它任何内容。`,
      ]
        .filter(Boolean)
        .join('\n\n');

      // Downloading the pictures is part of the wait the user is promised an end to.
      const signal = AbortSignal.any([cancelled, AbortSignal.timeout(timeoutSeconds * 1000)]);
      const images = chat.lines.flatMap((line) => line.images);
      const loaded = await Promise.all(
        images.map(async (image) => [image.id, pictures.get(image.id) ?? (await download(image, signal))] as const),
      );
      pictures = new Map(loaded.filter((entry): entry is [string, string] => entry[1] !== undefined));

      const transcript = chat.lines.map((line) => `${line.me ? '我' : line.name}：${line.text}`).join('\n');

      /** What the user message holds: its text, cut where a picture of `shown` stands, with the picture there. */
      const content = (shown: Map<string, string>) => {
        const user = [
          `${chat.group ? '群聊' : '私聊'}：${chat.title}`,
          chat.self && `我的昵称：${chat.self}`,
          shown.size > 0 && '聊天记录里有些 [图片]、[动画表情] 后面附了图，那就是那条消息里的图；没附图的你看不到。',
          `聊天记录（从旧到新）：\n${transcript || '（还没有消息）'}`,
          hint && `这次的额外要求：${hint}`,
          `请以我的身份写 ${count} 条候选回复。`,
        ]
          .filter(Boolean)
          .join('\n\n');
        const parts: ({ type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } })[] = [];
        let text = '';
        for (const [index, piece] of user.split(imageMark).entries()) {
          if (index > 0) {
            const picture = shown.get(images[index - 1]?.id ?? '');
            if (picture) {
              parts.push({ type: 'text', text }, { type: 'image_url', image_url: { url: picture } });
              text = '';
            }
          }
          text += piece;
        }
        if (parts.length === 0) return text;
        if (text) parts.push({ type: 'text', text });
        return parts;
      };

      const headers = { 'content-type': 'application/json', ...(await authorization()) };
      const complete = async (shown: Map<string, string>) => {
        try {
          return await ctx.net.fetch(endpoint('/chat/completions'), {
            method: 'POST',
            headers,
            body: JSON.stringify({
              ...(model ? { model } : {}),
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: content(shown) },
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
            signal,
          });
        } catch {
          if (cancelled.aborted) throw new Failure('已取消');
          if (signal.aborted) throw new Failure(`模型 ${timeoutSeconds} 秒内没有答复`);
          throw new Failure('连不上模型服务');
        }
      };

      let response = await complete(pictures);
      if (response.status === 400 && pictures.size > 0) {
        // One picture the server cannot read, or a model that takes none, fails the whole request.
        ctx.logger.warn(`Asking again without the pictures, turned down with: ${(await response.text()).slice(0, 200)}`);
        response = await complete(new Map());
      }
      if (response.status === 401 || response.status === 403) {
        await response.body?.cancel();
        throw new Failure('模型服务不认这个 API key，检查插件设置');
      }
      if (!response.ok) throw new Failure(`模型服务返回 ${response.status}：${(await response.text()).slice(0, 200)}`);
      const answer = completionText(await response.json());
      const replies = parseReplies(answer);
      if (replies.length < count) {
        // The whole answer as a rule: its end tells whether it was cut short or went off the schema.
        ctx.logger.warn(`Wanted ${count} replies, read ${replies.length} from: ${JSON.stringify(answer.slice(0, 1500))}`);
      }
      if (replies.length === 0) throw new Failure('模型没有给出可用的回复');
      return replies;
    };

    ctx.rpc.handle('status', async (): Promise<ModelState> => {
      try {
        const response = await ctx.net.fetch(endpoint('/models'), {
          headers: await authorization(),
          signal: AbortSignal.timeout(probeTimeoutMs),
        });
        await response.body?.cancel();
        if (response.status === 401 || response.status === 403) return 'denied';
        return response.ok ? 'ready' : 'loading';
      } catch {
        return 'down';
      }
    });

    /** The persona cards: one Markdown file each, named after the persona. A missing folder means there are none. */
    ctx.rpc.handle('personas', async () => {
      const files = await promptDir()
        .then((dir) => readdir(join(dir, 'personas')))
        .catch(() => []);
      return files
        .filter((file) => extname(file).toLowerCase() === '.md')
        .map((file) => parse(file).name)
        .sort((a, b) => a.localeCompare(b, 'zh-CN'));
    });

    // One generation at a time: the panel shows a single round of replies, and a local server works through requests
    // one by one, so a round nobody waits for any more would only hold up the next.
    let running: AbortController | undefined;
    ctx.subscriptions.add(() => running?.abort());

    ctx.rpc.handle<GenerateInput, GenerateOutput>('generate', async (input, signal) => {
      running?.abort();
      const own = new AbortController();
      running = own;
      try {
        return { replies: await generate(input, AbortSignal.any([signal, own.signal])) };
      } catch (error) {
        if (error instanceof Failure) return { failure: error.message };
        throw error;
      } finally {
        if (running === own) running = undefined;
      }
    });

    ctx.rpc.handle('cancel', () => running?.abort());

    /** Answers with what went wrong; empty when the folder opened. */
    ctx.rpc.handle('openPromptDir', async () => {
      try {
        const dir = await promptDir();
        return (await shell.openPath(dir)) ? `打不开 ${dir}` : '';
      } catch (error) {
        if (error instanceof Failure) return error.message;
        throw error;
      }
    });
  },
});
