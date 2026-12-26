/**
 * Community mirrors offered by name for the build's own downloads.
 *
 * Each is a choice in its setting's source picker, never a default: an empty setting still means
 * the official host, and an author outside the networks these serve gains nothing from them. They
 * are offered because the official hosts (github.com and ziglang.org) are slow or unreachable from
 * some networks, and an author there has no way to know the address of a mirror that lays its
 * files out the way each download expects.
 *
 * A named mirror is trusted with availability only: each payload is checked against a digest pinned
 * in code, as the comments below say.
 */

/**
 * npmmirror's copy of the Electron releases, for `build.electronMirror`.
 *
 * Laid out as `<mirror>v<version>/<file>`, which is what the build composes onto the setting
 * (`planElectronRelease`). The archive is checked against the sha256 Studio carries for it, so the
 * mirror decides only whether it arrives. Run by npmmirror (Alibaba's npm mirror, the one
 * Electron's own Chinese documentation names).
 */
export const MIRROR_ELECTRON_URL = "https://npmmirror.com/mirrors/electron/";

/**
 * npmmirror's copy of electron-builder-binaries, for `build.electronBuilderBinariesMirror`.
 *
 * Laid out as `<mirror><release>/<file>`, the layout electron-builder composes from
 * `ELECTRON_BUILDER_BINARIES_MIRROR`. Every archive a build fetches through it - 7-Zip, NSIS, the
 * code-signing bundle, the AppImage toolset - is checked against a digest pinned in electron-builder
 * or in Studio, so the mirror decides only whether the download arrives.
 */
export const MIRROR_ELECTRON_BUILDER_BINARIES_URL = "https://npmmirror.com/mirrors/electron-builder-binaries/";

/**
 * A mirror of ziglang.org's release archives, for `build.zigMirror`.
 *
 * One of the community mirrors ziglang.org itself lists, run from China, and the one on that list
 * that serves the `<mirror><version>/<archive>` layout `zigToolchain` composes - most serve the
 * archives flat. The archive is checked against the sha256 pinned in `zigToolchain.ts`, so the
 * mirror decides only whether it arrives.
 */
export const MIRROR_ZIG_URL = "https://fs.liujiacai.net/zigbuilds/";
