# Contributing to NarraLeaf Studio

English | [简体中文](CONTRIBUTING.zh-CN.md)

NarraLeaf Studio accepts bug reports, documentation improvements, fixes and feature changes that fit the product direction. Read this guide and the [code requirements](docs/code-requirements.md) before opening a pull request.

## Before starting

**A maintainer must review and approve the proposed change in an issue before you open a pull request.** This applies to all pull requests, including new features, bug fixes and drafts. Maintainers will immediately close any pull request opened without prior issue approval. Only the three core developers in the NarraLeaf organisation may skip this step. All other requirements apply to everyone.

- Search [existing issues](https://github.com/NarraLeaf/NarraLeaf-Studio/issues) and pull requests before opening a new one.
- If no issue covers the change, open one. Use the issue forms for bug reports and feature requests. Describe the problem, intended behaviour and affected area in the issue before implementation.
- Report security vulnerabilities through [GitHub Security Advisories](https://github.com/NarraLeaf/NarraLeaf-Studio/security/advisories/new), not a public issue.
- Plugin registration and official plugin submissions belong in [NarraLeaf/Plugins](https://github.com/NarraLeaf/Plugins). Its [CONTRIBUTING.md](https://github.com/NarraLeaf/Plugins/blob/master/CONTRIBUTING.md) defines that process. Studio can install plugins from a local directory without registry submission.
- Keep public reports, commits, comments, tests and screenshots free of credentials, personal data, unpublished project content and names of third-party games or characters. Refer to a ported game as "a ported game" and anonymise test data.

## Environment

NarraLeaf Studio is developed with Node.js 22 and Yarn 4. Enable Corepack, install dependencies and see the [README](README.md#development) for run options.

```bash
corepack enable
yarn install
```

`yarn install` needs no private registry credentials. The closed-source asset-protection package (`@narraleaf/bindings`) is optional and installed separately with `yarn install:private` by maintainers with GitHub Packages access. Community checkouts link an open shim in `src/bindings`; `yarn dev`, previews, unprotected builds and the core tests work without the private package. Asset protection, patch or DLC export, and Android or iOS packaging report a clear error when it is absent.

The repository does not commit `yarn.lock`; CI installs with `yarn install --no-immutable`. Do not add a lock file to a pull request.

## Branches and pull requests

`develop` is the integration branch. `master` carries released versions. Fork the repository, create a topic branch from `develop`, and open every pull request against `develop`.

- Keep each pull request focused on one logical change. Separate refactors from behaviour changes where practical.
- Link the issue where a maintainer approved the change. After approval, you may open a draft pull request for early feedback on the implementation.
- Keep the branch current with `develop` and resolve conflicts locally.
- Complete the pull request template, including the checks executed and visual evidence for UI changes.
- Use formal, precise language to describe what changed and why. English is preferred. Chinese is discouraged and subject to the same standard. Maintainers will close pull requests whose descriptions are both colloquial and inaccurate.
- Submit high-quality code that meets the [code requirements](docs/code-requirements.md). Maintainers will immediately close pull requests containing low-quality AI-generated code.
- All CI checks on the pull request must pass before merge. If CI fails, follow the CI Bot notification to resolve the failure and push the update.
- Once CI is green, wait for a maintainer to review and merge. Do not merge the pull request yourself.
- Passing CI is necessary, not sufficient: maintainers also review scope, architecture, user-facing behaviour, design and localisation.

## Local verification

```bash
yarn verify --checks   # all non-test checks used by CI
yarn verify            # the checks above, followed by the full test suite
```

`yarn verify` executes [`scripts/verify.mjs`](scripts/verify.mjs), the same verification entry point used by CI. Focused tests can be run with `yarn test <path>` while iterating.

`yarn lint` runs the five type checks. `yarn lint:oxc` runs oxlint with type-aware rules. Both are included in `yarn verify --checks`.

`yarn format` applies `oxfmt` to the whole repository. The configured style has not yet been applied across the tree, so do not run this command as part of an ordinary change. Follow the style of the file being edited. See [Development](README.md#development) for the current formatting policy.

## Code requirements

The full requirements are in [Code requirements](docs/code-requirements.md). The main points are summarised below:

- Match the existing architecture and reuse shared services, types and components.
- Keep TypeScript strict and add tests for behavioural changes.
- Read [docs/design-system.md](docs/design-system.md) and [docs/help-system.md](docs/help-system.md) before changing UI or interface copy.
- Put every Studio-owned user-visible string in the i18n catalogues and keep all built-in locales in parity.
- Regenerate checked-in declarations and starter-template files with their scripts instead of editing them by hand.
- Follow the project spelling convention: British spelling in comments and documentation prose, American spelling in identifiers and English interface copy.

## Commit messages

Use an English Conventional Commits subject such as `fix(story-editor): ...`, `feat(ui-editor): ...` or `docs: ...`. Keep each commit focused on one logical change where practical.

## Review and licensing

Review comments address correctness, scope, tests, user-facing behaviour, design compliance, localisation and long-term maintenance. Keep discussion technical and specific to the change.

NarraLeaf Studio is licensed under the [Mozilla Public License 2.0](LICENSE). Submit only code, text and assets you have the right to contribute under those terms. Identify third-party material and its licence in the pull request.
