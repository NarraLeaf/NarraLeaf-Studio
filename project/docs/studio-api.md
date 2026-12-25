# narraleaf-studio/plugin API 参考

studio entry 的完整 host API（`PluginApp`）。系统协议与加载链路见 [plugin.md](./plugin.md)，创建手册见 [create-plugin.md](./create-plugin.md)，runtime entry 的 API 见 [runtime-api.md](./runtime-api.md)。

studio entry 只在 workspace 窗口加载，第三方插件的在插件自己的帧里执行（[plugin.md](./plugin.md#studio-entry-在自己的帧里运行) 有边界说明和一张「在页面里曾经可以／在帧里」的对照表）。本页每一节写的都是两种情况下相同的 API；只在帧里不同的地方单独注明。插件 API 是一份显式白名单：`app.services` 只包含下面「app.services 一览」里的这些接口，不暴露宿主的 service registry；任何越界能力（工作区之外的文件系统、bash、权限授予）都必须经由 `app.privileged`，由主进程按插件身份逐次校验。插件通过白名单 API 完成的注册由宿主自动记录，插件卸载时会被强制回收，即使插件自身的 cleanup 遗漏了它们。

## 公共导入

```ts
import {
  definePlugin,
  ui,
  AssetType,
  AssetSource,
  PanelPosition,
  type PluginApp,
  type PluginCleanup,
  type PluginDefinition,
  type Asset,
  type AssetSelectorProps,
  type BlueprintInspectorParamSelectOption,
  type PluginBlueprintNodeDef,
  type PluginBlueprintNodeContext,
  type StoryBlock,
  type StoryPluginActionRegistration,
  type PluginInstallPermission,
  type PluginManifestV2,
  type NormalizedPluginManifestV2,
  type PluginManifestEntries,
  type PluginPermissionRequest,
  type PluginPermissionPromptResult,
} from "narraleaf-studio/plugin";
```

可用 runtime 值：

| 值 | 说明 |
| --- | --- |
| `definePlugin` | 声明插件入口。 |
| `ui` | Studio 公共 UI kit。 |
| `AssetType` | 项目资产类型枚举：`Image`、`Audio`、`Video`、`JSON`、`Blueprint`、`Font`、`Other`。 |
| `AssetSource` | 项目资产来源枚举：`Local`、`Remote`。 |
| `PanelPosition` | Panel 位置枚举：`Left`、`Right`、`Bottom`。 |

## PluginApp

```ts
type PluginApp = {
  plugin: PluginIdentity;
  manifest: NormalizedPluginManifestV2;
  services: PluginServices;
  privileged: BoundPrivilegedFacade;
};

type PluginIdentity = {
  id: string;
  name?: string;
  version?: string;
  publisher?: string;
};
```

`app.plugin` 是运行 descriptor 中的插件身份。`app.manifest` 是校验并补全默认值后的 manifest。

`setup` 可返回：

```ts
void
Promise<void>
() => void | Promise<void>
Promise<() => void | Promise<void>>
```

workspace 卸载时会执行返回的 cleanup，并撤销该插件 renderer 会话里的 privileged token。

## app.services 一览

| service | 成员 |
| --- | --- |
| `storage` | `readJson(namespace)`、`writeJson(namespace, data)` |
| `workspace` | `frozen`、`freezeReason`、`onFreezeChange(listener)`、`registerReloader(reload)` |
| `assets` | `getMap()`、`list(type)`、`get(type, id)`、`fetch(asset)`、`createObjectUrl(asset)`、`revokeObjectUrl(url)` |
| `i18n` | `locale`、`onLocaleChange(listener)`、`formatNumber` / `formatDate` / `formatList`、`createTranslator(bundle)` |
| `ui` | `panels`、`actions`、`editors`、`keybindings`、`context`、`notifications` |
| `widgets` | `register`、`registerMany`、`get`、`list`、`has` |
| `inlineTextEffects` | `register`、`registerMany` |
| `blueprintNodes` | `register`、`registerMany`、`registerDynamicSelectOptionsSource`、`notifyDynamicSelectOptionsChanged` |
| `story` | `listStories()`、`listScenes(storyId)`、`actions.register`、`actions.registerMany` |
| `voice` | `listUnits(localeCode?)` |
| `interface` | `listSurfaces()`、`listGlobalFns()` |
| `localization` | `listKeys()`、`registerWords(source)` |
| `textEditor` | `registerLanguage`、`registerPreview`、`registerAction` |
| `tests` | `protocolVersion`、`register`、`registerMany` |
| `agent` | `registerTool`、`registerTools` |

**除了 `blueprintNodes.register` / `registerMany`（返回 `void`，注册在会话内常驻），所有 `register*` 都返回
`PluginCleanup`**，并由宿主记账、在插件卸载时强制回收。没有 `unregister` 方法：要提前撤销，就调用 `register` 返回的函数。

## app.services.storage

项目级 JSON 存储（workspace service assets）。namespace 必须以插件 ID 为前缀。

```ts
const data = await app.services.storage.readJson<{ version: 1; items: unknown[] }>(
  `${app.plugin.id}.items`,
);

await app.services.storage.writeJson(`${app.plugin.id}.items`, { version: 1, items: [] });
```

`readJson` 找不到文件时返回 `null`，其他错误 throw。`writeJson` 在项目冻结或写入被拒时 throw。

存储随项目保存（进版本控制，也进团队项目）。编辑器存储**不会**打进游戏包：游戏要读的命名空间写进
manifest 的 `contributes.runtimeData`，runtime 入口用 `app.game.data.readJson(namespace)` 读。

## app.services.workspace

```ts
app.services.workspace.frozen;          // 项目当前是否只读
app.services.workspace.freezeReason;    // "revision" | "manual" | "merge" | "recovery" | "live-session" | "taken-over" | null
app.services.workspace.onFreezeChange((frozen, reason) => { /* ... */ });
app.services.workspace.registerReloader(() => store.reload());
```

- **在内存里缓存了存储数据的插件必须注册重载函数。** 还原历史版本、解冻、Agent 撤销、队友的改动都会替换项目文件；
  不注册的话插件留着旧数据，下次编辑时把它写回去。同一插件再次注册会替换上一次的重载函数。
- 冻结只在写入边界拒绝；界面上的提示用 `ui.useFreezeGuard()`（见下面的 UI kit）。

这个 `workspace` 与已移除的旧 `app.services.workspace`（宿主 service registry 直通）不是一回事，见文末。

## app.services.assets

项目资产的插件 facade。

```ts
app.services.assets.getMap();
app.services.assets.list(AssetType.Image);
app.services.assets.get(AssetType.Image, assetId);
app.services.assets.fetch(asset);          // 解码后的资产数据；失败 throw
app.services.assets.createObjectUrl(asset); // 一律是读自项目字节的 blob: URL，远程资产也一样（远程地址不进 DOM）
app.services.assets.revokeObjectUrl(url);   // 不再展示时释放 blob URL
```

```tsx
function ImagePreview({ app, assetId }: { app: PluginApp; assetId: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    const asset = app.services.assets.get(AssetType.Image, assetId);
    if (!asset) return;
    let localUrl: string | null = null;
    app.services.assets.createObjectUrl(asset).then((next) => {
      localUrl = next;
      setUrl(next);
    });
    return () => {
      if (localUrl) app.services.assets.revokeObjectUrl(localUrl);
    };
  }, [app, assetId]);

  return url ? <img src={url} alt="" /> : null;
}
```

## app.services.i18n

插件自己界面上的文字（面板标题、按钮、空状态）用插件自带的消息包，跟随 Studio 界面语言：

```ts
const MESSAGES = {
  messages: {
    en: { title: "Notes", count: "{count} notes" },
    zh: { title: "笔记", count: "{count} 条笔记" },
    ja: { title: "メモ", count: "メモ {count} 件" },
  },
  fallbackLocale: "en",
};
const tr = app.services.i18n.createTranslator(MESSAGES);
tr.t("count", { count: 3 });
```

- `t()` 每次调用都读当前界面语言；React 组件里用 `onLocaleChange` 触发重绘。
- 语言代码按原样精确匹配（`en`、`zh`、`ja`，以及语言包加入的代码），查不到时用 `fallbackLocale`。
- 另有 `locale`、`formatNumber`、`formatDate`、`formatList`。
- 节点卡片上的文字走节点定义的 `translations`（见 [create-plugin.md](./create-plugin.md#节点文字的翻译)），玩家读的字走
  `localization.registerWords` / `widgetText`，都不走这里。

## app.services.ui

### Panels

```ts
const disposePanel = app.services.ui.panels.register(panel);
app.services.ui.panels.registerMany(panels);
```

`title` 可以写成 getter（`get title() { return tr.t("title"); }`），界面语言切换后下一次绘制就换成新语言，不用重新注册。

```ts
type PanelDefinition<TPayload = unknown> = {
  id: string;
  title: string;
  icon: React.ReactNode;
  position: "left" | "right" | "bottom";
  component: React.ComponentType<{ panelId: string; payload?: TPayload }>;
  defaultVisible?: boolean;
  order?: number;
  badge?: string | number;
  payload?: TPayload;
};
```

### Actions

```ts
const disposeAction = app.services.ui.actions.register(action);
app.services.ui.actions.registerMany(actions);
const disposeGroup = app.services.ui.actions.registerGroup(group);
```

```ts
type ActionDefinition = {
  id: string;
  label?: string;
  icon?: React.ReactNode;
  tooltip?: string;
  shortcut?: string;
  onClick: (workspace: Workspace) => void;
  order?: number;
  disabled?: boolean;
  visible?: boolean;
  when?: string; // 条件表达式，见下文「when 与上下文键」
  badge?: string | number;
  group?: string;
  allowInEditable?: boolean;
};

type ActionGroup = {
  id: string;
  label: string;
  icon?: React.ReactNode;
  actions?: (ActionDefinition | ActionSeparator)[];
  items?: ActionMenuItem[];
  order?: number;
};

type ActionMenuItem = ActionDefinition | ActionSubmenu | ActionSeparator;
type ActionSubmenu = { id: string; label: string; icon?: React.ReactNode; items: ActionMenuItem[]; order?: number };
type ActionSeparator = { separator: true; order?: number };
```

### Editors

```ts
app.services.ui.editors.open(tab, groupId);
app.services.ui.editors.close(tabId, groupId);
```

在独立帧里运行的插件只关得掉画着它自己内容的页签，`close` 别的页签的 id 会被拒。认的是页签里画的东西，不是 id：作者关掉插件的页签之后，同一个 id 下再出现的别的页签不算它的。自己的页签不管被作者挪到哪个分栏都关得掉，所以找它不需要 `groupId`。

`open` 用的 id 下已经开着别的页签时被拒，不会把那个页签换掉；开着的是本插件自己的页签时照常替换。

```ts
type EditorTabDefinition<TPayload = unknown> = {
  id: string;
  title: string;
  icon?: React.ReactNode;
  component: React.ComponentType<{ tabId: string; payload?: TPayload }>;
  closable?: boolean;
  modified?: boolean;
  payload?: TPayload;
};
```

在帧里运行的插件停用或卸载时，它打开的 tab 一起关闭：里面的内容是插件的帧画的。内建插件在 workspace 页面里运行，打开的 tab 不会被强制关闭（用户可见状态）。

### Keybindings

```ts
const dispose = app.services.ui.keybindings.register(keybinding);
const disposeMany = app.services.ui.keybindings.registerMany(keybindings);
```

```ts
type Keybinding = {
  id: string;
  key: string;
  description?: string;
  handler: (context: FocusContext) => void | Promise<void>;
  when?: string; // 条件表达式，见下文「when 与上下文键」
  allowInEditable?: boolean;
};

type FocusContext = {
  area: "left-panel" | "right-panel" | "bottom-panel" | "editor" | "editor-tabs" | "action-bar" | "dialog" | "none";
  targetId?: string;
};
```

`key` 用 `+` 连接修饰键与按键，例如 `"mod+shift+r"`。**`mod` 在 macOS 上是 Cmd、在其他平台是 Ctrl；`cmd` / `meta`
在所有平台都表示 Meta 键**，写 `cmd+…` 的快捷键在 Windows 与 Linux 上按不出来。另有 `ctrl`、`alt`（`option`）、`shift`。

### when 与上下文键

动作、菜单项和快捷键的 `when` 是一条**表达式**：Studio 每次绘制工具栏、打开菜单或收到按键时自己求值，决定这一项此刻是否提供。

```ts
app.services.ui.actions.register({
  id: "com.example.notes.export",
  label: "Export notes",
  when: "focus.area == 'editor' && notes.hasSelection",
  onClick: () => exportNotes(),
});

// 表达式里用到的值由插件随时更新，Studio 之后按新值求值
app.services.ui.context.set("notes.hasSelection", true);
app.services.ui.context.set("notes.hasSelection", null); // null 清除这个键
```

表达式的写法：

| 写法 | 含义 |
| --- | --- |
| `notes.open` | 键有值且不是 `false`、`0`、空文本时为真；没设过的键为假 |
| `!notes.open` | 取反 |
| `a == 'text'`、`a != 2`、`a == b` | 相等比较，不做类型转换（数字 `2` 不等于文本 `'2'`） |
| `a && b`、`a \|\| b`、`( … )` | 与、或、分组；`!` 先于 `&&`，`&&` 先于 `\|\|` |

值可以是单引号或双引号文本、数字、`true`、`false`。没有函数调用、属性访问和算术。写错的表达式在注册那一行抛出，错误信息指明是第几个字符。

Studio 提供的键（只读，插件不能设置）：

| 键 | 值 |
| --- | --- |
| `focus.area` | 作者当前所在的区域：`left-panel`、`right-panel`、`bottom-panel`、`editor`、`editor-tabs`、`action-bar`、`dialog`、`none` |
| `focus.target` | 该区域里的面板 ID 或编辑器 tab ID；没有时未设置 |
| `workspace.frozen` | 项目是否处于冻结状态 |

其余的键都是插件自己的，用 `app.services.ui.context.set(key, value)` 设置：

- 键由字母、数字、`_`、`.` 组成，以字母开头，最长 64 个字符；`focus.`、`workspace.`、`studio.` 开头的键属于 Studio，设置时抛错。
- 值是文本（最长 200 个字符）、数字或布尔值；每个插件最多 64 个键。
- 键只对本插件的表达式可见，别的插件读不到。
- 表达式的结果不会回传给插件：插件无法借 `when` 得知作者的焦点在哪。

第三方插件在独立帧里运行，`when` 只接受表达式，传函数会在注册时抛错。内建插件仍可传函数 `(context: FocusContext) => boolean`。

### Notifications

```ts
app.services.ui.notifications.info(message);
app.services.ui.notifications.success(message);
app.services.ui.notifications.warning(message);
app.services.ui.notifications.error(message);
```

在独立帧里运行的插件连续最多弹出 5 条通知，之后每 5 秒 1 条。发得更快的只留最后一条，等有位置时显示，并在 workspace 控制台提示一次。一条最长 2000 个字符，超出的部分截掉。

## app.services.widgets

```ts
app.services.widgets.register(module);
app.services.widgets.registerMany(modules);
app.services.widgets.get(type);
app.services.widgets.list();
app.services.widgets.has(type);
```

**在帧里运行的插件不能注册控件**：`register` / `registerMany` 调用即抛错（控件画在 Studio 的界面编辑器里，只有 Studio 自己的页面做得到）；`get` / `list` / `has` 照常。游戏里画控件的那一半仍由 runtime entry 的 `app.game.widgets` 注册。下面写的是内建插件的情况。

`PluginWidgetModule` 定义 UI 编辑器控件：`type`（插件 ID 前缀，且必须在 manifest `contributes.widgets` 中声明）、`displayName`、`icon`、`createDefaultElement`、`render`、可选的 inspector/docker bar/context menu/floating toolbar 工厂，以及三条声明：`acceptsChildren`（作者能不能往里放别的元素，像 Container 那样）、`partSlots`（只装自己造的部件，像 Slider 那样；部件用 `extra.partSlot` 说自己填哪个槽位）和 `logicApi`（它发哪些事件、每个事件从哪些头节点开始）。写法与限制见 [create-plugin.md](./create-plugin.md)。

`render` 收的就是 runtime entry 那份 `RuntimeWidgetRendererProps`，两侧完全一样，**都没有 `hostAdapter`**——所以"一个 render 两个 entry 复用"是字面成立的，直接把渲染函数放进共享模块即可。游戏渲染面仍由 runtime entry 注册：`app.game.widgets.register({ type, render })`（见 [runtime-api.md](./runtime-api.md)）。

其余几个工厂拿到的 `documentService` / `stateService` 是 `PluginWidgetDocumentApi` / `PluginWidgetEditorStateApi`——**不是 Studio 的服务实例**。它们能做的是控件本分的事：读整份界面文档，写元素的 props / layout / animation / extra / 列表条目接线，以及把一串写入并成一次撤销（`runSurfaceHistoryTransaction`）。表以外的成员会**抛错**而不是返回 undefined，错误里写着该走哪个 API。

原因是 Studio 自己的 `UIWidgetModule` 交出来的是活的 `UIDocumentService`：`Service.getContext()` 是 public，`getContext().services.get(...)` 就是工作区服务注册表，往下是按窗口默认授权、对整个项目递归读写的文件系统——插件权限提示里说过插件拿不到的那一套。插件要文件系统走 `app.privileged.fs.*`，那里按插件自己的授权检查。

`get` / `list` 回答的是 `PluginWidgetTypeInfo`（`type` / `displayName` / `extends` / `ownerPluginId`），不是模块对象本身。

## app.services.blueprintNodes

```ts
app.services.blueprintNodes.register(def);
app.services.blueprintNodes.registerMany(defs);
const dispose = app.services.blueprintNodes.registerDynamicSelectOptionsSource(sourceId, provider);
app.services.blueprintNodes.notifyDynamicSelectOptionsChanged();
```

行为约束：

- node type 必须以插件 ID 为前缀，且必须在 manifest `contributes.blueprintNodes` 中声明（未声明的注册抛错）。
- studio 侧注册完整 `PluginBlueprintNodeDef`（palette 元数据 + 编辑器预览 execute）；游戏 execute 由 runtime entry 用同一份定义注册（见 [runtime-api.md](./runtime-api.md)）。
- execute 收到的是窄上下文 `PluginBlueprintNodeContext`（`params` / `resolveInput` / 事件槽 / `signal` / `game`），**不含** `hostAdapter`——宿主 API 只能经 manifest 声明过的 `ctx.game` 取用。编辑器背不动任何运行时能力，所以在 Studio 内 `ctx.game` 的门控域全部缺席，节点须能降级。
- 动态 select 选项源 id 必须以插件 ID 为前缀；数据变化后调用 `notifyDynamicSelectOptionsChanged()`。

```ts
const sourceId = `${app.plugin.id}.items`;

const disposeOptions = app.services.blueprintNodes.registerDynamicSelectOptionsSource(
  sourceId,
  (): BlueprintInspectorParamSelectOption[] => [{ value: "item-a", label: "Item A" }],
);

app.services.blueprintNodes.register({
  type: `${app.plugin.id}.use-item`,
  displayName: "Use Item",
  category: "Plugin",
  graphKinds: ["event", "macro"],
  isPure: false,
  pins: [
    { id: "in", kind: "input", semantic: "exec", label: "In" },
    { id: "next", kind: "output", semantic: "exec", label: "Next" },
  ],
  inspectorParams: [
    { key: "itemId", label: "Item", kind: "select", dynamicOptionsSource: sourceId },
  ],
  execute: () => ({ nextPort: "next" }),
} satisfies PluginBlueprintNodeDef);
```

`PluginBlueprintNodeDef` 是宿主 `BlueprintNodeDef` 中「节点自述」的那一半（`BlueprintNodeDeclaration`：type / 分类 / 引脚 / inspector / role），加上窄签名的 `execute`。`scope` 与 `requiresHostApi` 不在其中：这两个字段回答的是「这个节点可以出现在哪些 owner 里」，属于宿主的判断，内置目录靠评审给出；而且 `scope` 直接列举 `BlueprintOwnerRef` 的 owner kind，公开它等于让插件钉死一个内部联合类型。插件编译后的代码若仍带着这两个字段，注册时会被丢弃。`BlueprintNodePinDef` / inspector 参数的完整字段见 `src/renderer/lib/ui-editor/blueprint-nodes/types.ts`；从 `narraleaf-studio/plugin` 导出的是 `BlueprintNodePinDef`、`BlueprintAssetNameFlow` 与 `BlueprintInspectorParamSelectOption`，inspector 参数本身用 `PluginBlueprintNodeDef["inspectorParams"]` 取。

输出引脚能带字符串（`string` / `json` / `any` / `array` 等）的节点，应当用 `assetNames` 声明这些输出从哪里来。游戏包只带项目中写明名称的资产，Studio 据此判断一个资产名称会不会在运行时才拼出来：

- `"forward"`：输出只是某个输入、输入的一部分或输入的集合（取数组元素、取 JSON 字段一类）。
- `"written"`：输出读自项目中写明的内容，例如插件自己通过 `contributes.runtimeData` 发布的数据。Gallery 的读取节点就是这样声明的。
- `"assembled"`：输出可能是运行时新拼出的字符串（拼接、格式化、玩家输入、网络返回）。

不声明等同于 `"assembled"`。这样的节点输出流到资产引脚或资产属性的绑定上时，画布、项目检查和构建都会报错。某个输出与节点整体不同时，可以在该输出引脚上用 `assetName` 单独声明。

## app.services.story

### 列出故事与场景

```ts
app.services.story.listStories();           // { id, name }[]
await app.services.story.listScenes(storyId); // { id, name, storyId }[]
```

用来填充插件自己的选择器：存 id，显示名字。

### actions

场景编辑器 Action Creator palette 的插件动作（显示在「工具」分类下）。

```ts
const dispose = app.services.story.actions.register({
  id: `${app.plugin.id}.insert-gallery-unlock`,
  label: "Unlock Gallery Item",
  detail: "Insert a blueprint block that unlocks a gallery item",
  createBlock: ({ generateId }) => ({
    id: generateId(),
    kind: "action",
    parentId: null,
    childrenIds: [],
    payload: { action: "blueprint" /* ... */ },
  }),
});
```

```ts
type StoryPluginActionRegistration = {
  id: string;        // 必须以插件 ID 为前缀
  label: string;
  detail?: string;
  group?: string;
  createBlock: (input: { generateId: () => string; initialText?: string }) => StoryBlock;
  describe?: (params: Record<string, unknown>) => string | null | undefined;  // 行的显示文字，缺省为 label
  keywords?: readonly string[];                   // 命令词，任何界面语言下都能直接敲，单个词
  params?: readonly StoryPluginActionParamDef[];  // 场景检视器里可改的字段，每项改 params 的一个键
};

// 与蓝图节点 inspectorParams 同一种描述，收窄到三种
type StoryPluginActionParamDef = {
  key: string;
  label: string;
  kind: "select" | "string" | "number";
  options?: { value: string; label: string }[];  // select 的固定选项
  dynamicOptionsSource?: string;                   // 或 blueprintNodes.registerDynamicSelectOptionsSource 注册的选项源
  emptyOptionLabel?: string;                       // 空选项的文字，默认 "-"
};
```

语义与边界：

- `createBlock` 可以返回**标准故事块**（`StoryBlock`），插入后与手工创建的块无异——文档不因此依赖插件，块的编译与执行走既有链路。
- 也可以返回插件自己的行 `{ kind: "action", payload: { action: "plugin", pluginId, actionId, params } }`：游戏里由 runtime entry 在
  `app.game.storyActions` 用同一个 id 注册的 `run` 执行，故事等它结束（见 [runtime-api.md](./runtime-api.md#gamestoryactions)）。这种行让工程硬依赖插件。
  `initialText` 是作者在命令后面打的字（`/rock rpsResult` 的 `rpsResult`）；`describe(params)` 让行在场景编辑器里显示参数（抛错或返回空时退回 `label`）。
- 敲出来的命令词要么是 `keywords` 里的一个词（或它的开头），要么是 `label`、`id` 的开头。`label` 随界面语言变，
  所以要让 `/unlock ACH_WIN` 在中文界面下也能直接成行，就把 `unlock` 写进 `keywords`。与内建命令同名的词仍归内建命令；含空格的关键词注册时报错。
- `params` 声明的字段在选中这种行时出现在场景检视器里，作者改一项就写回 `params` 的对应键（清空即删除该键），可撤销。
  `select` 的选项与蓝图节点共用：节点和行传同一个描述对象，两处列出同样的选项；行上存着但选项里已没有的值显示为「…（缺失）」。
  本版 Studio 不认识的 `kind` 不显示，注册照常成功；`params` 不是数组、缺 `key`/`label`、键重复时注册时报错。
  不声明 `params` 的动作，行插入后保持 `createBlock` 写下的参数，要改只能重新插入。
- 宿主对返回值做防御性归一（顶层 `parentId`/`childrenIds` 重置），并把 `createBlock` 抛错转为 workspace 通知。
- 需要组合多个游戏侧步骤时，也可以生成 Blueprint 块并在其中使用插件蓝图节点；蓝图行同样等整张图跑完再继续（运行时模式见 [runtime-api.md](./runtime-api.md)）。
- 注册由宿主追踪，插件卸载时自动回收。

## 其他查询：interface、localization、voice

```ts
app.services.interface.listSurfaces();     // 页面与图层 { id, name }[]
app.services.interface.listGlobalFns();    // 应用逻辑里的函数 { fnRef, name, params }[]
app.services.localization.listKeys();      // 项目的翻译键 { name, sourceText }[]
await app.services.voice.listUnits(locale); // 配音单元 { unitId, locale, text, character, durationSec }[]
```

`localization.registerWords({ list, subscribe })` 把插件编辑器里作者写给玩家看的字交给项目译表，写法见
[create-plugin.md](./create-plugin.md#插件自己写给玩家的字registerwords)。

## 写在别处的 service

| service | 文档 |
| --- | --- |
| `inlineTextEffects` | [create-plugin.md：行内文本效果](./create-plugin.md#行内文本效果appservicesinlinetexteffects) |
| `textEditor` | [create-plugin.md：扩展文本编辑器](./create-plugin.md#扩展文本编辑器appservicestexteditor) |
| `agent` | [create-plugin.md：给 AI Agent 的工具](./create-plugin.md#给-ai-agent-的工具appservicesagent) |
| `tests` | [plugin-test-protocol.md](../../docs/plugin-test-protocol.md) |

## app.privileged

插件唯一的特权入口，主进程按 `{ kind: "plugin", pluginId, version }` actor 逐次校验。所有返回值都是 `Promise<RequestStatus<...>>`：外层表示 IPC 和权限层是否成功，内层 `FsRequestResult` 表示文件操作是否成功。

```ts
app.privileged.fs.stat(path);
app.privileged.fs.list(path);
app.privileged.fs.details(path);
app.privileged.fs.requestRead(path, encoding);
app.privileged.fs.requestReadRaw(path);
app.privileged.fs.requestWrite(path, encoding);
app.privileged.fs.requestWriteRaw(path);
app.privileged.fs.ensureRegularFile(path, data, encoding);
app.privileged.fs.writeFileNoFollow(path, data, encoding);
app.privileged.fs.createDir(path);
app.privileged.fs.deleteFile(path);
app.privileged.fs.deleteDir(path);
app.privileged.fs.rename(oldPath, newName, isDir);
app.privileged.fs.copyFile(src, dest);
app.privileged.fs.copyDir(src, dest);
app.privileged.fs.moveFile(src, dest);
app.privileged.fs.moveDir(src, dest);
app.privileged.fs.isFileExists(path);
app.privileged.fs.isDirExists(path);
app.privileged.fs.isFile(path);
app.privileged.fs.isDir(path);
app.privileged.fs.hash(path);
```

文件系统请求必须同时满足：manifest 或运行时权限请求已给当前 `pluginId@version` 授权；目标路径不在受保护的应用存储区域；当前窗口策略允许。

权限请求：

```ts
app.privileged.permissions.request(request);
```

插件只能为自己请求 `trust`、`filesystem` 或 `api` 权限；不能发起 `install` 请求，也不能替其他插件请求权限。`PluginPermissionRequest` 的完整形状从 `narraleaf-studio/plugin` 导出。

Bash：

```ts
app.privileged.bash.execute(command, cwd); // 权限检查已接入；handler 当前返回未实现
```

机器本地存储（`storage.use`）：

```ts
app.privileged.storage.read(ref);      // { found: false } | { found: true, value }
app.privileged.storage.write(ref, value);
app.privileged.storage.remove(ref);
app.privileged.storage.list(namespace);
```

`ref` 是 `{ namespace, key }`。存储按「插件 × 当前工程」隔离，保存在用户数据目录而不是工程里，所以不会跟着提交走；细节见 [create-plugin.md](./create-plugin.md#机器本地存储appprivilegedstorage)。

## Studio UI kit（`ui`）

插件边栏、编辑器 tab 和弹窗内容应使用 `ui` 组件，不要 import `@/lib/components/...` 或 workspace 内部路径。

在帧里运行的插件拿到的是同一张清单。其中会盖出视图的那些——`Select`、`Combobox` 的列表、`ContextMenu`、`Modal`、`ConfirmModal`、`AlertModal`、`AssetSelector`、`WordsField`、带 `data-tip` 的 tooltip——由 Studio 在自己的页面里画，props 是数据（不能带函数和元素，`icon` 除外），结果以回调的形式回来。几条因此不同的行为：

- `Modal` 的 `closeOnEscape`、`showCloseButton` 恒为开；作者一关，Studio 立刻撤掉对话框再通知 `onClose`，`onClose` 不能把它留住。标题后面带插件名。
- `Modal`、`ConfirmModal`、`AlertModal`、`AssetSelector` 可以在任何视图之外渲染（例如 action 的 `onClick` 打开的对话框，渲染在插件自建的 root 里）；别的组件在视图之外不显示。
- `WordsField` 是 Studio 画在视图留出的位置上的：翻译键的清单、新建键、改源文都不经过插件，插件只收到 `{ text, key }`。

| namespace | 接口 |
| --- | --- |
| `ui.Panel` | `Root`、`Header`、`Toolbar`、`Section`、`Row`、`EmptyState`。 |
| Controls | `Button`、`IconButton`、`Input`、`TextArea`、`SearchInput`、`InputGroup`、`Select`、`Combobox`、`SelectGroup`、`Switch`。 |
| Overlays | `Modal`、`ConfirmModal`、`AlertModal`、`ModalHeader`、`ModalBody`、`ModalFooter`、`ContextMenu`、`ContextMenuSeparator`、`useContextMenu`。 |
| Feedback | `Progress`、`ProgressIndeterminate`、`ProgressCircle`。 |
| Containers | `Accordion`、`AccordionItem`、`NestedAccordion`、`Card`、`CardHeader`、`CardTitle`、`CardDescription`、`CardContent`、`CardFooter`、`InteractiveCard`。 |
| Workspace | `AssetSelector`、`WordsField`（玩家读的字：直接输入或翻译键，值是 `{ text, key }`）、`DropIndicator`（拖放落点线，父元素须定位）。 |
| Hooks | `useFreezeGuard()`：项目只读时的界面处理。写入控件铺 `writes()`、拖动用 `gesture()`、快捷键与确认用 `run()`、菜单行用 `menuRow()`。 |

插件没有自己的 CSS，用的是 Studio 已编译好的样式表：只能用 Studio 自己用到过的 Tailwind 类，写了不存在的类不报错、只是没效果
（见 [create-plugin.md](./create-plugin.md#-插件-ui-用的-tailwind-class-必须已经存在于样式表里)）。界面写法遵循
[docs/design-system.md](../../docs/design-system.md)。

```tsx
import { PanelPosition, definePlugin, ui } from "narraleaf-studio/plugin";

function ToolsPanel() {
  return (
    <ui.Panel.Root>
      <ui.Panel.Header title="Tools" description="Plugin controls" actions={<ui.Button size="sm">Run</ui.Button>} />
      <ui.Panel.Toolbar>
        <ui.SearchInput size="sm" placeholder="Search" fullWidth />
      </ui.Panel.Toolbar>
      <ui.Panel.Section title="Options">
        <ui.Panel.Row label="Enable feature" control={<ui.Switch checked onCheckedChange={() => {}} />} />
      </ui.Panel.Section>
    </ui.Panel.Root>
  );
}
```

Panel primitives：

```ts
ui.Panel.Root(props: React.HTMLAttributes<HTMLDivElement> & { padded?: boolean });
ui.Panel.Header(props: { title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode });
ui.Panel.Toolbar(props: React.HTMLAttributes<HTMLDivElement>);
ui.Panel.Section(props: { title?: React.ReactNode; actions?: React.ReactNode });
ui.Panel.Row(props: { label?: React.ReactNode; description?: React.ReactNode; control?: React.ReactNode });
ui.Panel.EmptyState(props: { icon?: React.ReactNode; title: React.ReactNode; description?: React.ReactNode; actions?: React.ReactNode });
```

### AssetSelector

`ui.AssetSelector` 复用 Studio 的项目资产树、搜索、筛选、导入和图片悬停预览。懒加载组件：第一次渲染可能短暂返回 `null`，保持 `visible` 为 `true` 即可。

```ts
type AssetSelectorProps = {
  visible: boolean;
  assetType: AssetType;
  multiple?: boolean;
  selectedIds?: string[];
  anchorRef?: React.RefObject<HTMLElement | null>;
  title?: string;
  className?: string;
  virtualGroups?: AssetSelectorVirtualGroup[];
  virtualGroupsPlacement?: "before" | "after";
  resolveAssetPreviewUrl?: (asset: Asset) => Promise<string | null | undefined>;
  onClose: () => void;
  onConfirm: (assets: Asset[]) => void;
};
```

## 已移除：app.services.get 与 app.services.workspace

旧版本曾通过 `app.services.get<T>(service)` 和 `app.services.workspace` 暴露 workspace 内部 service registry。这两个入口已移除：插件无法获取宿主内部 service 实例。现在的 `app.services.workspace` 是另一个只含冻结状态与重载登记的窄接口（见上文），不再通向 registry。如果白名单 API 无法覆盖你的场景：

- 涉及文件系统、bash、权限的操作走 `app.privileged`。
- 其他缺口请向 Studio 提 issue，由宿主以白名单 API 的形式补充，而不是恢复 registry 直通。
