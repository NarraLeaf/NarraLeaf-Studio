import type { LocaleNamespace } from "../types";

export const actions = {
    devMode: {
        tooltip: "开发模式",
    },
    preview: {
        tooltip: "预览",
    },
    build: {
        tooltip: "构建项目",
    },
    // 运行拆分按钮：承载当前所选模式的运行按钮，配一个用于切换模式的下拉框。
    run: {
        devMode: "开发模式",
        preview: "预览",
        runDevMode: "运行开发模式",
        runPreview: "运行预览",
        // 用于切换按钮运行哪种模式的下拉框；有模式在跑时模式项变灰。
        switchMode: "切换运行模式",
        // 同一个下拉框，现在还装着「生产构建」——所以它不再只关于切换模式，打开它的按钮也不能那么说。
        menu: "运行与构建",
        // 生产构建：折进下拉框，给版本控制控件腾出位置。
        productionBuild: "生产构建…",
        // 和「生产构建」并列，因为它们是同一类事：产出一个文件而不是把什么跑起来。
        exportPatch: "导出补丁…",
        // 打开整理对话框：把 Studio 逐项进行的整理一次运行到整个项目。
        cleanup: "整理项目…",
        runAs: "运行为",
            runWithDlc: "带 DLC 运行",
            dlcCount: "{active} / {total}",
        // 开发模式运行时显示哪种语言，取代玩家保存的语言与系统语言。仅在项目有两种及以上语言时出现。
        language: "语言",
        languageDetail: "开发模式运行时使用的语言",
        // 默认项：游戏按面向玩家时的方式决定语言。
        languageAuto: "自动",
        languageRemoved: "「{name}」已从项目中移除，开发模式语言已改为「自动」",
        languageMissingRun: "开发模式语言「{code}」不在本项目的语言中。请在运行菜单的「语言」中重新选择",
        // 预览是否按受保护构建的方式存放内容。仅在项目开启资产保护时出现，且默认关闭。
        previewAsShipped: "生产预览",
        previewAsShippedDetail: "预览按玩家收到的受保护形式运行，启动更慢",
        // 同一个选择在 Run 按钮上的写法，避免封库的预览被当成普通预览。
        asShipped: "生产环境",
        // 清除一次运行留下的存档与持久化数据，用于游戏自身让该状态出错、启动即崩溃时。开发模式与预览各存各的，
        // 子菜单只重置其中一个，不影响另一个。
        resetData: "重置玩家数据",
        // 正在运行的那个模式对应的行，置灰:在运行进程之下重置会与它的下一次写入发生竞争。
        resetWhileRunning: "停止后可重置其数据",
        resetDevModeConfirm: "重置开发模式的玩家数据",
        resetPreviewConfirm: "重置预览的玩家数据",
        resetDetail: "该项目的所有存档与持久化数据将被清除",
        flushFailed: "界面的最新修改未能保存，开发模式运行的是上次保存的版本",
        resetDone: "玩家数据已重置",
        resetFailed: "无法重置玩家数据",
    },
    // 整理对话框。每一项都是 Studio 已有的逐项操作，这里对整个项目运行一次。
    cleanup: {
        title: "整理项目",
        scanning: "正在检查项目",
        scanFailed: "无法检查项目：{message}",
        task: {
            avatars: "自动截取对白头像",
            projectCache: "清除项目缓存",
            blueprintLayout: "格式化全部蓝图",
            danglingNodes: "删除未连线的蓝图节点",
            orphanComments: "删除失效批注",
            orphanTranslations: "删除孤立译文",
        },
        // 头像一项下方：已有取景的差分是否重新截取。
        avatarsOverwrite: "覆盖已有取景",
        amount: {
            differentials: { other: "{count} 个差分" },
            blueprints: { other: "{count} 个蓝图" },
            nodes: { other: "{count} 个节点" },
            comments: { other: "{count} 条批注" },
            translations: { other: "{count} 条译文" },
        },
        nothing: "无需处理",
        cacheBusy: "构建或预览正在使用",
        storyUnreadable: "故事“{story}”无法读取",
        noUndo: "无法撤销",
        run: "整理",
        failed: "整理未完成：{message}",
        done: {
            title: "项目整理完成：{summary}",
            nothing: "项目整理完成，无需更改",
            separator: "，",
            avatars: "截取 {count} 个头像",
            projectCache: "清除 {size} 缓存",
            blueprintLayout: "格式化 {count} 个蓝图",
            danglingNodes: "删除 {count} 个节点",
            orphanComments: "删除 {count} 条批注",
            orphanTranslations: "删除 {count} 条译文",
        },
    },
    file: {
        label: "文件",
        new: {
            label: "新建工作区",
            tooltip: "创建一个新工作区",
        },
        open: {
            label: "打开工作区",
            tooltip: "打开一个已有工作区",
        },
        export: {
            label: "导出项目",
            tooltip: "将当前项目导出为分发包",
        },
        revealProject: {
            label: "打开项目所在位置",
            tooltip: "在文件管理器中显示本项目的文件夹",
            failed: "无法打开项目文件夹",
        },
        returnToLauncher: {
            label: "返回启动器",
            tooltip: "离开当前项目，回到启动器",
        },
        close: {
            label: "关闭窗口",
            tooltip: "关闭当前窗口",
        },
    },
    help: {
        label: "帮助",
        welcome: {
            label: "打开欢迎页",
            tooltip: "打开欢迎界面",
        },
        tutorial: {
            label: "打开新手引导",
            tooltip: "一步一步了解基础操作",
        },
        about: {
            label: "关于",
            tooltip: "关于 NarraLeaf Studio",
        },
        exportLogs: {
            label: "导出日志…",
            tooltip: "将 Studio 的全部日志保存为 ZIP 压缩包",
            done: "日志已保存到 {path}",
            failed: "无法导出日志",
        },
    },
    export: {
        chooseFolder: "选择导出项目包的存放文件夹",
        failed: "无法导出项目",
        failedWithReason: "{headline}；{reason}",
        // 导出失败的原因，按主进程给的码措辞。读的是项目、写的是所选文件夹，每句只说其中一边。
        reason: {
            folderProtected: "所选文件夹位于 Studio 自身的存储目录中；请选择其他文件夹",
            folderReadOnly: "Studio 没有写入所选文件夹的权限",
            folderMissing: "所选文件夹已不存在",
            diskFull: "磁盘空间不足",
            projectUnreadable: "Studio 没有读取项目中部分文件的权限",
            projectFileBusy: "项目中有文件正被其他程序占用",
            projectChanged: "导出期间项目中有文件被移动或删除；请重新导出",
        },
        success: {
            one: "已导出包含 {count} 个文件的项目包",
            other: "已导出包含 {count} 个文件的项目包",
        },
    },
} satisfies LocaleNamespace<"actions">;
