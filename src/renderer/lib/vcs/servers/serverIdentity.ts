import type { VcsServerSession } from "@shared/types/vcs";

/**
 * How a server is named, and how it is identified - which are not the same thing.
 *
 * **The origin is the identity key.** Every stored session, every project's remote and
 * every `data-server-choice` in an acceptance script is keyed on `lore://host:port`, and
 * that must not change because a deployment was renamed. It is a poor thing to read,
 * though: a room of authors is handed a name in a chat message and then shown a port
 * number, and two servers on one host are told apart by digits.
 *
 * So the two are separated here. {@link serverDisplayName} is what a person reads;
 * {@link serverAddress} is the address under it, shown as a second line rather than instead
 * of the name. Nothing in this file is a key.
 */

/**
 * The part of an address worth reading: the host and port, without the scheme.
 *
 * The scheme is always `lore://` and says nothing; the host is what tells two servers
 * apart. Falls back to the whole string rather than to nothing when it does not parse -
 * an author typed it, so showing it back verbatim is more useful than a blank where
 * their server should be.
 *
 * Takes a project's whole remote as happily as an origin: `lore://host:41337/my-game`
 * reads as `host:41337`, because the name after the port belongs to the project rather
 * than to the machine.
 */
export function serverHost(url: string): string {
    const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(url.trim());
    return match ? match[1] : url.trim();
}

/**
 * The address a teammate types to add this server: `nlteam://host:port`.
 *
 * Not the origin sessions are keyed on. That one is where versions are kept, on another port, and
 * nobody can add a server by it - so an address on screen that somebody may read out or copy is
 * this one. It is the listener the tokens go to, written with its port, since `nlteam://` and
 * `https://` name different ones when none is written.
 */
export function serverAddress(session: VcsServerSession): string {
    try {
        const url = new URL(session.authUrl);
        if (url.protocol === "https:") return `nlteam://${url.hostname}:${url.port || "443"}`;
    } catch {
        // Read as the origin below.
    }
    return serverHost(session.remoteOrigin);
}

/**
 * The machine an origin is on. What to call a server this installation is not signed in to: the
 * port in its origin is where versions are kept, and is not one anybody adds a server by.
 */
export function serverMachine(remoteOrigin: string): string {
    try {
        return new URL(remoteOrigin).hostname || serverHost(remoteOrigin);
    } catch {
        return serverHost(remoteOrigin);
    }
}

/**
 * What to call a server on screen.
 *
 * The name it gave when it was added, and the address when it gave none - which is every
 * session stored before Studio kept the name, and no reason to ask anybody to sign in
 * again. `vcs.refreshServer` is what turns the second case into the first.
 */
export function serverDisplayName(session: VcsServerSession): string {
    return session.name?.trim() || serverAddress(session);
}
