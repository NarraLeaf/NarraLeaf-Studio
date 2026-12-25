/**
 * The references currently offered in the composer.
 *
 * There are two kinds of chip: the one that follows the focused editor tab, and the ones the
 * author added explicitly with `@` or by quoting a story row. Keeping them apart means switching
 * tabs replaces only the automatic chip, while an explicit chip survives until the message is sent
 * or the author removes it.
 */

import type { PluginReference, PluginReferenceCandidate } from "narraleaf-studio/plugin";

export type SidechatReferenceSnapshot = {
    /** The reference derived from the focused editor tab, or null when it has none. */
    active: PluginReference | null;
    /** Whether the author dismissed the active chip for the tab currently focused. */
    activeDismissed: boolean;
    /** Explicit chips, in the order they were added. */
    manual: readonly PluginReference[];
    /** What the composer draws and sends, with duplicates removed. */
    visible: readonly PluginReference[];
};

/** A stable identity for one reference across the automatic and explicit lists. */
export function referenceKey(reference: PluginReference): string {
    return [
        reference.kind,
        reference.storyId ?? "",
        reference.sceneId ?? "",
        reference.blockId ?? "",
        reference.surfaceId ?? "",
        reference.componentId ?? "",
        reference.blueprintId ?? "",
        reference.characterId ?? "",
        reference.assetType ?? "",
        reference.assetId ?? "",
        reference.path ?? "",
    ].join("|");
}

/** Where an `@` mention starts in the composer, and what has been typed after it. */
export type MentionMatch = { start: number; end: number; query: string };

/** The `@` mention under the caret, or null when the caret is not inside one. */
export function mentionAt(text: string, caret: number): MentionMatch | null {
    const before = text.slice(0, caret);
    const match = /(?:^|[^A-Za-z0-9_])@([^\s@]*)$/.exec(before);
    if (!match) {
        return null;
    }
    return { start: before.lastIndexOf("@"), end: caret, query: match[1] ?? "" };
}

const REFERENCE_CANDIDATE_LIMIT = 80;

/**
 * The candidates the picker lists for what has been typed after `@`.
 *
 * With nothing typed, every kind takes a turn before any kind repeats: a project with hundreds of
 * blueprints still offers its stories, scenes, characters and files at the top of the list instead
 * of filling the whole limit with blueprints.
 */
export function filterReferenceCandidates(
    candidates: readonly PluginReferenceCandidate[],
    query: string,
): PluginReferenceCandidate[] {
    const needle = query.trim().toLowerCase();
    if (needle === "") {
        return roundRobinByKind(candidates).slice(0, REFERENCE_CANDIDATE_LIMIT);
    }
    return candidates
        .filter(candidate => {
            const haystack = [
                candidate.name,
                candidate.subtitle,
                candidate.path,
                candidate.storyName,
                candidate.sceneName,
                candidate.assetId,
                candidate.characterId,
                candidate.surfaceId,
                candidate.componentId,
                candidate.blueprintId,
            ].filter(Boolean).join(" ").toLowerCase();
            return haystack.includes(needle);
        })
        .sort((left, right) => {
            const leftStarts = left.name.toLowerCase().startsWith(needle) ? 0 : 1;
            const rightStarts = right.name.toLowerCase().startsWith(needle) ? 0 : 1;
            return leftStarts - rightStarts || left.name.localeCompare(right.name);
        })
        .slice(0, REFERENCE_CANDIDATE_LIMIT);
}

/** One candidate per kind in each round, keeping the order the workspace listed them in. */
function roundRobinByKind(candidates: readonly PluginReferenceCandidate[]): PluginReferenceCandidate[] {
    const buckets = new Map<PluginReferenceCandidate["kind"], PluginReferenceCandidate[]>();
    for (const candidate of candidates) {
        const bucket = buckets.get(candidate.kind);
        if (bucket) {
            bucket.push(candidate);
        } else {
            buckets.set(candidate.kind, [candidate]);
        }
    }
    const lists = [...buckets.values()];
    const longest = Math.max(0, ...lists.map(list => list.length));
    const out: PluginReferenceCandidate[] = [];
    for (let round = 0; round < longest; round++) {
        for (const list of lists) {
            const candidate = list[round];
            if (candidate) {
                out.push(candidate);
            }
        }
    }
    return out;
}

export class SidechatReferenceStore {
    private active: PluginReference | null = null;
    private activeKey = "";
    private dismissedKey: string | null = null;
    private manual: PluginReference[] = [];
    private snapshot: SidechatReferenceSnapshot = {
        active: null,
        activeDismissed: false,
        manual: [],
        visible: [],
    };
    private readonly listeners = new Set<() => void>();

    public subscribe = (listener: () => void): (() => void) => {
        this.listeners.add(listener);
        return () => {
            this.listeners.delete(listener);
        };
    };

    public getSnapshot = (): SidechatReferenceSnapshot => this.snapshot;

    /** Follow the active editor tab. A different tab clears an earlier dismissal. */
    public setActive(reference: PluginReference | null): void {
        const key = reference ? referenceKey(reference) : "";
        const keyChanged = key !== this.activeKey;
        const nextActive = reference ? { ...reference } : null;
        if (!keyChanged && JSON.stringify(nextActive) === JSON.stringify(this.active)) {
            return;
        }
        this.active = nextActive;
        this.activeKey = key;
        if (keyChanged) {
            this.dismissedKey = null;
        }
        this.publish();
    }

    /** Remove the automatic chip until the focused tab changes. */
    public dismissActive(): void {
        if (!this.active || this.dismissedKey === this.activeKey) {
            return;
        }
        this.dismissedKey = this.activeKey;
        this.publish();
    }

    /** Add an explicit reference, ignoring an exact duplicate. */
    public add(reference: PluginReference): void {
        const key = referenceKey(reference);
        if (this.manual.some(item => referenceKey(item) === key)) {
            return;
        }
        this.manual = [...this.manual, { ...reference }];
        this.publish();
    }

    public remove(key: string): void {
        const next = this.manual.filter(item => referenceKey(item) !== key);
        if (next.length === this.manual.length) {
            return;
        }
        this.manual = next;
        this.publish();
    }

    public clearManual(): void {
        if (this.manual.length === 0) {
            return;
        }
        this.manual = [];
        this.publish();
    }

    public dispose(): void {
        this.listeners.clear();
    }

    private publish(): void {
        const visible: PluginReference[] = [];
        const seen = new Set<string>();
        const activeVisible = this.active && this.dismissedKey !== this.activeKey;
        if (activeVisible && this.active) {
            visible.push(this.active);
            seen.add(this.activeKey);
        }
        for (const item of this.manual) {
            const key = referenceKey(item);
            if (seen.has(key)) {
                continue;
            }
            visible.push(item);
            seen.add(key);
        }
        this.snapshot = {
            active: this.active,
            activeDismissed: activeVisible ? false : this.active !== null,
            manual: this.manual,
            visible,
        };
        for (const listener of this.listeners) {
            listener();
        }
    }
}
