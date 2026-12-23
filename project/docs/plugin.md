# NarraLeaf Studio 插件系统

本文记录 NarraLeaf Studio Plugin System V2 的真实边界、数据协议、加载链路和权限细节。面向插件创建的步骤文档见 [create-plugin.md](./create-plugin.md)，API 参考见 [studio-api.md](./studio-api.md) 与 [runtime-api.md](./runtime-api.md)。

## 系统边界

插件是安装在 Studio `userData/plugins` 下的本地已打包代码块。V2 把"执行环境（target）"作为一等公民：一个插件包最多声明两个入口，各自在不同的世界执行。

| target | 执行位置 | Host API | 职责 |
| --- | --- | --- | --- |
| `studio` | workspace 窗口里、插件自己的一个帧（内建插件除菜单栏外仍在 workspace 页面里；不在 Launcher、Settings、Project Wizard、Dev Mode 窗口） | `narraleaf-studio/plugin` | 编辑器扩展：边栏、actions、editors、widget、蓝图节点元数据、动态选项源 |
| `runtime` | 所有游戏执行环境：Dev Mode 窗口、Preview、Production | `narraleaf-studio/runtime` | 游戏逻辑：蓝图节点 `execute` 绑定 |

每个入口都是预构建的 ESM 文件。Studio 不编译插件源码，也不解析插件依赖树；每个环境只加载 manifest 声明的对应 entry 文件。插件开发者需要提前把依赖打包进入口文件：

```tsx
// studio entry
import { definePlugin, ui } from "narraleaf-studio/plugin";
// runtime entry
import { defineRuntimePlugin } from "narraleaf-studio/runtime";
```

studio entry 如果使用 React/JSX，必须把 `react`、`react-dom`、`react-dom/client`、`react/jsx-runtime`、`react/jsx-dev-runtime` 作为 host external，由 Studio import map 指向宿主版本，避免插件边栏出现第二份 React。runtime entry 也由宿主提供 React、React DOM 和 JSX runtime，供游戏中的插件 widget 渲染使用；它没有 `react-dom/client`。

runtime entry 的安全模型与 studio entry 不同：它作为游戏代码运行（打包后跑在玩家机器上），没有 `app.privileged`、没有 Studio services；网络访问由 pack 的网络策略统一管控。

内建插件源码放在 `src/builtin-plugins/*`，构建产物放在 `dist/builtin-plugins/*`。主进程启动扫描前会把发布目录里的内建插件同步到 `userData/plugins`，所以内建插件和本地安装插件走同一套 manifest、descriptor、协议加载和 Launcher 展示模型。

### studio entry 在自己的帧里运行

第三方插件的 studio entry 不在 workspace 页面里执行。每个插件有一个自己的源 `app://pf-<插件 ID 的摘要>`，Studio 在 workspace 窗口里为它建一个看不见的 iframe（`sandbox="allow-scripts allow-same-origin"`），入口在那里 `import()`。它和 workspace 页面不同源，也和别的插件不同源，各在自己的进程里：

- 插件碰不到 workspace 的 `window`、DOM、React 树和 Studio 自己的模块，也碰不到别的插件。
- `app` 是通道另一头的一份等价物：`app.services`、`app.privileged` 的每个调用变成一条消息，由 workspace 页面里那份真正的 `app` 执行；能调到的就是 [studio-api.md](./studio-api.md) 列出的那些，没有别的。
- 帧的 Content-Security-Policy 只放行它自己的三样东西（帧文档、插件入口、插件 API 模块），`connect-src 'none'`；主进程按「哪个帧在请求」再拦一次，帧读不到 `app://windows/*`、`app://fs/*` 和别的插件。
- 面板、编辑器页签、文本预览画在插件自己的**视图帧**里：Studio 在该出现的位置放一个同源于插件、不带脚本的 iframe（`sandbox="allow-same-origin"`），插件的帧往里渲染。视图用 Studio 的样式表和主题，出不了自己的矩形。
- 要盖在窗口上的东西——下拉列表、右键菜单、对话框、确认框、资产选择器、tooltip、词条框——由 Studio 在自己的页面里代画，插件只给数据、收结果。对话框标题旁带插件名（名字为空或与 Studio 同名时显示插件 ID），作者始终关得掉（关闭钮和 Escape 不能被插件关掉，`onClose` 是通知不是请求）。
- 代画的东西是对作者操作的回应。作者有没有操作过本插件的东西，由 Studio 自己判断：它看到的真实按下和按键，作者在代画的列表、菜单、确认框里做的选择，以及作者用了本插件的 action、快捷键或边栏按钮。帧自己说的不算。
  - 下拉列表、组合框、右键菜单、资产选择器只在作者刚操作过之后几秒内打得开，一次操作最多开 4 个。没打开的，插件收到的是它已关闭。
  - 对话框（`ui.Modal`、`ui.ConfirmModal`、`ui.AlertModal`）在作者操作之后立即打开。没人操作时也能开，但一次只开一个；作者每关掉一个而没有点确认，下一个就要多等一倍，从 2 秒到最长 5 分钟，安静 10 分钟后重新计。一个插件同时最多开 4 个。
  - 菜单和列表画在窗口之内、Studio 自己的对话框和标题栏之下。一个菜单最多 500 行，一行或一个选项最多 120 个字符。
  - 视图里控件的 tooltip 只在指针确实在该视图里时显示，文字并成一段。
  - 在视图里按下的键，只有 Escape、功能键和带 Ctrl / Alt / ⌘ 的组合会交给 Studio 的快捷键，并且只有作者确实按了才算；插件自己处理过的键（`preventDefault`）不会交过去。
- 键盘焦点跟着作者走，不跟着脚本走。帧里的脚本调 `focus()`（`autoFocus`、`select()` 也算）只在作者刚在本插件的帧里按过或敲过之后的几秒内生效；其余时候调用不报错，焦点也不动。作者的点击和 Tab 键照常把焦点带进视图。
  - 「作者点了按钮之后聚焦一个输入框」照常。「面板一打开就自动聚焦」「定时器或异步结果回来之后再 `focus()`」不生效：那时作者的手不在这个插件上。
  - 对话框：作者要来的（作者操作之后立即打开的）内容随时可以放焦点，里面的 `autoFocus` 照常；没人操作时插件自己弹出的不行，要等作者在里面按一下。
  - Studio 代画的列表、菜单关闭后焦点回到视图。作者打开后过了几秒才选的，焦点回不到原来那个控件上。
  - 插件代码所在的那个帧不显示，也留不住焦点：焦点一到那里，或到一个已收起的视图，Studio 就把它交还原处。代码所在的帧一个键也收不到。
- 插件让 Studio 写出来的东西有数量，超出的不会无声消失：
  - 通知：连续最多 5 条，之后每 5 秒 1 条。发得更快的只留最后一条，等有位置时显示（所以「完成了」「失败了」这最后一句不会丢），并在 workspace 控制台提示一次。一条最长 2000 个字符。
  - workspace 控制台里记在插件名下的行（被拒的调用、`app.log`、`setup` 与清理的报告）：连续最多 30 行，之后每秒 1 行。没写出来的会计数，等有位置时或插件卸载时用一行说明漏了多少。一行最长 4000 个字符。

**帧管的是插件拿得到什么，不是它拿到之后送不送得出去。** 帧里发不出 HTTP(S) 和 WebSocket 请求，`fetch`、XHR、外部的脚本、图片、字体、媒体一律被拒；浏览器的权限（通知、摄像头、麦克风、定位等）也一概不给。但有两条路不经过这些检查，Studio 关不上（Electron 38 上实测）：

- **WebRTC**：`RTCPeerConnection` 仍可用。workspace 窗口不再发 UDP（所以没有 STUN，页面也拿不到本机地址），但经 TCP 连到代码指名的中继服务器这一步照常成功。
- **DNS 预取**：`<link rel="dns-prefetch">` 仍会让系统去解析它写的主机名。

两者都足以把少量数据带出这台机器。所以安装一个插件，仍然是信任它不会把 `app` 交给它的东西送出去；帧保证的是它只拿得到 `app` 交给它的那些——拿不到 workspace 页面、别的插件、项目里没经 `app` 给它的文件。

内建插件随 Studio 发布，仍在 workspace 页面里运行；其中菜单栏（`narraleaf.menu-bar`）作为样板也在帧里运行，和第三方插件走同一条路。

这是 studio entry 的边界。**runtime entry 不隔离**：它是作者选进游戏的代码，随游戏发布，在游戏页面里和游戏本身同权。同权也包括同样拿不到的：游戏页面除全屏、写剪贴板和指针锁定外没有浏览器权限，摄像头、麦克风、定位、通知等一律被拒，见 `runtime-api.md` 的「执行环境」。

在帧里和在页面里的差别（写插件时要知道的）：

| 在页面里曾经可以 | 在帧里 |
| --- | --- |
| 读写 workspace 的 `document`、往 `document.body` 挂东西 | 没有。帧自己的 `document` 不显示；面板内容画在视图里，`ref.current.ownerDocument` 才是视图的文档 |
| 用全局的 `window`、`document`、`HTMLElement` 对付自己画的元素 | 元素属于视图的文档，全局的那些属于插件的帧。量尺寸、滚动、加事件监听用 `element.ownerDocument.defaultView`；`event.target instanceof HTMLElement` 为假，改用 `event.target instanceof event.target.ownerDocument.defaultView.HTMLElement` 或直接看 `nodeType` / `tagName`。定时器和 `requestAnimationFrame` 用全局的照常工作；`ResizeObserver` 只跟踪自己那个窗口里的元素，要用视图的：`new (element.ownerDocument.defaultView.ResizeObserver)(…)`。依赖里直接用全局 `ResizeObserver` 的组件（虚拟列表、自适应图表）量不到尺寸，要给它传固定尺寸或换掉 |
| 组件的状态在面板换位置之后还在 | 面板或页签挪到别的停靠区、别的编辑器分栏时，视图重新载入，组件从头挂载，`useState` 里的东西没了。要留住的放在模块变量里或用 `app.services.storage` 存 |
| 自建 React root 画对话框 | 仍然可以这样写：在任何视图之外渲染的 `ui.Modal`、`ui.ConfirmModal`、`ui.AlertModal`、`ui.AssetSelector` 由 Studio 盖在窗口上画出来。别的组件在视图之外不显示 |
| `when` 传函数 | 只接受表达式（见 studio-api 的「when 与上下文键」），传函数在注册时抛错 |
| 注册被拒（id 没有以插件 ID 为前缀、未声明、重复）时当场抛错 | 不在调用处抛。`setup` 期间被拒，`setup` 结束后按加载失败报出来；之后被拒，在 workspace 控制台输出一条错误，写明方法和 id |
| `eval`、`new Function`、字符串形式的 `setTimeout` | 被帧的 Content-Security-Policy 拒绝。依赖里用到它们的（部分模板引擎、图表库）换一个不用的构建 |
| 插件停用后，它打开的页签留在原处 | 随插件关闭：页签里画的东西在插件的帧里，帧没了就没有内容可留 |
| 蓝图节点的 `execute` 用 `resolveInput` 按需取值 | 所有数据输入在 `execute` 之前就读好。接在输入上的节点每次都会执行，包括这次用不到的那些 |
| `app.services.widgets.register` | 不提供，调用即抛错。控件由 runtime entry 的 `app.game.widgets` 画 |
| `app.services.story.actions` 的 `createBlock` / `describe` 被同步调用 | 照常注册。行在提交后片刻插入；`describe` 的文字在第一次回答之前显示动作的 `label` |
| `navigator.clipboard.writeText` | 可用，但只在作者刚操作过本插件的东西（它的视图、它的按钮、作者要来的对话框）之后几秒内；读剪贴板不可用 |
| `app.services.ui.editors.close` 关任意页签 | 只关得掉画着本插件内容的页签；别的页签被拒，并在 workspace 控制台输出一条错误。认的是页签里画的东西，不是 id：作者关掉本插件的页签之后，同一个 id 下再出现的别的页签不算本插件的 |
| `app.services.ui.editors.open` 用一个已被占用的 id | id 下开着的是本插件自己的页签时照常（替换它）；开着的是别的页签时被拒，不会把它换掉 |
| `element.focus()`、`autoFocus` 随时生效 | 只在作者刚在本插件的帧里按过或敲过之后几秒内生效，见上文「键盘焦点跟着作者走」 |
| 连发任意多条通知 | 连续最多 5 条，更快的只留最后一条，见上文 |
| `localStorage` | 可用，但属于插件自己的源：和 workspace 的不是同一份，别的插件也读不到 |
| 直接 `fetch` 外网 | 不可用：HTTP(S)、WebSocket 和外部资源一律被拒（workspace 页面本身自 1.7 起也是如此）。这不等于帧里什么都发不出去，见上文「帧管的是插件拿得到什么」 |
| 测试的 `checkAvailability`、下拉参数的 `options` | 不会被询问。测试始终列出；带下拉参数的测试没有选项可选，整条不可用 |
| `ui.AssetSelector` 的 `virtualGroups` / `resolveAssetPreviewUrl`、`ui.useFreezeGuard(scope)` 的 `scope` | 忽略：选择器只列项目资产，任何冻结都关掉视图里的写入控件 |
| 监听 workspace 窗口的键盘鼠标事件 | 收不到。视图里的事件照常；Studio 的快捷键照常生效 |

主进程这一侧不变：

- 插件需要特权操作时只能走 `app.privileged`，它绑定 `{ kind: "plugin", pluginId, version }` actor。
- 主进程始终是文件系统、API capability 和安装授权的最终审核者。

## Manifest 协议

每个插件包根目录必须包含 `manifest.json`。

```json
{
  "manifestVersion": 2,
  "id": "publisher.plugin-name",
  "name": "Plugin Name",
  "version": "1.0.0",
  "publisher": "Publisher",
  "description": "Short description",
  "entries": {
    "studio": "main.js",
    "runtime": "runtime.js"
  },
  "contributes": {
    "blueprintNodes": ["publisher.plugin-name.node-type"],
    "widgets": ["publisher.plugin-name.widget-type"]
  },
  "permissions": []
}
```

字段含义：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `manifestVersion` | 是 | 当前只支持 `2`。V1（单 `entry` 字段）不再被接受。 |
| `id` | 是 | 命名空间 ID，必须匹配 `publisher.plugin-name` 这类小写点分格式。 |
| `name` | 是 | Launcher 中展示的插件名称。 |
| `version` | 是 | semver-ish 版本，例如 `1.0.0`、`1.2.0-beta.1`。 |
| `publisher` | 否 | 发布者。 |
| `description` | 否 | 简短介绍。 |
| `entries` | 是 | 按 target 声明的入口对象；`studio` 和 `runtime` 均可选，但至少声明一个。未知 target key 会被拒绝。 |
| `contributes` | 否 | 声明式贡献清单。`blueprintNodes` / `widgets` / `inlineTextEffects` 列出插件提供的蓝图节点、widget type 与行内文本效果（必须以插件 ID 为前缀，自动去重）。省略等同空数组。未知 key 会被拒绝。 |
| `permissions` | 否 | 安装时一次性展示并授予的权限声明。省略时等同空数组。仅作用于 studio entry 的特权请求。 |

`contributes` 是静态校验的锚点：两侧注册 API 都强制"注册的节点 type 必须已声明"，因此 Studio 不需要执行插件代码就能回答"这个节点谁提供、随游戏发布时是否可用"。

每个 entry 必须是包内相对路径。绝对路径、Windows drive path、空路径、包含 `..`、`.`、空字节、`?` 或 `#` 的路径都会被拒绝。主进程还会确认每个已声明的入口文件真实存在并且位于插件包目录内。

支持两类安装权限：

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

`filesystem` 权限在授权后按路径、读写模式和递归范围授予给 `pluginId@version`。`api` 权限按 capability 字符串授予给同一个版本键。未知 permission `kind` 会被 manifest 校验拒绝；未知 capability 字符串不会在校验阶段拒绝，但只有主进程已有处理器的 capability 才有实际效果。

## 安装注册表

`PluginManager` 使用 `userData/plugins` 作为安装目录，并在同一命名空间内维护持久化注册表。安装本地目录时，Studio 会读取源目录的 `manifest.json`，校验通过后复制到：

```text
userData/plugins/{pluginId}
```

`userData/plugins` 是受保护的应用存储根。插件的 privileged fs 请求即使获得用户授权，也不能读写该目录；这个保护和 `userData/authorization` 使用同一条主进程路径审核链路。内建插件发布目录 `dist/builtin-plugins` 也在保护名单中。

注册表记录形状：

```ts
type PluginInstallRecord = {
  pluginId: string;
  installPath: string;
  enabled: boolean;
  builtIn: boolean;
  manifest: NormalizedPluginManifestV2;
  installSource: { kind: "local-directory"; path: string } | { kind: "builtin"; path: string };
  installedAt: number;
  updatedAt: number;
  grantedManifestVersion?: string | null;
  lastError?: string | null;
};
```

Launcher 看到的是 `PluginListItem`，它在 record 基础上增加 `status`：

| 状态 | 条件 |
| --- | --- |
| `enabled` | 已启用，且 `grantedManifestVersion === manifest.version`，且没有 `lastError`。 |
| `disabled` | 未启用，且已完成当前版本授权。记录里可能仍留着上一次加载失败的 `lastError`。 |
| `needsAuthorization` | 当前 manifest 版本没有授权。 |
| `error` | **已启用**，且最近一次 workspace 加载失败，错误保存在 `lastError`。 |

状态优先级是 `error` > `needsAuthorization` > `enabled` > `disabled`，其中 **`error` 只在插件仍处于启用状态时报出**。插件加载失败时 `enabled` 仍为 true，于是以 `error` 展示，并且不会再次进入 workspace descriptor，直到 `lastError` 被清空。

作者把一个失败的插件关掉之后，`lastError` 按下面一段的规则留着，但状态词变成 `disabled`——**拨了开关就要看得见开关拨动了**。这一条早先写作无条件的 `error` 优先，于是插件列表说「错误」而项目依赖表的 `classifyDependencyRow`（先判 `installedEnabled === false`）对同一个插件说「已禁用」，两块屏幕对同一行给两种说法。错误文本本身没有丢：详情页照旧显示记录里的 `lastError`。

清空 `lastError` 的是 `setPluginEnabled(id, true)`（授权与重新安装同理）；`setPluginEnabled(id, false)` 特意保留它。因此界面上的开关按记录的 `enabled` 给出，而不是按 `status`——`error` 挡在 `enabled`/`disabled` 前面，曾让加载失败的插件在任何界面上都没有开关可拨，内建插件因此无路可走。插件面板另外给已启用而加载失败的插件一个「重试」：它做的就是再启用一次并在本窗口重新载入，判定收在 `renderer/lib/plugins/ui/pluginRecordActions.ts`。

## 授权模型

插件安装和启用是两个动作。安装只把包复制进注册表，不自动授予权限。用户在 Launcher 点击授权时，主进程根据 manifest 构造 `kind: "install"` 的权限请求：

```ts
{
  kind: "install",
  plugin: { id, name, version, publisher },
  source,
  permissions: manifest.permissions,
  persistence: "permanent"
}
```

用户批准后，`PluginPermissionManager` 会把 manifest 中声明的文件系统和 API 权限写入授权存储。授权键带版本：

```text
{pluginId}@{manifest.version}
```

安装或扫描到同 ID 新版本时，`PluginManager` 比较新 manifest 的权限与已批准的 `grantedPermissions`：

- 新权限是已批准集合的子集：沿用授权，`grantedManifestVersion` 更新为新版本，并在 `{pluginId}@{新版本}` 下重新签发同一组授权，插件保持启用。
- 新权限超出已批准集合：`grantedManifestVersion` 置空，插件进入 `needsAuthorization`，必须由用户重新批准后才能启用。

权限集合是安全边界，版本号只决定授权存放在哪个键下。

撤销和卸载行为：

- `disable` 只关闭插件，不清除授权。
- `revoke` 关闭插件、清空 `grantedManifestVersion`，并删除该 `pluginId` 的所有版本授权。
- `uninstall` 删除插件目录和注册表记录，并删除该 `pluginId` 的所有版本授权。
- `builtIn` 插件使用相同 descriptor 模型，但是只读项，不能卸载或被本地插件覆盖。

内建插件同步规则：

- 源目录：`dist/builtin-plugins/{packageName}`。
- 安装目录：`userData/plugins/{manifest.id}`。
- 第一次发现时默认 `enabled: true`、`builtIn: true`、`grantedManifestVersion: manifest.version`。
- 用户可以禁用内建插件，但不能卸载或用本地插件替换它。
- 内建插件 manifest 版本变化时，主进程会重新同步文件并按新版本授予 manifest 权限。
- `yarn dev` 会在内建插件源码变化后重建、复制到 dev userData，并只刷新 workspace 窗口。

## Workspace 加载链路

插件在 workspace 完成早期初始化之后加载。当前入口位于 `WorkSpaceApp`，在核心 module loader 准备好 service、panel、editor、widget registry 后调用 `useWorkspacePlugins()`。

```mermaid
sequenceDiagram
    participant Launcher
    participant Main as Main PluginManager
    participant Permission as PluginPermissionManager
    participant Workspace
    participant Runtime as Renderer Plugin Runtime
    participant Plugin

    Launcher->>Main: installLocal()
    Main->>Main: validate manifest and copy package
    Launcher->>Main: approve(pluginId)
    Main->>Permission: grant install permissions for pluginId@version
    Launcher->>Main: setEnabled(pluginId, true)
    Workspace->>Runtime: loadWorkspacePlugins(ctx)
    Runtime->>Main: plugin.workspaceList
    Main-->>Runtime: enabled descriptors with app://plugins URL
    Runtime->>Plugin: dynamic import(entryUrl)
    Plugin-->>Runtime: default export definePlugin({ setup })
    Runtime->>Plugin: setup(app)
    Runtime->>Main: reportLoadError(pluginId, null or error)
```

workspace 窗口只能拿到 `status === "enabled"` 且声明了 `entries.studio` 的插件 descriptor：

```ts
type WorkspacePluginDescriptor = {
  plugin: {
    id: string;
    name?: string;
    version?: string;
    publisher?: string;
  };
  manifest: NormalizedPluginManifestV2;
  entryUrl: string; // studio entry 的 app://plugins URL
};
```

runtime 会并行导入所有 descriptor 的 `entryUrl`，然后并行执行 `setup(app)`。V2 没有插件依赖图，也不保证插件加载顺序。插件如果依赖其他插件注册的 UI、widget 或 blueprint node，应当能处理目标不存在的情况。

`setup` 支持返回清理函数：

```ts
type PluginCleanup = () => void | Promise<void>;
type PluginSetupResult = void | PluginCleanup;
type PluginSetup = (app: PluginApp) => PluginSetupResult | Promise<PluginSetupResult>;
```

workspace 卸载时会执行已收集的 cleanup，并撤销该插件 renderer 会话里的 privileged token。插件导入或 setup 抛错不会阻断其他插件；错误会写入 `lastError`，并通过 workspace notification 和 Launcher status 展示。

在帧里运行的插件，各步的时限：

| 步骤 | 时限 | 超过之后 |
| --- | --- | --- |
| 载入帧 | 30 秒 | 加载失败 |
| 帧里的脚本应答 | 10 秒 | 加载失败，提示 Studio 的插件运行环境没有启动（不是插件的问题） |
| `import()` 入口，含顶层 `await` | 30 秒 | 加载失败 |
| `setup` | 不限 | 满 10 秒后 Studio 不再等它，继续加载别的插件；已经注册的先生效，`setup` 之后才失败的照样撤回并报错。所以可以在 `setup` 里等作者回答权限提示或选文件 |
| 停用时的 cleanup | 5 秒 | 不再等，直接移除帧 |

先注册、后等待：把 `await` 放在注册之后，作者不必等它结束就能用上插件。命令行（构建、测试、检查）仍会等 `setup` 结束，最多 60 秒。

## Runtime 加载链路

runtime entry 在三个游戏执行环境加载，共用同一个 loader（`src/renderer/lib/ui-editor/runtime/plugins/loadRuntimePlugins.ts`）：

| 环境 | descriptor 来源 | entry URL |
| --- | --- | --- |
| Dev Mode 窗口 | IPC `plugin.runtimeList`（仅 Dev Mode 窗口可调用；已启用 + 声明 runtime entry − 项目依赖 suppression） | `app://plugins/{id}/{version}/{runtimeEntry}` |
| Preview / Production | pack `plugins` 段（编译时按项目依赖表挑选并嵌入） | `nlgame://runtime/plugins/{id}/{runtimeEntry}` |

Dev Mode 的 suppression 与 workspace 一致：主进程读取项目 `.nlproj` 的依赖表，用共享的 `resolveDependencies` 解析——hard 依赖缺失或主版本不兼容的插件不会在该项目的 Dev Mode 会话中执行。解析失败不阻断会话（best-effort）。

加载时机在游戏 boot 之前：Dev Mode 由 `useDevModeRuntimePlugins()` 门控 `GameAppHost.ready`；独立 runtime 由 `GameRuntimeApp` 的 `useRuntimePlugins()` 与资产预载共同门控。所有 runtime plugin 注册完成后 NLR/blueprint 才开始执行，保证插件节点在首个蓝图触发前可解析。

runtime entry 必须默认导出 `defineRuntimePlugin({ setup })`：

```ts
import { defineRuntimePlugin } from "narraleaf-studio/runtime";

export default defineRuntimePlugin({
  setup(app) {
    app.game.blueprintNodes.registerMany(nodes);
  },
});
```

`RuntimePluginApp`：

```ts
type RuntimePluginApp = {
  plugin: PluginIdentity;
  manifest: NormalizedPluginManifestV2;
  game: {
    blueprintNodes: {
      register(def: { type: string; displayName?: string; execute: BlueprintNodeExecuteFn }): void;
      registerMany(defs: ...[]): void;
    };
    log(level: "info" | "warning" | "error", message: string): void;
  };
};
```

行为约束：

- node type 必须以插件 ID 为前缀，且必须在 manifest `contributes.blueprintNodes` 中声明；跨插件同名注册会抛错（该插件记为加载失败）。
- `register` 只读取 `type`/`displayName`/`execute`，可以直接传入与 studio entry 共享的完整 `PluginBlueprintNodeDef` 对象。两个 entry 的 execute 收到同一个窄上下文（`params` / `resolveInput` / 事件槽 / `signal` / `game`），宿主的 `hostAdapter` 不在其中。
- 游戏环境是进程级一次性加载：`setup` 没有 cleanup 语义，返回值被忽略。loader 按 `pluginId@version:entryUrl` 幂等缓存，StrictMode 双调用与 Dev Mode live reload 不会重复执行 setup。
- 单个插件加载失败只记录日志并跳过，不阻断游戏启动，也不阻断其他插件。
- runtime entry 在 Dev Mode 窗口里拿到的就是它在出货游戏里拿到的：`narraleaf-studio/runtime` 给的接口。那个窗口不替游戏代码做编辑器的事——读写项目目录、读 Studio 的设置、打开或构建项目的请求，主进程一律不应答；页面也不能用 `file:` 地址加载本机文件（作者脚本编译后的产物除外，由宿主自己加载）。素材一律用素材 id 取，不要拼本机路径。

完整 API 参考见 [runtime-api.md](./runtime-api.md)。

### 双侧蓝图节点的推荐写法

蓝图节点是横跨两个 target 的扩展点：studio entry 注册完整定义（palette 元数据 + 编辑器内预览的 execute），runtime entry 注册游戏环境的 execute。把节点定义放进共享模块、两个 entry 各自 import，由插件自己的 bundler 打进两份产物，execute 即可单一来源：

```text
my-plugin/
  src/nodes.ts      ← PluginBlueprintNodeDef[]（单一来源）
  src/main.tsx      ← studio entry: app.services.blueprintNodes.registerMany(nodes)
  src/runtime.ts    ← runtime entry: app.game.blueprintNodes.registerMany(nodes)
```

内建 Gallery 插件（`src/builtin-plugins/gallery/`）就是这个模式的参照实现。编辑器里用到了某插件节点、但该插件没有随游戏提供 execute 时，节点在游戏中执行会失败并产生 blueprint 执行错误——不再有核心代码后门（旧 `builtinPluginRuntimeNodes.ts` 已删除）。

## 协议路由

插件入口通过受控 `app://` 协议提供：

```text
app://plugins/{pluginId}/{version}/{entry}
```

`PluginEntryHandler` 只会返回当前已启用插件的 manifest 声明入口文件（`entries.studio` 或 `entries.runtime` 均可按其声明路径请求）。即使插件包内有其他文件，也不能通过改 URL 获取；非入口文件、版本不匹配、未启用插件、路径穿越都会返回 404。响应带 `no-store`/`no-cache`，避免本地更新后使用旧代码。

`narraleaf-studio/plugin`、`narraleaf-studio/runtime` 和 React host externals 不是插件包里的真实文件。Studio 在窗口 HTML 中写入 import map：

```html
<script type="importmap">
  {
    "imports": {
      "narraleaf-studio/plugin": "app://plugin-api/plugin.js",
      "narraleaf-studio/runtime": "app://plugin-api/runtime.js",
      "react": "app://plugin-api/react.js",
      "react-dom": "app://plugin-api/react-dom.js",
      "react-dom/client": "app://plugin-api/react-dom-client.js",
      "react/jsx-runtime": "app://plugin-api/react-jsx-runtime.js",
      "react/jsx-dev-runtime": "app://plugin-api/react-jsx-dev-runtime.js"
    }
  }
</script>
```

独立游戏 runtime 的 `index.html` 映射 runtime API 与 React host externals（无 `react-dom/client`）：

```html
<script type="importmap">
  {
    "imports": {
      "narraleaf-studio/runtime": "nlgame://plugin-api/runtime.js",
      "react": "nlgame://plugin-api/react.js",
      "react-dom": "nlgame://plugin-api/react-dom.js",
      "react/jsx-runtime": "nlgame://plugin-api/react-jsx-runtime.js",
      "react/jsx-dev-runtime": "nlgame://plugin-api/react-jsx-dev-runtime.js"
    }
  }
</script>
```

React shim 从任一插件宿主全局（workspace 的 `__NLS_PLUGIN_MODULE__` 或游戏环境的 `__NLS_RUNTIME_PLUGIN_MODULE__`）解析 externals，同一份 shim 源码（`src/shared/utils/pluginRuntimeApiModule.ts`）服务所有窗口——Dev Mode 窗口的插件 widget 渲染器因此也能解析宿主 React。

`app://plugin-api/*` 是主进程生成的 ESM shim。renderer runtime 在加载插件前短暂暴露：

```ts
globalThis.__NLS_PLUGIN_MODULE__ = {
  definePlugin,
  ui,
  AssetType,
  AssetSource,
  PanelPosition,
  externals: {
    react,
    reactDom,
    reactDomClient,
    jsxRuntime,
    jsxDevRuntime
  }
};
```

shim 从该全局对象导出 `definePlugin`、`ui`、`AssetType`、`AssetSource`、`PanelPosition` 和 React runtime。插件在 workspace plugin runtime 之外导入这些 host modules 会得到明确错误。

runtime API 的 shim 是同一模式：游戏环境的 runtime plugin loader 在加载入口前暴露 `globalThis.__NLS_RUNTIME_PLUGIN_MODULE__ = { defineRuntimePlugin }`（冻结、不可写）；`app://plugin-api/runtime.js` 与 `nlgame://plugin-api/runtime.js` 提供同一份 shim 源码（`src/shared/utils/pluginRuntimeApiModule.ts`）。在游戏环境之外导入 `narraleaf-studio/runtime` 会得到明确错误。

## 插件 API（studio entry）

studio 入口必须默认导出 `definePlugin(...)`，也支持 named export `plugin` 作为兼容入口。

```tsx
import { definePlugin, ui } from "narraleaf-studio/plugin";

export default definePlugin({
  setup(app) {
    app.services.ui.panels.register({
      id: `${app.plugin.id}.panel`,
      title: app.manifest.name,
      icon: null,
      position: "right",
      component: () => (
        <ui.Panel.Root>
          <ui.Panel.Header title={app.manifest.name} />
          <ui.Button size="sm">Action</ui.Button>
        </ui.Panel.Root>
      ),
    });
  },
});
```

`PluginApp`：

```ts
type PluginApp = {
  plugin: PluginIdentity;
  manifest: NormalizedPluginManifestV2;
  services: PluginServices;
  privileged: BoundPrivilegedFacade;
};
```

插件 API 是一份白名单：`app.services` 只包含经过筛选的接口（完整列表见 [studio-api.md](./studio-api.md#appservices-一览)），不暴露 workspace service registry（旧版的 `app.services.get<T>(service)` 与通向 registry 的旧 `app.services.workspace` 已移除；现在的 `workspace` 只有冻结状态与重载登记）。信任模型：已安装并启用的插件被信任执行项目作用域内的 UI 与数据操作；任何越界能力（工作区之外的文件系统、bash、权限授予）都必须经由 `app.privileged`，由主进程按插件身份逐次校验。插件通过白名单 API 完成的注册（panel、action、keybinding、widget、行内文本效果、动态选项源、story action、文本编辑器扩展、译表登记、测试、Agent 工具、重载函数）由宿主自动记录，插件卸载时会被强制回收，即使插件自身的 cleanup 遗漏了它们。

`app.services.story.actions.register(...)` 向场景编辑器的 Action Creator palette（Plugin 分类）与插入行的 `/` chooser 注册动作。动作可以创建标准故事块（文档不因此依赖插件），也可以创建插件自己的 `{action:"plugin"}` 行：这种行由 runtime entry 用同一个 id 在 `app.game.storyActions` 注册的 `run` 执行，故事等它结束再继续（见 [runtime-api.md](./runtime-api.md#gamestoryactions)）。注册里可选的 `describe(params)` 决定这一行在场景编辑器里显示的文字。

蓝图节点注册强制两条规则：type 以插件 ID 为前缀，且已在 manifest `contributes.blueprintNodes` 中声明。

完整 API 参考（services、UI kit、AssetSelector、privileged）见 [studio-api.md](./studio-api.md)。

文件系统特权请求必须同时满足：

- 插件 manifest 或运行时权限请求已给当前 `pluginId@version` 授权。
- 目标路径不在受保护的应用存储区域。
- 当前窗口策略允许，或窗口允许插件文件授权作为策略来源。

`bash.execute` 的 permission capability 已接入授权检查，但主进程 handler 当前返回 "Bash execution is not implemented yet"。

## 执行环境矩阵

| 扩展点 | studio entry（workspace） | runtime entry（Dev Mode / Preview / Production） |
| --- | --- | --- |
| 边栏 / actions / editors / keybindings / notifications | ✅ | — |
| widget 模块 | ✅ 编辑面（module + inspector 等）——仅内建插件；在帧里运行的插件不提供 | ✅ 游戏渲染器（`game.widgets`，须声明于 `contributes.widgets`） |
| 行内文本效果 | ✅ 对白文本工具栏的「效果」项（`inlineTextEffects`，须声明于 `contributes.inlineTextEffects`） | ✅ 画带效果的文字（`game.inlineTextEffects`，同一个 id） |
| 蓝图节点 | 元数据 + palette + 编辑器预览 execute | 游戏 execute（`game.blueprintNodes`，须声明于 `contributes.blueprintNodes`） |
| 动态 select 选项源 | ✅ | — |
| story action | ✅ palette + slash chooser 动作（创建标准故事块，或插件自己的 `{action:"plugin"}` 行） | ✅ `game.storyActions`：执行插件自己的行，故事等它结束 |
| assets / storage（项目级 JSON） | ✅ | ✅ `game.data`（随包发布的只读副本）+ `game.store`（须声明 `runtimeCapabilities: ["store"]`） |
| React host externals | react / react-dom / react-dom-client / jsx | react / react-dom / jsx（无 react-dom/client） |
| privileged（fs/bash/permissions） | ✅ | 永不提供 |
| transform 字段 / transition 预设 | ⬜（等待核心预设系统，见设计文档决策记录） | ⬜ |

## 插件管理界面

两处界面共用同一份插件列表与同一套操作（`lib/plugins/ui/`）：Launcher 的「插件」页，和工作区左边栏的「插件」面板
（`apps/workspace/modules/plugins/`）。

- **已安装 / 商店**两个分段。商店读 [NarraLeaf/Plugins](https://github.com/NarraLeaf/Plugins) `master` 的 `index.json`
  （地址可在设置 `plugins.registryUrl` 改），安装时主进程按 id 重新取 index、只下载 index 自己给出的 zip 地址，
  再走与本地安装相同的授权流程。index 里的 `studioVersion` 会被强制检查。
- **从文件夹安装**：选择含 `manifest.json` 的插件目录，复制到 `userData/plugins/{pluginId}`。同 id 重装直接覆盖。
- **授权**：记的是已批准的权限集合。更新不扩大权限就沿用原授权；扩大时重新询问，拒绝则停用。
- 启用 / 停用、卸载（需确认，内建插件不可卸载）、有新版本时的「更新」。
- 工作区面板另有：每个插件在本窗口的状态（正在此处运行、未在此处运行、仅游戏运行时、已为本项目停用、载入失败），
  行菜单里的「在此工作区重新载入」（每次载入都给 `import()` 加一次性参数，重装同版本后重新载入跑的是新代码）
  与载入失败时的「重试」，以及插件改动后出现的「重启」横幅（插件挂在 `window` 上的监听与全局补丁收不回来）。
  启用、停用在工作区面板里即时生效；恢复模式窗口里只改记录、不载入。

## 游戏打包（pack）

Preview / Production 的 `GameRuntimePackV2`（`schemaVersion: 2`）包含 `plugins` 段：

```ts
type GameRuntimePackPluginEntry = {
  manifest: NormalizedPluginManifestV2;
  entryRelativePath: string; // e.g. plugins/{pluginId}/runtime.js
};
```

pack 编译前，`PreviewManager` 用 `selectRuntimePluginsForPack()` 按**项目依赖表**（`ProjectDependencyTable`，机器维护、嵌入 `.nlproj`）挑选并校验：

- **挑选**：只打包依赖表中 `hard: true` 且已启用、声明 runtime entry 的插件。启用但项目未使用的插件不进 pack。项目没有依赖表时（从未扫描过）回退为打包全部启用的 runtime 插件，并写入 verbose 日志。
- **静态校验（失败即终止启动）**：项目蓝图用到的每个插件节点 type（依赖表 `usedBy.blueprintNode`）必须有可打包的提供方——插件缺失/被禁用/无 runtime entry、安装版本与项目记录主版本不兼容、或 type 未列入该插件的 `contributes.blueprintNodes`，都会以清晰诊断使 Preview 启动失败，而不是让节点在玩家机器上静默失败。
- soft 依赖（仅 storage 数据）没有运行时角色，不打包、不报错。

选中插件的 runtime entry 文件被复制到 `appDir/plugins/{pluginId}/{entry}` 并写入 `pack.plugins`。独立 runtime 通过 `nlgame://runtime/plugins/...` 静态路径加载这些文件（带根目录逃逸防护）。

## IPC 面

Launcher、workspace、Dev Mode 和 preload 之间使用这些 IPC：

| IPC | 说明 |
| --- | --- |
| `plugin.list` | Launcher 获取所有已安装插件。 |
| `plugin.installLocal` | Launcher 打开目录选择器并安装本地插件。 |
| `plugin.setEnabled` | Launcher 启用或停用插件。 |
| `plugin.approve` | Launcher 对当前 manifest 版本发起权限批准。 |
| `plugin.uninstall` | Launcher 卸载非 built-in 插件。 |
| `plugin.revoke` | Launcher 撤销插件授权并停用。 |
| `plugin.workspaceList` | workspace 获取 studio entry descriptor；非 workspace 窗口会被拒绝。 |
| `plugin.runtimeList` | Dev Mode 窗口获取 runtime entry descriptor；非 Dev Mode 窗口会被拒绝。 |
| `plugin.reportLoadError` | workspace 上报插件加载成功或失败；非 workspace 窗口会被拒绝。 |
| `plugin.localeList` | 任意窗口获取已启用插件贡献的 Studio 语言包。 |
| `plugin.localesChanged` | 主进程推送：已启用插件集合变化，窗口重新获取语言包。 |
| `plugin.registryFetch` | 获取插件商店索引（配置的 URL，否则为官方默认地址）。 |
| `plugin.registryIcon` | 获取商店条目的图标；主进程按其信任的索引校验字节并按版本缓存。 |
| `plugin.installFromRegistry` | 从商店安装插件；下载地址取自主进程刚获取的索引。安装后与本地安装一样进入 `needsAuthorization`。 |

插件代码本身不应调用这些 IPC。插件只使用 `definePlugin`/`defineRuntimePlugin` 和对应的 app 对象。

## V2 限制

- 只支持预打包 ESM 入口；Studio 不构建插件源代码，每个 entry 都必须是自包含单文件。
- 第三方插件的 studio entry 在自己的帧里运行（见「studio entry 在自己的帧里运行」），但安装批准仍然意味着用户信任该代码：它在自己的面板里画什么、用被授予的权限做什么，都没有人逐条审。runtime entry 不隔离，并且会随游戏发布。
- 没有插件间依赖排序。
- 插件注册的 UI、widget、blueprint ID 由约定 + 注册时前缀校验保证，必须以插件 ID 为前缀。项目依赖扫描靠的就是这一条：插件没有载入（未安装、已停用、因版本被扣下）时，它的节点与 widget 按 type 前缀认回给它（`attributeByNamespace`），所以放宽前缀约束会让依赖表认不出这类引用。
- runtime API 及各能力的声明要求见 [runtime-api.md](./runtime-api.md)。transform 字段 / transition 预设扩展点等待核心先建立预设系统（当前核心自身也没有可插拔的预设注册点）。
- runtime entry 不提供 `react-dom/client`：插件不得在游戏内挂载自己的 React root。
- 静态校验依据项目依赖表。表由 workspace 扫描写入，时机是运行（Dev Mode / Preview）、导出和「重新扫描」——**不是**保存；项目里只要还有东西引用某个插件（蓝图节点、widget、故事行、插件 store），它就留在表里，与插件是否已安装、是否启用无关；最后一处引用删掉之后的下一次扫描把它去掉。只有扫描读不全文档时才一行都不删。因主版本不兼容被扣下的插件，记录的版本只有作者按「重新扫描」（Project ▸ App 或构建对话框，`DependencyScanTrigger = "rescan"`）才改成已安装版本并解除扣下；运行、导出前的自动扫描和面板打开时的预览扫描都不动它，即使项目里有它的 store 或故事行。从未被扫描过的项目可能没有依赖表，此时打包回退为全部启用插件。

## 关键实现文件

- Manifest 类型：`src/shared/types/plugins.ts`
- 权限类型：`src/shared/types/pluginPermissions.ts`
- Manifest 校验：`src/shared/utils/pluginManifest.ts`
- 安装权限文案：`src/shared/utils/pluginInstallPermissions.ts`
- 主进程插件管理：`src/main/app/application/managers/pluginManager.ts`
- 插件协议处理：`src/main/app/application/managers/protocol/pluginHandler.ts`
- 插件 IPC handler：`src/main/app/application/managers/window/handlers/pluginManagerAction.ts`
- 权限持久化：`src/main/app/application/managers/pluginPermissionManager.ts`
- actor 审核：`src/main/app/application/managers/window/actorAuthorization.ts`
- preload 接口：`src/main/preload/ipc/interface.ts`
- 公共 renderer API（studio）：`src/renderer/plugin/index.ts`
- 公共 runtime API：`src/renderer/lib/ui-editor/runtime/plugins/runtimePluginApi.ts`
- runtime plugin loader：`src/renderer/lib/ui-editor/runtime/plugins/loadRuntimePlugins.ts`
- runtime API shim 源码：`src/shared/utils/pluginRuntimeApiModule.ts`
- workspace runtime：`src/renderer/lib/plugins/pluginRuntime.ts`
- 帧与通道：`src/renderer/lib/plugins/realm/`（`protocol.ts` 是两侧的约定，`host*.ts(x)` 在 workspace 页面，`frame/` 与 `realmApp.ts` 打进帧里）
- 帧文档、视图文档与它们的 CSP：`src/main/app/application/managers/protocol/pluginFrame.ts`
- 哪些插件进帧：`PluginManager.runsInFrame`（`pluginManager.ts`）
- 帧脚本的构建：`project/build/pluginFrame.js`
- workspace hook：`src/renderer/apps/workspace/hooks/useWorkspacePlugins.ts`
- Dev Mode hook：`src/renderer/apps/dev-mode/hooks/useDevModeRuntimePlugins.ts`
- pack 插件挑选与静态校验：`src/main/app/application/managers/preview/selectRuntimePlugins.ts`
- 项目配置读取（main）：`src/main/app/application/utils/projectConfigFile.ts`
- pack 编译：`src/main/app/application/managers/preview/compiler/gameRuntimeArtifactCompiler.ts`
- 独立 runtime 协议：`src/runtime/main/main.ts`
- 独立 runtime 加载：`src/runtime/renderer/GameRuntimeApp.tsx`
- 内建插件源码：`src/builtin-plugins/*`
- 内建插件构建：`project/build/builtin-plugins.js`
- Launcher UI：`src/renderer/apps/launcher/tabs/PluginsTab.tsx`
- import map（Studio 窗口）：`project/assets/app-entry-html.ejs`
- import map（独立 runtime）：`project/build/build-runtime.js`
