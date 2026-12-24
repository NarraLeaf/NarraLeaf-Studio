import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Brush, Check, ChevronDown, ChevronRight, FileDiff, FlaskConical, GitBranch, Languages, Loader2, MonitorPlay, Package, PackageCheck, PackagePlus, Play, RotateCcw, Square } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { AgentStopIcon } from "../agent/AgentStopIcon";
import { useDevModeAgentHeld } from "../agent/useDevModeAgentHeld";
import { useWorkspace } from "../../context";
import { useKeybinding, useKeybindings } from "../../hooks";
import { useWorkspaceOperationsFrozen } from "../../hooks/useWorkspaceFrozen";
import { useProjectDistrusted, useProjectDistrustedReason } from "../../hooks/useProjectDistrusted";
import { useFreezeUnavailableReason } from "../../components/ui/freezeGuard";
import { translate, useTranslation } from "@/lib/i18n";
import { getInterface } from "@/lib/app/bridge";
import { revealInFileManagerKey } from "@/lib/app/platform";
import { Services } from "@/lib/workspace/services/services";
import { DevModeService } from "@/lib/workspace/services/core/DevModeService";
import { PreviewService } from "@/lib/workspace/services/core/PreviewService";
import { BUILD_CONSOLE_CHANNEL, BuildService } from "@/lib/workspace/services/core/BuildService";
import { ConsoleService } from "@/lib/workspace/services/core/ConsoleService";
import { PROBLEMS_PANEL_ID } from "../lint/lintIds";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { CommandService } from "@/lib/workspace/services/ui/CommandService";
import { GlobalSettingsService } from "@/lib/workspace/services/GlobalSettingsService";
import { AppTagService } from "@/lib/workspace/services/appTag/AppTagService";
import { ProjectService } from "@/lib/workspace/services/core/ProjectService";
import { RELEASE_APP_TAG, type ProjectAppTag } from "@shared/types/appTag";
import type { DlcService } from "@/lib/workspace/services/dlc/DlcService";
import type { ProjectDlc } from "@shared/types/dlc";
import type { LocalizationConfiguration } from "@shared/types/localization";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { readProjectMobileOrientation, readProjectViewportConfig } from "@/apps/workspace/modules/ui-editor/editors/projectMobileOrientation";
import { flushUIDocAndGraphIfDirty } from "./flushDevModeAssets";
import { openBuildDialog } from "./BuildDialog";
import { openPatchDialog } from "./PatchDialog";
import { openProjectCleanupDialog } from "./ProjectCleanupDialog";
import { openBuildReportTab } from "../build-report";
import { isDevModeRuntimeActive, isPreviewRuntimeActive } from "./runtimeActionStatus";
import {
    isRunLocaleChoiceGone,
    readRunLocaleChoice,
    RUN_LOCALE_SETTINGS_KEY,
    runLanguageOptions,
    writeRunLocaleChoice,
} from "./runLanguage";
import {
    getTestRunService,
    isTerminalTestStatus,
    openTestDialog,
    openTestReportTab,
    resolveTestText,
    TEST_RUN_COMMAND_ID,
    TEST_TOAST_KEYS,
    TEST_TOAST_TONE,
} from "../testing";
import type { TestRunRecord } from "@/lib/testing/types";
import type { DevModeStatus } from "@shared/types/devMode";
import type { GameBuildStatus } from "@shared/types/gameBuild";
import type { PreviewStatus } from "@shared/types/gameRuntime";
import { useTitleBarMenu } from "../../components/ui/titleBarMenus";
import { useShortcutLabels } from "../../hooks/useShortcutLabels";
import { MenuShortcut } from "@/lib/components/elements/MenuShortcut";
import { useFloatingLayer } from "@/lib/components/layout";
import { WorkspaceMenuAction, WorkspaceRunCommand } from "@shared/types/menu";
import type { TranslationKey } from "@shared/i18n";

/**
 * The two modes the Run button can launch; Build/Production is a separate control, and so is Test.
 *
 * A test is deliberately NOT a run mode: a mode is a persisted habit the split button remembers and
 * launches with one click, and "which test" is a question with as many answers as the registry has
 * entries. It holds the run slot while it runs (ruling R7) without being something the button can be
 * left pointing at.
 */
type RunMode = "devMode" | "preview";
const RUN_MODE_SETTINGS_KEY = "ui.runMode";
/**
 * Which build variant this machine runs this project as, bucketed by project.
 *
 * A machine habit rather than a project field, and the reasoning is in `runVariant.ts` on the main
 * process side, which reads this very key when it assembles. Kept in sync by name only, because the
 * two sides mean the same setting: a value written here decides what the next Dev Mode run *is*.
 */
const RUN_VARIANT_SETTINGS_KEY = "ui.runVariantByProject";
/**
 * Which of this project's DLC this machine runs it WITH, bucketed by project.
 *
 * None of them until an author ticks one: a run is the game a player bought, which is the state
 * being shipped and the only one where a forgotten `Is DLC Installed` guard shows itself. The
 * reasoning is on `runDlc.ts`, which reads this very key on the main process side.
 */
const RUN_DLC_ON_SETTINGS_KEY = "ui.runDlcOnByProject";
/**
 * Whether a preview of this project seals its content the way a shipped build does, bucketed by
 * project.
 *
 * Off unless this machine says otherwise, which is why the key holds only the projects that turned
 * it on. A machine habit for the same reason the two above are: what it decides is how long every
 * preview of the afternoon takes, and that is a fact about one author's session. `previewAsShipped.ts`
 * reads this very key on the main process side.
 */
const PREVIEW_AS_SHIPPED_SETTINGS_KEY = "ui.previewAsShippedByProject";
const RUN_MODES: readonly RunMode[] = ["devMode", "preview"];
/**
 * Every row of the open run menu: the mode radios, the edition and DLC pickers and what they
 * expand to, and the reset flyout's own rows, which are drawn inside the menu beside their row.
 */
const RUN_MENU_ROW_SELECTOR = "[role=\"menuitem\"], [role=\"menuitemradio\"], [role=\"menuitemcheckbox\"]";
/**
 * The catalog id the stop chord lives under, shared by the three commands that can be the thing it
 * stops. Spelled out rather than derived so `keybindingCatalog.test.ts` - which reads source text,
 * not a running app - can check that an entry for it exists.
 */
const RUN_STOP_CATALOG_ID = "run:stop";
/** Where a failed run's output is; the panel the failure notification sends the author to. */
const CONSOLE_PANEL_ID = "narraleaf-studio:console";

const RUN_MODE_META: Record<RunMode, {
    icon: React.ReactNode;
    labelKey: TranslationKey;
    runKey: TranslationKey;
    stopKey: TranslationKey;
    /** The catalog entry whose chord launches this mode, printed beside the row. */
    catalogId: string;
}> = {
    devMode: {
        icon: <Play className="h-4 w-4" />,
        labelKey: "actions.run.devMode",
        runKey: "actions.run.runDevMode",
        stopKey: "workspace.shell.stopDevMode",
        catalogId: "run:dev-mode",
    },
    preview: {
        icon: <MonitorPlay className="h-4 w-4" />,
        labelKey: "actions.run.preview",
        runKey: "actions.run.runPreview",
        stopKey: "workspace.shell.stopPreview",
        catalogId: "run:preview",
    },
};

function normalizeRunMode(value: unknown): RunMode {
    return value === "preview" ? "preview" : "devMode";
}

/**
 * The Run split-button. One label+icon button that launches the *selected* mode (Dev Mode or
 * Preview) with a dropdown to switch which one that is. While a mode runs the button becomes a Stop
 * control and the mode rows go inert — you cannot switch modes mid-run, only stop the running one.
 * Which mode is selected persists globally (see `ui.runMode`).
 *
 * **Production Build lives in that dropdown**, not in its own title-bar icon: the version control
 * widget needs the room, and run and build belong to one another anyway.
 * The action itself stays registered (see `buildAction`) because the macOS Dev ▸ Build menu, the
 * command palette and the freeze policy all resolve through the registry; `ActionBar` skips drawing
 * it. This control also carries the build's STATUS and its done/failed notifications, which used to
 * live inside the icon component - an effect in an icon runs once per place the icon is rendered.
 *
 * A frozen workspace disables Preview and Production Build but not Dev Mode. This control is a fixed
 * part of the top bar rather than a registered action, so the exemption table in
 * `components/ui/freezeActionPolicy` does not reach it and the rules are spelled out below instead.
 * Which freezes count is not spelled out here, though: `useWorkspaceOperationsFrozen` asks the same
 * predicate the managers that start these things ask, so the button and the process agree.
 */
export function RunControl() {
    const { t } = useTranslation();
    const { workspace, context } = useWorkspace();
    // Everything this control launches is started by the main process, which refuses on its own
    // account - so the question here is that same refusal, not "is project data frozen". They part
    // company for the one freeze whose working tree IS what the author is looking at; greying these
    // rows there would leave a button that does nothing while the process behind it would have said
    // yes.
    const frozen = useWorkspaceOperationsFrozen();
    // A separate question from the freeze above, and it gates more: main refuses every launch
    // for a project that arrived from elsewhere, including Dev Mode, which a freeze deliberately
    // does not refuse (it compiles the revision instead). Affordance only - the refusal is main's.
    const distrusted = useProjectDistrusted();
    const [mode, setMode] = useState<RunMode>("devMode");
    const [devStatus, setDevStatus] = useState<DevModeStatus>("idle");
    const [previewStatus, setPreviewStatus] = useState<PreviewStatus>("idle");
    const [buildStatus, setBuildStatus] = useState<GameBuildStatus>("idle");
    const [activeRun, setActiveRun] = useState<TestRunRecord | null>(null);
    // Held in the title bar's bar of menus, so opening this one puts away whatever was open. It is
    // NOT part of the chain the pointer walks (`hotTrack`): this is a button that runs the project
    // and happens to carry a menu, and crossing it on the way elsewhere is not a request to see the
    // run modes. See `../../components/ui/titleBarMenus`.
    const {
        ref: menuRef,
        open: menuOpen,
        setOpen: setMenuOpen,
        toggle: toggleMenu,
    } = useTitleBarMenu("narraleaf-studio:run");
    const menuPanelRef = useRef<HTMLDivElement | null>(null);
    // Opening moves focus onto the selected mode, the up and down arrows walk every row - the
    // expanded variant and DLC lists and the reset flyout included, since they are drawn inside the
    // panel - Tab out closes the menu, and closing gives focus back to the chevron. Escape is the
    // bar's, which closes the menu ahead of this layer hearing the key.
    useFloatingLayer({
        open: menuOpen,
        onClose: () => setMenuOpen(false),
        panelRef: menuPanelRef,
        ownerRefs: [menuRef],
        itemSelector: RUN_MENU_ROW_SELECTOR,
    });
    const shortcuts = useShortcutLabels();
    const [variantOpen, setVariantOpen] = useState(false);
    const [variants, setVariants] = useState<ProjectAppTag[]>([]);
    const [variantId, setVariantId] = useState<string | null>(null);
    const [dlcOpen, setDlcOpen] = useState(false);
    const [dlcs, setDlcs] = useState<ProjectDlc[]>([]);
    // Reset player data is a flyout submenu, not an inline section like the variant and DLC pickers:
    // those show a persistent current choice, while this is a one-shot action, so it opens to the
    // side on hover and takes no permanent room in the menu.
    const [resetOpen, setResetOpen] = useState(false);
    const [resetToLeft, setResetToLeft] = useState(false);
    const resetRowRef = useRef<HTMLDivElement | null>(null);
    const resetCloseTimerRef = useRef<number | null>(null);
    /** The ids ticked on, as the setting stores them. An id the project lost is left alone here. */
    const [dlcOn, setDlcOn] = useState<readonly string[]>([]);
    const [previewAsShipped, setPreviewAsShipped] = useState(false);
    /**
     * Whether the project protects its assets at all, followed live.
     *
     * The row below is only offered where it decides something: with protection off there is one
     * form of a preview, and a switch between it and itself is a control that cannot do anything -
     * the same rule the edition row follows for a project with no variants.
     */
    const [assetsProtected, setAssetsProtected] = useState(false);
    /**
     * The project's languages and the one this machine runs Dev Mode in, for the Language row.
     *
     * Seeded from the services on the first render rather than only by the effects below: the row
     * and the face both read them, and a menu that grew a row a frame after it opened would move
     * under the pointer. The effects keep them live.
     */
    const [localization, setLocalization] = useState<LocalizationConfiguration | null>(
        () => context?.services.get<ProjectService>(Services.Project).getLocalizationConfiguration() ?? null,
    );
    const [runLocale, setRunLocale] = useState<string | null>(() => {
        if (!context) {
            return null;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        return readRunLocaleChoice(settings.getSync(RUN_LOCALE_SETTINGS_KEY), projectKey);
    });
    const [languageOpen, setLanguageOpen] = useState(false);
    /**
     * The names the languages had when last seen, so a language that has just been removed can be
     * named in the notice that says so: by then the configuration no longer holds it.
     */
    const languageNamesRef = useRef(new Map<string, string>());

    // The variant list folds away with the menu that holds it. It has to be tied to the menu closing
    // rather than to the gestures that close it: the bar puts this menu away too - when a sibling
    // opens, or when a pointer lands elsewhere - and reopening onto a list left expanded would show
    // a submenu nobody asked for.
    useEffect(() => {
        if (!menuOpen) {
            setVariantOpen(false);
            setDlcOpen(false);
            setLanguageOpen(false);
            setResetOpen(false);
        }
    }, [menuOpen]);

    // The selected mode is a global UI habit; follow live changes so a second window stays in sync.
    useEffect(() => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        setMode(normalizeRunMode(settings.getSync(RUN_MODE_SETTINGS_KEY)));
        const token = getInterface().app.state.onGlobalStateChanged?.(change => {
            if (change.key === RUN_MODE_SETTINGS_KEY) {
                setMode(normalizeRunMode(change.value));
            }
        });
        return () => token?.cancel();
    }, [context]);

    // The project's variants, followed live: an author who builds one in the Project panel and comes
    // straight back here must find it in the list. `AppTagService` emits on every mutation, so this
    // is the whole subscription.
    useEffect(() => {
        if (!context) {
            return;
        }
        const tags = context.services.get<AppTagService>(Services.AppTags);
        const read = () => setVariants(tags.listAuthoredTags());
        read();
        return tags.onTagsChanged(read);
    }, [context]);

    useEffect(() => {
        if (!context) {
            return;
        }
        const dlc = context.services.get<DlcService>(Services.Dlc);
        setDlcs(dlc.list());
        return dlc.onDlcChanged(setDlcs);
    }, [context]);

    // Which ones are ticked on, from the same store the main process reads.
    useEffect(() => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const read = (value: unknown) => {
            const record = value && typeof value === "object" && !Array.isArray(value)
                ? value as Record<string, unknown>
                : {};
            const stored = record[projectKey];
            setDlcOn(
                (Array.isArray(stored) ? stored : [])
                    .filter((id): id is string => typeof id === "string" && Boolean(id.trim())),
            );
        };
        read(settings.getSync(RUN_DLC_ON_SETTINGS_KEY));
        const token = getInterface().app.state.onGlobalStateChanged?.(change => {
            if (change.key === RUN_DLC_ON_SETTINGS_KEY) {
                read(change.value);
            }
        });
        return () => token?.cancel();
    }, [context]);

    // Which one is selected, from the same store the main process reads.
    useEffect(() => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const read = (value: unknown) => {
            const record = value && typeof value === "object" && !Array.isArray(value)
                ? value as Record<string, unknown>
                : {};
            const stored = record[projectKey];
            setVariantId(typeof stored === "string" && stored ? stored : null);
        };
        read(settings.getSync(RUN_VARIANT_SETTINGS_KEY));
        const token = getInterface().app.state.onGlobalStateChanged?.(change => {
            if (change.key === RUN_VARIANT_SETTINGS_KEY) {
                read(change.value);
            }
        });
        return () => token?.cancel();
    }, [context]);

    // Whether a preview of this project rehearses the shipped form, from the same store the main
    // process reads.
    useEffect(() => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const read = (value: unknown) => {
            const record = value && typeof value === "object" && !Array.isArray(value)
                ? value as Record<string, unknown>
                : {};
            setPreviewAsShipped(record[projectKey] === true);
        };
        read(settings.getSync(PREVIEW_AS_SHIPPED_SETTINGS_KEY));
        const token = getInterface().app.state.onGlobalStateChanged?.(change => {
            if (change.key === PREVIEW_AS_SHIPPED_SETTINGS_KEY) {
                read(change.value);
            }
        });
        return () => token?.cancel();
    }, [context]);

    useEffect(() => {
        if (!context) {
            return;
        }
        const project = context.services.get<ProjectService>(Services.Project);
        const read = () => setAssetsProtected(project.getSecurityConfiguration().encryptAssets);
        read();
        return project.onConfigChanged(read);
    }, [context]);

    // The project's languages, followed live: an author who adds a translation in the Localization
    // panel and comes straight here must find it in the list.
    useEffect(() => {
        if (!context) {
            return;
        }
        const project = context.services.get<ProjectService>(Services.Project);
        const read = () => setLocalization(project.getLocalizationConfiguration());
        read();
        return project.onConfigChanged(read);
    }, [context]);

    // Which language Dev Mode runs in, from the same store the main process reads.
    useEffect(() => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const read = (value: unknown) => setRunLocale(readRunLocaleChoice(value, projectKey));
        read(settings.getSync(RUN_LOCALE_SETTINGS_KEY));
        const token = getInterface().app.state.onGlobalStateChanged?.(change => {
            if (change.key === RUN_LOCALE_SETTINGS_KEY) {
                read(change.value);
            }
        });
        return () => token?.cancel();
    }, [context]);

    /**
     * A chosen language the project no longer has is cleared, and the author is told.
     *
     * Cleared rather than kept: the main process refuses a Dev Mode run in a language the project
     * does not have (it must not quietly show another one), so a choice left behind would stop every
     * run - and when the project is down to one language the row that could change it is not even
     * shown. The removal is the author's own act, so the notice lands while they are looking at it.
     * The new answer is "the game decides", the same as choosing that entry, reload included.
     */
    useEffect(() => {
        for (const locale of localization?.locales ?? []) {
            languageNamesRef.current.set(locale.code, locale.displayName || locale.code);
        }
        if (!context || !runLocale || !isRunLocaleChoiceGone(runLocale, localization)) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        setRunLocale(null);
        // A running Dev Mode is still showing the language that was removed, and a change to the
        // project's languages does not reload it - so the reload choosing a language would have
        // made happens here too, once the cleared choice is where the main process reads it.
        const dev = context.services.get<DevModeService>(Services.DevMode);
        void settings.set(
            RUN_LOCALE_SETTINGS_KEY,
            writeRunLocaleChoice(settings.getSync(RUN_LOCALE_SETTINGS_KEY), projectKey, null),
        ).then(() => {
            if (isDevModeRuntimeActive(dev.getStatus())) {
                return dev.reload();
            }
            return undefined;
        }).catch(error => console.warn("[run] could not apply the cleared run language", error));
        context.services.get<UIService>(Services.UI).showNotification(
            translate("actions.run.languageRemoved", { name: languageNamesRef.current.get(runLocale) ?? runLocale }),
            "info",
        );
    }, [context, localization, runLocale]);

    useEffect(() => {
        if (!context) {
            return;
        }
        const dev = context.services.get<DevModeService>(Services.DevMode);
        setDevStatus(dev.getStatus());
        return dev.onStatusChanged(setDevStatus);
    }, [context]);

    useEffect(() => {
        if (!context) {
            return;
        }
        const preview = context.services.get<PreviewService>(Services.Preview);
        setPreviewStatus(preview.getStatus());
        return preview.onStatusChanged(setPreviewStatus);
    }, [context]);

    /**
     * The build's status, and the notification that reports its end.
     *
     * Moved here from the Build icon because this control is mounted for the whole session while an
     * icon is mounted once per surface that draws it - and the icon was drawn in the command palette
     * too, so a build finishing with the palette open announced itself twice.
     *
     * Three things the announcement has to get right:
     *
     *  - **A patch export announces itself too.** It runs in the same session and reports the same
     *    states, it takes as long as a build, and it is watched no more closely; only the wording
     *    differs, because a patch produces no installer.
     *  - **A run the author stopped announces nothing.** The pipeline reports it as a failure, and
     *    `cancelled` on the finished run is what tells the two apart.
     *  - **The notification stays up.** A build runs for minutes with nobody watching, so an outcome
     *    that cleared itself after five seconds was an outcome the author never saw - and the button
     *    on it has to still be there when they come back.
     *
     * A finished build offers both of the things there are to do with it: read what it carried, and
     * go and look at what it wrote. The folder is the second button rather than the first because
     * the report answers the question the author has before they have a path in their hands - and it
     * is offered at all because "open the output folder when done" is a checkbox they may have
     * cleared, and because a notification they come back to hours later is the only thing still on
     * screen that knows where the build went.
     */
    useEffect(() => {
        if (!context) {
            return;
        }
        const build = context.services.get<BuildService>(Services.Build);
        const uiService = context.services.get<UIService>(Services.UI);
        // Seeded with whatever had already ended before this subscription existed, so remounting the
        // top bar does not re-announce a run the author read about ten minutes ago.
        let announced = build.getLastFinishedRun()?.id ?? 0;
        setBuildStatus(build.getStatus());
        return build.onStateChanged(state => {
            setBuildStatus(state.status);
            const run = build.getLastFinishedRun();
            if (!run || run.id === announced) {
                return;
            }
            announced = run.id;
            if (run.cancelled) {
                return;
            }
            const patch = run.kind === "patch";
            if (run.state.status === "done") {
                uiService.showNotification(
                    translate(patch ? "build.toast.patchDone" : "build.toast.done"),
                    "success",
                    {
                        sticky: true,
                        actions: [
                            {
                                label: translate("build.toast.openReport"),
                                primary: true,
                                onClick: () => openBuildReportTab(context),
                            },
                            // Only where the run recorded a folder. A snapshot without one wrote
                            // nowhere this window can name, and a button that opens nothing is
                            // worse than no button.
                            ...(run.state.outputDir
                                ? [{
                                    label: translate(revealInFileManagerKey()),
                                    onClick: () => {
                                        void build.revealLastOutput();
                                    },
                                }]
                                : []),
                        ],
                    },
                );
            } else {
                uiService.showNotification(
                    run.state.error ?? translate(patch ? "build.toast.patchFailed" : "build.toast.failed"),
                    "error",
                    {
                        sticky: true,
                        actions: [
                            // A build the project checks refused failed on findings, and the
                            // findings are in the Problems panel - each one opening where it is and
                            // explaining itself - rather than in the console's lines of text.
                            ...(run.refusedByChecks
                                ? [{
                                    label: translate("lint.build.viewProblems"),
                                    primary: true,
                                    onClick: () => uiService.panels.show(PROBLEMS_PANEL_ID),
                                }]
                                : []),
                            {
                                label: translate("build.dialog.viewConsole"),
                                primary: !run.refusedByChecks,
                                onClick: () => {
                                    uiService.panels.show(CONSOLE_PANEL_ID);
                                    // Showing the panel restores whichever channel was last active, so
                                    // without this the author can land on a tab the build never wrote to.
                                    context.services
                                        .get<ConsoleService>(Services.Console)
                                        .requestFocus(BUILD_CONSOLE_CHANNEL);
                                },
                            },
                        ],
                    },
                );
            }
        });
    }, [context]);

    /**
     * The test run: what the button is holding, and the one announcement a finished run makes.
     *
     * Raised here for the same reason the build's toasts moved here - this control is mounted for
     * the whole session, while anything that could plausibly own the announcement instead (the
     * picker, the report tab) is transient, and a dialog that closed at Start cannot report an
     * outcome it is not around for. Opening the report tab rides along for the same reason.
     *
     * `announced` is seeded with every run that had already settled before this subscription
     * existed, so remounting the top bar does not re-toast a run the author read about ten minutes
     * ago. It is keyed by run id rather than by "the newest one changed", because a run's record
     * keeps being written to (findings, log lines) after it settles.
     */
    useEffect(() => {
        if (!context) {
            return;
        }
        const testRun = getTestRunService(context);
        const uiService = context.services.get<UIService>(Services.UI);
        const announced = new Set(
            testRun.listRuns().filter(run => isTerminalTestStatus(run.status)).map(run => run.runId),
        );
        const sync = () => {
            setActiveRun(testRun.getActiveRun());
            for (const run of testRun.listRuns()) {
                if (!isTerminalTestStatus(run.status) || announced.has(run.runId)) {
                    continue;
                }
                announced.add(run.runId);
                const title = resolveTestText(run.title, translate);
                uiService.showNotification(
                    translate(TEST_TOAST_KEYS[run.status], { title }),
                    TEST_TOAST_TONE[run.status],
                );
                openTestReportTab(context, run.runId);
            }
        };
        sync();
        return testRun.onChanged(sync);
    }, [context]);

    const devActive = isDevModeRuntimeActive(devStatus);
    // An agent's play-test holds the session: the stop mark carries a robot, so the author knows
    // what pressing it stops (it asks first; see `DevModeService.stop`).
    const agentHeld = useDevModeAgentHeld(context);
    const previewActive = isPreviewRuntimeActive(previewStatus);
    const testActive = activeRun !== null;
    const activeMode: RunMode | null = devActive ? "devMode" : previewActive ? "preview" : null;
    // A test holds the run slot exactly as a mode does (ruling R7): the mode rows go inert, and this
    // button becomes the Stop control for it.
    const running = activeMode !== null || testActive;
    // The face reflects whatever is actually running; when nothing is, the selected mode.
    const shownMode = activeMode ?? mode;
    const meta = RUN_MODE_META[shownMode];
    const errored = !running && (shownMode === "devMode" ? devStatus === "error" : previewStatus === "error");

    /**
     * Preview is off while frozen; Dev Mode stays on.
     *
     * Preview builds and runs the project the way a player would receive it, and that is the thing a
     * frozen workspace is specifically not claiming to be. Dev Mode runs what is on disk, which while
     * a freeze is manual IS the working tree - correct as it stands. Pointing Dev Mode at the focused
     * revision instead is future work; nothing here anticipates it.
     *
     * Never applied while something is running: whatever the freeze says, a launched process must
     * always be stoppable, and this same button is the stop control.
     */
    const previewBlocked = frozen && !running && shownMode === "preview";
    /**
     * Nothing launches for a project that is not trusted - every mode, not just Preview.
     *
     * Guarded by `!running` for the reason the freeze is: this button is also the stop control, and
     * a process that somehow got started must always be stoppable. Trust is settled when a workspace
     * starts, so in practice nothing is running to stop; the condition is there because the day it
     * is wrong, the wrong outcome is an unkillable process.
     */
    const launchBlocked = distrusted && !running;
    const frozenTitle = useFreezeUnavailableReason();
    const distrustedTitle = useProjectDistrustedReason();
    // `checking` included: the pre-build checks are part of the run, and while they were left
    // out the row went on offering to start a build that had already started.
    const building = buildStatus === "checking" || buildStatus === "preparing"
        || buildStatus === "compiling" || buildStatus === "packaging";
    /**
     * Production Build is off while frozen, exactly as it was when it had its own button - the same
     * answer `resolveFrozenActionDisabled` gives for `buildAction`, which is still what the palette
     * and the macOS menu consult. A frozen workspace is not claiming to be shippable, and main refuses
     * the build a second time anyway (greying a renderer control is affordance, not enforcement).
     *
     * Off for a distrusted project too, and unconditionally rather than `!running`: a build is not
     * this button, so there is no stop control to keep alive. The action bar reaches the same verdict
     * through `startsMainOperation`, which is the membership test the two share; the verdicts stay
     * separate because a freeze permits Dev Mode and distrust does not.
     */
    const buildBlocked = frozen || distrusted;

    /** Start one mode. Shared with the palette's run commands so the flush-then-launch order is not copied. */
    const launchMode = (target: RunMode) => {
        if (!workspace || !context) {
            return;
        }
        if (target === "preview") {
            void (async () => {
                // The launch refreshes the plugin dependency table itself (`refreshDependenciesForRun`).
                // No page named: the compile opens the project's entry page, read from the document
                // it builds the game from.
                await context.services.get<PreviewService>(Services.Preview).launch({ kind: "surface" });
            })();
            return;
        }
        const dev = context.services.get<DevModeService>(Services.DevMode);
        void (async () => {
            try {
                await flushUIDocAndGraphIfDirty(workspace);
            } catch (e) {
                console.error("[DevMode] flush before launch failed", e);
                // The game still starts, on what is on disk. Said aloud, because otherwise the
                // author's last interface edits are simply missing from it and look ignored.
                context.services.get<UIService>(Services.UI).showNotification(
                    translate("actions.run.flushFailed"),
                    "warning",
                    { detail: e instanceof Error ? e.message : String(e) },
                );
            }
            // No page and no safeAreaId, on purpose: the top bar runs the game the way a player gets
            // it, so it opens on the project's entry page (read by the window from the bundle it
            // loads) with no design aid over it. The orientation is project context rather than a
            // design aid, and the Dev Mode window's own safe-area picker needs it to resolve a
            // device onto the right edge.
            await dev.launch({
                kind: "surface",
                mobileOrientation: readProjectMobileOrientation(context),
                viewport: readProjectViewportConfig(context),
            });
        })();
    };

    const runOrStop = () => {
        if (!workspace || !context) {
            return;
        }
        if (activeRun) {
            getTestRunService(context).cancel(activeRun.runId);
            return;
        }
        if (devActive) {
            void context.services.get<DevModeService>(Services.DevMode).stop();
            return;
        }
        if (previewActive) {
            void context.services.get<PreviewService>(Services.Preview).stop();
            return;
        }
        launchMode(mode);
    };

    const selectMode = (next: RunMode) => {
        setMenuOpen(false);
        if (next === mode) {
            return;
        }
        setMode(next);
        void getInterface().app.state.setGlobalState(RUN_MODE_SETTINGS_KEY, next);
    };

    /**
     * The same launches, by name.
     *
     * This control is a fixed part of the top bar rather than a registered action, so nothing about
     * it reached the command palette - running the project was mouse-only. Registered here rather
     * than in a commands module because the launch sequence (flush dirty UI docs, then launch the
     * main surface) lives here, and a second copy of it would drift.
     *
     * One entry per state, like the freeze commands: an author searching "run" should read off the
     * list what is running, and a single Run/Stop toggle whose meaning depends on invisible state is
     * the opposite of that. `when` reads live status through the ref, since the palette re-evaluates
     * it on every keystroke.
     */
    const openTest = () => {
        if (workspace) {
            openTestDialog(workspace);
        }
    };

    const openBuild = () => {
        if (workspace) {
            void openBuildDialog(workspace);
        }
    };

    const runStateRef = useRef({ devActive, previewActive, testActive, frozen, distrusted, runOrStop, launchMode, openTest, openBuild });
    runStateRef.current = { devActive, previewActive, testActive, frozen, distrusted, runOrStop, launchMode, openTest, openBuild };

    useEffect(() => {
        if (!context) {
            return;
        }
        const commandService = context.services.get<CommandService>(Services.Command);
        const idle = () => !runStateRef.current.devActive && !runStateRef.current.previewActive;
        // Every launch, including Dev Mode. Nothing a distrusted project could start is allowed
        // to start, so unlike the freeze there is no launch this one lets through.
        const launchable = () => idle() && !runStateRef.current.distrusted;
        const launch = (target: RunMode) => runStateRef.current.launchMode(target);
        return commandService.registerMany([
            {
                id: WorkspaceRunCommand.RunDevMode,
                titleKey: "actions.run.runDevMode",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                // The run modes already own a glyph each (RUN_MODE_META) - reused here rather than
                // chosen again, so the palette row and the button that does the same thing match.
                icon: RUN_MODE_META.devMode.icon,
                when: launchable,
                run: () => launch("devMode"),
            },
            {
                id: WorkspaceRunCommand.RunPreview,
                titleKey: "actions.run.runPreview",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                icon: RUN_MODE_META.preview.icon,
                // Preview is what a frozen workspace is specifically not claiming to be; see above.
                when: () => launchable() && !runStateRef.current.frozen,
                run: () => launch("preview"),
            },
            {
                id: WorkspaceRunCommand.StopDevMode,
                // All three stop rows show the one chord that stops whatever holds the run slot,
                // and none of them owns it - the catalog has a single `run:stop` entry to rebind,
                // rather than three that would read as conflicting with one another.
                keybindingId: RUN_STOP_CATALOG_ID,
                titleKey: "workspace.shell.stopDevMode",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                // Stopping is one act with one glyph, whatever is running - the same square the
                // button turns into.
                icon: <Square className="w-4 h-4" />,
                when: () => runStateRef.current.devActive,
                run: () => runStateRef.current.runOrStop(),
            },
            {
                id: WorkspaceRunCommand.StopPreview,
                keybindingId: RUN_STOP_CATALOG_ID,
                titleKey: "workspace.shell.stopPreview",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                icon: <Square className="w-4 h-4" />,
                when: () => runStateRef.current.previewActive,
                run: () => runStateRef.current.runOrStop(),
            },
            {
                // Not gated on `idle()`, unlike the two launches above: this opens the picker rather
                // than starting anything, and the picker is where an author reads WHY every test is
                // greyed out while something else runs. Not gated on the freeze either - a headless
                // test is a read-only observer and runs while frozen (ruling R9), and which tests
                // those are is `getAvailability`'s answer to give, not this predicate's.
                id: TEST_RUN_COMMAND_ID,
                titleKey: "test.action.run",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                icon: <FlaskConical className="w-4 h-4" />,
                when: () => !runStateRef.current.testActive,
                run: () => runStateRef.current.openTest(),
            },
            {
                id: WorkspaceRunCommand.StopTest,
                keybindingId: RUN_STOP_CATALOG_ID,
                titleKey: "test.action.stop",
                categoryKey: "workspace.shell.commandPalette.categoryRun",
                icon: <Square className="w-4 h-4" />,
                when: () => runStateRef.current.testActive,
                run: () => runStateRef.current.runOrStop(),
            },
            // Production Build is deliberately absent: `buildAction` is a registered action, so the
            // palette already derives it (and drops it while frozen). A second entry would be a
            // duplicate row that the freeze policy does not reach.
        ]);
    }, [context]);

    /**
     * The same launches, by key.
     *
     * Registered here rather than beside the shell's other shortcuts for the reason the commands
     * above are: the launch sequence lives in this component, and a second copy of it would drift.
     * Each id below composes with `catalogPrefix` into the id of the command it runs (`run:dev-mode`
     * and friends), which is what keeps the palette to one row per command - the row shows the
     * chord instead of the shortcut appearing under a second name.
     *
     * The `when` predicates mirror the commands' exactly, so a chord is dead in precisely the
     * states its palette entry is missing: nothing starts while something else holds the run slot,
     * Preview stays off while the workspace is frozen, and Stop is live only while there is
     * something to stop.
     *
     * `allowInEditable` throughout: these are function keys, so there is no keystroke an author
     * could lose to them, and the caret is in a story line for most of the working day - a run
     * shortcut that only worked when it was not would be a run shortcut that never worked.
     */
    useKeybindings({
        keybindings: [
            {
                id: "dev-mode",
                key: "f5",
                description: "Run the project in Dev Mode",
                allowInEditable: true,
                when: () => !runStateRef.current.devActive
                    && !runStateRef.current.previewActive
                    && !runStateRef.current.distrusted,
                handler: () => runStateRef.current.launchMode("devMode"),
            },
            {
                id: "preview",
                key: "f6",
                description: "Run the project in Preview",
                allowInEditable: true,
                when: () => !runStateRef.current.devActive
                    && !runStateRef.current.previewActive
                    && !runStateRef.current.frozen
                    && !runStateRef.current.distrusted,
                handler: () => runStateRef.current.launchMode("preview"),
            },
            {
                id: "test",
                key: "f7",
                description: "Open the test picker",
                allowInEditable: true,
                when: () => !runStateRef.current.testActive,
                handler: () => runStateRef.current.openTest(),
            },
            {
                id: "stop",
                key: "shift+f5",
                description: "Stop whatever is running",
                allowInEditable: true,
                when: () => runStateRef.current.devActive
                    || runStateRef.current.previewActive
                    || runStateRef.current.testActive,
                handler: () => runStateRef.current.runOrStop(),
            },
        ],
        idPrefix: "workspace-run",
        catalogPrefix: "run:",
    });

    /**
     * Production Build's chord.
     *
     * Registered apart from the four above because Build is a toolbar ACTION, not a palette command,
     * and an action's shortcut is read - by the palette and by the override map alike - under
     * `action:<id>`. Binding it there rather than declaring `shortcut` on the action itself is
     * deliberate: `shortcut` auto-registers a binding that no catalog entry governs, which would
     * leave this chord unrebindable and absent from the shortcut settings.
     *
     * The freeze check is this binding's own, because the freeze policy that greys the button and
     * drops the palette row never sees a keystroke.
     */
    useKeybinding({
        id: "workspace-run-build",
        catalogId: "action:narraleaf-studio:build",
        key: "f10",
        description: "Open the production build dialog",
        allowInEditable: true,
        when: () => !runStateRef.current.frozen && !runStateRef.current.distrusted,
        handler: () => runStateRef.current.openBuild(),
    });

    /**
     * The variant a run assembles as, or null for the whole game.
     *
     * A stored id whose variant has since been deleted reads as null rather than as an error, which
     * is the same answer the main process gives: deleting a variant must not leave every run of the
     * project refusing to start.
     */
    const selectedVariant = useMemo(
        () => variants.find(variant => variant.id === variantId) ?? null,
        [variants, variantId],
    );

    const selectVariant = useCallback((id: string | null): void => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const current = settings.getSync(RUN_VARIANT_SETTINGS_KEY);
        const record: Record<string, unknown> = current && typeof current === "object" && !Array.isArray(current)
            ? { ...current as Record<string, unknown> }
            : {};
        if (id) {
            record[projectKey] = id;
        } else {
            // Deleted rather than stored as the release id, so "runs the whole game" and "never
            // chose" are one state - the same rule the variant overrides themselves follow.
            delete record[projectKey];
        }
        void settings.set(RUN_VARIANT_SETTINGS_KEY, record);
        setVariantId(id);
        setVariantOpen(false);
    }, [context]);

    /** The Language row's entries, or null where the row is not shown. */
    const languageOptions = useMemo(() => runLanguageOptions(localization), [localization]);
    const selectedLanguage = useMemo(
        () => languageOptions?.find(option => option.code === runLocale) ?? null,
        [languageOptions, runLocale],
    );

    /**
     * Choose the language Dev Mode runs in, or null to leave it to the game.
     *
     * Never written into the project and never into the player's store: it is a machine habit like
     * the edition, and the game holds it session-only. A running Dev Mode is reloaded so the choice
     * applies at once - a language change restarts the game (see `localeRestart`), and in Dev Mode a
     * restart is a session reload. Awaited before the reload, because the reload is what reads it.
     */
    const selectRunLanguage = useCallback(async (code: string | null): Promise<void> => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const current = settings.getSync(RUN_LOCALE_SETTINGS_KEY);
        const changed = readRunLocaleChoice(current, projectKey) !== code;
        setRunLocale(code);
        setLanguageOpen(false);
        if (!changed) {
            return;
        }
        await settings.set(RUN_LOCALE_SETTINGS_KEY, writeRunLocaleChoice(current, projectKey, code));
        const dev = context.services.get<DevModeService>(Services.DevMode);
        if (isDevModeRuntimeActive(dev.getStatus())) {
            await dev.reload();
        }
    }, [context]);

    /**
     * How many of this project's DLC a run has, and how many it could.
     *
     * Counted against the project's own list rather than against the stored set, so an id left over
     * from a deleted DLC cannot make the row claim something is on that is not there.
     */
    const activeDlcCount = useMemo(
        () => dlcs.filter(dlc => dlcOn.includes(dlc.id)).length,
        [dlcOn, dlcs],
    );

    const toggleDlc = useCallback((id: string): void => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const current = settings.getSync(RUN_DLC_ON_SETTINGS_KEY);
        const record: Record<string, unknown> = current && typeof current === "object" && !Array.isArray(current)
            ? { ...current as Record<string, unknown> }
            : {};
        const next = dlcOn.includes(id) ? dlcOn.filter(entry => entry !== id) : [...dlcOn, id];
        if (next.length > 0) {
            record[projectKey] = next;
        } else {
            // Deleted rather than stored as an empty list, so "runs with none of them" and "never
            // chose" are one state - the same rule the variant choice follows.
            delete record[projectKey];
        }
        void settings.set(RUN_DLC_ON_SETTINGS_KEY, record);
        setDlcOn(next);
        // The menu stays open, unlike the variant rows: ticking several on is one decision made in
        // several clicks, and closing after each would make the author reopen it every time.
    }, [context, dlcOn]);

    const togglePreviewAsShipped = useCallback((): void => {
        if (!context) {
            return;
        }
        const settings = context.services.get<GlobalSettingsService>(Services.GlobalSettings);
        const projectKey = normalizeProjectPath(context.project.getConfig()?.projectPath ?? "");
        const current = settings.getSync(PREVIEW_AS_SHIPPED_SETTINGS_KEY);
        const record: Record<string, unknown> = current && typeof current === "object" && !Array.isArray(current)
            ? { ...current as Record<string, unknown> }
            : {};
        const next = !previewAsShipped;
        if (next) {
            record[projectKey] = true;
        } else {
            // Deleted rather than stored as false, so "runs the fast path" and "never chose" are one
            // state - the same rule the edition and DLC choices follow.
            delete record[projectKey];
        }
        void settings.set(PREVIEW_AS_SHIPPED_SETTINGS_KEY, record);
        setPreviewAsShipped(next);
    }, [context, previewAsShipped]);

    /**
     * Clear the save slots and persistent data a mode leaves behind.
     *
     * The recovery path for a game that poisons its own persisted state and crashes on launch: the
     * data is cleared through the main process without booting the game, so it works when the game
     * will not. Confirmed first because it is destructive, and reported either way.
     */
    const resetPlayerData = useCallback(async (target: RunMode): Promise<void> => {
        if (!context) {
            return;
        }
        setMenuOpen(false);
        const uiService = context.services.get<UIService>(Services.UI);
        const confirmed = await uiService.showDestructiveConfirm(
            translate(target === "devMode" ? "actions.run.resetDevModeConfirm" : "actions.run.resetPreviewConfirm"),
            translate("actions.run.resetDetail"),
            translate("common.reset"),
        );
        if (!confirmed) {
            return;
        }
        try {
            if (target === "devMode") {
                await context.services.get<DevModeService>(Services.DevMode).resetData();
            } else {
                await context.services.get<PreviewService>(Services.Preview).resetData();
            }
            uiService.showNotification(translate("actions.run.resetDone"), "success");
        } catch (error) {
            console.error("[run] reset player data failed", error);
            uiService.showNotification(translate("actions.run.resetFailed"), "error");
        }
    }, [context, setMenuOpen]);

    // The flyout opens on hover and closes on a short delay, so crossing the gap from the row to the
    // panel does not shut it. Which side it opens on is measured, because the Run button sits well to
    // the right of the bar and a panel pinned to the right would run off screen there.
    const openResetFlyout = useCallback(() => {
        if (resetCloseTimerRef.current !== null) {
            window.clearTimeout(resetCloseTimerRef.current);
            resetCloseTimerRef.current = null;
        }
        const rect = resetRowRef.current?.getBoundingClientRect();
        if (rect) {
            const PANEL_WIDTH = 176; // min-w-44
            setResetToLeft(rect.right + PANEL_WIDTH + 8 > window.innerWidth);
        }
        setResetOpen(true);
    }, []);
    const scheduleCloseResetFlyout = useCallback(() => {
        if (resetCloseTimerRef.current !== null) {
            window.clearTimeout(resetCloseTimerRef.current);
        }
        resetCloseTimerRef.current = window.setTimeout(() => {
            resetCloseTimerRef.current = null;
            setResetOpen(false);
        }, 200);
    }, []);
    useEffect(() => () => {
        if (resetCloseTimerRef.current !== null) {
            window.clearTimeout(resetCloseTimerRef.current);
        }
    }, []);

    // A test owns the face while it runs: showing "Dev Mode" over a Stop square would name the wrong
    // thing to stop.
    const runTitle = testActive ? t("test.action.stop") : running ? t(meta.stopKey) : t(meta.runKey);
    // The key that does what the face does right now: Stop is one key whatever holds the run slot.
    // Left off while the face is refusing, when the tooltip is the reason instead of the action.
    const runShortcut = launchBlocked || previewBlocked
        ? undefined
        : shortcuts.forBinding(testActive || running ? RUN_STOP_CATALOG_ID : meta.catalogId);
    // The variant rides on the face whenever it is not the whole game. "Dev Mode is the preview you
    // can trust at any moment" only holds while it cannot quietly have become something else, and a
    // setting one click deep in a menu is quiet.
    //
    // The DLC selection deliberately does NOT ride here. It is a set rather than a name, so the
    // only thing it could add is a count - and a count is not what the face is for: the face says
    // what this run IS, and every run is the game with whatever the author asked for beside it.
    // The menu row states the count where it can be read against the list it counts.
    //
    // "Preview as shipped" rides here for the same reason and on the same terms: it decides what the
    // artifact IS, and it is off by default, so a preview that seals - and takes several times as
    // long doing it - must not be indistinguishable from an ordinary one. Only under Preview: it
    // says nothing about a Dev Mode run.
    const runLabel = testActive
        ? t("test.statusBar.label")
        : [
            t(meta.labelKey),
            ...(selectedVariant ? [selectedVariant.name] : []),
            // The language rides here on the same terms as the edition: a Dev Mode run that no longer
            // follows the player's language must not look like one that does. Only under Dev Mode,
            // the one mode it applies to.
            ...(shownMode === "devMode" && selectedLanguage ? [selectedLanguage.displayName] : []),
            ...(mode === "preview" && assetsProtected && previewAsShipped ? [t("actions.run.asShipped")] : []),
        ].join(" · ");

    return (
        <div className="relative flex items-center" ref={menuRef} data-tour="workspace-run">
            <div className={cn("flex h-8 items-stretch overflow-hidden rounded-md", running && "bg-danger text-white")}>
                <button
                    type="button"
                    onClick={runOrStop}
                    disabled={previewBlocked || launchBlocked}
                    data-tip={launchBlocked ? distrustedTitle : previewBlocked ? frozenTitle : runTitle}
                    data-tip-shortcut={runShortcut}
                    aria-label={runTitle}
                    aria-pressed={running || undefined}
                    className={cn(
                        "flex cursor-default items-center gap-1.5 px-2 text-sm transition-colors",
                        previewBlocked || launchBlocked
                            ? "cursor-not-allowed text-fg-subtle"
                            : running ? "hover:bg-danger/80" : "text-fg-muted hover:bg-fill hover:text-fg",
                    )}
                >
                    <span className={cn("flex h-4 w-4 items-center justify-center", errored && "text-danger")}>
                        {running
                            ? agentHeld && devActive
                                ? <AgentStopIcon className="h-4 w-4" />
                                : <Square className="h-3.5 w-3.5 fill-current" />
                            : meta.icon}
                    </span>
                    <span>{runLabel}</span>
                </button>

                {/* Stays live while a mode runs, unlike before: the menu is no longer only "switch
                    mode", it is also the only way to reach Production Build, and folding that in must
                    not take away an entry point that used to be a click away. The mode rows below go
                    inert instead, which is where the "no switching mid-run" rule actually belongs. */}
                <button
                    type="button"
                    onClick={toggleMenu}
                    data-tip={t("actions.run.menu")}
                    aria-label={t("actions.run.menu")}
                    aria-haspopup="menu"
                    aria-expanded={menuOpen}
                    className={cn(
                        "flex cursor-default items-center justify-center px-1 transition-colors",
                        running ? "text-white hover:bg-danger/80" : "text-fg-muted hover:bg-fill hover:text-fg",
                    )}
                >
                    <ChevronDown className={cn("h-3 w-3 transition-transform", menuOpen && "rotate-180")} />
                </button>
            </div>

            {menuOpen && (
                <>
                    {/* Backdrop. The bar is what notices a pointer landing outside this menu; what
                        this adds is that a click meant to put the menu away does not also press
                        whatever it landed on. It reaches only the content below the title bar. */}
                    <div
                        className="nl-window-content-layer z-10"
                        onClick={() => setMenuOpen(false)}
                    />
                    <div
                        ref={menuPanelRef}
                        role="menu"
                        aria-label={t("actions.run.menu")}
                        className="absolute left-0 top-full z-20 mt-1 min-w-52 rounded-md border border-edge-strong bg-surface-overlay py-1 shadow-lg"
                    >
                        {RUN_MODES.map(option => {
                            const optionMeta = RUN_MODE_META[option];
                            const selected = option === mode;
                            // Selecting a mode whose run button is dead would be a dead end, so the
                            // frozen mode is disabled here too - and stays listed, so the author can
                            // see that Preview exists and why it is off. Everything is inert while
                            // something runs: the mode cannot change under a running process, and
                            // inert again when nothing may start at all, which is every row rather
                            // than just Preview - distrust is about running, not about shipping.
                            const optionBlocked = running || launchBlocked || (frozen && option === "preview");
                            return (
                                <button
                                    key={option}
                                    type="button"
                                    role="menuitemradio"
                                    aria-checked={selected}
                                    aria-disabled={optionBlocked || undefined}
                                    disabled={optionBlocked}
                                    data-tip={launchBlocked
                                        ? distrustedTitle
                                        : frozen && option === "preview" ? frozenTitle : undefined}
                                    onClick={() => selectMode(option)}
                                    className={cn(
                                        "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                        optionBlocked
                                            ? "cursor-not-allowed text-fg-subtle"
                                            : selected ? "text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                    )}
                                >
                                    <span className="flex h-4 w-4 items-center justify-center">{optionMeta.icon}</span>
                                    <span className="flex-1 whitespace-nowrap text-left">{t(optionMeta.labelKey)}</span>
                                    <MenuShortcut of={shortcuts.forBinding(optionMeta.catalogId)} />
                                    <span className="w-3">{selected && <Check className="h-3 w-3" />}</span>
                                </button>
                            );
                        })}

                        {/* The rule that separates the run modes from the rows that say what a run
                            IS. Drawn once for the group rather than by whichever row happens to come
                            first, because which of them is there depends on the project. */}
                        {(variants.length > 0 || dlcs.length > 0 || languageOptions || assetsProtected) && (
                            <div className="my-1 mx-2 h-px bg-fill-strong" />
                        )}

                        {/* Which edition the three run entries above assemble as. Only where there is
                            something to pick: a project with no variant of its own has one answer, and
                            a row offering it would be a control that cannot do anything. */}
                        {variants.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    role="menuitem"
                                    aria-expanded={variantOpen}
                                    aria-label={t("actions.run.runAs")}
                                    onClick={() => setVariantOpen(open => !open)}
                                    className={cn(
                                        "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                        "text-fg-muted hover:bg-fill hover:text-fg",
                                    )}
                                >
                                    <span className="flex h-4 w-4 items-center justify-center">
                                        <GitBranch className="h-4 w-4" />
                                    </span>
                                    <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.runAs")}</span>
                                    <span className="text-fg-subtle">
                                        {selectedVariant?.name ?? RELEASE_APP_TAG.name}
                                    </span>
                                    <span className="w-3">
                                        <ChevronRight className={cn("h-3 w-3 transition-transform", variantOpen && "rotate-90")} />
                                    </span>
                                </button>
                                {variantOpen && [null, ...variants].map(variant => {
                                    const id = variant?.id ?? null;
                                    const selected = id === (selectedVariant?.id ?? null);
                                    return (
                                        <button
                                            key={id ?? RELEASE_APP_TAG.id}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={selected}
                                            onClick={() => selectVariant(id)}
                                            className={cn(
                                                "flex w-full cursor-default items-center gap-2 py-1.5 pl-9 pr-3 text-sm transition-colors",
                                                selected ? "text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                            )}
                                        >
                                            <span className="flex-1 text-left">{variant?.name ?? RELEASE_APP_TAG.name}</span>
                                            <span className="w-3">{selected && <Check className="h-3 w-3" />}</span>
                                        </button>
                                    );
                                })}
                            </>
                        )}

                        {/* Which DLC the run has installed. It sits with the edition above, without a
                            rule between them, because the two rows answer one question together -
                            what this run IS. Only where the project ships some.

                            Multi-select, so the row states a count rather than a name: "1 of 3" is
                            the only summary of a set that does not grow with it. None are on until an
                            author ticks one - a run is the game a player bought. */}
                        {dlcs.length > 0 && (
                            <>
                                <button
                                    type="button"
                                    role="menuitem"
                                    aria-expanded={dlcOpen}
                                    aria-label={t("actions.run.runWithDlc")}
                                    onClick={() => setDlcOpen(open => !open)}
                                    className={cn(
                                        "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                        "text-fg-muted hover:bg-fill hover:text-fg",
                                    )}
                                >
                                    <span className="flex h-4 w-4 items-center justify-center">
                                        <PackagePlus className="h-4 w-4" />
                                    </span>
                                    <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.runWithDlc")}</span>
                                    <span className="text-fg-subtle">
                                        {t("actions.run.dlcCount", { active: activeDlcCount, total: dlcs.length })}
                                    </span>
                                    <span className="w-3">
                                        <ChevronRight className={cn("h-3 w-3 transition-transform", dlcOpen && "rotate-90")} />
                                    </span>
                                </button>
                                {dlcOpen && dlcs.map(dlc => {
                                    const active = dlcOn.includes(dlc.id);
                                    return (
                                        <button
                                            key={dlc.id}
                                            type="button"
                                            role="menuitemcheckbox"
                                            aria-checked={active}
                                            data-run-dlc={dlc.id}
                                            onClick={() => toggleDlc(dlc.id)}
                                            className={cn(
                                                "flex w-full cursor-default items-center gap-2 py-1.5 pl-9 pr-3 text-sm transition-colors",
                                                active ? "text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                            )}
                                        >
                                            <span className="flex-1 truncate text-left">{dlc.name}</span>
                                            <span className="w-3">{active && <Check className="h-3 w-3" />}</span>
                                        </button>
                                    );
                                })}
                            </>
                        )}

                        {/* Which language a Dev Mode run is shown in. With the edition and DLC rows,
                            without a rule between them: all three say what a run IS. Only where the
                            project has two or more languages - one language is one answer. The
                            default entry leaves the language to the game, as a player gets it. */}
                        {languageOptions && (
                            <>
                                <button
                                    type="button"
                                    role="menuitem"
                                    aria-expanded={languageOpen}
                                    aria-label={t("actions.run.language")}
                                    data-tip={t("actions.run.languageDetail")}
                                    data-run-language-row=""
                                    onClick={() => setLanguageOpen(open => !open)}
                                    className={cn(
                                        "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                        "text-fg-muted hover:bg-fill hover:text-fg",
                                    )}
                                >
                                    <span className="flex h-4 w-4 items-center justify-center">
                                        <Languages className="h-4 w-4" />
                                    </span>
                                    <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.language")}</span>
                                    <span className="text-fg-subtle">
                                        {selectedLanguage?.displayName ?? t("actions.run.languageAuto")}
                                    </span>
                                    <span className="w-3">
                                        <ChevronRight className={cn("h-3 w-3 transition-transform", languageOpen && "rotate-90")} />
                                    </span>
                                </button>
                                {languageOpen && [null, ...languageOptions].map(option => {
                                    const code = option?.code ?? null;
                                    const selected = code === (selectedLanguage?.code ?? null);
                                    return (
                                        <button
                                            key={code ?? ""}
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={selected}
                                            data-run-language={code ?? ""}
                                            onClick={() => void selectRunLanguage(code)}
                                            className={cn(
                                                "flex w-full cursor-default items-center gap-2 py-1.5 pl-9 pr-3 text-sm transition-colors",
                                                selected ? "text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                            )}
                                        >
                                            <span className="flex-1 whitespace-nowrap text-left">
                                                {option?.displayName ?? t("actions.run.languageAuto")}
                                            </span>
                                            <span className="w-3">{selected && <Check className="h-3 w-3" />}</span>
                                        </button>
                                    );
                                })}
                            </>
                        )}

                        {/* How a preview holds this project's protected content. Off, a preview runs
                            loose files and starts in about a second; on, it seals the store exactly
                            as a protected build does and takes several times as long, which is what
                            makes an asset with no file path or a runtime file outside the store show
                            up here rather than after shipping. Only where the project protects its
                            assets: with protection off there is one form of a preview, and offering
                            a switch between it and itself would be a control that cannot do
                            anything. Two lines because the choice is a trade an author has to be
                            able to read, unlike the pickers above, which state a name. */}
                        {assetsProtected && (
                            <button
                                type="button"
                                role="menuitemcheckbox"
                                aria-checked={previewAsShipped}
                                data-run-preview-as-shipped=""
                                onClick={togglePreviewAsShipped}
                                className={cn(
                                    "flex w-full cursor-default items-start gap-2 px-3 py-2 text-sm transition-colors",
                                    previewAsShipped ? "text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                )}
                            >
                                <span className="flex h-5 w-4 items-center justify-center">
                                    <PackageCheck className="h-4 w-4" />
                                </span>
                                <span className="flex-1 text-left">
                                    <span className="block whitespace-nowrap leading-5">
                                        {t("actions.run.previewAsShipped")}
                                    </span>
                                    <span className="mt-0.5 block max-w-56 text-xs leading-4 text-fg-subtle">
                                        {t("actions.run.previewAsShippedDetail")}
                                    </span>
                                </span>
                                <span className="w-3 pt-0.5">{previewAsShipped && <Check className="h-3 w-3" />}</span>
                            </button>
                        )}

                        <div className="my-1 mx-2 h-px bg-fill-strong" />

                        {/* Production Build. Not a run mode - it produces a package rather than
                            launching anything - so it is a plain row below the radio group rather than
                            a third option, and it stays reachable while a mode runs. */}
                        <button
                            type="button"
                            role="menuitem"
                            aria-disabled={buildBlocked || undefined}
                            disabled={buildBlocked}
                            data-tip={distrusted ? distrustedTitle : frozen ? frozenTitle : undefined}
                            onClick={() => {
                                setMenuOpen(false);
                                if (workspace) {
                                    void openBuildDialog(workspace);
                                }
                            }}
                            className={cn(
                                "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                buildBlocked
                                    ? "cursor-not-allowed text-fg-subtle"
                                    : "text-fg-muted hover:bg-fill hover:text-fg",
                            )}
                        >
                            <span className={cn("flex h-4 w-4 items-center justify-center", buildStatus === "error" && "text-danger")}>
                                {building ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Package className="h-4 w-4" />}
                            </span>
                            <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.productionBuild")}</span>
                            <MenuShortcut of={shortcuts.forAction(WorkspaceMenuAction.Build)} />
                            <span className="w-3" />
                        </button>

                        {/* Export patch. Directly under Production Build because it is the same
                            kind of thing - it produces a file rather than launching anything - and
                            because it is only ever reached after a build: a patch is made for one.
                            Gated by the same freeze, and for the same reason: it compiles the
                            project. */}
                        <button
                            type="button"
                            role="menuitem"
                            aria-disabled={buildBlocked || undefined}
                            disabled={buildBlocked}
                            data-tip={distrusted ? distrustedTitle : frozen ? frozenTitle : undefined}
                            onClick={() => {
                                setMenuOpen(false);
                                if (workspace) {
                                    void openPatchDialog(workspace);
                                }
                            }}
                            className={cn(
                                "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                buildBlocked
                                    ? "cursor-not-allowed text-fg-subtle"
                                    : "text-fg-muted hover:bg-fill hover:text-fg",
                            )}
                        >
                            <span className="flex h-4 w-4 items-center justify-center">
                                <FileDiff className="h-4 w-4" />
                            </span>
                            <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.exportPatch")}</span>
                            <span className="w-3" />
                        </button>

                        {/* Clean up project. Above Test because both act on the project rather
                            than launch it, and a clean-up is what an author runs before testing.
                            Gated by the freeze alone: every task but the cache writes project data,
                            which a frozen workspace refuses. Not by trust, which is about running
                            the project's own code - nothing here runs it, and an untrusted project
                            is still edited normally. */}
                        <button
                            type="button"
                            role="menuitem"
                            aria-disabled={frozen || undefined}
                            disabled={frozen}
                            data-tip={frozen ? frozenTitle : undefined}
                            onClick={() => {
                                setMenuOpen(false);
                                if (workspace) {
                                    openProjectCleanupDialog(workspace);
                                }
                            }}
                            className={cn(
                                "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                frozen
                                    ? "cursor-not-allowed text-fg-subtle"
                                    : "text-fg-muted hover:bg-fill hover:text-fg",
                            )}
                        >
                            <span className="flex h-4 w-4 items-center justify-center">
                                <Brush className="h-4 w-4" />
                            </span>
                            <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.cleanup")}</span>
                            <span className="w-3" />
                        </button>

                        {/* Test. Beside Production Build rather than among the mode rows above,
                            because it is not a mode either - it checks the project instead of
                            launching it, and the picker is what decides what runs. Never gated
                            here: a headless test runs on a frozen workspace (ruling R9) and every
                            other refusal - the freeze, a run already in flight - is `getAvailability`'s
                            to state, per row, with its reason. Greying this row would replace all of
                            that with silence. */}
                        <button
                            type="button"
                            role="menuitem"
                            aria-label={t("test.action.open")}
                            onClick={() => {
                                setMenuOpen(false);
                                if (workspace) {
                                    openTestDialog(workspace);
                                }
                            }}
                            className="flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                        >
                            <span className="flex h-4 w-4 items-center justify-center">
                                {testActive
                                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    : <FlaskConical className="h-4 w-4" />}
                            </span>
                            <span className="flex-1 whitespace-nowrap text-left">{t("test.action.open")}</span>
                            <MenuShortcut of={shortcuts.forBinding(TEST_RUN_COMMAND_ID)} />
                            <span className="w-3" />
                        </button>

                        <div className="my-1 mx-2 h-px bg-fill-strong" />

                        {/* Reset player data. Clears the saves and persistent data a run leaves
                            behind - the recovery path when the author's own game poisons that state
                            and crashes on launch, reached without launching anything. A flyout rather
                            than an inline section: it is a one-shot action, not a persistent choice
                            like the variant and DLC pickers, so it opens to the side on hover and
                            leaves the menu the height it was. Dev Mode and Preview keep their data
                            apart, so each row resets one without touching the other. Always here, not
                            behind a setting: the author it helps most is the one who cannot get the
                            game to start, and that is exactly who would never find it hidden. */}
                        <div
                            ref={resetRowRef}
                            className="relative"
                            onMouseEnter={openResetFlyout}
                            onMouseLeave={scheduleCloseResetFlyout}
                        >
                            <button
                                type="button"
                                role="menuitem"
                                aria-haspopup="menu"
                                aria-expanded={resetOpen}
                                aria-label={t("actions.run.resetData")}
                                onClick={openResetFlyout}
                                className={cn(
                                    "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                    resetOpen ? "bg-fill text-fg" : "text-fg-muted hover:bg-fill hover:text-fg",
                                )}
                            >
                                <span className="flex h-4 w-4 items-center justify-center">
                                    <RotateCcw className="h-4 w-4" />
                                </span>
                                <span className="flex-1 whitespace-nowrap text-left">{t("actions.run.resetData")}</span>
                                <span className="w-3">
                                    <ChevronRight className="h-3 w-3" />
                                </span>
                            </button>

                            {/* The panel is a DOM child of the row, so moving the pointer onto it is
                                not "leaving" the row - that, plus the close delay, is what lets the
                                pointer travel across to it without the flyout shutting. */}
                            {resetOpen && (
                                <div
                                    role="menu"
                                    aria-label={t("actions.run.resetData")}
                                    className={cn(
                                        "absolute top-0 z-30 min-w-44 rounded-md border border-edge-strong bg-surface-overlay py-1 shadow-lg",
                                        resetToLeft ? "right-full mr-1" : "left-full ml-1",
                                    )}
                                >
                                    {RUN_MODES.map(option => {
                                        // Disabled while its own mode runs: clearing the store under a
                                        // live process would race its next write. Never blocks the
                                        // lockout case, where the mode is crashed rather than running.
                                        const optionRunning = option === "devMode" ? devActive : previewActive;
                                        const optionMeta = RUN_MODE_META[option];
                                        return (
                                            <button
                                                key={option}
                                                type="button"
                                                role="menuitem"
                                                aria-disabled={optionRunning || undefined}
                                                disabled={optionRunning}
                                                data-tip={optionRunning ? t("actions.run.resetWhileRunning") : undefined}
                                                onClick={() => void resetPlayerData(option)}
                                                className={cn(
                                                    "flex w-full cursor-default items-center gap-2 px-3 py-2 text-sm transition-colors",
                                                    optionRunning
                                                        ? "cursor-not-allowed text-fg-subtle"
                                                        : "text-fg-muted hover:bg-fill hover:text-fg",
                                                )}
                                            >
                                                <span className="flex h-4 w-4 items-center justify-center">{optionMeta.icon}</span>
                                                <span className="flex-1 whitespace-nowrap text-left">{t(optionMeta.labelKey)}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}
