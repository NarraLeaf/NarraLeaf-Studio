# 为 NarraLeaf Studio 贡献

[English](CONTRIBUTING.md) | 简体中文

NarraLeaf Studio 接受缺陷报告、文档改进、缺陷修复，以及符合产品方向的功能变更。创建 Pull Request 前，请阅读本指南与[代码要求](docs/code-requirements.zh-CN.md)

## 开始之前

**创建 Pull Request 前，必须先由维护者在 Issue 中评估并明确同意拟议变更。** 此规则适用于所有 Pull Request，包括新增功能、缺陷修复和 Draft Pull Request。未开 Issue 或未通过评估就提交的 Pull Request 将被直接关闭。仅 NarraLeaf 组织内的三名常驻开发者可跳过此步骤，其他要求对所有人均适用

- 创建 Issue 或 Pull Request 前，请先搜索已有的 [Issue](https://github.com/NarraLeaf/NarraLeaf-Studio/issues) 与 Pull Request
- 如无相关 Issue，请先创建。缺陷报告与功能建议请使用仓库提供的 Issue 表单。开始实现前，请在 Issue 中说明问题、预期行为与影响范围
- 安全漏洞请通过 [GitHub Security Advisories](https://github.com/NarraLeaf/NarraLeaf-Studio/security/advisories/new) 私下报告，不得公开提交 Issue
- 插件登记与官方插件提交由 [NarraLeaf/Plugins](https://github.com/NarraLeaf/Plugins) 管理，具体流程见该仓库的 [CONTRIBUTING.md](https://github.com/NarraLeaf/Plugins/blob/master/CONTRIBUTING.md)。Studio 支持从本地目录安装插件，无需先完成插件仓库登记
- 公开的 Issue、提交信息、评论、测试数据与截图中不得包含凭据、个人信息、未公开的项目内容，或第三方游戏与角色名称。涉及移植项目时，统一使用 `a ported game`，并对测试数据作匿名化处理

## 开发环境

NarraLeaf Studio 使用 Node.js 22 与 Yarn 4 开发。请启用 Corepack、安装依赖，并通过 [README](README.zh-CN.md#开发) 查看运行方式

```bash
corepack enable
yarn install
```

普通 `yarn install` 不要求私有 registry 凭据。闭源的资产保护包 `@narraleaf/bindings` 属于可选组件，只有具备 GitHub Packages 权限的维护者需要通过 `yarn install:private` 单独安装。社区检出会链接 `src/bindings` 中的开源垫片，`yarn dev`、预览、无保护构建与核心测试均可直接运行；缺少私有包时，资产保护、补丁或 DLC 导出以及 Android 或 iOS 打包会给出明确错误

仓库不提交 `yarn.lock`；CI 使用 `yarn install --no-immutable` 安装依赖。请勿将锁文件加入 Pull Request

## 分支与 Pull Request

`develop` 为集成分支，`master` 承载已发布版本。请先 Fork 仓库，从 `develop` 创建主题分支，并将所有 Pull Request 的目标分支设为 `develop`

- 保持每个 Pull Request 聚焦单一逻辑变更。条件允许时，将重构与行为变更拆分处理
- 关联维护者已评估通过的 Issue。如需就实现方案征求早期反馈，可在评估通过后创建 Draft Pull Request
- 保持分支与 `develop` 同步，并在本地解决冲突
- 按模板填写 Pull Request，包括已执行的检查与界面改动所需的视觉证据
- 请使用正式、准确的书面语说明变更内容与原因。建议使用英文，不建议使用中文。中文描述须遵循相同标准。描述口语化且不准确的 Pull Request 将被关闭
- 请提交符合[代码要求](docs/code-requirements.zh-CN.md)的高质量代码。包含低质量 AI 生成代码的 Pull Request 将被直接关闭
- 合并前必须通过 Pull Request 的全部 CI 检查。若 CI 未通过，请根据 CI Bot 的通知处理失败项并重新推送
- CI 通过后，请等待维护者审查与合并，请勿自行合并 Pull Request
- CI 通过是必要条件，不替代维护者对变更范围、架构、用户可见行为、设计规范与本地化的审查

## 本地验证

```bash
yarn verify --checks   # CI 使用的全部非测试检查
yarn verify            # 上述检查，随后运行完整测试套件
```

`yarn verify` 调用 [`scripts/verify.mjs`](scripts/verify.mjs)，与 CI 使用同一验收入口。开发过程中可使用 `yarn test <path>` 运行相关测试

`yarn lint` 运行五组类型检查；`yarn lint:oxc` 运行带类型感知规则的 oxlint。两项均包含在 `yarn verify --checks` 中

`yarn format` 会对整个仓库应用 `oxfmt`。当前配置尚未在全仓统一应用，因此请勿在日常改动中运行该命令。请遵循被修改文件的既有格式，并参阅 [README](README.zh-CN.md#开发) 了解格式化策略

## 代码要求

完整要求见[代码要求](docs/code-requirements.zh-CN.md)。核心要求如下：

- 遵循既有架构，优先复用共享服务、类型与组件
- 保持 TypeScript 严格模式，并为行为变更补充测试
- 修改界面或界面文案前，请阅读[设计规范](docs/design-system.md)与[界面文案规范](docs/help-system.md)
- Studio 自有的全部用户可见字符串均须进入 i18n 文案目录，并保持全部内置语言的键集合一致
- 已纳入版本控制的声明文件与初始模板文件须通过脚本重新生成，不得手动编辑
- 遵循拼写约定：注释与文档正文使用英式英语，标识符与英文界面文案使用美式英语

## 提交信息

提交信息使用英文，并采用 Conventional Commits 形式，例如 `fix(story-editor): ...`、`feat(ui-editor): ...` 或 `docs: ...`。同一提交宜聚焦单一逻辑变更

## 审查与许可

审查关注正确性、变更范围、测试、用户可见行为、设计规范符合性、本地化与长期维护成本。讨论应围绕改动本身，保持具体、专业

NarraLeaf Studio 以 [Mozilla Public License 2.0](LICENSE) 授权。请仅提交有权按该许可贡献的代码、文本与资产，并在 Pull Request 中注明第三方材料的来源与许可
