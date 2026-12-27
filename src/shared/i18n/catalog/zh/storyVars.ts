import type { LocaleNamespace } from "../types";

export const storyVars = {
    value: {
        true: "真",
        false: "假",
    },
    row: {
        nameAria: "变量名",
        defaultName: "变量",
        nameTaken: "已有名为「{name}」的变量，存档变量与持久变量不能同名",
        defaultPlaceholder: "默认值",
        defaultAria: "默认值",
        delete: "删除变量",
        deleteConfirm: "删除变量「{name}」",
        deleteDetail: "蓝图中读取或设置该变量的节点会被清空",
        deleteUnavailable: "界面文档未能读取，暂时无法删除该变量",
    },
    scene: {
        title: "场景变量",
        hint: "在故事中使用 /local 声明，点击行可跳到声明处",
    },
    saved: {
        title: "存档变量",
        hint: "每个存档各存一份，读档时恢复为存档时的值",
    },
    // 跨存档保留的项目变量在面板、蓝图、帮助与开发模式里都叫「持久变量」；「全局变量」留给应用逻辑蓝图
    // 自己的变量，两者不能共用一个名字。键名保持 persistent 不动
    persistent: {
        title: "持久变量",
        hint: "所有存档共用一份，读档不会改变它",
    },
} satisfies LocaleNamespace<"storyVars">;
