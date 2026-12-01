<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-transparent.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-light.png">
  <img alt="NarraLeaf Project" src="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-light.png">
</picture>

<h1 align="center">NarraLeaf Skills</h1>

<h4 align="center">让 AI Agent 通过 MCP 在 NarraLeaf Studio 中制作完整视觉小说的 Skill</h4>

<p align="center"><a href="https://www.narraleaf.com/zh/docs/studio/agent">文档</a></p>

<p align="center"><a href="README.md">English</a> | 简体中文</p>

> 本项目目前处于早期开发阶段

NarraLeaf Skills 让 AI Agent 在 [NarraLeaf Studio](https://github.com/NarraLeaf/NarraLeaf-Studio) 中制作一部完整、可游玩的视觉小说，每一次编辑都实时出现在打开的项目中。它适用于任何支持 MCP（Model Context Protocol）的 Agent：Claude Code、Claude Desktop、opencode、Codex、Cursor、Gemini CLI 等

实际操作由 Studio 完成，这些 Skill 告诉 Agent 如何操作。Studio 内置的 MCP 服务器为 Agent 提供创建项目、导入资产、编写场景、重新设计界面、试玩与构建的工具。本仓库中的 Skill 是 Agent 遵循的指南：工作顺序、需要写出的文本格式、需要遵守的界面约定，以及需要避开的陷阱

## 功能

- **完整的游戏，而非演示**：从一份简介、一份剧本和一个美术文件夹，到一部可以构建的游戏：项目、资产、角色、分支剧情、重新设计的界面、翻译、配音、画廊、验证与打包
- **全程可见**：每一次编辑都实时出现在打开的 Studio 中，大多数编辑可以一步撤销。少数不能撤销的操作（项目设置、配色、重命名场景、选择入口场景、导入或生成资产）在 Studio 自身的编辑器中同样无法撤销（团队项目中只有项目设置无法撤销）；`narraleaf-make-game/SKILL.md` 按工具列出了这些操作。状态栏显示 Agent 正在编辑的内容，可以随时暂停
- **适用于任何 Agent**：指南是采用开放 `SKILL.md` 格式的纯 Markdown，Studio 的服务器也会将它提供给完全不支持 Skill 的 Agent
- **现成的连接配置**：[`mcp-configs/`](mcp-configs/) 中包含 Claude Code、Claude Desktop、opencode、Codex、Cursor 与 Gemini CLI 的配置

> **Ren'Py 游戏移植已迁出**：`narraleaf-port-renpy` 这一 Skill 已不在本仓库中，现位于 [Ren2Leaf](https://github.com/MewBaka/Ren2Leaf)，与 Ren2Leaf 向导放在一起。该向导是一个本地工具，用于扫描 Ren'Py 游戏、截取其界面，并写出 Agent 与 Skill 一同读取的交接包。请从该仓库安装；它仍需要本仓库中的 `narraleaf-make-game`，其自身的注意事项（移植功能仍处于实验阶段，运行 Ren'Py 游戏即在本机运行一个程序）见该仓库的 README

```
NarraLeaf-Skills/
  README.md                  本文件
  AGENTS.md                  供读取 AGENTS.md 的 Agent 使用的指引
  mcp-configs/               各 Agent 的现成连接配置
  narraleaf-make-game/       Skill 本体（SKILL.md + references/ + assets/）
    references/catalog/      全部蓝图节点、控件属性、故事命令、快捷键与帮助主题，
                             名称与 Studio 界面一致（中英双语）；
                             由 Studio 源码生成，请勿手动编辑
```

## 快速开始

### 1. 在 Studio 中启用 Agent 接入

1. 打开 NarraLeaf Studio
2. 在 **设置 ▸ Agent 接入** 中打开 **允许 Agent 连接**（也可以使用菜单栏 *Agent* 菜单中的 *启用 Agent 接入*）
3. 需要 Agent 编辑项目时，打开 **允许 Agent 修改项目**（不打开时 Agent 只能读取）
4. 可选：在 **允许 Agent 导入的文件夹** 中添加存放美术与音频的文件夹。也可以跳过这一步：Agent 需要项目以外的文件夹时，Studio 会弹出窗口询问，允许后将其加入列表。**允许 Agent 完全访问** 让 Agent 无需询问即可修改项目、读取任意文件夹（Studio 自身的文件夹仍然不开放）；除非确有需要，请保持关闭
5. 在 **Agent 应用** 中选择所用的 Agent（Claude Code、Claude Desktop、Codex、opencode、Gemini CLI、Cursor 或其他）：Studio 会显示该 Agent 的连接配置，其中已填好地址（`http://127.0.0.1:<PORT>/mcp`，端口通常为 47219）与访问令牌，并提供复制按钮、说明配置的存放位置，还会为该 Agent 安装本 Skill。*Agent* 菜单中的 **复制连接配置** 提供同样的配置。同一页面的 **端点端口** 用于更改端口；更改后，请为之前已配置的 Agent 重新复制配置。端口被其他程序占用或被系统保留时，端点不会启动，设置页面与 *Agent* 菜单会给出提示；请在该页面另选端口

服务器只在本机（127.0.0.1）上监听，拒绝任何不带令牌的请求。请像对待密码一样对待令牌；可以在同一设置页面重新生成

Agent 工作期间，Studio 状态栏显示其正在编辑的内容；点击状态栏中的 **暂停 Agent** 可立即停止 Agent，**Ctrl+Z**（Cmd+Z）可像撤销自己的编辑一样撤销 Agent 的上一次编辑（*功能* 中列出的少数不可撤销的编辑除外）

### 2. 连接 Agent

将 `<PORT>` 与 `<TOKEN>` 替换为所复制的连接配置中的值。`mcp-configs/` 中的文件包含相同的配置。请在本文件夹以外的副本中填写，或将副本命名为 `*.local.json`（`.local.toml`、`.local.sh`）以便 git 忽略它；切勿提交真实的令牌

#### Claude Code

```sh
claude mcp add --scope user --transport http narraleaf http://127.0.0.1:<PORT>/mcp --header "Authorization: Bearer <TOKEN>"
```

`--scope user` 使这些工具在所有文件夹中可用，因此无论终端位于哪个文件夹，都可以请求制作游戏。（不加该参数，或将 `mcp-configs/claude-code.mcp.json` 保存为某个文件夹中的 `.mcp.json` 时，工具只在该文件夹中可用。）可用 `claude mcp list` 检查，或在 Claude Code 中使用 `/mcp`

制作一部游戏需要上百次工具调用，而 Claude Code 默认在每次调用前询问。可以在第一次询问时为 narraleaf 工具选择 *Yes, and don't ask again*，或预先在 `~/.claude/settings.json` 中允许全部工具：

```json
{ "permissions": { "allow": ["mcp__narraleaf"] } }
```

仍然可以随时在 Studio 中暂停 Agent，Agent 能否修改任何内容也始终由 Studio 自身的开关决定

#### Claude Desktop

Claude Desktop 的配置文件用于启动本地程序，Studio 可以作为该程序：以 `--mcp-stdio` 启动时，Studio 不打开窗口，而是将连接转发给已打开的 Studio。建立连接不会启动 Studio（Claude Desktop 每次启动时都会连接），但 Studio 未运行时，Agent 的第一次工具调用会启动它。在 Studio 中，*复制连接配置 ▸ Claude Desktop* 会给出已填好 Studio 路径的条目；将其合并到 `claude_desktop_config.json`（*Settings -> Developer -> Edit Config*），或将 `mcp-configs/claude-desktop.json` 中的 `<STUDIO_EXECUTABLE>` 替换后合并，然后重启 Claude Desktop。路径指向程序本身，例如 macOS 上的 `/Applications/NarraLeaf Studio.app/Contents/MacOS/NarraLeaf Studio`。该条目不包含令牌：桥接程序从 Studio 的设置中读取令牌

如果上述方式无法使用，`mcp-configs/claude-desktop-mcp-remote.json` 通过第三方 npm 包 `mcp-remote` 实现同样的连接（需要 Node.js；请填写 `<PORT>` 与 `<TOKEN>`）。如果所用的 Claude Desktop 支持通过 URL 添加自定义连接器，也可以改为在其中填写地址与令牌

#### opencode

将 `mcp-configs/opencode.json` 合并到工作文件夹中的 `opencode.json`，或合并到 `~/.config/opencode/opencode.json` 以用于所有文件夹。可用 `opencode mcp list` 检查

#### Codex CLI

将 `mcp-configs/codex.toml` 追加到 `~/.codex/config.toml`。可用 `codex mcp list` 检查，或在 Codex 中使用 `/mcp`

#### Cursor

将 `mcp-configs/cursor.mcp.json` 复制到工作文件夹中的 `.cursor/mcp.json`，或复制到 `~/.cursor/mcp.json` 以用于所有文件夹。然后在 *Cursor Settings -> MCP* 中启用该服务器

#### Gemini CLI

将 `mcp-configs/gemini-settings.json` 合并到 `~/.gemini/settings.json`（或工作文件夹中的 `.gemini/settings.json`）。其中的 `context.fileName` 条目让 Gemini 读取 `AGENTS.md`。可在 Gemini CLI 中使用 `/mcp` 检查

#### 其他 MCP 客户端

传输方式为 Streamable HTTP，URL 为 `http://127.0.0.1:<PORT>/mcp`，请求头为 `Authorization: Bearer <TOKEN>`。对于只能启动本地（stdio）程序的客户端，可以用 `--mcp-stdio` 运行 Studio 本身（*复制连接配置 ▸ Claude Desktop* 会给出该条目），或像 Claude Desktop 示例那样使用 `mcp-remote` 等桥接程序

### 3. 为 Agent 安装 Skill

Skill 即 `narraleaf-make-game/` 文件夹。可以通过 `npx skills` 安装、手动安装，或从 Studio 安装：*设置 ▸ Agent 接入 ▸ Agent 应用* 中的 *安装 Agent Skill*（首次启动设置中也有）、*Agent ▸ 导出 Agent Skill…*、首次启动设置为 Claude Desktop 保存的 zip 文件，或 Studio 的 MCP 服务器提供的指南（`make_game`、`agent_guide`、`narraleaf://guide/...`）

移植 Ren'Py 游戏需要本 Skill **以及** [Ren2Leaf](https://github.com/MewBaka/Ren2Leaf) 中的 `narraleaf-port-renpy`；后者请按该仓库的说明安装。它会读取游戏源码并在本机运行游戏，因此适用于能够在本地文件夹与终端中工作的 Agent（Claude Code、Codex、opencode、Cursor、Gemini CLI）

#### 使用 npx

安装 Node.js 后，[`skills`](https://github.com/vercel-labs/skills) 命令（Vercel Labs 提供的第三方工具）会将 Skill 复制到各 Agent 读取的文件夹中：

```sh
npx skills add NarraLeaf/Skills -g
```

该命令会询问要安装哪些 Skill、为哪些 Agent 安装。也可以预先指定：

```sh
npx skills add NarraLeaf/Skills -g --skill narraleaf-make-game -a claude-code -a codex
```

`-a codex` 写入 `~/.agents/skills/`，opencode、Cursor 与 Gemini CLI 也读取该文件夹，因此这两项即可覆盖全部五个 Agent。`-g` 为当前用户安装，Skill 在所有文件夹中可用；不加该参数时，Skill 安装到运行命令时所在的项目中。之后可用 `npx skills update` 获取新版本

#### 手动安装

将整个文件夹（而不只是 `SKILL.md`）复制到 Agent 查找 Skill 的位置：

| Agent | 个人（所有文件夹） | 单个项目 |
|---|---|---|
| Claude Code | `~/.claude/skills/narraleaf-make-game/` | `.claude/skills/narraleaf-make-game/` |
| Codex、opencode、Cursor、Gemini CLI | `~/.agents/skills/narraleaf-make-game/` | `.agents/skills/narraleaf-make-game/` |
| Claude Desktop / claude.ai | 将文件夹压缩为 zip（每个 Skill 一个 zip），在 *Settings -> Capabilities -> Skills* 中上传 | - |

`~/.agents/skills/` 是以上四个 Agent 都会读取的文件夹；部分 Agent 还有自己的文件夹（`~/.config/opencode/skills/`、`~/.cursor/skills/`、`~/.gemini/skills/`）。Cursor 与 opencode 也读取 `~/.claude/skills/`，因此两处都有该 Skill 时，可能会列出两次。复制到任意一处均可

**适用于所有 Agent 的最简方式**：在 *本文件夹*（`NarraLeaf-Skills`）中启动 Agent。读取 `AGENTS.md` 的 Agent（opencode、Codex、Cursor、按上文配置的 Gemini CLI 以及其他许多 Agent）会自行找到指向该 Skill 的说明

**即使以上都未配置，Agent 仍能获得制作游戏的指南**，因为 Studio 的 MCP 服务器自身就会提供：

- **`make_game` 提示词**：在显示 MCP 提示词的客户端中（通常是斜杠命令，例如 `/make_game`，在 Claude Code 中为 `/mcp__narraleaf__make_game`），用于启动整个工作流程
- **`agent_guide` 工具**：Agent 可以调用它获取任意章节（`workflow`、`story-format`、`ui-format`、`blueprint-format`、`ui-design`、`script-adaptation`、`layered-sprites`、`verify-and-ship`、`localization-and-voice`、`troubleshooting`）
- 同样的章节也以 MCP 资源的形式提供，地址为 `narraleaf://guide/<chapter>`

因此在任何 MCP 客户端中，都可以发送以下第一条消息：

> 使用 NarraLeaf Studio 的工具。以 chapter "workflow" 调用 agent_guide，并按其中的步骤制作我的游戏

#### 更新 Skill

Skill 描述的是 Studio 的功能，因此会随 Studio 变化。请按原来的方式重新安装，然后开启新的 Agent 会话；已在运行的会话会沿用已读取的内容：

- **从 Studio 更新**：先更新 Studio，然后在 *设置 ▸ Agent 接入 ▸ Agent 应用* 中选择所用的 Agent，点击 *重新安装*。该操作替换本 Skill 的文件，不影响其他 Skill；已安装的 `SKILL.md` 与当前 Studio 附带的版本不同（较旧的版本或经过手动修改）时，会先询问。对于 Claude Desktop，请再次 *保存 zip 文件…* 并上传，替换旧的 Skill
- **使用 npx 更新**：运行 `npx skills update`，或再次运行同一条 `npx skills add` 命令
- **手动更新**：重新复制文件夹，覆盖旧的文件夹
- **Studio 提供的指南**（`make_game`、`agent_guide`）无需更新：它始终对应当前打开的 Studio

本仓库可能领先于正在运行的 Studio。Studio 安装的副本始终与该 Studio 匹配；从本仓库获取的副本可能描述较新的 Studio 才有的功能，相关之处指南会注明版本

### 4. 制作游戏

告诉 Agent 想要什么，例如：

> 用 `~/Documents/my-novel/script.txt` 中的剧本和 `~/Documents/my-novel/art` 中的美术制作一部视觉小说。中文文本，1920x1080，两个结局

Agent 会检查连接，与用户确认一份简短的需求，基于骨架模板创建项目，导入资产（缺少的内容会生成带标注的占位资产），设置角色与变量，逐个场景编写剧情，重新设计界面，检查并试玩每一条路线，然后构建游戏。整个过程都可以在 Studio 中看到，并可随时介入

Agent 也可以将完成的游戏逐个场景翻译为其他语言，并将一个文件夹中的配音录音关联到对应的台词：

> 将游戏翻译为英文。然后关联 `~/Documents/my-novel/voice-ja` 中的日语配音，并列出仍然没有配音的台词

## 连接故障排查

- **Agent 没有 NarraLeaf 工具**：Studio 未打开、Agent 接入未开启，或端口与令牌有误。请从 Studio 重新复制配置并重启 Agent
- **"writes_disabled"**：打开 *允许 Agent 修改项目*
- **导入时出现 "path_not_allowed"**：拒绝了 Studio 的文件夹询问，或尚未回应（请在 Studio 窗口中查看）。请在该询问中允许该文件夹，或将其添加到 *允许 Agent 导入的文件夹*
- **Agent 编辑了错误的项目**：打开多个项目时，Agent 必须指明项目文件夹；也可以关闭其他项目

## 许可证

MIT，见 [LICENSE](LICENSE)
