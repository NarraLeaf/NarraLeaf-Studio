import { describe, expect, it, vi } from "vitest";
import type { PluginReference, PluginReferenceCandidate } from "narraleaf-studio/plugin";
import { filterReferenceCandidates, mentionAt, referenceKey, SidechatReferenceStore } from "./references";

const scene: PluginReference = {
    kind: "scene",
    name: "Corridor",
    subtitle: "Starfall",
    path: "story:story-1/scene:scene-1",
    storyId: "story-1",
    storyName: "Starfall",
    sceneId: "scene-1",
    sceneName: "Corridor",
};

const line: PluginReference = {
    kind: "line",
    name: "12 Corridor:67",
    subtitle: "Starfall",
    path: "story:story-1/scene:scene-1/line:12",
    storyId: "story-1",
    storyName: "Starfall",
    sceneId: "scene-1",
    sceneName: "Corridor",
    blockId: "block-12",
    lineNumber: 12,
    text: "The last bell rang twenty minutes ago.",
};

const character: PluginReference = {
    kind: "character",
    name: "Aoi",
    characterId: "character-aoi",
    path: "character:character-aoi",
};

describe("the references in the composer", () => {
    it("follows the focused tab and replaces the automatic chip when another tab opens", () => {
        const store = new SidechatReferenceStore();
        store.setActive(scene);
        expect(store.getSnapshot().visible).toEqual([scene]);
        store.setActive(character);
        expect(store.getSnapshot().active).toEqual(character);
        expect(store.getSnapshot().visible).toEqual([character]);
        store.setActive(null);
        expect(store.getSnapshot().active).toBeNull();
        expect(store.getSnapshot().visible).toEqual([]);
    });

    it("keeps the automatic chip dismissed until the focused tab changes", () => {
        const store = new SidechatReferenceStore();
        store.setActive(scene);
        store.dismissActive();
        expect(store.getSnapshot().visible).toEqual([]);
        expect(store.getSnapshot().activeDismissed).toBe(true);
        // The same tab getting a new label is still the same tab: the dismissal holds.
        store.setActive({ ...scene, name: "Corridor (edited)" });
        expect(store.getSnapshot().visible).toEqual([]);
        // Moving to another tab clears the dismissal.
        store.setActive(character);
        expect(store.getSnapshot().visible).toEqual([character]);
        expect(store.getSnapshot().activeDismissed).toBe(false);
    });

    it("keeps explicit chips beside the automatic one and drops exact duplicates", () => {
        const store = new SidechatReferenceStore();
        store.setActive(scene);
        store.add(line);
        store.add({ ...line, name: "Another label" });
        store.add(scene);
        // Explicitly adding the active tab is remembered, so it stays after switching tabs; the
        // visible list still shows it once.
        expect(store.getSnapshot().manual).toEqual([line, scene]);
        expect(store.getSnapshot().visible).toEqual([scene, line]);
        store.remove(referenceKey(line));
        expect(store.getSnapshot().visible).toEqual([scene]);
        store.clearManual();
        expect(store.getSnapshot().manual).toEqual([]);
        expect(store.getSnapshot().visible).toEqual([scene]);
    });

    it("notifies subscribers only when something about the chips changes", () => {
        const store = new SidechatReferenceStore();
        const listener = vi.fn();
        store.subscribe(listener);
        store.setActive(scene);
        expect(listener).toHaveBeenCalledTimes(1);
        store.setActive({ ...scene });
        expect(listener).toHaveBeenCalledTimes(1);
        store.dismissActive();
        expect(listener).toHaveBeenCalledTimes(2);
        store.dismissActive();
        expect(listener).toHaveBeenCalledTimes(2);
        store.add(line);
        expect(listener).toHaveBeenCalledTimes(3);
        store.add({ ...line });
        expect(listener).toHaveBeenCalledTimes(3);
    });

    it("gives different kinds and locations different keys", () => {
        expect(referenceKey(scene)).not.toBe(referenceKey({
            ...scene,
            kind: "story",
            sceneId: undefined,
            sceneName: undefined,
            path: "story:story-1",
        }));
        expect(referenceKey(line)).not.toBe(referenceKey({
            ...line,
            blockId: "block-13",
            lineNumber: 13,
            path: "story:story-1/scene:scene-1/line:13",
        }));
    });
});

describe("the @ picker", () => {
    it("reads the mention under the caret and ignores an @ inside a word", () => {
        expect(mentionAt("look @cor", 9)).toEqual({ start: 5, end: 9, query: "cor" });
        expect(mentionAt("look @", 6)).toEqual({ start: 5, end: 6, query: "" });
        expect(mentionAt("@scene", 6)).toEqual({ start: 0, end: 6, query: "scene" });
        expect(mentionAt("mail a@b", 8)).toBeNull();
        expect(mentionAt("look @cor more", 13)).toBeNull();
    });

    it("gives every kind a turn before any kind fills the list with nothing typed", () => {
        const candidates: PluginReferenceCandidate[] = [
            ...Array.from({ length: 200 }, (_, index) => ({
                key: `blueprint:${index}`,
                kind: "blueprint" as const,
                name: `Blueprint ${index}`,
                blueprintId: `blueprint-${index}`,
            })),
            { key: "story:1", kind: "story", name: "Starfall", storyId: "story-1" },
            { key: "character:1", kind: "character", name: "Aoi", characterId: "character-1" },
            { key: "text:1", kind: "text", name: "notes.md", assetId: "asset-1" },
        ];
        const listed = filterReferenceCandidates(candidates, "");
        expect(listed).toHaveLength(80);
        expect(listed.slice(0, 4).map(candidate => candidate.kind)).toEqual([
            "blueprint",
            "story",
            "character",
            "text",
        ]);
        expect(listed.some(candidate => candidate.kind === "character")).toBe(true);
        expect(listed.some(candidate => candidate.kind === "text")).toBe(true);
    });

    it("searches every kind and puts names that start with the query first", () => {
        const candidates: PluginReferenceCandidate[] = [
            { key: "scene:1", kind: "scene", name: "The corridor", sceneId: "scene-1" },
            { key: "asset:1", kind: "asset", name: "corridor", assetId: "asset-1" },
            { key: "story:1", kind: "story", name: "Starfall", storyId: "story-1" },
        ];
        expect(filterReferenceCandidates(candidates, "cor").map(candidate => candidate.name)).toEqual([
            "corridor",
            "The corridor",
        ]);
        expect(filterReferenceCandidates(candidates, "star").map(candidate => candidate.name)).toEqual([
            "Starfall",
        ]);
        expect(filterReferenceCandidates(candidates, "missing")).toEqual([]);
    });
});
