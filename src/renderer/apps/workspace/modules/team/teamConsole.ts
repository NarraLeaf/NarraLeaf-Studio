import { getInterface } from "@/lib/app/bridge";
import type { VcsServerSession } from "@shared/types/vcs";

/**
 * One page of a server's web console, or null for a server this machine is not signed in to.
 *
 * The console is on the address the sign-in was made at (`authUrl`, https). `remoteOrigin` is the
 * other one, the address versions are kept at (`lore://`), and no browser opens it.
 */
export function teamConsoleUrl(servers: readonly VcsServerSession[], remoteOrigin: string, path: string): string | null {
    const authUrl = servers.find(server => server.remoteOrigin === remoteOrigin)?.authUrl;
    return authUrl === undefined ? null : `${authUrl.replace(/\/+$/, "")}/console${path}`;
}

/** Open one in the browser. False when there is no such page to open, or the system would not open it. */
export async function openTeamConsole(servers: readonly VcsServerSession[], remoteOrigin: string, path: string): Promise<boolean> {
    const url = teamConsoleUrl(servers, remoteOrigin, path);
    if (url === null) return false;
    const opened = await getInterface().app.openExternal(url).catch(() => null);
    return opened?.success === true;
}
