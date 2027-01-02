<!--
  Before opening any pull request, including a draft, obtain a maintainer's approval in the related issue.
  Only the three core developers in the NarraLeaf organisation may skip this step. Other submissions without prior issue approval will be closed immediately.
  创建 Pull Request（含草稿）前，须先在相关 Issue 中获得维护者明确同意。除 NarraLeaf 组织内的三名常驻开发者外，未开 Issue 或未通过评估就提交的 Pull Request 将被直接关闭

  Complete only the sections that apply to this change and remove the others.
  仅填写与本次变更相关的内容，并删除其余小节
-->

> Opening a pull request automatically requests a review. Merging requires approval from one maintainer and passing all CI checks. / 创建 Pull Request 后会自动请求审查，合并前须获得一位维护者批准并通过全部 CI 检查

## Summary / 变更说明

<!-- Describe what changed and why in formal, precise language. English is preferred. Link the approved issue. / 请使用正式、准确的书面语说明变更内容与原因，建议使用英文，并关联已通过评估的 Issue -->

## Verification / 验证

<!-- List the commands executed and their results, including manual verification. / 列出已执行的命令与结果，包括手工验证 -->

- [ ] `yarn verify` executed, or the reason it was not run and the checks run instead are stated / 已执行 `yarn verify`，或已说明未执行原因及替代检查

## UI verification / 界面验证

<!-- Delete when not applicable. Include light and dark captures when the affected surface supports both. / 不适用时删除；受影响界面同时支持明暗主题时，请分别附截图或录屏 -->

## Compatibility and generated files / 兼容性与生成文件

<!-- Describe plugin API, script API, serialized data, platform or generated-file impact. / 说明插件 API、脚本 API、序列化数据、平台或生成文件的影响 -->

## Checklist / 确认事项

- [ ] Pull request targets `develop` / Pull Request 的目标分支为 `develop`
- [ ] Scope is limited to one logical change / 变更范围聚焦单一逻辑变更
- [ ] A maintainer approved the change in the linked issue before this pull request was opened / 创建 Pull Request 前，维护者已在所关联的 Issue 中评估并同意此次变更
- [ ] Tests cover the affected behaviour and failure paths / 测试覆盖受影响行为与失败路径
- [ ] User-visible text is localised and follows `docs/help-system.md` / 用户可见文案已完成本地化，并遵循 `docs/help-system.md`
- [ ] UI changes follow `docs/design-system.md` and include visual evidence when applicable / 界面改动遵循 `docs/design-system.md`，适用时已附视觉证据
- [ ] Generated files were refreshed with repository scripts / 生成文件已通过仓库脚本更新
- [ ] No credentials, personal data, unpublished project content or third-party game names are included / 未包含凭据、个人信息、未公开的项目内容或第三方游戏名称
