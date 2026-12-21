import type { ChatMessage, Peer, Segment } from '@acidify/cecilia-plugin-sdk/model';
import type { RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';

import { type ChatExcerpt, type ChatImage, type ChatLine, imageMark, type Settings } from './protocol.ts';

type ImageSegment = Extract<Segment, { type: 'image' }>;

/** A message before it is known which pictures the model gets: its text, and each picture it may be shown, in place. */
interface Draft {
  name: string;
  me: boolean;
  pieces: (string | ImageSegment)[];
}

/** A segment as the model reads it. What it is not shown becomes a placeholder; notices say nothing. */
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

/**
 * The message as a draft, or nothing for one that says nothing or never reached the chat. A reply names what it
 * answers; a picture quoted there stays a placeholder, the message it stands in being close by as a rule.
 */
function draftOf(message: ChatMessage, shown: (image: ImageSegment) => boolean): Draft[] {
  if (message.status === 'recalled' || message.status === 'failed') return [];
  const pieces = message.segments.map((segment) => {
    if (segment.type === 'image' && shown(segment)) return segment;
    let text = segmentText(segment);
    if (segment.type === 'reply') {
      const quoted = segment.segments.map(segmentText).join('').replace(/\s+/g, ' ').trim().slice(0, 40);
      text = `（回复 ${segment.senderName || '某人'}${quoted ? `：${quoted}` : ''}）`;
    }
    // The mark is the plugin's to place.
    return text.replaceAll(imageMark, '');
  });
  if (!pieces.some((piece) => typeof piece !== 'string' || piece.trim())) return [];
  return [{ name: message.sender.name || String(message.sender.uin), me: message.outgoing, pieces }];
}

/** The draft as one line of text, with the pictures that have an address marked in it. */
function lineOf({ name, me, pieces }: Draft, urls: Map<ImageSegment, string>): ChatLine {
  const images: ChatImage[] = [];
  const text = pieces
    .map((piece) => {
      if (typeof piece === 'string') return piece;
      const url = urls.get(piece);
      if (!url) return segmentText(piece);
      images.push({ id: piece.fileId, url });
      return segmentText(piece) + imageMark;
    })
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  return { name, me, text, images };
}

/**
 * The newest lines of a chat, with the newest of its pictures when the settings have the model see them. Cecilia hands
 * history out a page at a time, newest first, and asks the server for the newest page, so this is worth keeping while
 * nothing new has arrived.
 */
export async function loadChat(ctx: RendererExtensionContext, peer: Peer, settings: Settings): Promise<ChatExcerpt> {
  const { contextMessages, vision, visionStickers, maxImages } = settings;
  const shown = (image: ImageSegment) => vision && (visionStickers || image.subType !== 'sticker');
  let drafts: Draft[] = [];
  let cursor: number | null = null;
  do {
    const page = await ctx.chat.getMessages(peer, { cursor });
    drafts.unshift(...page.messages.flatMap((message) => draftOf(message, shown)));
    cursor = page.nextCursor;
  } while (cursor !== null && drafts.length < contextMessages);
  drafts = drafts.slice(-contextMessages);

  const pictures = drafts.flatMap(({ pieces }) => pieces.filter((piece) => typeof piece !== 'string'));
  const urls = new Map<ImageSegment, string>();
  await Promise.all(
    pictures.slice(Math.max(pictures.length - maxImages, 0)).map(async (image) => {
      // A picture Cecilia has no address for, as one its server no longer keeps, stays a placeholder.
      const url = await ctx.media.resolveUrl(image).catch(() => null);
      if (url) urls.set(image, url);
    }),
  );

  const conversation = await ctx.chat.getConversation(peer);
  return {
    title: conversation?.name ?? '',
    group: peer.scene === 'group',
    self: ctx.account.getSelf()?.nickname ?? '',
    lines: drafts.map((draft) => lineOf(draft, urls)),
  };
}
