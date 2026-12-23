import { useEffect, useState } from "react";
import type { VcsServerProject } from "@shared/types/vcs";
import { serverDisplayName, useServers } from "@/lib/vcs/servers";
import { getProject, listProjects } from "./teamCall";

/** What a server's project is called on screen. */
export function projectTitle(project: VcsServerProject): string {
    return project.title ?? project.name;
}

/** Titles read inside a project, by its last version: the server's list carries only a title somebody gave. */
const titlesRead = new Map<string, Promise<string | null>>();
const TITLES_READ_AT_ONCE = 40;

/**
 * The same projects with the title inside each one, for those the server's list gives none for.
 *
 * A project is addressed by its app id, which is what the list would otherwise show: letters a
 * machine can carry in place of the name its authors know it by.
 */
export async function withProjectTitles(remoteOrigin: string, projects: readonly VcsServerProject[]): Promise<VcsServerProject[]> {
    const asked = projects
        .filter(project => project.title === undefined && (project.history?.revisions ?? 0) > 0)
        .slice(0, TITLES_READ_AT_ONCE);
    const titles = new Map(await Promise.all(asked.map(async project => {
        const key = `${remoteOrigin}\n${project.id}\n${project.history?.lastAt ?? 0}:${project.history?.revisions ?? 0}`;
        let reading = titlesRead.get(key);
        if (reading === undefined) {
            reading = getProject(remoteOrigin, project.id)
                .then(answer => {
                    // A server that did not answer has said nothing about the title: ask again next time.
                    if (!answer.ok) titlesRead.delete(key);
                    return answer.ok && answer.value.file.readable ? answer.value.file.title?.trim() || null : null;
                })
                .catch(() => {
                    titlesRead.delete(key);
                    return null;
                });
            titlesRead.set(key, reading);
        }
        return [project.id, await reading] as const;
    })));
    return projects.map(project => {
        const title = titles.get(project.id);
        return title ? { ...project, title } : project;
    });
}

/**
 * What to call the two halves of a project's address: the server by its name, and the project by its
 * title. Each stays as the address spells it for a server this installation is not signed in to, and
 * until the server has answered.
 */
export function useAddressNames(remote: { origin: string; name: string } | null): { server: string; project: string } | null {
    const { servers } = useServers();
    const origin = remote?.origin ?? null;
    const name = remote?.name ?? null;
    const held = servers.find(server => server.remoteOrigin === origin);
    const signedIn = held !== undefined;
    const [read, setRead] = useState<{ origin: string; name: string; title: string } | null>(null);

    useEffect(() => {
        if (!signedIn || origin === null || name === null) return;
        let alive = true;
        void (async () => {
            const listed = await listProjects(origin);
            const found = listed.ok ? listed.value.projects.find(project => project.name === name) : undefined;
            // Only the title on the list: the windows that name an address may read no more of a project.
            if (alive && found !== undefined) setRead({ origin, name, title: projectTitle(found) });
        })().catch(() => undefined);
        return () => { alive = false; };
    }, [signedIn, origin, name]);

    if (origin === null || name === null) return null;
    return {
        server: held === undefined ? origin : serverDisplayName(held),
        project: read !== null && read.origin === origin && read.name === name ? read.title : name,
    };
}
