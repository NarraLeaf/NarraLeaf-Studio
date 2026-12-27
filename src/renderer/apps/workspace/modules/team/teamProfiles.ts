import { useEffect, useState } from "react";

import { getProfile } from "@/lib/team";
import type { TeamAccountProfile } from "@shared/types/team";

/**
 * Other accounts' profiles, remembered for as long as the window is open, because the places that
 * name people redraw on every arrival and departure; a changed name reaches them the next time the
 * window opens. Avatars are remembered by `TeamAvatar` itself.
 */
const otherProfiles = new Map<string, Promise<TeamAccountProfile | null>>();

export function useTeamProfiles(remoteOrigin: string | null, usernames: readonly string[]): Record<string, TeamAccountProfile> {
    const [profiles, setProfiles] = useState<Record<string, TeamAccountProfile>>({});
    const wanted = usernames.join("\n");
    useEffect(() => {
        if (remoteOrigin === null) return;
        let alive = true;
        for (const username of usernames) {
            const key = `${remoteOrigin}\n${username}`;
            let reading = otherProfiles.get(key);
            if (reading === undefined) {
                reading = getProfile(remoteOrigin, username).then((answer) => {
                    if (!answer.ok) {
                        otherProfiles.delete(key);
                        return null;
                    }
                    return answer.value;
                });
                otherProfiles.set(key, reading);
            }
            void reading.then((profile) => {
                if (alive && profile !== null) {
                    setProfiles((held) => (held[username] === profile ? held : { ...held, [username]: profile }));
                }
            });
        }
        return () => {
            alive = false;
        };
        // `wanted` stands for the list: a new array with the same names is not a new question.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [remoteOrigin, wanted]);
    return profiles;
}

/** What a person is called on screen: the name they go by, or the account name until it is read. */
export function teamPersonName(profiles: Record<string, TeamAccountProfile>, username: string): string {
    return profiles[username]?.displayName.trim() || username;
}
