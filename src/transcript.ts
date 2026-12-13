import type { ChatMessage, Peer, Segment } from '@acidify/cecilia-plugin-sdk/model';
import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';

import type { ChatExcerpt, ChatLine } from './protocol.ts';

/** A segment as the model reads it. What a text model cannot see becomes a placeholder; notices say nothing. */
function segmentText(segment: Segment): string {
  switch (segment.type) {
    case 'text':
      return segment.text;
    case 'markdown':
      return segment.content;
    case 'mention':
      return `${segment.name} `;
    case 'face':
    case 'market-face':
      return segment.summary || '[表情]';
    case 'image':
      return segment.subType === 'sticker' ? '[动画表情]' : '[图片]';
    case 'record':
      return '[语音]';
    case 'video':
      return '[视频]';
    case 'file':
      return `[文件：${segment.name}]`;
    case 'forward':
      return '[聊天记录]';
    case 'light-app': {
      try {
        const card: unknown = JSON.parse(segment.payload);
        if (card && typeof card === 'object' && 'prompt' in card && typeof card.prompt === 'string' && card.prompt) {
          return card.prompt;
        }
      } catch {
        // Not JSON: a card all the same.
      }
      return '[卡片]';
    }
    default:
      return '';
  }
}

/** A message as one line of text; a reply names what it answers. */
function messageText(message: ChatMessage): string {
  const parts = message.segments.map((segment) => {
    if (segment.type !== 'reply') return segmentText(segment);
    const quoted = segment.segments.map(segmentText).join('').replace(/\s+/g, ' ').trim().slice(0, 40);
    return `（回复 ${segment.senderName || '某人'}${quoted ? `：${quoted}` : ''}）`;
  });
  return parts.join('').replace(/\s+/g, ' ').trim();
}

/** The message as a line of the excerpt, or nothing for one that says nothing or never reached the chat. */
function lineOf(message: ChatMessage): ChatLine[] {
  if (message.status === 'recalled' || message.status === 'failed') return [];
  const text = messageText(message);
  return text ? [{ name: message.sender.name || String(message.sender.uin), me: message.outgoing, text }] : [];
}

/**
 * The newest `limit` lines of a chat. Cecilia hands history out a page at a time, newest first, and asks the server
 * for the newest page, so this is worth keeping while nothing new has arrived.
 */
export async function loadChat(ctx: RendererExtensionContext, peer: Peer, limit: number): Promise<ChatExcerpt> {
  const lines: ChatLine[] = [];
  let cursor: number | null = null;
  do {
    const page = await ctx.chat.getMessages(peer, { cursor });
    lines.unshift(...page.messages.flatMap(lineOf));
    cursor = page.nextCursor;
  } while (cursor !== null && lines.length < limit);
  const conversation = await ctx.chat.getConversation(peer);
  return {
    title: conversation?.name ?? '',
    group: peer.scene === 'group',
    self: ctx.account.getSelf()?.nickname ?? '',
    lines: lines.slice(-limit),
  };
}
