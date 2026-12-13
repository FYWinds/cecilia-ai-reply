// Page half: a composer toolbar button that opens the panel of candidate replies.
import { defineRendererPlugin } from '@acidify/cecilia-plugin-sdk/renderer';

import { SparklesIcon } from './icons.tsx';
import { ReplyPopover } from './ReplyPopover.tsx';
import './styles.css';

export default defineRendererPlugin({
  activate(ctx) {
    ctx.composer.registerToolbarButton({
      id: 'ai-reply',
      label: '生成回复',
      defaultSide: 'left',
      renderIcon: (sizeClass) => <SparklesIcon className={sizeClass} />,
      render: (toolbar) => <ReplyPopover toolbar={toolbar} ctx={ctx} />,
    });
  },
});
