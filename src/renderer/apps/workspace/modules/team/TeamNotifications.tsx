import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { getInterface } from "@/lib/app/bridge";
import { useTranslation } from "@/lib/i18n";
import { teamCall, useTeamCapability, useTeamConnection } from "@/lib/team";
import { cn } from "@/lib/utils/cn";
import { useServers } from "@/lib/vcs/servers";
import { TeamMethod, teamAccountNotificationsTopic, type TeamNotification } from "@shared/types/team";

import { openStoryCommentPopover, useStoryCommentsService } from "../story-comments/storyCommentsState";
import { openTeamConsole } from "./teamConsole";
import { teamPersonName, useTeamProfiles } from "./teamProfiles";
import { useTeamProjectSurface } from "./TeamProjectContext";

function readNotifications(value: unknown): { notifications: TeamNotification[]; unread: number } {
    const from = typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
    const list = Array.isArray(from.notifications) ? (from.notifications as TeamNotification[]) : [];
    return {
        notifications: list.filter(n => typeof n?.id === "number" && typeof n?.kind === "string"),
        unread: typeof from.unread === "number" ? from.unread : 0,
    };
}

/** What the Team server is holding for this account, or null where it holds none for anybody. */
export interface TeamNotificationsState {
    remoteOrigin: string;
    notifications: readonly TeamNotification[];
    unread: number;
}

const TeamNotificationsContext = createContext<TeamNotificationsState | null>(null);

/**
 * Mentions, replies in threads the author is in, to-dos given to them, reviews and requests: read
 * once for the window, and drawn in the notifications panel above the workspace's own messages.
 * One list and one badge - an author looking for "what happened" has one place to look.
 *
 * Null where the project is on no server that keeps notifications.
 */
export function TeamNotificationsProvider({ children }: { children: ReactNode }) {
    const team = useTeamProjectSurface();
    const connection = useTeamConnection(team.remoteOrigin);
    const offered = useTeamCapability(connection, "notifications");
    const accountId = connection.account?.id;
    const remoteOrigin = team.remoteOrigin;
    const [state, setState] = useState<{ notifications: TeamNotification[]; unread: number }>({ notifications: [], unread: 0 });
    const latestRead = useRef(0);

    useEffect(() => {
        setState({ notifications: [], unread: 0 });
    }, [remoteOrigin, accountId]);

    const load = useCallback(() => {
        if (remoteOrigin === null) return;
        const ticket = ++latestRead.current;
        void teamCall(remoteOrigin, TeamMethod.notificationsList, { limit: 30 }).then(answer => {
            if (ticket === latestRead.current && answer.ok) setState(readNotifications(answer.value));
        });
    }, [remoteOrigin]);

    useEffect(() => {
        if (remoteOrigin === null || accountId === undefined || !offered || connection.state !== "ready") return;
        load();
        const topic = teamAccountNotificationsTopic(accountId);
        void getInterface().team.subscribe(remoteOrigin, topic).catch(() => undefined);
        const token = getInterface().team.onEvent(message => {
            if (message.remoteOrigin === remoteOrigin && message.topic === topic) load();
        });
        return () => {
            latestRead.current += 1;
            token.cancel();
            void getInterface().team.unsubscribe(remoteOrigin, topic).catch(() => undefined);
        };
    }, [remoteOrigin, accountId, offered, connection.state, connection.since, load]);

    const drawn = remoteOrigin !== null && offered && accountId !== undefined;
    const value = useMemo(() => (drawn ? { remoteOrigin, ...state } : null), [drawn, remoteOrigin, state]);
    return <TeamNotificationsContext.Provider value={value}>{children}</TeamNotificationsContext.Provider>;
}

export function useTeamNotifications(): TeamNotificationsState | null {
    return useContext(TeamNotificationsContext);
}

/** The page of the web console a notification is answered on, for the ones Studio has no place for. */
export function notificationPage(notification: TeamNotification): string {
    const project = notification.project === undefined ? null : `/p/${encodeURIComponent(notification.project)}`;
    switch (notification.kind) {
        // A review is read and answered where the range and its threads are.
        case "review-requested":
        case "review-answered":
            return project === null ? "/notifications" : `${project}/reviews`;
        // Requests are asked and answered in a project's settings, or the server's own pages.
        case "access-requested":
            return project === null ? "/admin/requests" : `${project}/settings/requests`;
        case "access-decided":
            return project === null ? "/projects" : `${project}/overview`;
        case "watch":
            return project === null ? "/notifications" : `${project}/history`;
        case "assigned":
            return project === null ? "/todos" : `${project}/todos`;
        default:
            return project === null ? "/notifications" : `${project}/discussion`;
    }
}

/** A picture in a comment is said, not its place in the text. */
const PICTURE = /\[\[attachment:[0-9a-f-]*(?:\]\])?/gi;

/**
 * The team's half of the notifications panel. A mention or reply on a story row this project has
 * opens that row's comments, which is the place to answer it; everything else opens the page of the
 * web console it is about.
 */
export function TeamNotificationList({ state }: { state: TeamNotificationsState }) {
    const { t } = useTranslation();
    const { servers } = useServers();
    const service = useStoryCommentsService();
    const [failed, setFailed] = useState<number | null>(null);
    const { remoteOrigin, notifications, unread } = state;
    const people = useMemo(() => [...new Set(notifications.flatMap(entry => (entry.actor === undefined ? [] : [entry.actor])))], [notifications]);
    const profiles = useTeamProfiles(remoteOrigin, people);

    const follow = async (notification: TeamNotification) => {
        setFailed(null);
        void teamCall(remoteOrigin, TeamMethod.notificationsRead, { ids: [notification.id] });
        const thread = (notification.kind === "mention" || notification.kind === "reply") && notification.ref !== undefined
            ? service?.listThreads().find(candidate => candidate.teamThreadId === notification.ref)
            : undefined;
        if (thread) {
            openStoryCommentPopover({ storyId: thread.storyId, sceneId: thread.sceneId, blockId: thread.blockId });
            return;
        }
        if (!(await openTeamConsole(servers, remoteOrigin, notificationPage(notification)))) setFailed(notification.id);
    };

    return (
        <section data-team-notifications={unread > 0 ? "unread" : "read"}>
            <div className="flex items-center justify-between px-3 py-1">
                <span className="text-2xs text-fg-subtle">{t("workspace.shell.team.notifications.label")}</span>
                {unread > 0 && (
                    <button
                        type="button"
                        className="rounded-md px-1.5 py-0.5 text-2xs text-fg-muted hover:bg-fill hover:text-fg"
                        onClick={() => void teamCall(remoteOrigin, TeamMethod.notificationsRead, { all: true })}
                    >
                        {t("workspace.shell.team.notifications.markAllRead")}
                    </button>
                )}
            </div>
            {notifications.length === 0 ? (
                <p className="px-3 pb-2 text-xs text-fg-subtle">{t("workspace.shell.team.notifications.empty")}</p>
            ) : (
                <ul className="flex flex-col">
                    {notifications.map(notification => (
                        <li key={notification.id} className="border-b border-edge-subtle">
                            <button
                                type="button"
                                data-team-notification={notification.kind}
                                onClick={() => void follow(notification)}
                                className={cn(
                                    "flex w-full flex-col gap-0.5 border-l-2 px-3 py-2 text-left hover:bg-fill",
                                    notification.readAt === undefined ? "border-primary" : "border-transparent",
                                )}
                            >
                                <span className={notification.readAt === undefined ? "text-sm text-fg" : "text-sm text-fg-muted"}>
                                    {t(`workspace.shell.team.notifications.${notification.kind}`, {
                                        who: notification.actor === undefined ? "?" : teamPersonName(profiles, notification.actor),
                                    })}
                                </span>
                                {notification.summary && (
                                    <span className="w-full truncate text-xs text-fg-subtle">
                                        {notification.summary.replace(PICTURE, t("workspace.shell.team.notifications.picture"))}
                                    </span>
                                )}
                                {failed === notification.id && (
                                    <span role="alert" className="text-xs text-danger">{t("workspace.shell.team.notifications.openFailed")}</span>
                                )}
                            </button>
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}
