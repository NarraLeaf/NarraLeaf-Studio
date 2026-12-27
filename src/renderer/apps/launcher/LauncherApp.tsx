import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getInterface } from "@/lib/app/bridge";
import type { TeamDeepLink } from "@shared/utils/teamDeepLink";
import { NavigationLayout, Sidebar, LauncherTabKey } from "./components";
import { ProjectsTab } from "./tabs/ProjectsTab";
import { forgetServerProject } from "@/lib/vcs/servers";
import { ServersTab } from "./tabs/ServersTab";
import { PluginsTab } from "./tabs/PluginsTab";
import { LearningTab } from "./tabs/LearningTab";
import { OnboardingFlow, useOnboardingMode } from "./onboarding";
import { useLauncherMenuActions } from "./useLauncherMenuActions";
import { createProjectFromWizard, type ProjectFolderTeamGate } from "./projectActions";
import { LauncherTutorial, TutorialOfferModal } from "./tutorial/LauncherTutorial";
import { useGlobalSettings } from "@/lib/settings/useGlobalSettings";
import {
    TUTORIAL_SESSION_KEY,
    TUTORIAL_STATE_KEY,
    needsTutorialOffer,
    parseTutorialSession,
} from "@shared/constants/tutorial";
import {
    clearTutorialSession,
    markTutorialOffered,
    setTutorialSession,
    startTutorialFromLauncher,
} from "@/lib/tutorial/session";

export function LauncherApp() {
    const [active, setActive] = useState<LauncherTabKey>("projects");
    // Decided by the main process and carried on this window's props, so the first frame is
    // already the right one - see `useOnboardingMode`.
    const { mode, finish } = useOnboardingMode();
    const tutorialState = useGlobalSettings([TUTORIAL_STATE_KEY, TUTORIAL_SESSION_KEY]);
    const tutorialSession = parseTutorialSession(tutorialState.values[TUTORIAL_SESSION_KEY]);
    const offerPending = !tutorialState.loading
        && needsTutorialOffer(tutorialState.values[TUTORIAL_STATE_KEY])
        && tutorialSession === null;
    const launcherTutorialActive = mode === "home" && tutorialSession?.phase === "launcher";
    const [offerBusy, setOfferBusy] = useState(false);
    const [tutorialBusy, setTutorialBusy] = useState(false);
    const tutorialStartingRef = useRef(false);

    // A File-menu action that failed: shown on the Projects tab, which is where it was headed.
    const [menuError, setMenuError] = useState<{ message: string; at: number } | null>(null);
    // File > Open on a disconnected Team project: the tab owns the gate dialog, so carry the
    // target down to it instead of opening a workspace.
    const [menuTeamGate, setMenuTeamGate] = useState<(ProjectFolderTeamGate & { at: number }) | null>(null);
    useLauncherMenuActions(
        useCallback((message: string) => {
            setMenuError({ message, at: Date.now() });
            setActive("projects");
        }, []),
        useCallback((gate: ProjectFolderTeamGate) => {
            setMenuTeamGate({ ...gate, at: Date.now() });
            setActive("projects");
        }, []),
        mode === "home",
    );

    // A `narraleaf://` link: the one that opened this window, then any that arrive while it is
    // up. Each lands on the Servers tab, which decides what it may do with it.
    const [deepLink, setDeepLink] = useState<{ link: TeamDeepLink; at: number } | null>(null);
    useEffect(() => {
        const take = (link: TeamDeepLink | null) => {
            if (link === null) return;
            setDeepLink({ link, at: Date.now() });
            setActive("servers");
        };
        void getInterface().app.takeDeepLink()
            .then(answer => take(answer.success ? answer.data.link : null))
            .catch(() => undefined);
        const token = getInterface().app.onDeepLink(({ link }) => take(link));
        return () => token.cancel();
    }, []);

    // "Add account" in the sidebar's account menu: the Servers tab, with its add dialog open.
    // A time rather than a flag, so asking twice opens it twice. Dropped on the next change of
    // tab, or coming back to Servers later would open the dialog again.
    const [addRequest, setAddRequest] = useState<number | null>(null);

    const selectTab = useCallback((key: LauncherTabKey) => {
        setActive(key);
        setAddRequest(null);
    }, []);

    const addAccount = useCallback(() => {
        setActive("servers");
        setAddRequest(Date.now());
    }, []);

    useEffect(() => {
        if (launcherTutorialActive) {
            setActive("projects");
        }
    }, [launcherTutorialActive]);

    useEffect(() => {
        if (!launcherTutorialActive || !tutorialSession) return;
        const runId = tutorialSession.id;
        const onBeforeUnload = () => {
            void clearTutorialSession(runId);
        };
        window.addEventListener("beforeunload", onBeforeUnload);
        return () => window.removeEventListener("beforeunload", onBeforeUnload);
    }, [launcherTutorialActive, tutorialSession]);

    const skipTutorialOffer = useCallback(async () => {
        if (offerBusy) return;
        setOfferBusy(true);
        try {
            await markTutorialOffered();
        } catch (error) {
            console.error("[Tutorial] Could not record the offer answer:", error);
        } finally {
            setOfferBusy(false);
        }
    }, [offerBusy]);

    const startTutorialOffer = useCallback(async () => {
        if (offerBusy) return;
        setOfferBusy(true);
        try {
            await startTutorialFromLauncher();
        } catch (error) {
            console.error("[Tutorial] Could not start the guided tour:", error);
        } finally {
            setOfferBusy(false);
        }
    }, [offerBusy]);

    const startTutorialProject = useCallback(async () => {
        if (tutorialBusy || tutorialStartingRef.current) return;
        const runId = tutorialSession?.id;
        if (!runId) return;
        tutorialStartingRef.current = true;
        setTutorialBusy(true);
        try {
            await setTutorialSession({
                id: runId,
                phase: "wizard",
                startedAt: tutorialSession?.startedAt ?? Date.now(),
            });
            const error = await createProjectFromWizard({ tutorialRunId: runId });
            if (error !== null) {
                console.error("[Tutorial] Could not start the project wizard:", error);
                setMenuError({ message: error, at: Date.now() });
                setActive("projects");
            }
        } catch (error) {
            console.error("[Tutorial] Could not start the project wizard:", error);
            await clearTutorialSession(runId);
        } finally {
            tutorialStartingRef.current = false;
            setTutorialBusy(false);
        }
    }, [tutorialBusy, tutorialSession?.id, tutorialSession?.startedAt]);

    const exitTutorial = useCallback(() => {
        if (tutorialSession) {
            void clearTutorialSession(tutorialSession.id);
        }
    }, [tutorialSession]);

    // Tabs once visited stay mounted, only hidden, so going to Plugins and back keeps the search
    // typed into Projects and the Installed/Store choice made in Plugins.
    const [visited, setVisited] = useState<ReadonlySet<LauncherTabKey>>(() => new Set([active]));
    useEffect(() => {
        setVisited(previous => (previous.has(active) ? previous : new Set([...previous, active])));
    }, [active]);

    const content = useMemo(() => {
        const render = (key: LauncherTabKey) => {
            switch (key) {
                case "projects":
                    return (
                        <ProjectsTab
                            incomingError={menuError}
                            incomingTeamGate={menuTeamGate}
                            onTutorialAdd={launcherTutorialActive ? () => { void startTutorialProject(); } : undefined}
                        />
                    );
                case "servers":
                    return <ServersTab onForget={forgetServerProject} deepLink={deepLink} addRequest={addRequest} />;
                case "plugins":
                    return <PluginsTab />;
                case "learning":
                    return <LearningTab />;
                default:
                    return null;
            }
        };
        const keys: LauncherTabKey[] = ["projects", "servers", "plugins", "learning"];
        return keys
            .filter(key => key === active || visited.has(key))
            .map(key => (
                <div key={key} className={key === active ? "contents" : "hidden"} data-launcher-tab={key}>
                    {render(key)}
                </div>
            ));
    }, [active, visited, deepLink, addRequest, menuError, menuTeamGate, launcherTutorialActive, startTutorialProject]);

    // Nothing until the window has said which it is. One frame of blank beats one frame of the
    // home screen being replaced, which is the flash first-run setup exists to not have.
    if (mode === "unknown") {
        return null;
    }

    if (mode === "setup") {
        return <OnboardingFlow onFinish={finish} />;
    }

    // Do not paint the home screen before the offer's stored answer is known: an existing profile
    // that already answered must not see a flash of the question it is no longer owed.
    if (tutorialState.loading) {
        return null;
    }

    return (
        <NavigationLayout
            title=""
            iconSrc=""
            navigation={<Sidebar active={active} onChange={selectTab} onAddAccount={addAccount} />}
        >
            {content}
            <TutorialOfferModal
                isOpen={offerPending && !launcherTutorialActive}
                busy={offerBusy}
                onStart={() => { void startTutorialOffer(); }}
                onSkip={() => { void skipTutorialOffer(); }}
            />
            <LauncherTutorial
                open={launcherTutorialActive}
                busy={tutorialBusy}
                onStartProject={() => { void startTutorialProject(); }}
                onExit={exitTutorial}
            />
        </NavigationLayout>
    );
}


export default LauncherApp;
