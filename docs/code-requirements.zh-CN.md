# 代码要求

[English](code-requirements.md) | 简体中文

本文档规定 NarraLeaf Studio 在代码、测试、本地化与文档方面的贡献要求，适用于社区贡献者与维护者提交的 Pull Request。自动检查覆盖其中一部分要求，其余要求由代码审查确认

## 参考文档

- [README](../README.zh-CN.md#开发)：开发环境、运行方式与验证命令
- [`scripts/verify.mjs`](../scripts/verify.mjs)：本地验证与 CI 共用的自动验收入口
- [设计规范](design-system.md)：Studio 界面的视觉与交互规则
- [界面文案规范](help-system.md)：界面文案的内容、语气与结构规则
- [i18n 架构](../src/shared/i18n/README.md)：文案目录、运行时翻译与语言注册方式

## 1. 仓库边界

| 路径 | 职责 |
| --- | --- |
| `src/shared` | Studio、游戏运行时与构建工具共用的跨进程类型、契约与逻辑 |
| `src/main` | Electron 主进程、preload 桥接、窗口管理、文件系统访问与原生集成 |
| `src/renderer` | Studio 的 React 界面、工作区服务、编辑器与插件宿主 API |
| `src/runtime` | 随导出游戏分发的游戏运行时，涵盖启动、播放器外壳、存档与崩溃处理 |
| `src/builtin-plugins` | 使用公共插件 API 的内置插件 |
| `packages/plugin-types` | 插件 API 的 TypeScript 声明生成包 |
| `project` | 构建、打包与运行时 bundle 配置 |
| `scripts` | 验证、生成器与仓库维护脚本 |
| `docs` | 架构、协议与设计参考文档 |

- 逻辑应放入对应职责的目录。已有共享服务、类型或组件能够满足需求时，不得建立并行的重复实现
- 跨进程改动须同时更新共享契约、preload 桥接、调用方与测试
- 游戏运行时允许导入的模块受 [`project/build/runtime-alias-plugin.js`](../project/build/runtime-alias-plugin.js) 约束。`yarn verify --checks` 会执行运行时打包检查，以拦截能通过类型检查但无法用于游戏构建的导入

## 2. TypeScript 与实现

- 五个类型检查项目（`renderer`、`main`、`runtime`、`builtin-plugins` 与 `shared`）均启用 `strict: true`。不得通过放宽编译选项绕过类型错误
- 公共接口与跨进程契约须显式声明类型。已有具体类型时，优先使用具体类型，避免 `any` 或无校验的类型断言；外部输入与序列化数据须在边界处校验
- 遵循既有的路径别名与模块结构，不得在应用或进程之间新增循环依赖
- 保持所在文件的既有格式。仓库级格式化基线尚未应用，因此日常改动不得运行 `yarn format`；具体要求见 [README](../README.zh-CN.md#开发)
- `yarn lint:oxc` 当前将 correctness 规则作为警告处理。新增代码不得扩大警告集合；类型错误仍会导致检查失败
- 注释说明当前行为与约束原因，不叙述变更历史，也不逐行复述代码
- 除非同时提供兼容与迁移方案，否则不得修改已序列化的值或公共标识符

## 3. 界面与界面文案

- 修改 Studio 界面前，须阅读[设计规范](design-system.md)与[界面文案规范](help-system.md)
- 使用语义化设计 token 与 `src/renderer/lib/components/elements` 中的既有组件，并通过 `cn()` 合并 className。设计规范已覆盖的控件或视觉值不得另行实现
- 交互态、控件高度与文字层级须遵循共享刻度
- 界面文案只说明当前可用内容、作者可执行的操作与操作结果，不描述实现机制、内部结构、路线图或设计动机
- 界面文案不得使用口语化表达、修辞化句式、感叹号、破折号、全大写标签或带括号的复数写法
- 中文文案面向中文读者独立撰写，不逐词复刻英文句式；语域保持专业、客观；不得使用口语动词、比喻、句末语气词或句尾句号；确指对象时使用「该」或「本」，避免使用「这个」或「那个」
- 界面改动应提供实际运行应用的截图或录屏；受影响界面同时支持明暗主题时，须分别验证
- 不得通过提高 [`scripts/style-ratchet.baseline.json`](../scripts/style-ratchet.baseline.json) 规避设计规范检查。确需例外时，应在 Pull Request 中说明理由，并遵循工具规定的处理方式

## 4. 国际化与术语

- Studio 自有且用户可见的字符串须存放于 `src/shared/i18n/catalog/<locale>/<namespace>.ts`，并通过 `t()` 或 `tn()` 读取。不得在组件或主进程代码中硬编码
- 英文文案目录是类型定义的来源。新增键时须先写入 `catalog/en/...`，再同步至全部其他内置语言。`parity.test.ts` 要求各语言键集合一致，合入时不得存在缺少键的内置语言
- 复数形式使用 `tn()`；数字、日期与列表使用提供的 `Intl` 格式化方法。不得通过拼接已翻译片段构造句子
- 各语言文案须按目标语言独立撰写，保留事实而非英文语序。优先沿用文案目录中的既定术语：`asset` 对应资产 / 資產 / アセット，repository version 对应版本 / 版本 / バージョン，build variant 对应构建变体 / 建置變體 / バリアント
- 内置文案中不得使用 `—` 或 `―`；[`noDashes.test.ts`](../src/shared/i18n/catalog/noDashes.test.ts) 会检查 `en`、`zh`、`zh-Hant` 与 `ja`
- 中文界面文案不得以中文句号结尾；[`zhPunctuation.test.ts`](../src/shared/i18n/catalog/zhPunctuation.test.ts) 会执行该检查
- 修改文案目录后，须运行 `yarn test src/shared/i18n`
- 英文初始模板是中文与日文模板的来源。修改英文模板后，须运行 `yarn gen:skeleton-locale`，并提交重新生成的 `content.zh` 与 `content.ja` 目录。`yarn verify --checks` 会检查上述目录是否过期
- 新增语言时，请遵循 [`src/shared/i18n/README.md`](../src/shared/i18n/README.md)

## 5. 拼写、命名与公开内容

- 注释、JSDoc 与 `docs/*.md` 的正文使用英式英语；代码标识符与英文界面文案使用美式英语。既有序列化值的拼写保持不变，包括 `cancelled`
- 使用准确的产品名称与既定术语，不得为已有概念另造同义词
- Issue、Pull Request、提交信息、注释、测试、fixture 与截图中不得出现第三方游戏名称、角色名称或可识别的素材细节。涉及移植项目时统一写作 `a ported game`，并对测试数据作匿名化处理
- 公开材料不得包含凭据、个人信息、未公开的项目内容或本机路径。附加日志与截图前须先脱敏
- 同一规则或行为同时具有中英文文档时，须在同一次变更中同步更新两种语言

## 6. 测试与验证

| 变更类型 | 最低验证要求 |
| --- | --- |
| 任意源代码或配置变更 | `yarn verify --checks`，以及受影响范围的针对性测试 |
| 准备提交审查 | `yarn verify`；如某平台专属检查无法在本地运行，须说明未运行的检查与原因 |
| 缺陷修复 | 缺陷可通过测试复现时，补充或更新回归测试 |
| 行为变更 | 补充或更新测试，覆盖预期结果与失败路径 |
| 界面或界面文案 | 运行 `yarn style:ratchet` 与相关测试，并完成视觉验证 |
| i18n 文案目录 | `yarn test src/shared/i18n` |
| 插件 API 源码 | `yarn build:plugin-types`；生成结果不纳入版本控制 |
| 脚本 API 源码 | `yarn gen:script-api`；提交生成的声明文件 |
| 英文初始模板 | `yarn gen:skeleton-locale`；提交生成的中文与日文模板目录 |

- 开发过程中可使用 `yarn test <path>` 运行相关测试；提交审查前，请按上表完成验证
- CI 在 Linux 环境中运行全部检查，并启用所需的 Android SDK 与代码签名工具；本地因工具缺失而未能执行的检查仍须由 CI 验证
- 测试须使用隔离的 fixture 与临时目录，不得依赖贡献者本机的用户设置或未由测试初始化的项目数据
- 在 Pull Request 中列明已执行的命令，以及未能执行的检查与原因

## 7. 生成文件与依赖

以下文件由脚本生成，应修改其来源并重新生成，不得直接编辑生成结果：

- `src/shared/project/scriptApiDeclarations.generated.ts`：运行 `yarn gen:script-api`
- `resources/templates/skeleton/content.zh/` 与 `resources/templates/skeleton/content.ja/`：运行 `yarn gen:skeleton-locale`
- `packages/plugin-types/dist/`：运行 `yarn build:plugin-types`；该目录不纳入版本控制，请勿提交
- 构建产物（如 `dist/`、`out/`）、日志与本地缓存不得提交
- 仓库有意不将 `yarn.lock` 纳入版本控制，请勿新增该文件，也不要将安装流程改为要求 immutable 锁文件
- 新增依赖须有明确需求。请先检查既有依赖与内部工具，并在 Pull Request 中说明许可与各目标平台的影响
- 引入第三方代码或素材时，须注明来源与许可

## 8. 例外处理

无法满足某项要求时，请在 Pull Request 中说明原因，并在审查前达成一致。不得静默削弱共享检查或添加未说明的例外
