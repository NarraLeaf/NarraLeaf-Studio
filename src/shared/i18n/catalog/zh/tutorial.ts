import type { LocaleNamespace } from "../types";

/** `tutorial` - the optional guided tour, offered after first-run setup and replayable from Help. */
export const tutorial = {
    offer: {
        title: "新手引导",
        description: "通过可跳过的分章节引导，使用「骨架」模板创建示例项目，并快速熟悉 Studio 的主要功能",
        start: "开始引导",
        skip: "跳过",
    },
    overlay: {
        progress: "第 {current} 步，共 {total} 步",
        exit: "退出引导",
        back: "上一步",
        next: "下一步",
        finish: "完成",
    },
    chapterProgress: "第{current}部分 {name}",
    chapterComplete: {
        title: "已完成此部分",
        next: "接下来开始{chapter}",
        startNext: "开始下一部分",
    },
    chapters: {
        creatingProject: "创建项目",
        workspaceOverview: "工作区概览",
        storyEditor: "体验故事编辑器",
        characters: "体验角色面板",
        uiEditor: "体验界面编辑器",
        blueprint: "体验蓝图编辑",
        localizationAndVoice: "体验本地化和配音表",
        productionBuild: "体验生产构建",
    },
    launcher: {
        addProject: {
            title: "添加项目",
            description: "点击「添加项目」，使用「骨架」模板创建引导项目",
            action: "开始创建",
        },
    },
    wizard: {
        template: {
            title: "骨架模板",
            description: "本次引导已锁定「骨架」模板，它会提供后续章节需要的短故事、角色、标题页和开始按钮蓝图",
        },
        project: {
            title: "项目信息",
            description: "填写项目名称、应用 ID 和保存位置，版本控制会保持启用以便最后恢复项目",
        },
        stage: {
            title: "舞台与语言",
            description: "选择舞台尺寸和剧本语言",
        },
        review: {
            title: "检查并创建",
            description: "检查项目设置，然后点击「创建项目」进入工作区",
        },
        waiting: "正在创建项目…",
    },
    workspace: {
        overview: {
            title: "工作区概览",
            description: "故事面板、场景编辑器和运行控件是项目工作区的主要工具",
        },
        storyPanel: {
            title: "故事面板",
            description: "左侧的故事面板列出故事、章节和场景，下一步会打开入口场景",
        },
        scene: {
            title: "场景编辑器",
            description: "场景编辑器由多行组成，每一行可以是对白、旁白或指令",
        },
        commands: {
            title: "指令",
            description: "在场景行输入 / 或 @ 调出指令菜单，可添加背景、音乐、角色动作、跳转和其他指令",
        },
        manual: {
            title: "指令手册",
            description: "右侧的指令手册可搜索并查看每个指令的参数和用法",
        },
        run: {
            title: "运行项目",
            description: "点击运行按钮启动开发模式预览",
        },
    },
    story: {
        addRow: {
            title: "写下第一行",
            description: "点击场景编辑器末尾的「新增行」",
        },
        typeRow: {
            title: "输入一行文字",
            description: "在高亮的新行中输入任意一句话，然后按 Enter 写入故事",
        },
    },
    characters: {
        add: {
            title: "创建角色",
            description: "在角色面板中点击添加角色按钮",
        },
        name: {
            title: "填写角色名称",
            description: "输入任意名称并点击「创建」，类型保持为预设即可",
        },
        open: {
            title: "打开角色",
            description: "在角色列表中点击刚创建的角色，打开角色编辑器",
        },
        poseAdd: {
            title: "添加姿势",
            description: "在角色编辑器的姿势区域点击加号",
        },
        changeImage: {
            title: "选择姿势图片",
            description: "点击姿势行上的更换图片按钮",
        },
        group: {
            title: "展开角色图片",
            description: "在图片选择器中展开角色图片分组",
        },
        pickAsset: {
            title: "选择 Narra 立绘",
            description: "点击 Narra 图片，将它设为新角色的立绘",
        },
    },
    ui: {
        surfaces: {
            title: "界面页面",
            description: "界面面板列出项目中的所有页面，引导已为你打开标题页面且不会修改内容",
        },
        editor: {
            title: "界面编辑器",
            description: "图层大纲、工具栏、画布和属性面板共同用于编辑页面与游戏界面",
        },
        canvas: {
            title: "设计画布",
            description: "在画布上可以选择元素并查看布局与交互属性，本章仅作讲解",
        },
    },
    blueprint: {
        selectStart: {
            title: "选择开始按钮",
            description: "在 UI 大纲中点击「开始」元素",
        },
        interaction: {
            title: "打开交互",
            description: "在右侧属性面板中切换到「交互」页签",
        },
        entry: {
            title: "打开控件蓝图",
            description: "点击蓝图入口，打开开始按钮的控件蓝图",
        },
        cleared: {
            title: "蓝图已清空",
            description: "引导已清空这个蓝图原有的节点，接下来会添加「鼠标点击」和「开始游戏」两个节点",
        },
        addClick: {
            title: "添加鼠标点击",
            description: "点击蓝图工具栏中的加号按钮",
        },
        searchClick: {
            title: "查找鼠标点击",
            description: "搜索「鼠标点击」，如果它已经显示也可以直接选择",
        },
        pickClick: {
            title: "选择鼠标点击",
            description: "点击「鼠标点击」节点条目",
        },
        placeClick: {
            title: "放置鼠标点击",
            description: "在画布中间移动预览节点，再点击画布空白处完成放置",
        },
        addStart: {
            title: "添加开始游戏",
            description: "再次点击蓝图工具栏中的加号按钮",
        },
        searchStart: {
            title: "查找开始游戏",
            description: "搜索「开始游戏」，如果它已经显示也可以直接选择",
        },
        pickStart: {
            title: "选择开始游戏",
            description: "点击「开始游戏」节点条目",
        },
        placeStart: {
            title: "放置开始游戏",
            description: "在画布中间移动预览节点，再点击画布空白处完成放置",
        },
        connect: {
            title: "连接两个节点",
            description: "从「鼠标点击」的 then 输出引脚拖线到「开始游戏」的 in 输入引脚",
        },
        startStory: {
            title: "选择故事",
            description: "在「开始游戏」节点中点击「故事」下拉框，选择一个故事",
        },
        startScene: {
            title: "选择场景",
            description: "故事选好后，在「场景」下拉框中选择一个起始场景",
        },
    },
    localization: {
        panel: {
            title: "本地化",
            description: "本地化面板列出源语言和目标语言，用于管理游戏翻译",
        },
        table: {
            title: "翻译表",
            description: "每种语言都有独立的翻译表，可翻译故事台词和界面文字",
        },
        voice: {
            title: "配音面板",
            description: "配音面板用于管理配音语言和录音覆盖情况",
        },
        voiceTable: {
            title: "配音表",
            description: "这是示例配音语言的配音表，可查看每句台词的录音状态和音频文件",
        },
    },
    build: {
        notice: "本引导不会启动构建，也不会生成产物；点击「开始构建」结束引导",
        overview: {
            title: "生产构建",
            description: "查看输出设置即可，本章不会真正构建或写入产物",
        },
        commit: {
            title: "结束引导",
            description: "点击「开始构建」结束引导，不会启动构建或生成产物",
        },
    },
    completion: {
        title: "引导完成",
        description: "可在部分功能上按 F1 获取帮助，也可以查阅官方文档",
        replayHint: "之后可随时在「帮助 > 新手引导」中重新开始",
        restoreQuestion: "是否将项目恢复到开始引导前的样子？",
        docs: "打开官方文档",
        keep: "保留项目",
        restore: "恢复到开始前",
        restoring: "正在恢复项目…",
        restoreFailed: "无法自动恢复项目，可以在版本历史中手动恢复",
    },
} satisfies LocaleNamespace<"tutorial">;
