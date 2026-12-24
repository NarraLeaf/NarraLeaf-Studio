# Create a NarraLeaf Studio Plugin

本文给其他 agent 一份直接可执行的插件创建手册。不要在插件里解释系统原理；只创建一个本地、预打包的 ESM 插件包。

## 快速规则

- 插件目录根部必须有 `manifest.json`（`manifestVersion: 2`）。
- 插件按执行环境（target）声明入口：`entries.studio`（workspace 编辑器扩展）和 `entries.runtime`（游戏执行环境逻辑），至少声明一个。
- studio 入口必须是 ESM，默认导出 `definePlugin({ setup(app) {} })`，从 `narraleaf-studio/plugin` 导入 API。
- runtime 入口必须是 ESM，默认导出 `defineRuntimePlugin({ setup(app) {} })`，从 `narraleaf-studio/runtime` 导入 API。
- Studio 只加载 manifest 声明的 entry 文件；开发者必须自己打包源码和依赖，每个 entry 都是自包含单文件。
- 两种入口的 React 相关包都使用宿主提供的 host external；runtime 入口不提供 `react-dom/client`。
- 所有插件贡献的 ID、widget type、blueprint node type、action id、panel id、keybinding id 都必须以插件 ID 为前缀。
- 不要 import `@/...`、preload、`getInterface()`、Electron API 或 Node API。studio 入口需要特权能力时用 `app.privileged`；runtime 入口没有特权能力。

## 文件结构

最小插件包（仅 studio 扩展）：

```text
my-plugin/
  manifest.json
  main.js
```

带游戏运行时逻辑与构建源码的插件包：

```text
my-plugin/
  manifest.json
  main.js          ← studio entry（构建产物）
  runtime.js       ← runtime entry（构建产物）
  assets/
  src/
    nodes.ts       ← 双端共享的蓝图节点定义（单一来源）
    main.tsx
    runtime.ts
  package.json
  tsconfig.json
  vite.config.ts
```

安装时选择插件包目录。Studio 会复制整个目录到 `userData/plugins/{pluginId}`，但只按 manifest 加载声明的 entry 文件。

## manifest.json

```json
{
  "manifestVersion": 2,
  "id": "acme.panel-tools",
  "name": "Panel Tools",
  "version": "1.0.0",
  "publisher": "Acme",
  "description": "Workspace tools for NarraLeaf Studio.",
  "localized": {
    "zh": {
      "name": "面板工具",
      "description": "NarraLeaf Studio 的工作区工具"
    }
  },
  "entries": {
    "studio": "main.js",
    "runtime": "runtime.js"
  },
  "contributes": {
    "blueprintNodes": ["acme.panel-tools.use-item"]
  },
  "permissions": [
    {
      "kind": "filesystem",
      "path": "/absolute/path/to/allowed-folder",
      "mode": "readwrite",
      "recursive": true
    }
  ]
}
```

Manifest 字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `manifestVersion` | `2` | 必须是 `2`。 |
| `id` | `string` | 必须是小写命名空间 ID，例如 `publisher.plugin-name`。 |
| `name` | `string` | 插件名称。 |
| `version` | `string` | `x.y.z` 格式，可带 prerelease/build 后缀。 |
| `publisher` | `string` | 可选。 |
| `description` | `string` | 可选。 |
| `localized` | `Record<string, { name?: string; description?: string }>` | 可选。`name` 与 `description` 的各语言写法，见下面的 [插件名称与说明的翻译](#插件名称与说明的翻译)。 |
| `entries` | `{ studio?: string; runtime?: string }` | 至少声明一个 target；每个值必须是包内相对路径。未知 key 会被拒绝。 |
| `contributes` | 见下 | 插件声明的一切。**这是插件能力的唯一真相源**——安装权限从它派生，运行时 API 按它门控。 |
| `permissions` | `PluginInstallPermission[]` | 可选，默认 `[]`。**只能手写 `filesystem` 与 `api` 两种**（studio 入口的特权控制）；`runtime` / `sidecar` / `buildDependency` 三种由 `contributes` 派生，手写会被判为清单错误。 |

`contributes` 的键：

| 键 | 类型 | 说明 |
|---|---|---|
| `blueprintNodes` | `string[]` | 蓝图节点 type（必须以插件 ID 为前缀）。注册未声明的类型会抛错。 |
| `widgets` | `string[]` | widget type，同上。 |
| `inlineTextEffects` | `string[]` | 行内文本效果 id（必须以插件 ID 为前缀），如抖动的文字。studio 入口与 runtime 入口注册未声明的 id 都会抛错。**不派生安装权限**。见下面的 [行内文本效果](#行内文本效果appservicesinlinetexteffects)。 |
| `runtimeData` | `string[]` | 随游戏发布的插件存储命名空间，runtime 侧 `app.game.data.readJson` 只能读这里列出的。 |
| `tests` | `string[]` | 插件向 `app.services.tests` 注册的测试 id（必须以插件 ID 为前缀）。注册未声明的 id 会抛错。**不派生安装权限**：测试只在作者从 Run ▸ Test 里挑中并启动时才跑。 |
| `reservedSaveIds` | `string[]` | 插件留作自用的存档 id（如快速存档槽，必须以插件 ID 为前缀）。游戏的 `List Saves` 不列出它们，就像不列出自动存档一样；插件自己的 `app.game.saves.listIds` 仍是原始列表、照样看得到，`Load Save` / `Delete Save` / `Get Save` 系列按 id 也照常可用。**不派生安装权限**：它只能影响插件自己命名空间里的 id。 |
| `locales` | `PluginLocaleContribution[]` | Studio 界面语言包。 |
| `runtimeCapabilities` | `PluginRuntimeCapability[]` | runtime 入口要用的能力域，十三选若干：`store` / `events` / `state.read` / `state.write` / `saves.read` / `saves.write` / `ui.overlay` / `assets` / `locale` / `menu` / `story.compile` / `diagnostics` / `process.memory`。`menu` 是出货游戏的菜单栏（只在有菜单栏的宿主上存在，见 [runtime-api.md](./runtime-api.md#gamemenu)）；`diagnostics` 读引擎缓存，`process.memory` 读游戏各进程占用的内存，两者是分开授权的（见 [runtime-api.md](./runtime-api.md#gameprocess)）。**未声明的域在 `app.game` 上不存在**（不是抛错的桩）。 |
| `sidecars` | `PluginSidecarContribution[]` | 随作者的游戏附带并运行的子进程。声明它本身就是权限请求，无需再声明能力。字段与两种 kind 的通道差异见下面的 [sidecars](#sidecars随游戏发布的子进程) 一节。 |
| `buildDependencies` | `PluginBuildDependencyContribution[]` | 构建时下载/校验/缓存的外部二进制。 |
| `buildConfig` | `PluginBuildConfigFieldContribution[]` | 构建前需要作者填写的值（如 Steam App ID）。**只能在 manifest 里静态声明，没有运行时注册 API**——构建过程中不执行任何插件代码。**不派生安装权限**：声明一个字段只是多一个待填的空格，插件不会因此获得任何能力。 |
| `widgetText` | `Record<string, PluginWidgetTextContribution[]>` | 按 widget type 列出它哪些 prop 是玩家读的字。键必须在 `widgets` 里。宿主像对待内建文本与按钮一样对待这些 prop，见下面的 [控件里玩家读的字](#控件里玩家读的字widgettext)。**不派生安装权限**。 |
| `structs` | `PluginStructContribution[]` | 插件节点交出的行的形状（id 必须以插件 ID 为前缀）。见下面的 [节点交出的行](#节点交出的行structs)。**不派生安装权限**。 |
| `agentTools` | `{ name: string; write: boolean }[]` | 插件向接入 Studio 的 AI Agent 提供的工具（`name` 必须以插件 ID 为前缀，只能用 `[a-z0-9_.-]`）。注册未声明的工具会抛错，`write` 必须与注册时一致。**派生安装权限** `agentTools`：安装提示显示「向 AI Agent 提供 N 个工具（其中 M 个可修改工程）」，新增工具或把只读工具改成写入工具会重新询问。需要 studio 入口。见下面的 [给 AI Agent 的工具](#给-ai-agent-的工具appservicesagent)。 |
| `agentGuide` | `string` | 给 Agent 读的一章 Markdown（包内相对路径，如 `agent/guide.md`），由 `agent_guide {chapter:"plugin:<插件 ID>"}` 和资源 `narraleaf://guide/plugin/<插件 ID>` 提供。 |

`buildConfig` 每个字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `key` | `string` | 插件内唯一。**不需要**以插件 ID 为前缀（存储本身已按插件分区）。只作存储键，永不显示。 |
| `label` | `string` | 作者看到的字段名，不能为空。 |
| `description` | `string` | 可选。一句话说明这个值是干什么的。 |
| `type` | `"text" \| "secret"` | `text` 存进项目（随版本控制走）；`secret` 不存——项目里存的是一个 handle，值本身封存在填写它的那台机器上。 |
| `scope` | `"global" \| "variant" \| "platform" \| "variant-platform"` | 哪些构建共用同一个值。`global` / `platform` 只存在项目一级，App Tag 变体不能各说各的。 |
| `platforms` | `GameBuildPlatform[]` | 可选，缺省表示所有平台。空数组会被判为清单错误。 |
| `required` | `boolean` | 可选。缺这个值的构建会被拒绝。 |

entry 不能是绝对路径，不能包含 `..`、`.`、空字节、`?` 或 `#`。声明的入口文件必须实际存在。

权限字段：

```ts
type PluginInstallPermission =
  | {
      kind: "filesystem";
      path: string;
      mode: "read" | "write" | "readwrite";
      recursive: boolean;
    }
  | {
      kind: "api";
      capability: string;
    };
```

派生出来的另外三种（`runtime` / `sidecar` / `buildDependency`）不要写进 `permissions`——
校验器会拒绝。理由：一个能力若能在两个地方声明，安装提示所说的和插件实际能做的迟早会分叉。

当前可实际用于插件特权 facade 的 API capability：

| capability | 说明 |
| --- | --- |
| `bash.execute` | 授权检查已接入；V1 handler 当前仍返回未实现。 |
| `network.request` | 由主进程向作者允许过的地址发送请求；凭据由主进程封存并作为请求头注入。 |
| `secrets.use` | 在主进程封存凭据，插件只知道「是否已存」，读不到值。 |
| `agentTools.call` | 调用 Studio 的 Agent 工具；会改工程的调用由主进程在 Studio 窗口中逐条向作者确认。 |
| `storage.use` | 在机器本地保存插件的 JSON 文档（不进工程、不进版本库），按当前打开的工程与插件隔离。 |

`network.request`、`secrets.use`、`agentTools.call` 是给「插件自带 Agent」的（`app.privileged.agent`），用途与边界见下面「自带 Agent」一节；`storage.use` 对应 `app.privileged.storage`，见「机器本地存储」一节。

以下 capability 是 Studio 内部权限窗口和后续能力保留项，不要让普通插件声明：

```text
plugin.permission.grant
plugin.trust.grant
plugin.fs.grant
plugin.install.approve
```

文件系统权限的 `path` 是真实路径字符串。

授权记的是作者批准过的**权限集合**，不是版本号：更新后的 manifest 要的不比已批准的多，就沿用原授权、不再询问，
无论版本号怎么变；多出一项运行时能力、sidecar、构建依赖、外部链接、网络地址、Agent 工具（或把只读工具改成写入工具）
或手写权限，就重新询问。作者拒绝则插件被停用。`blueprintNodes`、`widgets`、`runtimeData` 这类 id 清单不派生权限，
增删它们不会引起询问。

### 插件名称与说明的翻译

`name` 与 `description` 写一种语言（通常是英文）。要让插件列表、插件详情、项目依赖列表（插件面板与「项目 ▸ 应用」）、
打开项目时的插件不可用提示、控件插入面板、构建对话框的插件列表与插件设置和 Dev Mode 的问题报告跟随 Studio 的界面语言显示，
在 `localized` 里按语言代码给出对应写法：

```json
"localized": {
  "zh": { "name": "面板工具", "description": "NarraLeaf Studio 的工作区工具" },
  "ja": { "name": "パネルツール" }
}
```

- 键是 Studio 界面语言的代码，**按原样精确匹配**：内建的是 `en`、`zh`、`ja`，语言包插件可以加入别的代码。
  不做地区回退，写成 `zh-CN` 的条目在中文界面下不会显示；语言包加入的代码（例如 `zh-x-neko`）也不回退到 `zh`，
  与插件消息包（`createTranslator`）和蓝图节点 `translations` 的查找方式一致。
- 两个字段各自回退：只写 `name` 时，说明仍显示 `description` 的原文。当前语言没有条目时显示原文。
- 每个条目至少给出 `name` 或 `description` 之一，两者都没有的条目会被判为清单错误（通常是键名拼错，例如 `title`）。
  键不是语言代码、值不是字符串，同样会被拒绝。
- 原文字段仍是插件的身份：命令行的 `--build-plugin` 等参数、项目文件记录的依赖名、构建日志和发布的游戏都只认 `name`，不读 `localized`。
- 插件商店里尚未安装的插件仍显示注册表给出的名称与说明。

内建的 Gallery、Menu Bar、Quick Save 三个插件的 `manifest.json` 都带有 `zh` 与 `ja` 条目，可作参照。

## sidecars（随游戏发布的子进程）

一个 sidecar 是插件塞进作者游戏里、由游戏在玩家机器上启动的子进程。它是插件能声明的最重的东西，
所以声明本身就是权限请求，不用再写 `permissions`。

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `string` | 以插件 ID 为前缀。 |
| `kind` | `"executable" \| "node"` | `executable` 是一个真程序；`node` 是一个 `.js`。两者的通道不同，见下。 |
| `transport` | `"jsonl"` | 逐行 JSON。这是**帧格式**，不是通道；通道由 `kind` 决定。旧拼法 `stdio-jsonl` 一直接受，新插件写 `jsonl`。 |
| `autostart` | `"onGameStart" \| "onRequest"` | 随窗口启动，还是等第一次调用。 |
| `startupTimeoutMs` | `number` | 握手超过这个时间就算不可用。 |
| `shutdownTimeoutMs` | `number` | 从收到停止消息到被强制结束之间的宽限。 |
| `restart` | `{ maxRetries, backoffMs }` | 异常退出后重试几次、间隔多久。 |
| `targets` | `Record<平台键, { entry, include, sha256 }>` | 每个平台各自的入口与随附文件。没有二进制的平台直接不写，游戏会把它当作"这台机器上没有这个 sidecar"。 |

### 两种 kind 的通道不一样

帧都是逐行 JSON，`stderr` 都是纯日志通道（想写什么写什么，永远不会被解析）。

**`executable`**：帧走 `stdin` / `stdout`，**`stdin` 关闭表示"立即结束"**。

**`node`**：Electron 以 utility process 启动这个 `.js`，帧走 **`process.parentPort`**，
**收到 `null` 消息表示"立即结束"**。这是因为 utility process 没有 stdin——那里的 `process.stdin`
是一个已经结束的流，且是不可配置的 getter，谁都换不掉它。它的 `stdout` 和 `stderr` 都是日志通道。

```js
// kind: "node" 的最小骨架
const port = process.parentPort;
port.on("message", event => {
    if (event.data === null) { process.exit(0); }          // 输入结束 = 立即结束
    for (const line of String(event.data).split("\n")) {
        if (!line.trim()) continue;
        const frame = JSON.parse(line);
        if (frame.t === "hello") {
            port.postMessage(JSON.stringify({ t: "ready", protocol: 1, caps: [] }) + "\n");
        }
    }
});
```

握手与帧序列（两种 kind 相同）：

```text
host -> sidecar  {"t":"hello","protocol":1,"pluginId":…,"sidecarId":…,"cwd":…,
                  "mode":"preview"|"production","game":{"name":…,"version":…}}
sidecar -> host  {"t":"ready","protocol":1,"caps":[…]}
host -> sidecar  {"t":"req","id":1,"method":"…","params":…}    // 没有 id 就是通知
sidecar -> host  {"t":"res","id":1,"result":…}                 // 或 "error":{message,code?}
sidecar -> host  {"t":"evt","method":"…","params":…}
host -> sidecar  {"t":"bye"}
```

两条容易忽略的事实：

- **cwd 是游戏给的每个 sidecar 各自的可写目录**（在玩家的 userData 下），不是 app 目录。app 目录在
  打包产物里是只读的。
- **出厂游戏会丢掉 info 级的 sidecar stderr**，只留警告和错误——判据是行首的 `warn` / `error` 之类
  前缀。preview 全都显示。调试期看不到自己的输出时先看这一条。

## main.js（studio entry）

最小入口：

```ts
import { definePlugin } from "narraleaf-studio/plugin";

export default definePlugin({
  setup(app) {
    app.services.ui.notifications.info(`${app.manifest.name} loaded`);
  },
});
```

带清理函数：

```ts
import { definePlugin } from "narraleaf-studio/plugin";

export default definePlugin({
  setup(app) {
    const disposeKeybinding = app.services.ui.keybindings.register({
      id: `${app.plugin.id}.hello`,
      key: "mod+shift+h", // mod：macOS 上是 Cmd，其他平台是 Ctrl
      description: "Show plugin greeting",
      handler: () => {
        app.services.ui.notifications.success("Hello from plugin");
      },
    });

    return () => {
      disposeKeybinding();
    };
  },
});
```

`setup` 可返回：

```ts
void
Promise<void>
() => void | Promise<void>
Promise<() => void | Promise<void>>
```

## 贡献界面控件（`app.services.widgets`）

> **第三方插件不能再从 studio 入口注册控件。** 第三方插件的 studio 入口在自己的帧里运行（见 [plugin.md](./plugin.md#studio-entry-在自己的帧里运行)），而控件的编辑面画在 Studio 的界面编辑器里，只有 Studio 自己的页面做得到：`app.services.widgets.register` 在帧里调用即抛错。本节的 studio 一半只适用于内建插件；runtime 一半（`app.game.widgets`）不变。

一个 widget type 由 studio 入口注册作者化的那一半，runtime 入口注册游戏里画它的那一半，两边都要在
manifest 的 `contributes.widgets` 里声明这个 type：

```ts
app.services.widgets.registerMany([{
  type: `${app.plugin.id}.badge`,
  displayName: "Badge",
  icon: BadgeIcon,
  createDefaultElement: () => ({ name: "Badge", layout: { x: 0, y: 0, width: 240, height: 80 }, props: { label: "" } }),
  render: BadgeRenderer,
  createInspector: () => ({ id: `${app.plugin.id}.badge.inspector`, title: "Badge", fields: [...] }),
}]);
```

注册之后：

- 它出现在**插入面板的溢出菜单**里，行上带插件名；画布右键与图层大纲的「插入」子菜单同样列出它，
  行的悬停文案写「来自 <插件名>」。主行是**没有文字的图标**，所以插件 widget 一律放在溢出里。
- 它在**编辑器画布**里由这个 `render` 画（面板缩略图、组件预览、版本比较的两栏也走同一条），
  在**游戏**里由 runtime 入口注册的渲染器画。
- `createInspector` 的字段出现在属性面板里，与 Studio 自己的布局行合成一张表。
- 元素的数据由文档保管，与 type 认不认得无关。

### 插件不在时会发生什么

作者的项目可以在没装、被禁用或加载失败的插件下打开：元素**原样留在文档里**，画布上画一块
「未知控件」并写出 type，项目检查报 `ui/unknown-widget`（error，会挡构建），依赖表里那一行说明插件
是缺失还是被禁用。**不要在这上面自己造一套兜底**——`render` 返回 `null` 或画一个占位反而会让作者
以为控件是好的。

### 能装子元素的控件（`acceptsChildren`）

模块上写 `acceptsChildren: true`，这个控件就像 Container 一样能装别的元素：画布上选中它再用插入工具拖出的
控件落进它里面，图层大纲里能把元素拖进它，选中它时粘贴也粘进它里面。子元素由 `render` 的 `children`
收到，**已经画好、各自按坐标定好位**（和 Container 的自由布局一样）——把 `children` 放进控件自己画的
那个框里即可；不渲染 `children`，子元素就不会出现。

不写或写 `false` 就是叶子控件，和以前一样。插件停用时文档里它的子元素原样保留，只是在插件回来之前
不能再往里放东西。

`acceptsChildren` 是「作者放什么都收」。要的是内建 Slider / Switch 那种「只装自己造的部件」，用下面的 `partSlots`。

### 只装自己部件的控件（`partSlots`）

模块上写 `partSlots: ["track", "thumb"]`，这个控件就像 Slider 一样：里面只有它自己造的部件，别的什么都不收。
部件由 `createDefaultChildElements` 在插入时造出来，每个部件用 `extra: { partSlot: "<槽位名>" }` 说自己填哪个槽位：

```ts
app.services.widgets.register({
  type: `${app.plugin.id}.meter`,
  displayName: "Meter",
  icon: GaugeIcon,
  partSlots: ["fill"],
  createDefaultElement: () => ({ name: "Meter", layout: { x: 0, y: 0, width: 240, height: 24 }, props: { value: 0.5 } }),
  createDefaultChildElements: ({ element, generateId }) => ({
    children: [{
      id: generateId(), type: "nl.container", name: "Fill", parentId: element.id, childrenIds: [],
      layout: { x: 0, y: 0, width: 120, height: 24 },
      extra: { partSlot: "fill" },
    }],
  }),
  render: MeterRenderer,
});
```

之后宿主替它守住这条边界，和内建的部件控件是同一套代码：

- 画布上选中它再用插入工具画一个新控件，新控件落在它**旁边**，不落进去；图层大纲里它的部件之间没有落点，
  往里拖什么都落不进去；粘贴也不会粘进它里面。
- 部件拖不出去（拖出去就再也拖不回来了），但作者照样能选中、改样式、删除部件。
- `node project/app/ui.js check <file.ui> --plugin <插件目录>` 对一个不带声明槽位的子元素报 `ui.not_a_part`（error）。
- `render` 照常从 `children` 收到画好的部件。

写了 `partSlots` 就不用再写 `acceptsChildren`；两个都写时按 `partSlots` 算（有部件的控件不收别的），并在控制台说明。
插件停用时部件原样留在文档里，和 `acceptsChildren` 一样。

### 插件自己写给玩家的字（`registerWords`）

插件的编辑器里作者写给玩家看的字（菜单项的名字、画廊条目的标题），用 `app.services.localization.registerWords` 交给项目的译表：

```ts
const unregister = app.services.localization.registerWords({
  list: () => store.entries().map(entry => ({ id: `entry.${entry.id}.name`, text: entry.name, context: entry.group })),
  subscribe: listener => store.subscribe(listener),
});
```

- 每段有字母的字在译表「界面文本」里占一行，按插件名分组，也进导出与翻译进度；翻译单元是 `plugin:<插件 ID>/<id>`。
- `id` 用插件自己的、稳定的 id（字母、数字，中间可用 `.` `_` `-`）：译文挂在 id 上，用字本身拼 id 会让作者改一个字就丢掉全部译文。
- 列表变了就调用 `subscribe` 收到的 listener；插件卸载时登记自动收回。
- 游戏里用 runtime 入口的 `app.game.locale.words(id, text)` 取回当前语言的字（要声明 `runtimeCapabilities: ["locale"]`）；
  菜单栏标签写 `words: id`，由游戏在画菜单时取译文，见 [runtime-api.md](./runtime-api.md#gamemenu)。
- 作者选用翻译键的字跟着键翻译，不用再登记。让作者在「直接输入」与「翻译键」之间选，用插件 UI 的 `ui.WordsField`：
  与内建文本、按钮的同一个字段，值是 `{ text, key }`（`key` 为 `null` 表示直接输入）。

### 控件里玩家读的字（`widgetText`）

控件里有玩家读的字（标题、说明、按钮上的字）时，在 manifest 里按 widget type 列出这些 prop：

```json
"contributes": {
  "widgets": ["acme.badges.badge"],
  "widgetText": {
    "acme.badges.badge": [
      { "prop": "caption", "label": "Caption", "localized": { "zh": "说明", "ja": "キャプション" } },
      { "prop": "hint", "keyProp": "hintKey", "multiline": true }
    ]
  }
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `prop` | `string` | 存字的 prop，标识符写法（字母或下划线开头，只含字母、数字、下划线）。 |
| `keyProp` | `string` | 可选。作者选用翻译键时键名存在哪个 prop，缺省为 `<prop>LocalizationKey`。不能与任何 `prop` 或别的 `keyProp` 相同。 |
| `label` | `string` | 可选。属性面板里这段字的名字；缺省时只有一段字的控件显示「文本」，多段字的显示 prop 名。 |
| `localized` | `Record<string, string>` | 可选。`label` 的各语言写法，按 Studio 界面语言代码精确匹配，与插件名的 `localized` 相同。 |
| `multiline` | `boolean` | 可选。为 `true` 时属性面板给多行输入框；缺省为单行。 |

声明之后，宿主按内建文本与按钮的同一套规矩处理这些字：

- **属性面板**在「属性」页最上面加一个「内容」分组，每段字一个字段，与文本控件的同一个：「直接输入」或「翻译键」二选一；
  选翻译键时可以就地新建键、改键的源文本。**不要再为这些 prop 自己写字段**——宿主的字段就是它们的编辑入口。
- **画布**上，用翻译键的字显示键的源文本；直接输入的字按输入内容显示。
- **游戏**里，`render` 收到的 `element.props.<prop>` 已经是玩家当前语言下的字：键的译文（没有译文时为键的源文本），
  或者直接输入的字的译文。**渲染器永远不用自己查键**，读 prop 即可；玩家在游戏里切换语言时控件随之重画。
  `keyProp` 是宿主的，渲染器不要读它来决定显示什么。
- 直接输入的字有自己的翻译单元 `ui:<元素 id>.<prop>`，与内建控件的字一样**自动进项目的译表与导出**（项目有第二种语言时），
  用翻译键的字跟着键走。项目检查报缺译文、指向不存在的键；字形检查也读这些字。
- 删除翻译键、粘贴或导入指向本项目没有的键的控件时，这些 prop 与内建控件一样改为「直接输入」，保留键的文字与译文。

没有 `widgetText` 的插件与以前完全一样：prop 原样交给 `render`，Studio 不把它们当作玩家读的字。
声明在 manifest 里而不是在注册时，是因为 studio 入口编辑这个控件、runtime 入口画这个控件，两边读的必须是同一份声明。
蓝图的「设置文本」类节点和值绑定只作用于内建控件，不写这些 prop。

### 控件自己的事件（`logicApi`）

`logicApi` 说这个控件发哪些事件。写了 `supportsPrivateBlueprint: true`，元素就像内建控件一样有自己的
蓝图：属性面板多一个「交互」页（宿主加的，和内建控件那一页相同，插件自己的字段仍在「属性」页），
从那里打开蓝图；每个事件从它 `headNodeTypes` 里的头节点开始：

```ts
// shared.ts —— 两个入口都 import 这一份
import type { WidgetLogicApi } from "narraleaf-studio/runtime";

export const RATING_LOGIC: WidgetLogicApi = {
  supportsPrivateBlueprint: true,
  events: [
    { id: "mouseClick", displayName: "Mouse click", dispatchKind: "interaction",
      headNodeTypes: ["blueprint.event.head.mouseClick"] },            // 内建控件用的头
    { id: "rated", displayName: "Rated", dispatchKind: "interaction",
      headNodeTypes: ["acme.rating.onRated"] },                        // 插件自己注册的头
  ],
  commands: [], readableState: [], writableProps: [],
};

export const ON_RATED = {
  type: "acme.rating.onRated", displayName: "On Rated", category: "Events",
  graphKinds: ["event"], isPure: false, role: "eventHead",
  pins: [
    { id: "then", kind: "output", semantic: "exec", label: "Then" },
    { id: "stars", kind: "output", semantic: "data", valueType: "integer", label: "Stars" },
  ],
  execute: () => ({ nextPort: "then" }),
};

// render 里：props.dispatchEvent?.("rated", { stars: 4 });
```

- **头节点只能是两种**：内建控件为同一件事用的头（`blueprint.event.head.mouseClick`、`.init`、
  `.onBroadcast` ……），或者本插件注册、`role: "eventHead"` 的节点（type 以插件 ID 为前缀）。别的名字会被
  丢掉；一个头都不剩的事件整条丢掉——没有头就没有图能从它开始。两种情况都会在控制台说明是哪个事件。
- **插件自己的头只出现在点名它的控件的蓝图里**，页面蓝图和全局蓝图的节点面板里没有它：只有控件发事件时
  才会启动它，别处放了也永远不会跑。
- **头节点的输出针脚就是事件 payload 里同名的字段**（上例 `stars` 读 `payload.stars`）。头节点不会被执行，
  它的 `execute` 只是占位。
- 指针、Init / Flush、页面进出这些**内建控件都有的事件，宿主会替它发**，只要 `logicApi` 声明了；
  只有控件自己知道发生了的事要 `render` 里用 `dispatchEvent` 发。
- 按键、广播、全屏与窗口焦点是**环境事件**：不是控件发的，是宿主对页面上每个有蓝图的控件发的，节点面板也在
  每个控件的蓝图里都给它们的头。所以 `supportsPrivateBlueprint: true` 的控件**不用声明就听得到**——宿主替它补上
  （`keyDown`、`keyUp`、`onAnyBroadcast`、`onBroadcast`、`windowFullscreenChanged`、`windowFocusChanged`），
  和内建控件一样；插件自己声明了同 id 的事件就用它自己的。
- **runtime 入口要把同一份 `logicApi` 写进 `app.game.widgets.register({ type, render, logicApi })`**，
  头节点也要在 runtime 入口 `app.game.blueprintNodes.register` 一次——游戏里读不到 studio 入口的东西。
  漏了这一步，编辑器里一切正常，Dev Mode 和出货游戏里事件接不到任何图。
- 和内建控件一样，**别的元素的蓝图不能直接听这个控件的事件**：内建控件里只有点击（Element Click）和
  重绘（Element Flush）能从别处点名监听。要让别处知道，就在控件自己的蓝图里写别的元素、或者发广播。
- **脚本图层听得到插件自己的头。** 控件的蓝图里可以放一层脚本（`.ts` 文件），它和图层一样逐个事件被调用：
  从内建头开始的事件按内建名字导出（Mouse Click 是 `onMouseClick`，与任何控件上一样）；从**本插件自己的头**开始的
  事件按**事件 id** 导出（`rated` → `onRated`），`event` 参数就是 `dispatchEvent` 发出的 payload——头节点输出针脚在图里
  读的是同一份。新建脚本时文件头一行「Called from here: …」列出这个控件的脚本会被哪些名字调用，Dev Mode 对一个一个
  都没导出的脚本报错并列出这些名字。
- 脚本的类型由工程的 `scripts/.narraleaf/project.d.ts` 从**当时已加载的插件**写出（插件晚于工程加载，加载后会重写一次）：
  `WidgetCtx<"acme.rating.stars">`、`WidgetEvent<"acme.rating.stars", "rated">`、`WidgetHandler<"acme.rating.stars", "rated">`
  都能用，payload 的字段类型来自头节点的数据输出针脚（`integer` / `float` 是 `number`，`string`、`boolean` 照名，其余 `unknown`）。
- 所以**事件 id 要拼得成导出名**（字母开头，只含字母、数字、下划线），也**不能和同一控件上另一个事件抢同一个导出名**
  （包括每个控件都有的 `elementClick` / `elementFlush`）。不满足的那个事件照样能在图层里用，只是脚本图层没有它，
  注册时控制台会点名。

### `render` 抛错只毁掉这一个控件

编辑器画布与游戏都把插件的 `render` 放在错误边界后面：抛错的那个元素变成「控件绘制失败」并写出
type，错误进控制台，同一页上别的控件照常画。这是宿主的兜底，不是可以依赖的错误处理——
渲染器该自己处理拿不到的数据。

## 行内文本效果（`app.services.inlineTextEffects`）

行内文本效果是作者选中一段对白后加上的一种画法，像粗体一样按文本段保存，例如让文字抖动。studio 入口
注册对白文本工具栏里的那一项，runtime 入口注册游戏里画这段文字的组件，两边用同一个 id，并都要在
manifest 的 `contributes.inlineTextEffects` 里声明：

```ts
// main.js（studio 入口）
const tr = app.services.i18n.createTranslator(MESSAGES);
app.services.inlineTextEffects.register({
  id: `${app.plugin.id}.shake`,
  get label() { return tr.t("shake"); },
  params: [
    { key: "intensity", get label() { return tr.t("intensity"); }, min: 1, max: 10, step: 1, default: 3 },
  ],
});

// runtime.js（runtime 入口）
app.game.inlineTextEffects.register({ id: `${app.plugin.id}.shake`, render: ShakeText });
```

注册之后：

- 对白文本工具栏出现「效果」按钮（没有任何插件注册效果时不出现）。作者选中文字后打开它，选一种效果，
  再用滑块调参数。`label` 每次绘制都会重新读取，写成翻译器上的 getter 就能跟随界面语言切换。
- 参数只支持数字，`default` 必须在 `min` 与 `max` 之间。参数停在默认值时不写进文档，所以之后调整默认值，
  没动过滑块的文本会跟着变。
- 编辑器里带效果的字只加一条虚线下划线，不播放效果；效果只在游戏里画。
- Script View 里写作 `{fx <效果 id> intensity=6}…{/fx}`，导出再导入不会丢。

游戏里，这段文字编译成引擎的一个 `Word`，交给 runtime 入口注册的组件画。组件收到
`RuntimeInlineTextEffectRenderProps`：

- `children`：引擎排好的字，注音、竖排、逐字淡入都已经处理。画它就能保留这些效果。
- `text` / `fullText` / `revealed` / `done`：已经显示出来的字、整段字，以及显示进度。只有要逐字摆放时才用 `text`。
- `hasRuby`：这段字带注音。注音在 `children` 里，`text` 里没有。
- `params`：作者设置的参数值，停在默认值的参数不在里面。

默认情况下，带效果的字**不拦截玩家的点击**，点在上面照常推进对白。要做可以点击的字（例如点开术语解释），
注册时传 `interactive: true`。组件抛错时这段字按无效果显示，错误进控制台，对白框照常工作。

插件不在时，游戏里这段字按普通文字显示。项目检查报 `text/unknown-effect`（error），依赖表记录用到的效果，
构建时会带上提供它的插件，插件缺失或被禁用时构建报错。内建的 Text Effects 插件
（`src/builtin-plugins/text-effects/`）是参照实现。

## 扩展文本编辑器（`app.services.textEditor`）

Studio 的文本编辑器（Other 分类里 `.txt` / `.md` / `.ini` 等资产的 Monaco 标签页）只提供编辑本身：
读写、编码切换、防抖自动保存。**Markdown 的语法高亮增强、预览、格式化等一律由插件提供**，Studio 不内建。
这一层是纯命令式的，跟 `ui.panels` 一样**没有** manifest `contributes` 项。

```ts
registerLanguage(def: PluginTextEditorLanguageDef): PluginCleanup;
registerPreview(def: PluginTextEditorPreviewDef): PluginCleanup;
registerAction(def: PluginTextEditorActionDef): PluginCleanup;
```

三者的 `id` 都必须以插件 ID 为前缀，否则注册时抛错。`extensions` 带不带前导点都可以，大小写不敏感。

```ts
import { definePlugin } from "narraleaf-studio/plugin";
import { renderMarkdown } from "./markdown";

export default definePlugin({
  setup(app) {
    const id = app.plugin.id;

    // 语法：懒注册。这里只是登记，真正进 Monaco 是在第一次打开匹配扩展名的文档时——
    // 所以在 setup 里注册不会把 Monaco 拖进 Studio 启动路径。
    app.services.textEditor.registerLanguage({
      id: `${id}.mermaid`,
      extensions: ["mmd"],
      monarch: { tokenizer: { root: [[/^graph\b/, "keyword"]] } },
    });

    // 预览：组件渲染在编辑器右半边，props 是活的缓冲区内容。
    app.services.textEditor.registerPreview({
      id: `${id}.markdown`,
      extensions: ["md", "markdown"],
      title: "Preview",
      component: ({ text, active }) => renderMarkdown(text, { animate: active }),
    });

    // 动作：不写 extensions 就对所有文本文档生效。
    app.services.textEditor.registerAction({
      id: `${id}.format`,
      title: "Format",
      extensions: ["md"],
      run: ctx => ctx.setText(formatMarkdown(ctx.getText())),
    });
  },
});
```

预览组件拿到的 props（`PluginTextEditorPreviewProps`）：

| 字段 | 含义 |
|---|---|
| `text` | **编辑器缓冲区的当前内容**，不是磁盘上的字节。落后于最后一次保存的预览没有意义 |
| `encoding` | 当前编码 id（`"utf8"` / `"gbk"` / …） |
| `fileName` | 资产显示名，含扩展名 |
| `assetId` | 资产 id |
| `active` | 所在标签页是否是激活的。做动画或轮询的预览应该在它为 false 时停下来 |

动作拿到的 `PluginTextEditorActionContext` 是 `{ assetId, fileName, encoding, getText(), setText(text) }`。
`setText` 写进的是活模型，会走正常的内容变更路径——可撤销，并且和敲键盘一样吃那份防抖自动保存，
所以动作不需要知道文本资产是怎么落盘的。

### 两条会让你以为"接口没实现"的规则

- **注册表为空时界面上什么都不画。** 预览开关和动作按钮只在**当前文档的扩展名**有匹配的注册项时
  才出现在编辑器状态条上。没装这类插件的 Studio 不会留下任何禁用控件——所以"预览按钮没出现"
  通常是 `extensions` 没匹配上，而不是 API 没做。
- **冻结工作区时**：预览开关是"看"，照常可用；动作能改写文档，是"写"，会被禁用。

## 给 AI Agent 的工具（`app.services.agent`）

作者在 设置 ▸ Agent 接入 打开 MCP 端点后，Claude Code、Codex 等 Agent 就能调用 Studio 的工具。插件可以加上自己的：

```js
app.services.agent.registerTools([{
    name: "acme.notes.add_note",          // 必须在 contributes.agentTools 里声明，write 也要一致
    title: "Add a note",                  // ≤ 80 字符，显示在作者的 Agent 日志里
    description: "Adds a note ...",       // ≤ 1200 字符，写给模型看：做什么、何时用、易犯的错
    inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"], additionalProperties: false },
    write: true,
    async handler(args, { clientName }) {
        const notes = (await app.services.storage.readJson("notes")) ?? { items: [] };
        notes.items.push(args.text);
        await app.services.storage.writeJson("notes", notes);
        return { text: "Added.", data: { count: notes.items.length } };   // 或直接返回字符串；拒绝用 { error: { code, message, hint } }
    },
}]);
```

- 对外名字是插件 ID 和工具名各自把 `.`、`-` 换成 `_`，中间用 `__` 连接：`acme.notes.add_note` → `acme_notes__add_note`（最长 64 字符）。
- `inputSchema` 只能用 `type / description / properties / required / items / enum / additionalProperties / minimum / maximum / default / oneOf`，参数在 handler 之前按它校验；`project` 由宿主添加并用于路由，handler 拿不到。
- 宿主对插件工具与内建工具一视同仁地把关：`write: true` 的工具在作者未允许写入、暂停 Agent、工程冻结或 Live 会话时被拒绝，插件无法绕过。作者还可以在设置里关掉某个插件的工具。
- `write: false` 的工具运行期间，`storage.writeJson` 会抛错——宿主对只读工具的约束仅此而已：它不受作者的写入开关把关，你的 `app` 能做的事它的 handler 都能做。只要工具会以任何方式修改项目，就必须声明为 `write: true`。
- `write: true` 的工具运行期间，所有 `storage.writeJson` 被记录为**一步撤销**（「Agent：<标题>」）。撤销/重做会把各命名空间写回，然后调用你用 `workspace.registerReloader` 注册的重载函数——不注册的话，撤销改了文件却没改你内存里的数据。
- 返回值上限：文本 60 000 字符（超出截断）、`data` 60 000 字符 JSON（超出丢弃）、最多一张 PNG/JPEG。
- **Agent 读到的只有 `text`（和图片）**：`data` 不会发给客户端——有的客户端（Claude Code）见到结构化数据就只给模型看它、不看文本，所以宿主只发文本。模型需要的一切都写进 `text`。
- 工具随插件卸载而撤销；工具列表变化时，已连接的客户端会收到 `notifications/tools/list_changed`（打开了通知流的客户端），其余客户端下次 `tools/list` 时看到。

内建的 Gallery（`src/builtin-plugins/gallery/agentTools.ts` 与 `agent/guide.md`）是完整的参考实现。

## 自带 Agent（`app.privileged.agent`）

「给 AI Agent 的工具」是插件**向**外部 Agent 提供工具；这一节相反，是插件**自己**运行一个 Agent，让它改当前工程。
工作区渲染进程被关在网络笼子里，插件存储是工程里的明文 JSON，`AgentManager` 也没有任何 IPC 入口，
所以联网、凭据、调工具三件事都只能由主进程代做，并各自按插件身份校验。

在 `permissions` 里声明需要的 capability（见上文表格），然后：

```ts
const { network, secrets, tools } = app.privileged.agent;

// 1. 读工具表：与 MCP 端点给外部 Agent 的是同一张表
const listed = await tools.list();          // { success, data?: { tools }, error? }

// 2. 凭据：作者在 Studio 自己的窗口里输入；插件只拿得到「是否已存」
await secrets.set({ name: "api.anthropic.com", label: "Anthropic API key" });
const stored = await secrets.list();        // [{ name, available }]

// 3. 调工具：会改工程的调用先由主进程在 Studio 窗口里问作者
const result = await tools.call({ name: "story_show", args: { scene: "hallway" } });
// result.data 是 { ok: true, content } 或 { ok: false, error: { code, message, hint } }；拒绝是结果，不是传输失败
```

发请求要自己拼一个 `fetch` 交给模型 SDK（`network.request` / `network.cancel` / `network.onFrame`）：
请求体以流式帧推回窗口，主进程会剥掉请求里的所有认证头再注入封存的凭据。

边界（都会让调用失败，失败原因在 `error` 里）：

- **地址**要经作者允许，按「插件 × 地址」记，只到关闭 Studio 为止；只发 GET / POST，请求体 16 MB。
- **不跟随重定向**。开启「使用系统代理」时，Chromium 会把重定向直接报成失败，不会返回 3xx。
- **工程**永远取调用窗口自己的，插件不能指定别的工程。
- **写入确认**：每个 `write: true` 的调用逐条在 Studio 窗口里确认；`tools.setFullAccess(true)` 之后不再逐条问
  （打开时同样要作者确认）；`tools.cancel()` 收回本插件在该窗口里还没被回答的问题。
- **确认窗口里的名字**由主进程按安装记录给出：第三方插件显示 manifest 的 `name`；`name` 为空，或与 Studio、任一内建插件的名字（任何语言）相同，
  显示插件 ID。`localized` 里的名字在这里不用。内建插件显示「界面语言的名字（英文名）」。
- **暂停 / 冻结 / 不可信工程 / 团队只读**照常拒绝，不受上面两个开关影响。

内建的 Sidekick（`src/builtin-plugins/sidechat/`）是完整的参考实现。

## 机器本地存储（`app.privileged.storage`）

`storage.use` 给插件一块属于自己的机器本地 JSON 存储。它**不在工程目录里**：工程受版本控制，插件写进去的东西会跟着作者的提交一起走。文件在用户数据目录的 `plugin-storage/project-<hash>/<pluginId>/<namespace>.json`，`<hash>` 与 Dev Mode 存档用同一套工程身份，所以移动工程文件夹不会丢。

```ts
const ref = { namespace: "drafts", key: "current" };
await app.privileged.storage.write(ref, { version: 1 });
const answer = await app.privileged.storage.read(ref);
if (answer.success && answer.data.found) {
    // answer.data.value
}
await app.privileged.storage.list("drafts");  // { keys: string[] }
await app.privileged.storage.remove(ref);           // { removed: boolean }
```

- **归谁**：插件 id 取自主进程解析的 actor，不在 payload 里，一个插件碰不到另一个插件的存储；工程永远是当前窗口打开的那个。
- **值**：任意 JSON 值，序列化后最多 4 MB；一个 namespace 最多 64 个键。
- **名字**：namespace 最多 64 字符、key 最多 128 字符，均为 `[A-Za-z0-9][A-Za-z0-9._-]*`。
- **写入**：每个 namespace 一个文件，经临时文件原子替换；同一文件的写入在主进程里排队。
- **失败**：读不到、写不进都以 `success: false` 返回，由插件决定怎么告诉作者。文件损坏时，遇到它的那次调用失败，文件改名为 `<namespace>.json.unreadable-<时间>` 留在原处，之后的调用从空存储开始。

一个 namespace 里放多少份文档由插件自己决定。Sidekick 的会话列表把顺序和标题写进 `sessions/index`，每段会话各占 `sessions/session-<id>`，所以列出会话不必读正文。键数上限 64 是硬的，超出后写入失败。

## runtime.js（runtime entry）

runtime 入口在 Dev Mode 窗口、Preview 和打包后的游戏中执行，用于注册蓝图节点的 `execute` 绑定和插件 widget 的游戏渲染器。它没有 Studio services、没有特权能力；`setup` 返回值被忽略（游戏环境没有卸载生命周期）。

```ts
import { defineRuntimePlugin } from "narraleaf-studio/runtime";
import { createNodes } from "./nodes";
import { BadgeRenderer } from "./badge";

export default defineRuntimePlugin({
  setup(app) {
    app.game.blueprintNodes.registerMany(createNodes());
    app.game.widgets.register({ type: `${app.plugin.id}.badge`, render: BadgeRenderer });
    app.game.log("info", "runtime bindings registered");
  },
});
```

`app.game.blueprintNodes.register` 只读取 `type`、`displayName`、`execute` 三个字段，所以可以直接传入与 studio 入口共享的完整 `PluginBlueprintNodeDef` 对象。node type 必须以插件 ID 为前缀。

widget 渲染器那一侧收的是 `RuntimeWidgetRendererProps`（见 [runtime-api.md](./runtime-api.md)），里面**没有 `hostAdapter`**：宿主给内建渲染器的那份 props 会一路带出存档、本地化、退出应用的整套宿主 API，而插件的 manifest 没有声明过它们。studio 侧 `PluginWidgetModule.render` 收的是**同一份** props，所以一个 render 函数放进共享模块、两个入口各注册一次就行。

推荐把节点定义放进 `src/nodes.ts` 由两个入口共同 import：studio 入口注册完整定义（palette + 编辑器预览），runtime 入口注册游戏 execute。这样 execute 逻辑只写一次。内建 Gallery 插件（`src/builtin-plugins/gallery/`）是参照实现。

### ⚠ 插件 UI 用的 Tailwind class 必须已经存在于样式表里

插件面板渲染在 Studio 窗口里，共用**同一份**已经编译好的 Tailwind 样式表——插件自己的 bundle 里没有 CSS。
Tailwind 只会生成它在 `content` glob 扫到的 class，所以：

- **内建插件**（`src/builtin-plugins/`）已被 `tailwind.config.js` 的 content 收录，随便写。
  （这条是 2026-07-28 补的：在那之前内建插件不在扫描范围内，Gallery 的
  `grid-cols-[repeat(auto-fill,minmax(150px,1fr))]` 从未被生成，网格静默塌成一列。）
- **第三方插件**在构建时并不存在，**无法**让样式表新增 class。只能使用 Studio 自己已经用到的
  utility。写了没有的 class 不会报错，只会毫无效果——这类 bug 极难自查，务必先在真 app 里看一眼。

execute 拿到的 `ctx` 只有 `params` / `resolveInput` / `eventName` / `eventPayload` / `signal` / `game`。宿主能力一律走 `ctx.game`——也就是 `setup(app)` 收到的同一个能力门控对象，manifest 里 `contributes.runtimeCapabilities` 声明什么就有什么：

```ts
execute: async ctx => {
  // 未声明（或本环境背不动）的域在对象上不存在，不是会抛错的方法——所以要判存降级。
  await ctx.game.store?.set("key", value);   // 需声明 "store"
  return { nextPort: "next" };
},
```

编辑器本身没有游戏可读，因此节点在 Studio 内预览执行时 `ctx.game` 上的门控域全部缺席，节点必须能降级运行。

### 数据输出引脚

节点用 `execute()` 返回值里的 `outputValues` 发布自己声明的数据输出引脚，下游节点照常用连线读：

```ts
execute: async ctx => {
  const rows = await loadRows(ctx);
  return { nextPort: "next", outputValues: { entries: rows, count: rows.length } };
},
```

⚠ **`isPure: true` 的节点做不到这件事。** pure 节点没有 exec 引脚，宓主的执行器永远走不到它，
`execute()` 根本不会被调用；pure 节点的输出由宓主自己的数据解析器产出，而那条链只认识内建节点类型。
**产值节点一律写成 `isPure: false` 加 exec 引脚**，内建 Gallery 插件就是这么做的。

### 节点交出的行（`structs`）

节点交出一组记录（画廊条目、成就、商店货品）时，在 manifest 里声明这种记录的形状，再把输出引脚的类型写成它：

```json
"contributes": {
  "blueprintNodes": ["acme.shop.getGoods"],
  "structs": [
    {
      "id": "acme.shop.good",
      "name": "Shop item",
      "localized": { "zh": "商品", "ja": "商品" },
      "fields": [
        { "key": "id", "type": "string" },
        { "key": "name", "type": "string" },
        { "key": "price", "type": "number" },
        { "key": "icon", "type": "image" },
        { "key": "owned", "type": "boolean" }
      ]
    }
  ]
}
```

```ts
{ id: "goods", kind: "output", semantic: "data", valueType: "array<struct:acme.shop.good>", label: "Goods" }
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | `string` | 形状的 id，以插件 ID 为前缀。引脚类型里写 `struct:<id>`（一条）或 `array<struct:<id>>`（一组）。 |
| `name` | `string` | 编辑器里这种形状的名字。 |
| `localized` | `Record<string, string>` | 可选。`name` 的各语言写法，按 Studio 界面语言代码精确匹配。 |
| `fields` | `{ key, type }[]` | 每行带的字段，按这个顺序显示。`type` 是 `string` / `number` / `boolean` / `image` / `color` / `json` 之一；同一个 `key` 不能出现两次。 |

声明之后，插件交出的行与引擎自己的（结局、存档条目）同等对待：

- 列表在「编辑内容」的「结构」里可以直接选这种形状，字段由插件提供、不可编辑，作者不用再照着文档手抄字段名。
- 从这个引脚拖线时，菜单最上面列出每个字段；「获取字段」按字段名读，输出带字段的类型。
- 「设置列表内容」收到缺少列表字段的行时，画布与项目检查都会报出来。
- 字段的 id 就是 `key`：插件的行没有让作者改名的余地，也就不需要第二个名字。

声明在 manifest 里而不是在注册时，是因为编辑器、运行中的游戏和命令行检查都要知道形状，三者都在执行插件代码之前就读 manifest。
插件没有加载时（被禁用、未安装），用它形状的列表画不出字段，与它的节点一样不可用；项目的依赖提示会指出是哪个插件。

### 节点文字的翻译

节点卡片上的标题、分类、引脚标签、检查器标签和选项文字，都是写在定义里的英文原文。要让它们跟随
Studio 的界面语言，在定义上加 `translations`：按语言代码分表，每张表把**定义里出现的英文原文**映射到该语言的写法。

```ts
const NODE_TRANSLATIONS = {
  zh: {
    "Use Item": "使用物品",
    "Inventory": "物品栏",
    "Item Id": "物品 Id",
  },
  ja: {
    "Use Item": "アイテムを使う",
    "Inventory": "持ち物",
    "Item Id": "アイテム Id",
  },
};

{
  type: `${PLUGIN_ID}.use-item`,
  displayName: "Use Item",
  category: "Inventory",
  translations: NODE_TRANSLATIONS,
  // ...
}
```

- 键必须与定义里的英文**逐字一致**。对不上的条目不报错，界面上继续显示英文。
- Studio 自己已经翻译的词（`In`、`Next`、`Count`、`Name` 等）一律沿用 Studio 的译法，插件表里的同名条目不生效。
- 同一个英文原文在同一种语言下只有一种译法。两个插件为同一个词写了不同译法时，以后注册的为准。
- 当前语言没有对应的表时显示英文。
- 该表只在 Studio 编辑器里生效（节点卡片、添加节点菜单、蓝图检查结果）；runtime 入口不读取它。
- 插件面板自己的文字仍然用 `app.services.i18n.createTranslator`。面板里要提到节点上的词（节点名、选项）时，
  按翻译器的 `locale` 从同一张表取，写法就与卡片一致。
- 添加节点菜单和卡片标题悬停时显示的节点说明只有内建节点有，插件节点不显示说明。

内建 Gallery 插件的 `GALLERY_NODE_TRANSLATIONS` 是参照实现（面板与编辑器经 `galleryNodeWord` 读同一张表），
旁边的 `i18n.test.ts` 演示了怎样逐个检查节点用到的每一个词。

### 控件属性的值绑定（Blueprint Value 图）

插件节点默认不在值绑定的调色板里，但可以**自己声明**进去：

```ts
{
  type: `${PLUGIN_ID}.getLabel`,
  isPure: false,
  allowInBlueprintValueGraph: true,
  // ...
}
```

内建节点能不能进那张表是宓主**逐个审核**出来的，而插件节点没法这么审
（你写的 `isPure` 只是你自己的说法），所以它改成你声明、**真正的限制由值运行时目前的行为决定**：

- 节点像在任何其他图里一样被**执行**，异步也可以；
- 编辑器预览值绑定时 `ctx.game` 上的门控域全部缺席，节点必须能降级；
- 图没走到 `Return Value` 时，绑定保留上一次解析出的值；
- ⚠ **最卡人的一条**：值绑定靠「解析数据引脚时记下的 Element / 属性读取」来决定什么时候重跑，
  而它看不见插件节点读了什么。**建在插件节点上的绑定只会因宓主的依赖刷新，不会因你的。**
  需要跟随插件自己的数据变化时，用事件图 + `Set List Content` 这类写入节点，别用值绑定。

## 构建要求

如果用 TypeScript 或 React 编写插件，把源码按 target 打包为独立的 ESM 入口。Studio 会提供 `narraleaf-studio/plugin`、`narraleaf-studio/runtime` 和 React host runtime；这些包必须 external，避免把第二份 React 打进插件。

Vite 示例（双入口）：

```ts
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    lib: {
      entry: {
        main: "src/main.tsx",
        runtime: "src/runtime.ts",
      },
      formats: ["es"],
      fileName: (_format, entryName) => `${entryName}.js`,
    },
    rollupOptions: {
      external: [
        "narraleaf-studio/plugin",
        "narraleaf-studio/runtime",
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
      ],
    },
  },
});
```

输出后把 `dist/main.js`、`dist/runtime.js` 放到插件包根目录，或把 manifest 的 `entries` 指到输出位置。注意每个 entry 必须自包含：runtime entry 不能在运行时 import 插件包内的其他文件。

不要 external `lucide-react`，除非 Studio 后续明确提供该 host module。插件可以自己 bundle 图标库，也可以先用文本按钮或传 `icon: null`。

## 安装和验证

1. 打开 Launcher 的「插件」页（工作区左边栏的「插件」面板有同一份列表）。
2. 选择「从文件夹安装」（Install from folder），选中包含 `manifest.json` 的插件目录（构建产物目录，例如 `dist/`）。
3. 在弹出的权限窗口中批准。批准后插件自动启用。
4. 打开项目，在插件面板中确认它显示「正在此处运行」。

改完代码后的循环：重新构建，再「从文件夹安装」同一目录（同版本直接覆盖；权限没有扩大就沿用原授权），
然后在工作区插件面板该插件行的菜单里选「在此工作区重新载入」。每次载入的 `import()` 都带一次性的查询参数，
所以**同版本重装后重新载入跑的就是新代码**，不需要提升版本号，也不需要重开工作区。
载入失败的插件在同一菜单里是「重试」。runtime 入口的改动在重新运行 Dev Mode 后生效。

插件注册在 `window` 上的监听、打过的全局补丁收不回来；碰到这类残留时用插件面板横幅上的「重启」重启工作区。

## API 参考

- studio entry（`PluginApp`：services、UI kit、privileged）：[studio-api.md](./studio-api.md)
- runtime entry（`RuntimePluginApp`：game.blueprintNodes、log、故事级运行时模式）：[runtime-api.md](./runtime-api.md)
- 系统协议（manifest、授权、加载链路、打包、执行环境矩阵）：[plugin.md](./plugin.md)

## 推荐创建模板

```ts
import { definePlugin } from "narraleaf-studio/plugin";

export default definePlugin({
  async setup(app) {
    const prefix = app.plugin.id;

    // 每个 register / registerMany 都返回 PluginCleanup，并由宿主记账：插件卸载时宿主会回收它们，
    // 所以这里不必自己返回 cleanup。只有宿主不知道的资源（定时器、自己挂在 window 上的监听）才需要。
    app.services.ui.keybindings.registerMany([
      {
        id: `${prefix}.command`,
        key: "mod+shift+p",
        description: "Run plugin command",
        handler: () => app.services.ui.notifications.info("Command executed"),
      },
    ]);

    app.services.ui.actions.register({
      id: `${prefix}.action`,
      label: "Plugin Action",
      tooltip: "Run plugin action",
      onClick: () => app.services.ui.notifications.success("Action executed"),
      order: 900,
    });

    const timer = setInterval(() => { /* 宿主不知道的资源 */ }, 60_000);
    return () => clearInterval(timer);
  },
});
```

## 常见失败原因

| 现象 | 检查 |
| --- | --- |
| 安装失败 | `manifest.json` 不是合法 JSON，或 `id` / `version` / `entries` 校验失败（`manifestVersion` 必须是 `2`，`entries` 至少声明一个 target，每个入口文件必须存在）。 |
| 更新后仍不能启用 | 新版本的权限比已批准的多（新增运行时能力、网络地址、Agent 工具等），需要重新授权；拒绝会停用插件。 |
| workspace 不加载插件 | 插件不是 `enabled` 状态、没有声明 `entries.studio`，或上次有 `lastError`。改好代码、重装后在插件面板该行的菜单里按「重试」，它清掉 `lastError` 并在当前窗口重新载入。 |
| 重装后行为没变 | 还没重新载入。在插件面板该行的菜单里选「在此工作区重新载入」。 |
| 快捷键只在 macOS 上生效 | `key` 写了 `cmd`，它在所有平台都表示 Meta 键。跨平台写 `mod`。 |
| `import` 失败 | 入口不是 ESM，或打包后仍有未被处理的外部依赖。 |
| `definePlugin` 不可用 | 插件不在 workspace plugin runtime 中运行，或导入名不是 `narraleaf-studio/plugin`。 |
| `defineRuntimePlugin` 不可用 | 代码不在游戏执行环境（Dev Mode/Preview/Production）中运行，或导入名不是 `narraleaf-studio/runtime`。 |
| 蓝图节点/widget 注册抛错 | type 没有以插件 ID 为前缀，或没有在 manifest `contributes.blueprintNodes` / `contributes.widgets` 中声明。 |
| Preview 启动报 "Plugin validation failed" | 项目用到的插件节点/widget 缺运行时提供方：插件被禁用/未安装、没有 `entries.runtime`、版本与项目记录不兼容，或该 type 未列入 `contributes`。 |
| widget 在编辑器可见但游戏中不渲染 | runtime 入口没有 `app.game.widgets.register` 该类型的渲染器。 |
| 画布上是「未知控件」 | 该 type 没有注册：插件未装、被禁用、加载失败，或 studio 入口没有 `app.services.widgets.register`。 |
| 画布上是「控件绘制失败」 | 这个元素的 `render` 抛错了，堆栈在窗口的 DevTools 控制台里。 |
| 文件操作被拒绝 | manifest 权限路径、mode、recursive 或插件版本授权不匹配。 |
| action/panel/widget 覆盖内建项 | 贡献 ID 没有用插件 ID 前缀。 |
