# 发布 NarraLeaf Studio

[English](RELEASING.md) | 简体中文

发版分三步：推 tag 生成草稿，给更新清单签名，再运行一次发版工作流把它发布。**只推 tag 不会发布任何东西。**

已安装的 Studio 只从带签名的更新清单（`latest.yml`、`latest-mac.yml`）读取更新，签名要能被编译进它的某一把公钥验过；验不过就报错，什么都不下载。私钥离线保管，CI 签不了，所以 release 先以草稿等持有密钥的人签名。

签名签的是从草稿上下载的文件，所以构建还会为每个清单出具出处证明（attestation）：GitHub 保存一条经过签名的记录，说明这些字节确实是发版工作流在这个 tag 上构建出来的。签名脚本在签名之前查这条记录，工作流在发布之前再查一次。没有这条记录的清单既不会被签名，也不会被发布。

工作流是 [.github/workflows/release.yml](.github/workflows/release.yml)。运行的是 tag 所在提交里的那一版。

## 打 tag 之前

- 四个清单文件的版本号一致：`package.json`、`src/main/package.json`、`src/renderer/apps/package.json`、`packages/plugin-types/package.json`。不一致时 `src/shared/studioVersion.test.ts` 会失败。
- `develop` 已经通过拉取请求合并进 `master`，`master` 上的 `verify` 是绿的。
- tag 是 `v` 加这个版本号，一字不差。带后缀的版本（`2.0.0-Beta`）会作为预发布版发出。

## 步骤

1. **推 tag。** 任何有推送权限的人。

    ```
    git tag vX.Y.Z origin/master
    git push origin vX.Y.Z
    ```

    工作流构建 Windows x64 和 macOS arm64 安装包，并把它们挂到一个**草稿** release 上。草稿在仓库之外不可见，已安装的 Studio 也看不到它。运行摘要里有一条提示，写着第 3 步的命令。

2. **给清单签名。** 持有更新密钥的人。

    ```
    gh release download vX.Y.Z -R NarraLeaf/NarraLeaf-Studio -p "latest*.yml" -D <目录>
    node scripts/sign-update-manifest.mjs sign --tag vX.Y.Z --key <私钥文件> <目录>/latest.yml <目录>/latest-mac.yml
    gh release upload vX.Y.Z <目录>/latest.yml.sig <目录>/latest-mac.yml.sig -R NarraLeaf/NarraLeaf-Studio
    ```

    `sign --tag` 先通过 `gh attestation verify` 向 GitHub 确认每个文件都是发版工作流在这个 tag 上构建的。这一步需要已登录的 `gh` 和网络。任何一个文件没通过，或者这次确认做不了，它什么都不签并说明原因；不要换别的办法去签，先查清为什么没通过。

    私钥带口令时，脚本会在终端里提示输入。脚本不会把私钥写到任何地方。

3. **发布。** 任何有推送权限的人。

    ```
    gh workflow run release.yml -R NarraLeaf/NarraLeaf-Studio --ref vX.Y.Z -f publish=true
    ```

    `publish` 任务先确认两个清单就是这个 tag 的构建出具过证明的那两个，再按已安装 Studio 的方式验两个签名，都通过后才把草稿发布。随后同步到 GitCode，并发布 npm 上的 `narraleaf-studio` 类型包。

不带 `publish` 的手动运行是试构建：只产出安装包作为运行产物，不碰任何 release。

## 谁能签名

Studio 信任的公钥列在 [updateManifestKeys.ts](src/main/app/application/managers/updateManifestKeys.ts)，可以有多把。私钥不进仓库、不进 CI，也不通过聊天或邮件传递。

需要签名的维护者自己生成一把密钥，通过拉取请求把公钥加进这个列表，而不是向别人要私钥：

```
openssl genpkey -algorithm ed25519 -aes-256-cbc -out <私钥文件>
node scripts/sign-update-manifest.mjs public-key --key <私钥文件>
```

第二条命令输出的那一行直接粘进列表。新公钥只被首次包含它的版本及之后的版本信任，因此：

- 加入新公钥的那一版，仍由已在列表里的密钥签名；
- 之后的版本最好两把都签（`--key` 写两次），新旧安装都能通过。

公钥加进列表之后，在包含这项改动的检出里核对：

```
node scripts/sign-update-manifest.mjs keys
node scripts/sign-update-manifest.mjs sign --without-provenance --key <私钥文件> <任意文件>
node scripts/sign-update-manifest.mjs verify <任意文件>
```

`keys` 输出这个检出信任的每一把公钥的指纹。新公钥的指纹（`public-key` 输出里 `//` 后面的那一段）必须在其中。`--without-provenance` 只用于这种不是发版清单的文件，绝不要用在清单上。`sign` 会拒绝不在列表里的密钥，所以它写出的签名能被 `verify` 接受，就说明列表里的那一行和私钥对得上。每把公钥单独占一行，保持 `public-key` 输出的样子；`updateManifestSignature.test.ts` 里的测试会拒绝格式不对或重复的条目，也会拒绝超过三把公钥的列表。

## 发布之后

- release 不再是草稿。稳定版标为 Latest，带后缀的版本标为 Pre-release。
- release 上有十个文件：`.exe`、`.dmg`、`.zip`、这三个文件各自的 `.blockmap`、`latest.yml`、`latest-mac.yml`、`latest.yml.sig`、`latest-mac.yml.sig`。`.dmg` 是供人下载的 macOS 安装包，`.zip` 是 macOS 上已安装的 Studio 更新时下载的文件。
- GitCode 镜像上有同样的文件。北京时间白天同步常常超时，夜间任务会补齐，也可以手动运行「Mirror to GitCode」。
- npm 上的 `narraleaf-studio` 显示新版本号。

任何人都可以在 tag 的检出里复核签名和清单的出处，不需要私钥：

```
node scripts/sign-update-manifest.mjs verify <目录>/latest.yml <目录>/latest-mac.yml
node scripts/sign-update-manifest.mjs provenance --tag vX.Y.Z <目录>/latest.yml <目录>/latest-mac.yml
```

## 出错时怎么办

最容易漏的是第三步：没有它，release 一直是草稿，也没有任何报错。

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| release 一直是草稿 | 第 3 步没有运行 | 确认两个 `.sig` 已挂上，然后运行 `publish` |
| `publish` 停在「Require a release tag」 | 是从分支启动的 | 加 `--ref vX.Y.Z` 重新启动 |
| `sign --tag` 拒绝某个清单 | GitHub 上没有这个文件在这个 tag 上的出处证明：草稿上的文件被换过、文件属于别的 tag，或者 `gh` 没登录、没联网（输出里 `gh:` 开头的几行会说明） | 修好 `gh` 后重试，或重新下载清单。重新下载后仍不通过，就当草稿被动过：删掉草稿，重跑 tag 构建 |
| `publish` 停在「Check the feeds are this build's」 | 草稿上的清单不是构建出具过证明的那个 | 同上：不要手动发布；删掉草稿、重跑 tag 构建，再重新签名 |
| `publish` 停在「Check the feeds are signed」 | 缺 `.sig`，或签名之后又跑了一次 tag 构建 | 重新下载清单、签名、用 `--clobber` 上传，再运行 `publish` |
| tag 构建停在「Check the update keys」 | 公钥列表是空的 | 恢复 `updateManifestKeys.ts` 里的公钥后重新发版 |
| 重跑 tag 构建报「already published」 | 已发布的 release 不会被替换文件 | 发一个新版本 |
| 有人在 release 页面点了 Publish | 两项校验、GitCode 同步和类型包都被跳过 | 确认清单已签名，然后运行第 3 步，它会把两项校验补上 |
| `plugin-types` 任务失败 | npm 发布失败；release 本身已经发出 | `gh run rerun <运行 id> --failed` 只重跑这个任务 |
| 用户反馈「未签名」或「签名无效」 | 已发布的 release 缺 `.sig`，或清单被替换过 | 重新签名并上传；查明清单为什么变了 |

release 还是草稿时可以重跑 tag 构建。它会替换文件并删掉旧的 `.sig`，所以之后必须重新签名。
