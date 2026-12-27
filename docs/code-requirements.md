# Code requirements

English | [简体中文](code-requirements.zh-CN.md)

This document defines the code, testing, localisation and documentation requirements for NarraLeaf Studio contributions. It applies to pull requests from community contributors and maintainers. Automated checks enforce part of these requirements; review covers the remainder.

## Reference documents

- [README](../README.md#development): setup, runtime options and verification commands
- [scripts/verify.mjs](../scripts/verify.mjs): the automated gate shared by local verification and CI
- [Design system](design-system.md): visual and interaction rules for Studio
- [Studio help system](help-system.md): interface copy, tone and structure
- [i18n architecture](../src/shared/i18n/README.md): catalogues, runtime translation and locale registration

## 1. Repository boundaries

| Path | Responsibility |
| --- | --- |
| `src/shared` | Process-neutral types, contracts and logic shared by Studio, the game runtime and build tooling |
| `src/main` | Electron main process, preload bridge, window management, filesystem access and native integration |
| `src/renderer` | Studio React interfaces, workspace services, editors and plugin host APIs |
| `src/runtime` | Game runtime bundled into exported games, including boot, player shell, saves and crash handling |
| `src/builtin-plugins` | Built-in plugins that consume the public plugin API |
| `packages/plugin-types` | Generated TypeScript declarations for the plugin API |
| `project` | Build, packaging and runtime bundle configuration |
| `scripts` | Verification, generators and repository maintenance tools |
| `docs` | Architecture, protocol and design references |

- Place logic in the directory that owns it. Reuse existing shared services, types and components instead of creating a parallel implementation.
- A cross-process change must update the shared contract, preload bridge, caller and tests together.
- Modules included in the game runtime must satisfy the import policy in [`project/build/runtime-alias-plugin.js`](../project/build/runtime-alias-plugin.js). `yarn verify --checks` runs the runtime bundle check and catches imports that type-check but cannot be bundled for games.

## 2. TypeScript and implementation

- All five type-check projects (`renderer`, `main`, `runtime`, `builtin-plugins` and `shared`) use `strict: true`. Do not weaken compiler options to bypass an error.
- Keep public interfaces and cross-process contracts explicitly typed. Prefer concrete types over `any` or unchecked casts, and validate external or serialized data at its boundary.
- Follow the project's path aliases and module structure. Do not introduce circular dependencies between applications or processes.
- Match the surrounding file's style. Do not run `yarn format` as part of an ordinary change: the repository-wide formatting baseline has not been applied. See the [README](../README.md#development).
- `yarn lint:oxc` currently reports correctness rules as warnings. New code should not increase the warning set; type errors still fail the check.
- Comments describe current behaviour and the reason for a constraint. They should not narrate change history or restate the implementation line by line.
- Preserve existing serialized values and public identifiers unless the change includes an explicit compatibility and migration plan.

## 3. UI and interface copy

- Read [design-system.md](design-system.md) and [help-system.md](help-system.md) before changing a Studio surface or any interface copy.
- Use semantic design tokens and existing components from `src/renderer/lib/components/elements`. Merge classes with `cn()`. Do not introduce a one-off control or raw visual value already covered by the design system.
- Keep interaction states, control heights and typography on the shared scales.
- Interface copy states what is available, what the author can do and what result follows. It does not describe implementation mechanisms, internal structure, roadmap or design rationale.
- Avoid colloquialisms, rhetorical framing, exclamation marks, em dashes, all-capital labels and bracketed plurals.
- Write Chinese copy for Chinese readers rather than reproducing English clause order. Keep a professional, factual register. Do not use colloquial verbs, metaphors or sentence-final particles. Do not end interface strings with a Chinese full stop. Use 「该」 or 「本」 instead of 「这个」 or 「那个」 where a definite reference is intended.
- Include screenshots or recordings from the running application for UI changes. When the affected surface supports both themes, verify the light and dark themes separately.
- Do not raise [`scripts/style-ratchet.baseline.json`](../scripts/style-ratchet.baseline.json) as a shortcut around the design checks. If a documented exception is required, justify it in the pull request and follow the tool's rules.

## 4. Internationalisation and terminology

- Studio-owned user-visible strings belong in `src/shared/i18n/catalog/<locale>/<namespace>.ts` and must be read through `t()` or `tn()`. Do not hardcode them in components or main-process code.
- The English catalogue is the type source. Add a key to `catalog/en/...` first, then translate it in every other built-in locale. `parity.test.ts` requires identical key sets, so a merged change cannot leave a built-in locale incomplete.
- Use `tn()` for plurals and the provided `Intl` formatters for numbers, dates and lists. Do not construct a sentence by concatenating translated fragments.
- Write each locale independently: preserve the fact, not the English clause order. Reuse established terms from the catalogues, including `asset` / 资产 / 資產 / アセット, repository version / 版本 / 版本 / バージョン, and build variant / 构建变体 / 建置變體 / バリアント.
- Do not use `—` or `―` in any built-in catalogue string. [`noDashes.test.ts`](../src/shared/i18n/catalog/noDashes.test.ts) enforces this for `en`, `zh`, `zh-Hant` and `ja`.
- Chinese interface strings must not end with a Chinese full stop. [`zhPunctuation.test.ts`](../src/shared/i18n/catalog/zhPunctuation.test.ts) enforces this.
- Run `yarn test src/shared/i18n` after changing a catalogue.
- The English skeleton template is the source for the Chinese and Japanese starter projects. After changing it, run `yarn gen:skeleton-locale` and commit the regenerated `content.zh` and `content.ja` trees. `yarn verify --checks` fails if they are stale.
- To add a language, follow [`src/shared/i18n/README.md`](../src/shared/i18n/README.md).

## 5. Spelling, naming and public content

- Prose in comments, JSDoc and `docs/*.md` uses British English. Code identifiers and English interface strings use American English. Keep existing serialized spellings unchanged, including `cancelled`.
- Use exact product names and established terminology. Do not coin synonyms for concepts already named in the catalogues or documentation.
- Do not include third-party game titles, character names or identifying asset details in issues, pull requests, commits, comments, tests, fixtures or screenshots. Refer to a ported game as "a ported game" and anonymise test data.
- Public artefacts must not contain credentials, personal data, unpublished project content or local paths. Redact logs and screenshots before attaching them.
- When a rule or behaviour has both an English and a Chinese document, update both in the same change.

## 6. Tests and verification

| Change | Minimum verification |
| --- | --- |
| Any source or configuration change | `yarn verify --checks`, plus focused tests for the affected area |
| Ready for review | `yarn verify`; if a platform-only check cannot run locally, state which check was not run and why |
| Bug fix | Add or update a regression test when the failure can be reproduced in a test |
| Behaviour change | Add or update tests covering the expected result and failure paths |
| UI or interface copy | `yarn style:ratchet` and relevant tests, plus visual verification |
| i18n catalogue | `yarn test src/shared/i18n` |
| Plugin API source | `yarn build:plugin-types`; the generated output is not tracked |
| Script API source | `yarn gen:script-api`; commit the generated declaration |
| English skeleton template | `yarn gen:skeleton-locale`; commit the generated Chinese and Japanese templates |

- Use `yarn test <path>` for focused tests during development, then complete the checks required by the table before requesting review.
- CI runs the complete gate on Linux with the required Android SDK and code-signing tools. A local check that cannot run because a tool is unavailable must still be verified by CI.
- Tests must use isolated fixtures and temporary directories. Do not depend on a contributor's local user settings or unseeded project data.
- List the commands executed in the pull request, together with any check that could not run and the reason.

## 7. Generated files and dependencies

The following files are generated. Change their sources and regenerate the output; do not edit the output directly:

- `src/shared/project/scriptApiDeclarations.generated.ts`: run `yarn gen:script-api`
- `resources/templates/skeleton/content.zh/` and `resources/templates/skeleton/content.ja/`: run `yarn gen:skeleton-locale`
- `packages/plugin-types/dist/`: run `yarn build:plugin-types`; this directory is not version-controlled and must not be committed
- Build outputs such as `dist/` and `out/`, logs and local caches must not be committed.
- `yarn.lock` is deliberately excluded from version control. Do not add it or change the installation flow to require an immutable lock file.
- A new dependency requires a clear need. Check existing dependencies and internal utilities first, and state its licence and platform impact in the pull request.
- Identify the source and licence of any third-party code or asset.

## 8. Exceptions

If a requirement cannot be met, explain the reason in the pull request before review. Do not weaken shared checks or add undocumented exceptions as part of an unrelated change.
