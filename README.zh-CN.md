<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-transparent.png">
  <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-light.png">
  <img alt="NarraLeaf Project" src="https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/banner-md-light.png">
</picture>

<h1 align="center">NarraLeaf Studio</h1>

<h4 align="center">面向 NarraLeaf 项目的一体化 IDE</h4>

<p align="center"><a href="https://www.narraleaf.com/zh/docs/studio">文档</a></p>

<p align="center"><a href="README.md">English</a> | 简体中文</p>

[![NarraLeaf Studio 介绍视频](https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/studio-video.jpg)](https://www.bilibili.com/video/BV1uSYA6VEBq/)

<p align="center"><a href="https://www.bilibili.com/video/BV1uSYA6VEBq/">在 BiliBili 观看（2:48）</a></p>

![NarraLeaf Studio 预览](https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/studio-workspace-zh.webp)

![NarraLeaf Studio 截图](https://raw.githubusercontent.com/NarraLeaf/.github/refs/heads/master/doc/studio-screenshots-zh.webp)

视觉小说引擎的开发长期受制于笨拙的交互体验与有限的团队协作能力，NarraLeaf Studio 提供更直观的解决方案

NarraLeaf Studio 是 NarraLeaf 生态中用于制作视觉小说的 IDE。它将故事写作、界面编辑、资产管理与团队协作整合进统一的桌面工作区，使开发流程不再依赖零散的脚本、配置文件与手动调试

与传统的轻量编辑器不同，使用 NarraLeaf Studio 制作游戏既不要求编写代码，也不要求遵循固定的界面模板。它提供：
- 类似原型设计工具的界面编辑器，配合可视化逻辑系统
- 易于上手、基于命令的故事编辑系统，无需掌握任何外部编程语言
- 所见即所得的应用预览，以及跨平台的制作与打包能力

## 功能

- **故事编辑器**：场景由一系列行组成。直接输入即为对白，在行首输入斜杠打开命令目录，每个值在输入时即时校验。场景流程以图的形式展示故事可能经过的路径。命令支持中文拼写，插件也可以提供自己的命令
- **审阅与摆放**：舞台时间轴显示每一行执行后的舞台，并跟随菜单分支。在故事预览中可以直接移动角色与图片、调整其大小。本地场景快照与单行历史独立于版本控制，故事行批注则随剧本一同保存
- **剧本文档**：通过粘贴向导导入 Word、Fountain、CSV、TSV 或 XLSX 格式的场景，并可导出便于阅读的 PDF 或 Word 剧本
- **页面与蓝图**：游戏自身的页面通过在画布上放置控件搭建，六百余个蓝图节点决定控件的行为。控件可保存为可复用的组件，其属性可绑定到游戏运行时变化的值
- **版本控制**：历史记录保存在项目文件夹内，差异按内容而非文件呈现，即具体哪些场景、行、角色与资产发生更改。基于 [Lore](https://github.com/EpicGames/lore) 构建，配有 Studio 自有的差异视图与冲突处理界面
- **[NarraLeaf Team](https://github.com/NarraLeaf/NarraLeaf-Team)**：部署在自有网络或远程容器中的协作服务器。它保存团队项目的当前文档、版本、批注、审阅、待办与制作记录，为每个项目设置所有者、编辑者、审阅者与查看者，并提供自带的网页控制台。Studio 通过服务器的文档内核发送编辑，保留离线期间的修改，出现冲突时如实报告，不会静默覆盖
- **资产集**：资产库中的一个条目，代表按语言或构建变体区分的多个文件。故事行引用资产集，游戏使用与之匹配的文件
- **构建变体**：一个项目，多个版本。截断点行使某个变体的故事在该处结束，其后写下的全部内容，包括仅被这些行使用的资产，都不会进入该变体的安装包
- **补丁**：将后续对故事、页面、翻译、配音与资产的修改交付给已安装的游戏，无需重新安装
- **构建**：支持 Windows、macOS、Linux、Web、Android 与 iOS，各平台图标由同一张图片生成。Android 还可以导出为可编辑的 Android Studio / Gradle 源码工程，由开发者使用标准 Android 工具链编译。Studio 也可以[无窗口构建](#从命令行构建)
- **插件**：故事命令、蓝图节点、控件、行内文本效果、测试与面板，出现在与内置功能相同的位置。插件所需的权限在安装时确认

## Studio

### 游戏兼容性

游戏兼容性详见 [docs/game-compatibility.md](docs/game-compatibility.md)

### 从命令行构建

Studio 可以在不显示界面的情况下构建项目，适用于无人值守的机器：

```bash
narraleaf-studio --build <project>   --build-variant main   --build-target windows   --build-format nsis   --build-output ./out   --build-report ./out/build-report.json
```

`--build` 接受项目文件夹，或最近项目列表中的名称。每次调用为一个平台生成一个变体的一种格式。窗口不会出现，也不会获取焦点

| 参数 | 默认值 |
| --- | --- |
| `--build <project>` | 必填 |
| `--build-variant <name>` | `main`，即发行变体 |
| `--build-target <platform>` | 当前主机平台 |
| `--build-format <format>` | 该平台的第一种格式 |
| `--build-arch <arch>` | 本机构建取主机架构，交叉构建取 `x64` |
| `--build-output <folder>` | `<project>/dist` |
| `--build-report <file>` | 不生成报告文件 |
| `--build-allow-unsigned` | 关闭 |

退出码即约定：

| 代码 | 含义 |
| --- | --- |
| `0` | 构建已写出产物 |
| `1` | 构建失败 |
| `2` | 无法执行该命令行，未打开任何内容 |
| `3` | 检查拒绝了该项目，构建未开始 |
| `4` | Studio 无法运行构建，与项目本身无关 |

标准输出为构建控制台，内容为英文。`--build-report` 写出一个 JSON 文件，包含结果、退出码、全部检查结果、产物及其大小以及完整日志；其中的值均为固定标识符，读取该文件的程序不依赖任何语言

对于可携带代码签名但未配置签名凭据的目标，构建会被拒绝；调用方通过 `--build-allow-unsigned` 声明接受未签名的产物。报告中的 `signing` 块说明该平台能否携带签名，以及本次构建是否已签名

报告中的 `experimental` 块以相同方式说明实验模式。开发启动时通过 `--experimental` 进入该模式，每个条件对应一个 `--x-<id>` 参数。`state` 为 `off`、`on` 或 `refused`，`conditions` 列出该模式对本次构建所做的更改。列表中包含 `debuggable-build` 的构建不带 asar 完整性校验，不应分发。产物本身不记录这一点，因此任务只能通过报告确认构建属于哪一种

请求进入实验模式但无法进入的启动会被拒绝，而不是继续构建：打包后的 Studio 从不进入实验模式；没有 `--experimental` 的 `--x-` 参数不作用于任何内容；不对应任何条件的 `--x-` 参数所请求的内容不可能实现。以上三种情况若继续执行，都会产出与请求相反的结果，且无人查看警告。此时退出码为 `2`，报告中的 `experimental.refusal` 说明属于哪一种

## 资产保护

NarraLeaf Studio 是开源软件，唯一的例外是可选的资产保护组件，该组件**不**开源。详见 [docs/asset-protection.md](docs/asset-protection.md)

## 许可与隐私

NarraLeaf Studio 以 [Mozilla Public License 2.0](LICENSE) 授权。使用 Studio 制作的游戏归其作者所有，可免费发布与商业销售；导出的游戏包含哪些内容、分发时需要保留什么，详见 [LICENSING.zh-CN.md](LICENSING.zh-CN.md)（[English](LICENSING.md)）

Studio 不收集遥测数据。[PRIVACY.zh-CN.md](PRIVACY.zh-CN.md)（[English](PRIVACY.md)）列出 Studio 建立的每一个连接，以及哪些数据保留在本机

## 开发

### 环境准备

Studio 使用 Node.js 22 与 Yarn 4 开发。先启用 Corepack，再安装工作区依赖：

```bash
corepack enable
yarn install
```

普通 `yarn install` 不要求私有 registry 凭据。闭源的资产保护包 `@narraleaf/bindings` 属于可选组件：社区检出通过开源开发垫片运行，`yarn dev`、预览与无保护构建都不需要它。具备 GitHub Packages 权限的维护者先运行 `yarn install:private`，即可启用资产保护、补丁与 DLC 导出，以及 Android/iOS 打包

### 运行

```bash
yarn dev
yarn dev --cdp --cdp-port=9222
yarn stop
```

`--cdp` 在开发期间启用 Electron 的 Chrome DevTools Protocol 端点。`--cdp-port` 可选，默认为 `9222`；非开发模式下主进程忽略 CDP 参数

```bash
yarn dev --agent
yarn dev --agent-port=47300
```

开发期间，Agent 访问以这些参数为准，而不是设置：`--agent` 在本次启动中提供 Agent MCP 端点，端口为 `--agent-port`（指定该参数即隐含 `--agent`）或 `47219`。两者都未指定时，无论配置文件记录的是什么，端点都保持关闭，设置中的开关与端口显示为锁定。端口被其他程序占用时报告错误，端点不会改用其他端口。是否允许 Agent 修改项目以及是否授予完全访问权限，仍由设置决定

`yarn stop` 结束由 `yarn dev` 启动的会话，即端口 `5588` 上的开发服务器及其启动的 Electron 应用。只停止本检出的进程；占用这些端口的其他进程只报告、不结束（`--force` 强制结束，`--dry-run` 预览）。`yarn dev` 报告端口被另一个会话占用并拒绝同时启动时，使用该命令

### 检查

```bash
yarn verify            # CI verify 闸门检查的全部内容，然后运行完整测试套件
yarn verify --checks   # 除测试外的全部检查，一分钟内完成
```

`yarn verify` 运行 `scripts/verify.mjs`，CI 也通过它执行检查，因此两者不会出现偏差：五项类型检查（`yarn lint`）、oxlint（`yarn lint:oxc`）、设计系统欠债计数（`yarn style:ratchet`）、生成的脚本与插件 API 声明、初始模板的翻译以及游戏运行时包，最后是 `yarn test`。上述每一项仍可通过括号中的名称单独运行

类型检查运行在 [tsrs](https://github.com/oxc-project/tsrs) 上，tsrs 是 TypeScript 7 编译器的 Rust 移植版本：五项检查冷启动共约十五秒，内存占用低于 1 GB；TypeScript 5.x 则需要数分钟，并会使 8 GB 内存的机器开始使用交换空间。两者结果不一致时，可通过 `NLS_TYPECHECKER=tsc yarn verify`（或 `yarn lint --tsc`）改用 TypeScript 5.x 运行

`yarn lint:oxc` 使用 oxlint 进行类型检查时所用的 TypeScript 7 预览版，运行与 `yarn lint` 相同的类型检查，并在此基础上增加 lint 规则。目前 correctness 类别中的规则全部为警告，共有数百条，几乎都是 React effect 与 ref 相关的规则，因此该步骤只在出现类型错误时失败。是否将其提升为错误，待这批积压处理完毕后再决定

`yarn format` 对整个仓库运行 oxfmt，目前几乎会重写每一个文件：`.oxfmtrc.json` 中的风格已经商定，但从未应用。不要在日常工作中运行该命令：这次重新格式化应作为一次单独的机械提交，在其他工作较少时合入，并同时添加 `.git-blame-ignore-revs` 条目。`yarn format:check` 报告同样的结果，但不写入文件
