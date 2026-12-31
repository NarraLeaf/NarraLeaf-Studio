import { Check } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { getInterface } from "@/lib/app/bridge";
import { useTranslation } from "@/lib/i18n";
import { useGlobalSetting } from "@/lib/settings/useGlobalSetting";
import { cn } from "@/lib/utils/cn";
import { serverDisplayName, serverMachine, useServers } from "@/lib/vcs/servers";
import type { GlobalStateType } from "@shared/types/state/globalState";
import type { TeamAccountProfile } from "@shared/types/team";
import type { VcsServerSession } from "@shared/types/vcs";

import { ACCOUNT_AVATARS_KEY, accountAvatarKey, useAccountAvatars } from "./accountAvatars";
import { TeamAvatar } from "./TeamAvatar";
import { getProfile } from "./teamCall";
import { useTeamConnection } from "./useTeam";
import { useTeamReconnecting } from "./useTeamLatency";

/** What the card's lower sections are told about the moment they are drawn in. */
export interface TeamAccountMenuState {
    /** Whether the server is answering; a section that needs it draws nothing otherwise. */
    ready: boolean;
    /** Close the card - a section's act usually takes the author somewhere else. */
    close: () => void;
}

/**
 * The signed-in Team account as a face that opens a card: the face, the name, the server it
 * belongs to, the bio, and whatever the caller puts under them.
 *
 * Shared by the workspace title bar and the launcher's sidebar, so that the account reads the
 * same wherever it is drawn. Each caller decides which server, where the card opens and what
 * sections it carries; this part decides how the account itself looks.
 *
 * **Draws nothing without a sign-in to `remoteOrigin`.** A server that is not answering still
 * shows the account, from what was recorded at sign-in: dimmed, with the card saying it is not
 * connected, and with the avatar read for it last (from the cache) or its monogram when there is
 * none. While a session that was up is on its way back, the face wears a spinning ring.
 */
export function TeamAccountMenu({
    remoteOrigin,
    ringed = false,
    className,
    cardClassName,
    sections,
}: {
    remoteOrigin: string | null;
    /** Whether the face wears the accent ring - the workspace's mark for a team project. */
    ringed?: boolean;
    className?: string;
    /** Where the card opens relative to the face; the face's own corner differs by window. */
    cardClassName: string;
    /** What the card carries under the account. */
    sections?: (state: TeamAccountMenuState) => ReactNode;
}) {
    const { t } = useTranslation();
    const { servers } = useServers();
    const connection = useTeamConnection(remoteOrigin);
    const rememberedAvatars = useAccountAvatars();
    const reconnecting = useTeamReconnecting(remoteOrigin, connection);
    const ready = connection.state === "ready" && connection.account !== undefined;
    // Not answering, and refusing the token kept here, are two different sentences: waiting fixes
    // the first, and only signing in again fixes the second.
    const offlineKey = connection.problem?.kind === "signed-out"
        ? "workspace.shell.team.account.signedOut"
        : "workspace.shell.team.account.offline";
    // Who is signed in there, whether or not the server is answering: the live session's account
    // where there is one, and the one recorded at sign-in otherwise.
    const stored = servers.find((server) => server.remoteOrigin === remoteOrigin);
    const account = connection.account ?? stored?.account;

    const [open, setOpen] = useState(false);
    const root = useRef<HTMLDivElement>(null);

    // The account's own profile, read when the session becomes ready and again whenever the card is
    // opened - a profile has no topic, so opening the card is when a changed bio is picked up.
    const [profile, setProfile] = useState<TeamAccountProfile | null>(null);
    // Kept while the server is away, so a face already read stays up through a dropped connection.
    useEffect(() => {
        setProfile(null);
    }, [remoteOrigin, account?.username]);
    useEffect(() => {
        if (!ready || remoteOrigin === null) return;
        let alive = true;
        void getProfile(remoteOrigin).then((answer) => {
            if (alive && answer.ok) setProfile(answer.value);
        });
        return () => {
            alive = false;
        };
    }, [ready, remoteOrigin, connection.since, open]);

    // The avatar path last read for the account, kept in global state so a window that opens while
    // the server is away still knows which picture to ask the main process's cache for.
    useEffect(() => {
        // A profile from the account this window was showing a moment ago is not this server's:
        // the connection still describing another server means the old profile has not cleared yet.
        if (remoteOrigin === null || profile === null || connection.remoteOrigin !== remoteOrigin) return;
        const key = accountAvatarKey(remoteOrigin, profile.username);
        if (profile.avatarUrl === rememberedAvatars[key]) return;
        const next = { ...rememberedAvatars };
        if (profile.avatarUrl === undefined) delete next[key];
        else next[key] = profile.avatarUrl;
        void getInterface().app.state.setGlobalState(ACCOUNT_AVATARS_KEY, next);
    }, [remoteOrigin, profile, rememberedAvatars, connection.remoteOrigin]);

    useEffect(() => {
        if (!open) return;
        const away = (event: MouseEvent) => {
            if (root.current && !root.current.contains(event.target as Node)) setOpen(false);
        };
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") setOpen(false);
        };
        window.addEventListener("mousedown", away);
        window.addEventListener("keydown", escape);
        return () => {
            window.removeEventListener("mousedown", away);
            window.removeEventListener("keydown", escape);
        };
    }, [open]);

    if (remoteOrigin === null || account === undefined) {
        return null;
    }

    const username = profile?.username ?? account.username;
    const displayName = profile?.displayName ?? account.displayName ?? username;
    // The profile read this session where there is one, and the path remembered from an earlier
    // one while the server is away - so the face it showed is drawn from the cache instead of a
    // monogram. A profile that says the account has no avatar says so: no remembered path is used.
    const avatarUrl = profile !== null
        ? profile.avatarUrl
        : rememberedAvatars[accountAvatarKey(remoteOrigin, username)];
    // The organisation the account belongs to is the server it signed in to: named as the status
    // bar and the account rows below name it, so the three read the same.
    const organisation = stored
        ? serverDisplayName(stored)
        : connection.serverName?.trim() || serverMachine(remoteOrigin);

    return (
        <div ref={root} className={cn("relative", className)}>
            <button
                type="button"
                data-team-account={!ready ? "offline" : ringed ? "team-project" : "connected"}
                aria-label={displayName}
                data-tip={ready ? displayName : `${displayName} · ${t(offlineKey)}`}
                aria-expanded={open}
                onClick={() => setOpen((value) => !value)}
                className="relative flex h-8 w-8 items-center justify-center rounded-md transition-colors cursor-default hover:bg-fill"
            >
                <TeamAvatar
                    remoteOrigin={remoteOrigin}
                    name={username}
                    avatarUrl={avatarUrl}
                    className={cn(
                        // The same visual weight as the 16px glyphs beside it, inside the same 32px
                        // square; the team project's ring stays inside that square too.
                        "h-5 w-5",
                        !ready && "opacity-50",
                        ringed && "ring-2 ring-primary ring-offset-1 ring-offset-surface-sunken",
                    )}
                />
                {reconnecting && (
                    <span
                        aria-hidden
                        data-team-account-reconnecting
                        className="pointer-events-none absolute inset-0 animate-spin rounded-full border-2 border-edge border-t-primary"
                    />
                )}
            </button>
            {open && (
                <div
                    data-team-account-card
                    className={cn(
                        "absolute z-50 w-72 rounded-lg border border-edge bg-surface-overlay p-3 shadow-xl",
                        cardClassName,
                    )}
                >
                    <div className="flex items-center gap-3">
                        <TeamAvatar
                            remoteOrigin={remoteOrigin}
                            name={username}
                            avatarUrl={avatarUrl}
                            className="h-10 w-10 text-sm"
                        />
                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate text-sm font-medium text-fg">{displayName}</span>
                            <span data-team-account-organisation className="truncate text-xs text-fg-muted">
                                {organisation}
                            </span>
                            {profile?.bio !== undefined && (
                                <span className="line-clamp-2 break-words text-xs text-fg-muted">{profile.bio}</span>
                            )}
                            {!ready && (
                                <span
                                    data-team-account-offline={connection.problem?.kind === "signed-out" ? "signed-out" : ""}
                                    className="text-2xs text-fg-subtle"
                                >
                                    {t(offlineKey)}
                                </span>
                            )}
                        </div>
                    </div>
                    {sections?.({ ready, close: () => setOpen(false) })}
                </div>
            )}
        </div>
    );
}

/** The card's acts, under a rule. Draw it only when at least one row is in it. */
export function TeamAccountMenuActs({ children }: { children: ReactNode }) {
    return <div className="mt-3 flex flex-col gap-0.5 border-t border-edge pt-2">{children}</div>;
}

/** One act in the account menu, drawn as a menu row rather than a button. */
export function TeamAccountMenuRow({ act, icon, onClick, children }: {
    act: string;
    icon: ReactNode;
    onClick: () => void;
    children: ReactNode;
}) {
    return (
        <button
            type="button"
            data-team-account-act={act}
            onClick={onClick}
            className="flex min-h-7 w-full items-center gap-2 rounded-md px-2 text-left text-sm text-fg transition-colors cursor-default hover:bg-fill"
        >
            <span className="flex shrink-0 text-fg-muted">{icon}</span>
            <span className="min-w-0 truncate">{children}</span>
        </button>
    );
}

/** One signed-in account per row, the one the face shows ticked. Picking a row shows that one. */
export function TeamAccountMenuAccounts({ servers, active, onChoose }: {
    servers: readonly VcsServerSession[];
    active: string | null;
    onChoose: (remoteOrigin: string) => void;
}) {
    const avatars = useAccountAvatars();
    return (
        <div data-team-accounts className="mt-3 flex flex-col gap-0.5 border-t border-edge pt-2">
            {servers.map((server) => {
                const username = server.account.username;
                const chosen = server.remoteOrigin === active;
                return (
                    <button
                        key={server.remoteOrigin}
                        type="button"
                        data-team-account-choice={server.remoteOrigin}
                        aria-pressed={chosen}
                        onClick={() => onChoose(server.remoteOrigin)}
                        className="flex min-h-9 w-full items-center gap-2 rounded-md px-2 text-left transition-colors cursor-default hover:bg-fill"
                    >
                        <TeamAvatar
                            remoteOrigin={server.remoteOrigin}
                            name={username}
                            avatarUrl={avatars[accountAvatarKey(server.remoteOrigin, username)]}
                            className="h-5 w-5"
                        />
                        <span className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate text-sm text-fg">{server.account.displayName ?? username}</span>
                            <span className="truncate text-2xs text-fg-subtle">{serverDisplayName(server)}</span>
                        </span>
                        <Check className={cn("h-4 w-4 shrink-0 text-primary", !chosen && "invisible")} />
                    </button>
                );
            })}
        </div>
    );
}

type ActiveAccount = GlobalStateType["team.activeAccount"];

function readActiveAccount(stored: unknown): ActiveAccount {
    if (typeof stored !== "object" || stored === null) return null;
    const { remoteOrigin, chosenAt } = stored as { remoteOrigin?: unknown; chosenAt?: unknown };
    return typeof remoteOrigin === "string" && typeof chosenAt === "number" ? { remoteOrigin, chosenAt } : null;
}

/**
 * Which account a window on no Team project shows: the one last picked in the account menu, unless
 * a server has been signed in to since, in which case that one - an account just added is the one
 * the author expects to see. Falls back to the latest sign-in when the pick names a server that is
 * no longer held.
 */
export function activeSignIn(servers: readonly VcsServerSession[], chosen: ActiveAccount): string | null {
    const latest = latestSignInSession(servers);
    if (chosen !== null) {
        const held = servers.find((server) => server.remoteOrigin === chosen.remoteOrigin);
        if (held !== undefined && (latest === null || latest.signedInAt <= chosen.chosenAt)) return held.remoteOrigin;
    }
    return latest?.remoteOrigin ?? null;
}

/** The account a window on no Team project shows, and the way to show another. */
export function useActiveSignIn(servers: readonly VcsServerSession[]): {
    active: string | null;
    choose: (remoteOrigin: string) => void;
} {
    const chosen = useGlobalSetting("team.activeAccount", readActiveAccount);
    const choose = useCallback((remoteOrigin: string) => {
        void getInterface().app.state.setGlobalState("team.activeAccount", { remoteOrigin, chosenAt: Date.now() });
    }, []);
    return { active: activeSignIn(servers, chosen), choose };
}

function latestSignInSession(servers: readonly VcsServerSession[]): VcsServerSession | null {
    let latest: VcsServerSession | null = null;
    for (const server of servers) {
        if (latest === null || server.signedInAt > latest.signedInAt) latest = server;
    }
    return latest;
}

/** The server this installation signed in to most recently, for a window on no Team project. */
export function latestSignIn(servers: readonly VcsServerSession[]): string | null {
    return latestSignInSession(servers)?.remoteOrigin ?? null;
}
