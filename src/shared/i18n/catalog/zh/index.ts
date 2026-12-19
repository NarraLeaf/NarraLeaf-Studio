/**
 * 简体中文目录。
 *
 * 每个顶层命名空间一个文件（见本目录）。未翻译的键会在运行时自动回退到英文源目录，
 * 因此可以增量翻译。每个命名空间文件用 `satisfies LocaleNamespace<"…">` 约束：
 * 允许缺键，但拼错键名或写错结构会编译报错。
 */
import { common } from "./common";
import { menu } from "./menu";
import { settings } from "./settings";
import { launcher } from "./launcher";
import { workspace } from "./workspace";
import { story } from "./story";
import { storyExpr } from "./storyExpr";
import { storyInspector } from "./storyInspector";
import { assets } from "./assets";
import { blueprint } from "./blueprint";
import { characters } from "./characters";
import { properties } from "./properties";
import { motion } from "./motion";
import { saveSchema } from "./saveSchema";
import { struct } from "./struct";
import { storyVars } from "./storyVars";
import { refactor } from "./refactor";
import { storySnapshot } from "./storySnapshot";
import { sceneHistory } from "./sceneHistory";
import { uiEditor } from "./uiEditor";
import { widgets } from "./widgets";
import { widgetAppearance } from "./widgetAppearance";
import { widgetChrome } from "./widgetChrome";
import { console } from "./console";
import { project } from "./project";
import { welcome } from "./welcome";
import { onboarding } from "./onboarding";
import { tutorial } from "./tutorial";
import { about } from "./about";
import { actions } from "./actions";
import { placeholders } from "./placeholders";
import { wizard } from "./wizard";
import { devMode } from "./devMode";
import { developer } from "./developer";
import { pluginPermission } from "./pluginPermission";
import { serverTrust } from "./serverTrust";
import { projectTrust } from "./projectTrust";
import { serverSession } from "./serverSession";
import { plugins } from "./plugins";
import { dialogs } from "./dialogs";
import { defaultDoc } from "./defaultDoc";
import { build } from "./build";
import { dashboard } from "./dashboard";
import { lint } from "./lint";
import { documentDiff } from "./documentDiff";
import { test } from "./test";
import { help } from "./help";
import { update } from "./update";
import { brand } from "./brand";
import { dictionary } from "./dictionary";
import { storyComments } from "./storyComments";
import { game } from "./game";
import { crash } from "./crash";
import { documents } from "./documents";
import { manuscript } from "./manuscript";
import type { LocaleMessages } from "../types";

export const zh = {
    common,
    menu,
    settings,
    launcher,
    workspace,
    story,
    storyExpr,
    storyInspector,
    assets,
    blueprint,
    characters,
    properties,
    motion,
    saveSchema,
    struct,

    storyVars,
    refactor,
    storySnapshot,
    sceneHistory,
    uiEditor,
    widgets,
    widgetAppearance,
    widgetChrome,
    console,
    project,
    welcome,
    onboarding,
    tutorial,
    about,
    actions,
    placeholders,
    wizard,
    devMode,
    developer,
    pluginPermission,
    serverTrust,
    projectTrust,
    serverSession,
    plugins,
    dialogs,
    defaultDoc,
    build,
    dashboard,
    lint,
    documentDiff,
    test,
    help,
    update,
    brand,
    dictionary,
    storyComments,
    game,
    crash,
    documents,
    manuscript,
} satisfies LocaleMessages;
