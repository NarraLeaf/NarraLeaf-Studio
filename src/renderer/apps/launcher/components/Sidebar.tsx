import { BookOpen, FolderOpen, Puzzle, Server, Settings, Settings2, UserPlus } from "lucide-react";
import { useEffect } from "react";
import { Item } from "./Item";
import { getInterface } from "@/lib/app/bridge";
import { useUpdateState } from "@/lib/app/useUpdateState";
import { updateIsOnOffer } from "@/lib/app/updatePresentation";
import { getAppInfo } from "@/lib/renderApp";
import { useTranslation } from "@/lib/i18n";
import { UPDATE_PANEL_SETTING_KEY } from "@shared/constants/update";
import { PRODUCT_MARK_SRC } from "@/lib/appearance/productMark";
import {
    TeamAccountMenu,
    TeamAccountMenuAccounts,
    TeamAccountMenuActs,
    TeamAccountMenuRow,
    useActiveSignIn,
} from "@/lib/team/TeamAccountMenu";
import { useServers } from "@/lib/vcs/servers";

/**
 * The tabs, in the order they are read.
 *
 * `servers` sits between `projects` and `plugins` because it answers the other half of the
 * same question: Projects is what this machine has, Servers is what it could have. Plugins
 * and Learning are about the tool rather than about the work, and stay after both.
 */
export type LauncherTabKey = "projects" | "servers" | "plugins" | "learning";

interface SidebarProps {
    active: LauncherTabKey;
    onChange: (key: LauncherTabKey) => void;
    /** Open the add-server dialog, from the account menu's "add account". */
    onAddAccount?: () => void;
}

function IconProjects() {
    return <FolderOpen className="w-4 h-4" />;
}

function IconServers() {
    return <Server className="w-4 h-4" />;
}

function IconPlugins() {
    return <Puzzle className="w-4 h-4" />;
}

function IconLearning() {
    return <BookOpen className="w-4 h-4" />;
}

/**
 * Launcher sidebar with navigation tabs
 * Private component for launcher app only
 */
export function Sidebar({ active, onChange, onAddAccount }: SidebarProps) {
    const { t } = useTranslation();
    const update = useUpdateState();
    const { servers, reload: reloadServers } = useServers();
    const account = useActiveSignIn(servers);

    // The servers list is read once, and the face beside Settings has to come and go with a sign-in
    // made elsewhere: in the Settings window (seen when this one is focused again) or on the Servers
    // tab here, which opens or drops a Team session as it signs in or out.
    useEffect(() => {
        const refresh = () => void reloadServers();
        window.addEventListener("focus", refresh);
        const token = getInterface().team.onConnectionChanged(refresh);
        return () => {
            window.removeEventListener("focus", refresh);
            token.cancel();
        };
    }, [reloadServers]);

    const openSettings = () => {
        getInterface().app.launchSettings({});
    };

    /**
     * The launcher's whole update surface: one line under the version number, and only when there
     * is an update to show. It opens the Settings panel, where the update can be stopped, started
     * or applied; the line itself only says which of those stages it is at.
     */
    const updateLine = updateIsOnOffer(update) && update.availableVersion
        ? t(
            update.status === "ready"
                ? "update.launcher.ready"
                : update.status === "downloading" || update.status === "preparing"
                    ? "update.launcher.progress"
                    : "update.launcher.available",
            { version: update.availableVersion },
        )
        : null;

    const navigationItems = [
        {
            key: "projects",
            label: t("launcher.nav.projects"),
            icon: <IconProjects />,
            active: active === "projects",
            onClick: () => onChange("projects"),
        },
        {
            key: "servers",
            label: t("launcher.nav.servers"),
            icon: <IconServers />,
            active: active === "servers",
            onClick: () => onChange("servers"),
        },
        {
            key: "plugins",
            label: t("launcher.nav.plugins"),
            icon: <IconPlugins />,
            active: active === "plugins",
            onClick: () => onChange("plugins"),
        },
        {
            key: "learning",
            label: t("launcher.nav.learning"),
            icon: <IconLearning />,
            active: active === "learning",
            onClick: () => onChange("learning"),
        },
    ];

    return (
        <div className="h-full flex flex-col gap-3 p-3">
            {/* App Info */}
            <div className="flex items-center gap-2 px-2 py-3">
                <img src={PRODUCT_MARK_SRC} className="w-6 h-6" alt="" aria-hidden />
                <div className="flex flex-col leading-tight">
                    <span className="text-sm text-fg">NarraLeaf Studio</span>
                    {updateLine ? (
                        <button
                            className="w-fit text-2xs text-primary hover:underline cursor-default"
                            onClick={() => getInterface().app.launchSettings({ highlight: UPDATE_PANEL_SETTING_KEY })}
                        >
                            {updateLine}
                        </button>
                    ) : (
                        <span className="text-2xs text-fg-muted">v{getAppInfo().version}</span>
                    )}
                </div>
            </div>
            <div className="border-t border-edge" />

            {/* Navigation Items */}
            <nav className="flex flex-col gap-1 flex-1">
                {navigationItems.map((item) => (
                    <Item
                        key={item.key}
                        active={item.active}
                        text={item.label}
                        icon={item.icon}
                        onClick={item.onClick}
                    />
                ))}
            </nav>

            {/* Footer */}
            <div className="mt-auto flex items-center gap-1">
                {/* The same face and card as the workspace title bar, for the account picked in
                    this card, or the server signed in to last; absent until this machine is
                    signed in to one. The card opens upward and no wider than the sidebar, which
                    clips whatever leaves it. With more than one account it lists them, and
                    picking one is what the face shows from then on; adding one opens the same
                    dialog as the Team page. */}
                <TeamAccountMenu
                    remoteOrigin={account.active}
                    cardClassName="bottom-full left-0 mb-2 w-[216px]"
                    sections={({ close }) => (
                        <>
                            {servers.length > 1 && (
                                <TeamAccountMenuAccounts
                                    servers={servers}
                                    active={account.active}
                                    onChoose={(remoteOrigin) => {
                                        account.choose(remoteOrigin);
                                        close();
                                    }}
                                />
                            )}
                            <TeamAccountMenuActs>
                                {onAddAccount && (
                                    <TeamAccountMenuRow
                                        act="add-account"
                                        icon={<UserPlus className="h-4 w-4" />}
                                        onClick={() => {
                                            close();
                                            onAddAccount();
                                        }}
                                    >
                                        {t("workspace.shell.team.account.add")}
                                    </TeamAccountMenuRow>
                                )}
                                <TeamAccountMenuRow
                                    act="manage"
                                    icon={<Settings2 className="h-4 w-4" />}
                                    onClick={() => {
                                        close();
                                        onChange("servers");
                                    }}
                                >
                                    {t("workspace.shell.team.account.manage")}
                                </TeamAccountMenuRow>
                            </TeamAccountMenuActs>
                        </>
                    )}
                />
                <button
                    className="flex items-center justify-start p-2 text-fg-muted hover:text-fg hover:bg-fill rounded-md transition-colors w-fit cursor-default"
                    onClick={openSettings}
                    data-tip={t("launcher.nav.settings")} aria-label={t("launcher.nav.settings")}
                >
                    <Settings className="w-4 h-4" />
                </button>
            </div>
        </div>
    );
}
