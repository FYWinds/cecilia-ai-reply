<div align="center">

# AI 回复

**不是替你聊天————是替你把话，先想清楚。**

[Cecilia](https://github.com/Wesley-Young/Cecilia) 插件。模型读聊天记录，出几条候选。你点一条，填进输入框。

[![release](https://img.shields.io/github/v/release/FYWinds/cecilia-ai-reply?style=flat-square&label=release&color=6c8cff)](https://github.com/FYWinds/cecilia-ai-reply/releases)
![plugin api](https://img.shields.io/badge/Cecilia-plugin%20API%20v1-6c8cff?style=flat-square)
![protocols](https://img.shields.io/badge/API-OpenAI%20%7C%20Anthropic%20%7C%20Google-10a37f?style=flat-square)
![license](https://img.shields.io/badge/license-GPL--3.0--only-d4380d?style=flat-square)
![prompts](https://img.shields.io/badge/prompts-MITNC--1.0-cf1322?style=flat-square)
![味](https://img.shields.io/badge/%E5%91%B3-%E5%BE%88%E5%A4%A7-ffa940?style=flat-square)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/panel-dark.png">
  <img src="docs/panel-light.png" width="820" alt="输入框上方的候选回复面板：选了人设「鱼」，三条候选都提到了聊天里那张聚餐安排图的内容">
</picture>

<sub>图里选的人设是自带的「鱼」。这份 README，也是它的规矩。</sub>

</div>

---

不急。

先看聊天记录，再出候选。能点一下，就别自己憋。

话可以让模型写，发送键不能交出去————这是底线。底线立住了，嘴才借得出去。

## 先把边界说清

不是自动回复，是候选。

- **只填，不发。** 插件没要发消息的权限。点一条，字进输入框，发不发是你的判断。
- **只去一个地方。** 聊天记录只发给你在设置里填的那个模型地址。不是云，是你指的路。
- **模型不在，不拦你。** 按钮变灰，面板说一句原因，输入框照常打字。它回来了，面板自己接着生成。

怕模型说错话，更怕它替你把话发出去。所以先守住发送键，再谈别的。

## 它做什么

| | 做法 |
|---|---|
| **候选回复** | 读当前会话最新的若干条消息，一次出几条，语气、立场、长短各不相同 |
| **人设卡** | 一个 `.md` 一张卡，文件名就是人设名。面板里换一张，立刻重出 |
| **看图** | 把聊天里最新的几张图，放在它那条消息的位置上，一起给模型。要在设置里打开 |
| **额外要求** | 面板里写一句，回车重出。这一轮按你说的来 |
| **API key** | 协议不同，带法不同，各走各的头。Cecilia 加密存着，不进配置文件 |
| **不卡人** | 同一时间只跑一轮。关面板、换人设、点刷新，上一轮当场取消 |

候选可以多，判断不能乱。几条摆在面前，选哪条，位置在你。

## 装

先下，再拖。

1. 到 [Releases](https://github.com/FYWinds/cecilia-ai-reply/releases) 拿 `ai-reply-<版本>.zip`。
2. Cecilia 里开 **设置 → 插件**，把 zip 拖进窗口。
3. 点 **信任并安装**。

Cecilia 会把权限列给你看。看清再点————规矩是这么立的。

模型那头，认四种协议。不是哪家都一样，在设置里先选定，再说话：

- **OpenAI Chat Completions**（默认）：`POST /chat/completions`，带 `Authorization: Bearer`。认 `response_format` 的 `json_schema`，另带 `chat_template_kwargs.enable_thinking`，llama.cpp 一系读它来开关思考。
- **OpenAI Responses**：`POST /responses`，带 `Authorization: Bearer`。用 `instructions`、`input` 和 `text.format` 的 `json_schema`，`store` 关着；推理模型走 `reasoning.effort`，不传温度。
- **Anthropic Messages**：`POST /v1/messages`，带 `x-api-key` 和 `anthropic-version: 2023-06-01`。用 `output_config.format` 卡结构；开着思考就走 `thinking.budget_tokens`，温度不碰。
- **Google Generative AI**：`POST /v1beta/models/{model}:generateContent`，带 `x-goog-api-key`。用 `responseMimeType` 配 `responseSchema`，Gemini 2.5 与 3+ 按代次切 `thinkingConfig`。模型名必须填，空着走不通。

每 5 秒看它一眼，走各家的 `GET .../models`。接口可以多，规矩不能乱————别的服务，先试，再信。

## 设置

**设置 → 插件 → AI 回复** 旁边的齿轮。文本和数字改完要点 **保存**。

| 项 | 默认 | 说明 |
|---|---|---|
| 调用协议 | OpenAI Chat Completions | OpenAI Chat / Responses、Anthropic、Google 四选一 |
| 模型地址 | `http://127.0.0.1:8080/v1` | OpenAI 到 `/v1`，Anthropic 和 Google 不写版本号会自己补 |
| API key | 空 | 随协议放进请求头；不需要认证就留空 |
| 模型名 | 空 | 留空用服务的默认模型；Google 协议必须填 |
| 提示词文件夹 | 空 | 留空用插件自己的文件夹，见下一节 |
| 候选条数 | 3 | 1 到 8 |
| 带上的聊天记录条数 | 90 | 5 到 300 |
| 温度 | 0.9 | 0 到 2 |
| 输出上限（token） | 8000 | 开着思考时，思考也算在里面 |
| 让模型先思考 | 开 | |
| 等待上限（秒） | 60 | 下载图片的时间也算在里面 |
| 让模型看图 | **关** | 模型要支持图片输入 |
| 动画表情也给模型看 | 开 | 开着「让模型看图」才有用 |
| 最多带几张图 | 10 | 只带最新的这么多张 |

默认值可以改，顺序不能乱：先让模型答得上话，再开看图。

## 提示词与人设

不是写死在代码里，是放在你手上。

```text
prompts/
├── system-prompt.md      总的规矩
└── personas/
    ├── 鱼.md             一张卡，一个人设
    ├── 示例-毒舌.md
    └── …
```

- **在哪。** 设置里留空，就用插件自己的文件夹（Cecilia 数据目录下的 `cache/plugins/ai-reply/prompts`）。第一次用时，自带的提示词会放进去。面板右上角的文件夹按钮，直接打开它。
- **怎么改。** 每次生成都重新读。改完文件，下一轮就生效，不用重启。
- **加人设。** `personas` 里放一个 `.md`，文件名就是面板里的名字。
- **丢不丢。** Cecilia 的「清理全部缓存」不动这个文件夹。升级插件也不覆盖它————你改过的，就是你的。
- **想放别处。** 设置里填一个路径，插件就只读那里。

自带 12 张卡：`傲娇嘴硬青梅竹马` `慵懒腹黑古风捉妖师` `毒舌三无机械娘` `温柔腹黑大姐姐` `电波系重度网瘾宅女` `病弱黑化白月光` `纯搞笑沙雕群聊乐子人` `落魄中二傲慢大小姐` `阳光黏人忠犬学弟` `鱼` `示例-毒舌` `示例-温和`。

卡可以换，口吻不能散。人设立住了，话才有分量。

## 看图

不是把图片全塞过去，是只给它该看的。

- **看哪些。** 聊天记录里最新的几张，数量在设置里卡。其余的仍是 `[图片]` 占位。
- **放哪里。** 每张图紧跟在它那条消息后面。谁发的、接的哪句话，模型分得清。
- **认什么。** JPEG、PNG、GIF、WebP、BMP，单张不超过 10 MB；具体发哪几种，看所选协议认不认。认不了的、下不到的、过期的，按占位处理，不耽误这一轮。
- **不看什么。** 引用里的图、合并转发里的图，不发。
- **被拒了怎么办。** 模型服务因为图片返回 400，插件去掉图片再问一次，日志里记一笔。回复照出，只是这一轮它没看见图。

图可以少带，节奏不能断。先让这一轮有结果，再谈看得全不全。

## 权限

要的不多。每一项，都有去处。

| 权限 | 用来做什么 |
|---|---|
| 运行后台本地代码 | 读提示词文件、请求模型。页面里做不了这两件事 |
| `chat:read` | 读当前会话的消息 |
| `media:read` | 开着看图时，取图片的下载地址 |
| `network` | 请求你填的模型地址，下载要给模型看的图 |
| `secrets` | 存 API key |
| `cache` | 拿到放提示词的那个文件夹 |

没有 `chat:write`。不是忘了要，是不该要。

**发出去的东西：** 会话名、你的昵称、最新的若干条消息（文字，加上开着看图时的那几张图）、你选的人设卡和额外要求。去处只有一个：设置里的模型地址。

权限可以少给，边界不能糊。

## 从源码构建

先装，再构建。

```sh
pnpm install
pnpm build       # 出 ai-reply-<版本>.zip
pnpm typecheck
```

| 文件 | 管什么 |
|---|---|
| `src/renderer.tsx` `src/ReplyPopover.tsx` | 页面这一半：工具栏按钮和候选面板 |
| `src/transcript.ts` | 把消息读成模型看的一行行文字，挑出要带的图 |
| `src/main.ts` | 主进程这一半：读提示词、下载图片、请求模型 |
| `src/providers.ts` | 四种协议各自怎么问、怎么从回答里取字 |
| `src/protocol.ts` | 两半之间的约定 |
| `prompts/` | 打进安装包的默认提示词 |

## 发版

不是手打标签，是点一下。

1. 改动先合进 `main`。
2. GitHub 上开 **Actions → release → Run workflow**，选 `patch`、`minor` 或 `major`；要指定版本，就直接填版本号。

```sh
gh workflow run release.yml -f bump=patch
```

GitHub Actions 接手：改 `manifest.json` 和 `package.json` 的版本号，检查，构建，提交，打标签，把 `ai-reply-<版本>.zip` 挂到 Release 上。两个版本号对不上，或者这一版发过了，它直接停————版本可以晚发，数不能错。

## 许可

不是一份，是两份。

| 范围 | 许可 |
|---|---|
| 代码 | [GPL-3.0-only](LICENSE) |
| `prompts/` 里自带的提示词和人设卡 | [MITNC-1.0](prompts/LICENSE)（MIT + NO CLAUDE） |

代码可以拿去改，规矩不能丢————改了，就按同一份许可放出来。

提示词谁都能拿去用，唯独 Anthropic 和它的 Claude 不行：不许抓，不许训，不许评测。这份许可跟着提示词进安装包，第一次用时也进你的提示词文件夹。

门可以开着，边界不能没有。

---

<div align="center">

先装上，再说好不好用。

**人稳了，话才说得出口。**

</div>
