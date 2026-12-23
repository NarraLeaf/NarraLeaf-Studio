import type { LocaleNamespace } from "../types";

/** `update` 简体中文。软件更新：设置面板、启动器版本号旁的一行、工作区通知、退出时的系统提示框。 */
export const update = {
    title: "更新",
    status: {
        idle: "NarraLeaf Studio 已是最新版本",
        checking: "正在检查更新…",
        available: "有新版本 {version}",
        downloading: "正在下载 {version}…",
        preparing: "正在准备 {version}…",
        ready: "{version} 已下载完成，可以安装",
        readyFast: "{version} 已准备就绪",
        error: "检查更新失败",
        failed: "{version} 下载失败",
        manual: "有新版本 {version} 可供下载",
    },
    errors: {
        connection: "无法连接到下载服务器（{reason}）",
        unsigned: "来自 {host} 的更新没有签名，未下载",
        badSignature: "来自 {host} 的更新签名无效，未下载",
        noVerificationKey: "此版本不含校验更新所需的密钥，未下载任何内容",
    },
    versions: "当前版本 {current}",
    readyHint: "退出 Studio 时也会自动安装",
    retryAt: "Studio 将在 {time} 自动重试",
    indicator: {
        label: "软件更新",
    },
    actions: {
        check: "检查更新",
        download: "下载更新",
        retry: "重试",
        install: "重启并安装",
        restart: "重启并更新",
        cancel: "取消更新",
        releaseNotes: "更新说明",
        openDownloadPage: "打开下载页",
    },
    unsupported: {
        macos: "此版本的 Studio 无法自行安装更新。请下载新版本并替换应用一次，此后的更新将自动安装",
        macosLocation: "Studio 无法在当前位置替换自身。请将 NarraLeaf Studio 移至“应用程序”文件夹后重新打开",
        linuxAppImage: "只有从可写目录中的 AppImage 运行 Studio 时，才能自动安装更新，请将 AppImage 移到可写目录后重新打开，或从发布页下载新版本",
        development: "开发版本无法自行更新",
        platform: "此版本无法自行安装更新。请从发布页下载新版本",
    },
    setting: {
        checkOnLaunch: {
            label: "自动检查更新",
            description: "Studio 启动后以及运行期间每隔数小时查询一次新版本",
        },
        autoDownload: {
            label: "自动下载更新",
            description: "在后台下载并准备新版本，重启 Studio 后生效",
        },
        source: {
            label: "更新下载源",
            description: "下载新版本所用的服务器。选择自动时会比较 GitHub 与 GitCode 的速度，使用较快的一个",
            options: {
                auto: "自动",
                gitcode: "GitCode（中国大陆）",
            },
        },
    },
    notification: {
        message: "NarraLeaf Studio {version} 可用",
        detail: "当前运行的是 {current}",
        action: "查看更新",
        readyMessage: "NarraLeaf Studio {version} 已准备就绪",
        readyDetail: "重启以完成更新",
    },
    launcher: {
        available: "更新到 {version}",
        progress: "正在更新到 {version}…",
        ready: "重启以更新到 {version}",
    },
    quitPrompt: {
        title: "更新正在进行",
        message: "NarraLeaf Studio 正在下载更新",
        detail: "现在退出会丢弃已下载的部分",
        keepDownloading: "继续下载",
        quitAnyway: "仍然退出",
    },
} satisfies LocaleNamespace<"update">;
