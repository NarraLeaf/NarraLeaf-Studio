/**
 * Which sign-in address a token is for, and whether a kept one may be sent to a given address.
 *
 * Pure, and on its own for that reason: `serverSession.ts` reaches the Lore binding, and the
 * managers that hand a kept token to a request (`VcsManager`, `TeamManager`) are on the main
 * process's static import graph, where the binding must never be (see `pluggability.test.ts`).
 */
import { vcsAddressesInAudience } from "@shared/types/vcs";

/**
 * One spelling for a sign-in address, for comparing two of them.
 *
 * Scheme and host folded to lower case, a default port dropped, a trailing slash gone - the
 * differences a token's audience and a discovery answer are known to disagree on while naming the
 * same endpoint. `protocol` and `host` rather than `origin`, because `ucs-auth` is not a scheme the
 * URL parser knows, and for one of those `origin` is the string "null".
 */
export function signInAddressKey(address: string): string | null {
    try {
        const parsed = new URL(address.trim());
        return `${parsed.protocol}//${parsed.host}`.toLowerCase();
    } catch {
        return null;
    }
}

/** The sign-in addresses a token's audience names. Empty for one that names none or cannot be read. */
function addressesNamedBy(token: string): string[] {
    const payload = token.trim().split(".")[1];
    if (!payload) return [];
    try {
        const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf-8"));
        const audience = typeof claims === "object" && claims !== null ? (claims as { aud?: unknown }).aud : undefined;
        return vcsAddressesInAudience(Array.isArray(audience) ? audience : typeof audience === "string" ? [audience] : []).authUrls;
    } catch {
        return [];
    }
}

/**
 * Whether a token this installation kept may be sent to `authUrl`.
 *
 * The rule `signInAddressFor` holds a sign-in to, held again every time a kept token is used:
 * **a token goes to an address it names, or nowhere.** The address comes from the stored session
 * and the token from the sealed store, and those are two records that agree only because whatever
 * wrote one wrote the other. When something writes a session alone - `vcs.signIn` did, until it
 * was removed - the token beside it belongs to another server, and the session's address is
 * somebody's choice of where to send it.
 *
 * A token that names no endpoint (a plain `loreserver` mints those) or that cannot be read gives
 * nothing to hold it to, and goes where its session says, as it always has.
 */
export function keptTokenIsFor(token: string, authUrl: string): boolean {
    const named = addressesNamedBy(token);
    if (named.length === 0) return true;
    const asked = signInAddressKey(authUrl);
    return asked !== null && named.some((address) => signInAddressKey(address) === asked);
}
