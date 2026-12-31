/**
 * The avatar paths last read for Team accounts, remembered across windows and restarts.
 *
 * A server serves avatars only to a signed-in caller, so the profile that names an account's
 * picture cannot be read while the server is away. What was read last is kept in global state
 * instead, beside the sign-in records, and the picture itself in the main process's avatar cache:
 * together they let the account menu draw the face it already showed rather than its monogram.
 */
import { useGlobalSetting } from "@/lib/settings/useGlobalSetting";

export const ACCOUNT_AVATARS_KEY = "team.accountAvatars" as const;

/** The key one account's remembered avatar path is kept under: its server and its username. */
export function accountAvatarKey(remoteOrigin: string, username: string): string {
    return `${remoteOrigin}\n${username}`;
}

/** What was stored for accounts, read defensively: anything that is not a map of strings is empty. */
export function readAccountAvatars(stored: unknown): Record<string, string> {
    if (typeof stored !== "object" || stored === null || Array.isArray(stored)) return {};
    const avatars: Record<string, string> = {};
    for (const [key, value] of Object.entries(stored as Record<string, unknown>)) {
        if (typeof value === "string") avatars[key] = value;
    }
    return avatars;
}

/** The avatar paths last read for accounts, followed live across windows. */
export function useAccountAvatars(): Record<string, string> {
    return useGlobalSetting(ACCOUNT_AVATARS_KEY, readAccountAvatars);
}
