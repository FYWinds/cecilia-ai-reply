// Main-process half: reads the prompt files and talks to the model server, neither of which the sandboxed page may do.
// Settings and prompt files are read on every call, so a change applies to the next generation.
import { readdir, readFile } from 'node:fs/promises';
import { extname, join, parse } from 'node:path';

import { defineMainPlugin } from '@acidify/cecilia-plugin-sdk/main';
import { shell } from 'electron';

import type { GenerateInput, GenerateOutput, ModelState, Settings } from './protocol.ts';
import { completionText, parseReplies, repliesSchema } from './replies.ts';

/** How long the server gets to show it is there. A local one answers at once; without one, this is the whole wait. */
const probeTimeoutMs = 1000;

/**
 * Why a call has nothing to give, in words for the user. It goes back as a value: Cecilia replaces the message of
 * whatever a handler throws with a generic one, and logs it as an error.
 */
class Failure extends Error {}

export default defineMainPlugin({
  activate(ctx) {
    const settings = () => ctx.config.get<Settings>();
    const endpoint = (path: string) => `${settings().baseUrl.replace(/\/+$/, '')}${path}`;

    const readPrompt = async (file: string) => {
      const path = join(settings().promptDir, file);
      try {
        return (await readFile(path, 'utf8')).trim();
      } catch {
        throw new Failure(`读不到 ${path}，检查插件设置里的提示词文件夹`);
      }
    };

    /** Asks the model for replies to a chat. The chat goes to the configured server and nowhere else. */
    const generate = async ({ persona, hint, chat }: GenerateInput, cancelled: AbortSignal) => {
      const { count, model, temperature, maxTokens, thinking, timeoutSeconds } = settings();
      const [prompt, card] = await Promise.all([
        readPrompt('system-prompt.md'),
        persona ? readPrompt(join('personas', `${persona}.md`)) : '',
      ]);
      const system = [
        prompt,
        card && `# 人设\n\n写回复时扮演下面这个人设：\n\n${card}`,
        `# 输出格式\n\n只输出一个 JSON 对象：{"replies": ["…"]}，replies 里是 ${count} 个字符串，每个字符串是一条回复。不要输出其它任何内容。`,
      ]
        .filter(Boolean)
        .join('\n\n');
      const transcript = chat.lines.map((line) => `${line.me ? '我' : line.name}：${line.text}`).join('\n');
      const user = [
        `${chat.group ? '群聊' : '私聊'}：${chat.title}`,
        chat.self && `我的昵称：${chat.self}`,
        `聊天记录（从旧到新）：\n${transcript || '（还没有消息）'}`,
        hint && `这次的额外要求：${hint}`,
        `请以我的身份写 ${count} 条候选回复。`,
      ]
        .filter(Boolean)
        .join('\n\n');

      const timeout = AbortSignal.timeout(timeoutSeconds * 1000);
      let response: Response;
      try {
        response = await ctx.net.fetch(endpoint('/chat/completions'), {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            ...(model ? { model } : {}),
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: user },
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
          signal: AbortSignal.any([cancelled, timeout]),
        });
      } catch {
        if (timeout.aborted) throw new Failure(`模型 ${timeoutSeconds} 秒内没有答复`);
        if (cancelled.aborted) throw new Failure('已取消');
        throw new Failure('连不上本地模型');
      }
      if (!response.ok) throw new Failure(`模型服务返回 ${response.status}：${(await response.text()).slice(0, 200)}`);
      const content = completionText(await response.json());
      const replies = parseReplies(content);
      if (replies.length < count) {
        // The whole answer as a rule: its end tells whether it was cut short or went off the schema.
        ctx.logger.warn(`Wanted ${count} replies, read ${replies.length} from: ${JSON.stringify(content.slice(0, 1500))}`);
      }
      if (replies.length === 0) throw new Failure('模型没有给出可用的回复');
      return replies;
    };

    ctx.rpc.handle('status', async (): Promise<ModelState> => {
      try {
        const response = await ctx.net.fetch(endpoint('/models'), { signal: AbortSignal.timeout(probeTimeoutMs) });
        await response.body?.cancel();
        return response.ok ? 'ready' : 'loading';
      } catch {
        return 'down';
      }
    });

    /** The persona cards: one Markdown file each, named after the persona. A missing folder means there are none. */
    ctx.rpc.handle('personas', async () => {
      const files = await readdir(join(settings().promptDir, 'personas')).catch(() => []);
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
      const { promptDir } = settings();
      return (await shell.openPath(promptDir)) ? `打不开 ${promptDir}` : '';
    });
  },
});
