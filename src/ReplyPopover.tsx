import type { Peer } from '@acidify/cecilia-plugin-sdk/model';
import type { ComposerToolbarContext, RendererExtensionContext } from '@acidify/cecilia-plugin-sdk/renderer';
import { Button, Popover, Select, Spinner, TextField, toast } from '@acidify/cecilia-plugin-sdk/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';

import { FolderIcon, RefreshIcon, SparklesIcon } from './icons.tsx';
import type { ChatExcerpt, GenerateInput, GenerateOutput, ModelState, Settings } from './protocol.ts';
import { loadChat } from './transcript.ts';

/** How often the model server is looked for while a composer is on screen; the button is dimmed by what is found. */
const statusIntervalMs = 5000;

/** The persona select's entry for no persona. A file name cannot hold a colon, so no card can take its place. */
const noPersona = ':none';

const unavailable = {
  loading: '模型还在加载',
  denied: '模型服务不认这个 API key',
  down: '连不上模型服务',
} satisfies Record<Exclude<ModelState, 'ready'>, string>;

interface ReplyPopoverProps {
  toolbar: ComposerToolbarContext;
  ctx: RendererExtensionContext;
}

/** The toolbar button and its panel of candidate replies. Picking one fills the composer; nothing is ever sent. */
export function ReplyPopover({ toolbar, ctx }: ReplyPopoverProps) {
  const { peer } = toolbar;
  const [open, setOpen] = useState(false);
  const [persona, setPersona] = useState(() => ctx.config.get<Settings>().persona);
  const [hint, setHint] = useState('');
  // Reading the chat asks Cecilia's server for its newest page, so one reading serves every round of an open panel
  // until a message comes, goes or is taken back.
  const excerpt = useRef<Promise<ChatExcerpt> | null>(null);

  const status = useQuery({
    queryKey: ctx.rpc.queryKey('status'),
    queryFn: () => ctx.rpc.query<ModelState>('status'),
    refetchInterval: statusIntervalMs,
    refetchOnWindowFocus: 'always',
  });
  const personas = useQuery({
    queryKey: ctx.rpc.queryKey('personas'),
    queryFn: () => ctx.rpc.query<string[]>('personas'),
    // The folder is read again each time the panel opens.
    enabled: open,
    staleTime: 0,
  });
  const generation = useMutation({
    /** The replies, or null when there is no model to ask: nothing is generated then, and nothing waits. */
    mutationFn: async (asked: { persona: string; hint: string }): Promise<string[] | null> => {
      const probe = await status.refetch();
      if (probe.error) throw probe.error;
      if (probe.data !== 'ready') return null;
      excerpt.current ??= loadChat(ctx, peer, ctx.config.get<Settings>()).catch((error: unknown) => {
        excerpt.current = null;
        throw error;
      });
      const input: GenerateInput = { ...asked, chat: await excerpt.current };
      const output = await ctx.rpc.mutate<GenerateOutput>('generate', input);
      if ('failure' in output) throw new Error(output.failure);
      return output.replies;
    },
    // A server that went away mid-round should dim the button now, not at the next look.
    onError: () => void status.refetch(),
  });

  const offline = status.data === undefined || status.data === 'ready' ? undefined : unavailable[status.data];
  const ask = (card = persona) => generation.mutate({ persona: card, hint: hint.trim() });

  // A round starts when the panel opens, not whenever what it would ask changes.
  useEffect(() => {
    if (!open) return;
    const forget = (event: { peer: Peer }) => {
      if (event.peer.scene === peer.scene && event.peer.uin === peer.uin) excerpt.current = null;
    };
    const stops = [
      ctx.events.on('message:received', forget),
      ctx.events.on('message:sent', forget),
      ctx.events.on('message:recalled', forget),
    ];
    ask();
    return () => {
      for (const stop of stops) stop();
      excerpt.current = null;
      generation.reset();
      // Frees the model from a round nobody is waiting for.
      void ctx.rpc.mutate('cancel');
    };
  }, [open, peer.scene, peer.uin]);

  // The panel found no model, and the periodic look has now found one.
  useEffect(() => {
    if (open && status.data === 'ready' && generation.data === null) ask();
  }, [open, status.data, generation.data]);

  const choosePersona = (value: string) => {
    const next = value === noPersona ? '' : value;
    setPersona(next);
    void ctx.config.update({ persona: next });
    ask(next);
  };

  const pick = (reply: string) => {
    setOpen(false);
    toolbar.insertText(reply, { focus: true });
  };

  // The saved persona stands in for the list until the folder has been read, so the select does not start out blank.
  const cards = personas.data ?? (persona ? [persona] : []);

  return (
    <Popover
      isOpen={open}
      onOpenChange={setOpen}
      placement={toolbar.placement}
      offset={10}
      aria-label="候选回复"
      className="air-popover"
      trigger={
        <Button
          variant="ghost"
          size="sm"
          isIconOnly
          isDisabled={toolbar.disabled}
          aria-label={offline ? `生成回复（${offline}）` : '生成回复'}
          className={`air-trigger${open ? ' air-trigger--open' : ''}${offline ? ' air-trigger--offline' : ''}`}
        >
          <SparklesIcon className="air-icon" />
        </Button>
      }
    >
      <div className="air-panel">
        <div className="air-head">
          <Select
            value={persona || noPersona}
            onChange={choosePersona}
            options={[{ value: noPersona, label: '不用人设' }, ...cards.map((name) => ({ value: name, label: name }))]}
            className="air-persona"
          />
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            aria-label="重新生成"
            className="air-tool"
            onPress={() => ask()}
          >
            <RefreshIcon className="air-icon" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            isIconOnly
            aria-label="打开提示词文件夹"
            className="air-tool"
            onPress={async () => {
              const failure = await ctx.rpc.mutate<string>('openPromptDir').catch((error: Error) => error.message);
              if (failure) toast.danger(failure);
            }}
          >
            <FolderIcon className="air-icon" />
          </Button>
        </div>
        <TextField
          value={hint}
          onChange={setHint}
          placeholder="额外要求，回车重新生成"
          onKeyDown={(event) => {
            if (event.key === 'Enter') ask();
          }}
        />
        <div className="air-body">
          {generation.isPending ? (
            <div className="air-note">
              <Spinner size="sm" />
              生成中…
            </div>
          ) : generation.isError ? (
            <div className="air-note air-note--danger">
              {generation.error.message}
              <Button variant="secondary" size="sm" onPress={() => ask()}>
                重试
              </Button>
            </div>
          ) : generation.data ? (
            <div className="air-list">
              {generation.data.map((reply) => (
                <button key={reply} type="button" className="air-reply" onClick={() => pick(reply)}>
                  {reply}
                </button>
              ))}
            </div>
          ) : generation.data === null ? (
            <div className="air-note">
              {offline ?? unavailable.down}
              <Button variant="secondary" size="sm" onPress={() => ask()}>
                重试
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Popover>
  );
}
