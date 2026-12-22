import { describe, expect, it } from "vitest";
import { STORY_DOCUMENT_SCHEMA_VERSION, type StoryBlock, type StoryDocument, type StoryLibraryIndex } from "@shared/types/story";
import { AUDIO_TRACK_SCHEMA_VERSION } from "@shared/types/audioTrack";
import { createEmptyLocalizationDocument } from "@shared/types/localization";
import { VARIABLE_REGISTRY_SCHEMA_VERSION } from "@shared/types/variables/registry";
import { createEmptyVoiceDocument } from "@shared/types/voice";
import { createEmptyStoryDocument, createEmptyStoryLibraryIndex, createStoryLibraryEntry } from "@shared/story/storyModel";
import {
    applyProjectOp,
    assetBytesOf,
    fileBytesOf,
    isProjectDocumentPath,
    isTeamFilePath,
    isWholeFilePath,
    parseProjectFile,
    projectAreaOf,
    projectDocumentPath,
    projectOpClaimKeys,
    serializeProjectFile,
    STORY_LIBRARY_FILE,
    type KernelProjectView,
} from "./project";

const NOW = "2026-11-14T00:00:00.000Z";
const STORY = "00000000-0000-4000-8000-000000000001";
const STORY_PATH = `editor/story/stories/${STORY}/storydoc.json`;

function memory(files: Record<string, unknown>): KernelProjectView & { files: Map<string, unknown> } {
    const map = new Map(Object.entries(files));
    return {
        files: map,
        get: path => map.get(path),
        set: (path, value) => void map.set(path, value),
        delete: path => void map.delete(path),
    };
}

function story(id = STORY, firstId = 100): StoryDocument {
    let next = firstId;
    return createEmptyStoryDocument({
        id,
        name: "Story",
        now: NOW,
        generateId: () => `00000000-0000-4000-8000-${(++next).toString(16).padStart(12, "0")}`,
    });
}

function library(): StoryLibraryIndex {
    const index = createEmptyStoryLibraryIndex(NOW);
    index.stories.push(createStoryLibraryEntry({ id: STORY, name: "Story", documentPath: STORY_PATH, now: NOW }));
    return index;
}

function dialogue(id: string, characterId: string): StoryBlock {
    return {
        id,
        kind: "nodeAction",
        parentId: null,
        childrenIds: [],
        payload: { action: "dialogue", characterId, text: { textId: `t-${id}`, role: "dialogue", value: "hi" } },
    };
}

describe("a team project's documents", () => {
    it("knows which paths it holds", () => {
        expect(isProjectDocumentPath(STORY_PATH)).toBe(true);
        expect(isProjectDocumentPath(STORY_LIBRARY_FILE)).toBe(true);
        expect(isProjectDocumentPath("editor/localization/ja.json")).toBe(true);
        expect(isProjectDocumentPath("assets/assets.metadata.image.json")).toBe(true);
        expect(isProjectDocumentPath("assets/content/ab/cd/ef")).toBe(false);
        expect(isProjectDocumentPath(".nlstudio/services/panel_state.json")).toBe(false);
    });

    it("migrates an older story and retains an asset shard as stored", () => {
        const text = serializeProjectFile(STORY_PATH, story());
        expect(parseProjectFile(STORY_PATH, text)).toEqual(story());

        const old = structuredClone(story());
        const scene = old.scenes[old.chapters[0].sceneIds[0]];
        const row = (id: string, payload: Record<string, unknown>) => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        }) as unknown as StoryBlock;
        scene.rootBlockIds = ["create", "play"];
        scene.blocks = {
            create: row("create", { action: "video", operation: "create", objectName: "intro", assetId: "clip" }),
            play: row("play", { action: "video", operation: "play", objectName: "intro" }),
        };
        const migrated = parseProjectFile(STORY_PATH, JSON.stringify({ ...old, schemaVersion: 26 })) as StoryDocument;
        expect(migrated.schemaVersion).toBe(STORY_DOCUMENT_SCHEMA_VERSION);
        expect(migrated.scenes[scene.id].rootBlockIds).toEqual(["play"]);
        expect(migrated.scenes[scene.id].blocks.play.payload).toMatchObject({ action: "video", operation: "play", assetId: "clip" });

        const shard = { "a1": { id: "a1", type: "image", name: "bg" } };
        expect(parseProjectFile("assets/assets.metadata.image.json", JSON.stringify(shard))).toEqual(shard);
    });

    it("makes and removes a whole story, library and document together", () => {
        const view = memory({ [STORY_LIBRARY_FILE]: library() });
        const other = "00000000-0000-4000-8000-000000000009";
        const otherPath = projectDocumentPath({ doc: "story", storyId: other });
        const made = applyProjectOp(view, { doc: "story", storyId: other }, {
            op: "create-story",
            entry: createStoryLibraryEntry({ id: other, name: "Side", documentPath: otherPath, now: NOW }),
            document: { ...story(), id: other, name: "Side" },
        }, { now: NOW });
        expect(made).toEqual({ changed: true, touched: [otherPath, STORY_LIBRARY_FILE] });
        expect((view.get(STORY_LIBRARY_FILE) as StoryLibraryIndex).stories.map(entry => entry.id)).toEqual([STORY, other]);
        expect(view.get(otherPath)).toMatchObject({ id: other, name: "Side" });
        expect(projectOpClaimKeys({ doc: "story", storyId: other }, { op: "delete-story" })).toEqual([`story:${other}`]);

        applyProjectOp(view, { doc: "story", storyId: other }, { op: "delete-story" }, { now: NOW });
        expect(view.get(otherPath)).toBeUndefined();
        expect((view.get(STORY_LIBRARY_FILE) as StoryLibraryIndex).stories.map(entry => entry.id)).toEqual([STORY]);
    });

    it("starts the story library with a project's first story", () => {
        // A project nobody has written a story in has no library file: the editor writes it lazily.
        const view = memory({});
        const first = "00000000-0000-4000-8000-000000000010";
        const firstPath = projectDocumentPath({ doc: "story", storyId: first });
        const made = applyProjectOp(view, { doc: "story", storyId: first }, {
            op: "create-story",
            entry: createStoryLibraryEntry({ id: first, name: "Main", documentPath: firstPath, now: NOW }),
            document: { ...story(), id: first, name: "Main" },
        }, { now: NOW });
        expect(made).toEqual({ changed: true, touched: [firstPath, STORY_LIBRARY_FILE] });
        expect((view.get(STORY_LIBRARY_FILE) as StoryLibraryIndex).stories.map(entry => entry.id)).toEqual([first]);
        expect(view.get(firstPath)).toMatchObject({ id: first, name: "Main" });
    });

    it("rewrites the rows a deleted character spoke, in every story", () => {
        const document = story();
        const scene = document.scenes[document.chapters[0].sceneIds[0]];
        scene.blocks.r1 = dialogue("r1", "alice");
        scene.blocks.r2 = dialogue("r2", "bob");
        scene.rootBlockIds.push("r1", "r2");
        const other = "00000000-0000-4000-8000-000000000009";
        const otherPath = projectDocumentPath({ doc: "story", storyId: other });
        const otherDocument = story(other, 200);
        otherDocument.name = "Side";
        const otherScene = otherDocument.scenes[otherDocument.chapters[0].sceneIds[0]];
        otherScene.blocks.r3 = dialogue("r3", "alice");
        otherScene.rootBlockIds.push("r3");
        const index = library();
        index.stories.push(createStoryLibraryEntry({ id: other, name: "Side", documentPath: otherPath, now: NOW }));
        const view = memory({
            [STORY_LIBRARY_FILE]: index,
            [STORY_PATH]: document,
            [otherPath]: otherDocument,
            "editor/services/character.json": { version: 1, characters: [{ profile: { id: "alice", name: "Alice" } }] },
        });
        const applied = applyProjectOp(view, { doc: "characters" }, { op: "delete-character", characterId: "alice" }, { now: NOW });
        expect(applied).toEqual({ changed: true, touched: ["editor/services/character.json", STORY_PATH, otherPath] });
        expect((view.get("editor/services/character.json") as { characters: unknown[] }).characters).toEqual([]);
        for (const [path, sceneId, blockId] of [[STORY_PATH, scene.id, "r1"], [otherPath, otherScene.id, "r3"]] as const) {
            const payload = (view.get(path) as StoryDocument).scenes[sceneId].blocks[blockId].payload;
            expect(payload).toMatchObject({ action: "dialogue", speakerName: "Alice" });
            expect(payload).not.toHaveProperty("characterId");
        }
        expect((view.get(STORY_PATH) as StoryDocument).scenes[scene.id].blocks.r2.payload).toEqual(dialogue("r2", "bob").payload);
    });

    it("writes translations and applies derived voice takes", () => {
        const previous = { target: "x", sourceHash: "old-hash", status: "translated" } as const;
        const translation = { target: "こんにちは", sourceHash: "source-hash", status: "translated" } as const;
        const take = { assetId: "v1", sourceHash: "source-hash", status: "linked" } as const;
        const view = memory({
            "editor/localization/ja.json": { ...createEmptyLocalizationDocument("ja"), units: { old: previous } },
            "editor/voice/ja.json": createEmptyVoiceDocument("ja"),
        });
        applyProjectOp(view, { doc: "localization", locale: "ja" }, { op: "set-translation", locale: "ja", unitId: "old", unit: null }, { now: NOW });
        const applied = applyProjectOp(
            view,
            { doc: "localization", locale: "ja" },
            { op: "set-translations", locale: "ja", units: [{ unitId: "t1", unit: translation }] },
            { now: NOW },
            { voice: { ja: { t1: take } } },
        );
        expect(applied.touched).toEqual(["editor/localization/ja.json", "editor/voice/ja.json"]);
        expect(view.get("editor/localization/ja.json")).toEqual({ ...createEmptyLocalizationDocument("ja"), units: { t1: translation } });
        expect(view.get("editor/voice/ja.json")).toEqual({ ...createEmptyVoiceDocument("ja"), units: { t1: take } });
    });

    it("orders colours, promotes child tracks and edits the variable registry", () => {
        const variable = { id: "v1", name: "score", scope: "persistent", valueType: "number", storageKey: "score" } as const;
        const view = memory({
            "editor/brand.json": { colors: [{ id: "a", name: "A", value: "#000000" }, { id: "b", name: "B", value: "#ffffff" }] },
            "editor/audio-tracks.json": { schemaVersion: AUDIO_TRACK_SCHEMA_VERSION, tracks: [{ id: "group", name: "Group", parentId: null, volume: 1, loop: true }, { id: "theme", name: "Theme", parentId: "group", volume: 1, loop: true }] },
            "editor/variables.json": { schemaVersion: VARIABLE_REGISTRY_SCHEMA_VERSION, entries: {} },
        });
        applyProjectOp(view, { doc: "brand" }, { op: "move-brand-color", colorId: "b", beforeId: "a" }, { now: NOW });
        const ids = (view.get("editor/brand.json") as { colors: Array<{ id: string }> }).colors.map(color => color.id);
        expect(ids.filter(id => id === "a" || id === "b")).toEqual(["b", "a"]);

        applyProjectOp(view, { doc: "audio-tracks" }, { op: "delete-audio-track", trackId: "group" }, { now: NOW });
        const tracks = (view.get("editor/audio-tracks.json") as { tracks: Array<{ id: string; parentId: string | null }> }).tracks;
        expect(tracks.find(track => track.id === "group")).toBeUndefined();
        expect(tracks.find(track => track.id === "theme")).toMatchObject({ id: "theme", parentId: null });

        applyProjectOp(view, { doc: "variables" }, { op: "create-variable", entry: variable }, { now: NOW });
        expect(view.get("editor/variables.json")).toEqual({ schemaVersion: VARIABLE_REGISTRY_SCHEMA_VERSION, entries: { v1: variable } });
        expect(applyProjectOp(view, { doc: "variables" }, { op: "delete-variable", variableId: "nope" }, { now: NOW }).changed).toBe(false);
    });

    it("deletes a folder with what is filed in it, across the section's types", () => {
        const view = memory({
            "assets/assets.groups.media.json": { f1: { id: "f1", name: "Music" }, f2: { id: "f2", name: "Battle", parentGroupId: "f1" } },
            "assets/assets.metadata.audio.json": { a1: { id: "a1", type: "audio", groupId: "f2" }, a2: { id: "a2", type: "audio" } },
            "assets/assets.metadata.video.json": { v1: { id: "v1", type: "video", groupId: "f1" } },
        });
        const applied = applyProjectOp(view, { doc: "asset-groups", category: "media" }, { op: "delete-asset-folder", category: "media", folderId: "f1", recursive: true }, { now: NOW });
        expect(applied.touched.sort()).toEqual(["assets/assets.groups.media.json", "assets/assets.metadata.audio.json", "assets/assets.metadata.video.json"]);
        expect(view.get("assets/assets.groups.media.json")).toEqual({});
        expect(view.get("assets/assets.metadata.audio.json")).toEqual({ a2: { id: "a2", type: "audio" } });
        expect(view.get("assets/assets.metadata.video.json")).toEqual({});
    });

    it("deletes a long chain of nested folders without stalling", () => {
        // Each folder filed before the one it sits in, which is the order that used to cost a whole
        // pass over the section for every level: twenty thousand of them took a minute and a half.
        const depth = 20_000;
        const folders: Record<string, Record<string, unknown>> = {};
        for (let index = depth - 1; index >= 0; index -= 1) {
            folders[`f${index}`] = index === 0 ? { id: "f0", name: "Top" } : { id: `f${index}`, name: "In", parentGroupId: `f${index - 1}` };
        }
        folders.aside = { id: "aside", name: "Aside" };
        // A folder that claims to sit inside itself is a damaged record, and must not turn the walk into a loop.
        folders.loop = { id: "loop", name: "Loop", parentGroupId: "loop" };
        const view = memory({
            "assets/assets.groups.image.json": folders,
            "assets/assets.metadata.image.json": { deep: { id: "deep", type: "image", groupId: `f${depth - 1}` }, kept: { id: "kept", type: "image", groupId: "aside" } },
        });
        const started = performance.now();
        const applied = applyProjectOp(view, { doc: "asset-groups", category: "image" }, { op: "delete-asset-folder", category: "image", folderId: "f0", recursive: true }, { now: NOW });
        expect(performance.now() - started).toBeLessThan(1_000);
        expect(applied.touched.sort()).toEqual(["assets/assets.groups.image.json", "assets/assets.metadata.image.json"]);
        expect(Object.keys(view.get("assets/assets.groups.image.json") as object).sort()).toEqual(["aside", "loop"]);
        expect(view.get("assets/assets.metadata.image.json")).toEqual({ kept: { id: "kept", type: "image", groupId: "aside" } });
    });

    it("names the transfers an asset operation brings", () => {
        expect(assetBytesOf({
            op: "create-assets",
            assetType: "image",
            creates: [{ record: { id: "a1", type: "image", name: "Backdrop" }, bytes: { from: "transfer", parts: [{ path: null, transferId: "t1", size: 3, digest: "d" }] } }],
        })).toEqual([{ assetType: "image", assetId: "a1", transferId: "t1", path: null, size: 3, digest: "d" }]);
    });

    it("files no asset that does not say where its bytes come from, and names no transfer for one", () => {
        // A creation without `bytes` used to be filed, and naming its transfers then threw - which on the
        // server is every later load of the project.
        const doc = { doc: "assets", assetType: "image" } as const;
        const record = (id: string) => ({ id, type: "image", name: id });
        const part = { path: null, transferId: "t1", size: 3, digest: "d" };
        const unsaid: unknown[] = [
            undefined, null, "transfer", 7, [], {}, { from: "nowhere" }, { from: "asset" }, { from: "asset", assetId: 5 },
            { from: "transfer" }, { from: "transfer", parts: part }, { from: "transfer", parts: [null] },
            { from: "transfer", parts: [{ ...part, path: 5 }] }, { from: "transfer", parts: [{ ...part, transferId: undefined }] },
            { from: "transfer", parts: [{ ...part, size: "3" }] }, { from: "transfer", parts: [{ ...part, size: -1 }] },
            { from: "transfer", parts: [{ ...part, digest: null }] },
        ];
        for (const bytes of unsaid) {
            const view = memory({});
            const op = { op: "create-assets", assetType: "image", creates: [{ record: record("a1"), ...(bytes === undefined ? {} : { bytes }) }] } as never;
            expect(assetBytesOf(op), JSON.stringify(bytes)).toEqual([]);
            expect(applyProjectOp(view, doc, structuredClone(op), { now: NOW }), JSON.stringify(bytes)).toEqual({ changed: false, touched: [] });

            const held = memory({ "assets/assets.metadata.image.json": { a1: record("a1") } });
            const replace = { op: "replace-asset-content", assetType: "image", assetId: "a1", record: { ...record("a1"), name: "replaced" }, ...(bytes === undefined ? {} : { bytes }) } as never;
            expect(assetBytesOf(replace), JSON.stringify(bytes)).toEqual([]);
            expect(applyProjectOp(held, doc, structuredClone(replace), { now: NOW }), JSON.stringify(bytes)).toEqual({ changed: false, touched: [] });
            expect(held.get("assets/assets.metadata.image.json")).toEqual({ a1: record("a1") });
        }

        // The asset beside it that does say is filed, and its transfers are the only ones named.
        const view = memory({});
        const mixed = {
            op: "create-assets",
            assetType: "image",
            creates: [{ record: record("bare") }, { record: record("whole"), bytes: { from: "transfer", parts: [part] } }, { record: record("copy"), bytes: { from: "asset", assetId: "whole" } }, { record: record("back"), bytes: { from: "trash" } }],
        } as never;
        expect(assetBytesOf(mixed)).toEqual([{ assetType: "image", assetId: "whole", ...part }]);
        expect(applyProjectOp(view, doc, structuredClone(mixed), { now: NOW })).toEqual({ changed: true, touched: ["assets/assets.metadata.image.json"] });
        expect(Object.keys(view.get("assets/assets.metadata.image.json") as object)).toEqual(["whole", "copy", "back"]);

        // An operation that is not shaped like one names nothing either, rather than throwing.
        expect(assetBytesOf({ op: "create-assets", assetType: "image" } as never)).toEqual([]);
        expect(assetBytesOf({ op: "create-assets", assetType: "image", creates: [null, 7, {}] } as never)).toEqual([]);
    });

    it("names no transfer for an asset one of whose files would land outside it", () => {
        // A part's path is another machine's word for where bytes go. The record is filed as before -
        // every Studio files it and refuses the bytes - and the server is not told to fetch them.
        const inside = { path: "textures/a.png", transferId: "t1", size: 3, digest: "d" };
        for (const path of ["../../../scripts/boot.js", "/etc/passwd", "C:/Windows/x", "a//b", "a/./b", ""]) {
            const op = { op: "create-assets", assetType: "model", creates: [{ record: { id: "m1", type: "model", name: "m" }, bytes: { from: "transfer", parts: [inside, { ...inside, transferId: "t2", path }] } }] } as never;
            expect(assetBytesOf(op), path).toEqual([]);
            const view = memory({});
            expect(applyProjectOp(view, { doc: "assets", assetType: "model" }, structuredClone(op), { now: NOW }).changed, path).toBe(true);
        }
        expect(assetBytesOf({ op: "create-assets", assetType: "model", creates: [{ record: { id: "m1", type: "model", name: "m" }, bytes: { from: "transfer", parts: [inside] } }] }))
            .toEqual([{ assetType: "model", assetId: "m1", ...inside }]);
    });

    it("refuses a verb it does not know rather than doing nothing", () => {
        const view = memory({ "editor/variables.json": { entries: {} } });
        expect(() => applyProjectOp(view, { doc: "variables" }, { op: "nonsense" } as never, { now: NOW })).toThrow(/does not know/);
    });

    it("names the structure an operation writes, so offline reshaping collides too", () => {
        const doc = { doc: "story", storyId: STORY } as const;
        expect(projectOpClaimKeys(doc, { op: "rename-scene", sceneId: "s1", name: "x" })).toEqual(["scene:s1"]);
        expect(projectOpClaimKeys(doc, { op: "delete-chapter", chapterId: "c1" })).toEqual(expect.arrayContaining(["chapter:c1"]));
        expect(projectOpClaimKeys(doc, { op: "rename-story", name: "x" })).toEqual([`story:${STORY}`]);
        expect(projectOpClaimKeys(doc, { op: "update-block", sceneId: "s1", blockId: "b1", payload: dialogue("b1", "alice").payload })).toEqual(["row:b1"]);
    });

    describe("whole files", () => {
        const DIGEST = "a".repeat(64);

        it("tells the files that only travel whole from the documents and the rest", () => {
            expect(isWholeFilePath("editor/save-schema.json")).toBe(true);
            expect(isWholeFilePath("editor/story/animations/a.json")).toBe(true);
            expect(isWholeFilePath("demo.nlproj")).toBe(true);
            expect(isWholeFilePath("editor/variables.json")).toBe(false);
            expect(isWholeFilePath("assets/content/aa/bb/cc")).toBe(false);
            expect(isTeamFilePath("editor/variables.json")).toBe(true);
            expect(isTeamFilePath("assets/content/aa/bb/cc")).toBe(true);
            expect(isTeamFilePath(STORY_PATH)).toBe(false);
            expect(isTeamFilePath(STORY_LIBRARY_FILE)).toBe(false);
            expect(isTeamFilePath("editor/story-comments.json")).toBe(false);
            expect(isTeamFilePath(".nlstudio/services/x.json")).toBe(false);
            expect(isTeamFilePath(".loreignore")).toBe(false);
        });

        it("refuses a path that is a kept-out file under another spelling", () => {
            // Each of these is the file on its right on Windows or macOS, and whoever applies a put
            // writes where it says.
            for (const path of [
                ".GIT/config",
                ".git./config",
                "GIT~1/config",
                ".git::$INDEX_ALLOCATION/config",
                ".NLSTUDIO/build/last-run.json",
                ".LORE/config.toml",
                ".LoreIgnore",
                "Editor/Story/index.json",
                "editor/Story-Comments.json",
                STORY_PATH.toUpperCase(),
                "editor//variables.json",
                "editor\\variables.json",
                "/editor/variables.json",
            ]) {
                expect(isTeamFilePath(path), path).toBe(false);
                expect(isWholeFilePath(path), path).toBe(false);
            }
        });

        it("refuses a spelling a disk would resolve to a file that is handled another way", () => {
            // Each is a document or an asset's bytes on Windows and macOS, and spelled like this it
            // would be put as a plain file: written raw, past the document's own checks.
            for (const path of [
                "Editor/localization/ja.json",
                "editor/Localization/ja.json",
                "Editor/variables.json",
                "editor/Variables.json",
                "Assets/content/aa/bb/cc",
                "assets/Content/aa/bb/cc",
            ]) {
                expect(isTeamFilePath(path), path).toBe(false);
                expect(isWholeFilePath(path), path).toBe(false);
            }
            const put = (path: string) => applyProjectOp(memory({}), { doc: "file", path }, { op: "put-file", content: { encoding: "utf8", data: "not json" } }, { now: NOW });
            expect(() => put("Editor/variables.json")).toThrow(/not a file/);
            expect(() => put("Editor/localization/ja.json")).toThrow(/not a file/);
            // Where a name is free to take capitals it still may: both spellings are handled alike.
            expect(isProjectDocumentPath("editor/localization/zh-CN.json")).toBe(true);
            expect(isTeamFilePath("editor/localization/zh-CN.json")).toBe(true);
            expect(isTeamFilePath("Notes/Read Me.md")).toBe(true);
            expect(isWholeFilePath("Notes/Read Me.md")).toBe(true);
        });

        it("reads a path's area without regard to case", () => {
            expect(projectAreaOf("editor/ui/x.json")).toBe("ui");
            expect(projectAreaOf("Editor/UI/x.json")).toBe("ui");
            expect(projectAreaOf("Assets/content/aa/bb/cc")).toBe("assets");
            expect(projectAreaOf("EDITOR/story/animations/a.json")).toBe("story");
            expect(projectAreaOf("editor/save-schema.json")).toBe("config");
        });

        it("puts, replaces and removes a file, and says when nothing changed", () => {
            const view = memory({});
            const doc = { doc: "file", path: "editor/save-schema.json" } as const;
            const put = (data: string) => applyProjectOp(view, doc, { op: "put-file", content: { encoding: "utf8", data } }, { now: NOW });
            expect(put("{}")).toEqual({ changed: true, touched: ["editor/save-schema.json"] });
            expect(view.files.get("editor/save-schema.json")).toEqual({ $file: 1, encoding: "utf8", data: "{}" });
            expect(put("{}")).toEqual({ changed: false, touched: [] });
            expect(put("{\"version\":1}")).toEqual({ changed: true, touched: ["editor/save-schema.json"] });
            expect(view.files.get("editor/save-schema.json")).toEqual({ $file: 1, encoding: "utf8", data: "{\"version\":1}" });
            expect(applyProjectOp(view, doc, { op: "put-file", content: null }, { now: NOW }).changed).toBe(true);
            expect(view.files.has("editor/save-schema.json")).toBe(false);
            expect(applyProjectOp(view, doc, { op: "put-file", content: null }, { now: NOW }).changed).toBe(false);
        });

        it("validates a whole-document write and holds the parsed document", () => {
            const view = memory({});
            const doc = { doc: "file", path: "editor/variables.json" } as const;
            expect(() => applyProjectOp(view, doc, { op: "put-file", content: { encoding: "utf8", data: "not json" } }, { now: NOW })).toThrow();
            expect(() => applyProjectOp(view, doc, { op: "put-file", content: { encoding: "base64", data: "AA==" } }, { now: NOW })).toThrow(/as text/);
            const registry = {
                schemaVersion: VARIABLE_REGISTRY_SCHEMA_VERSION,
                entries: { gold: { id: "gold", name: "Gold", scope: "persistent", valueType: "number", storageKey: "gold" } },
            };
            expect(applyProjectOp(view, doc, { op: "put-file", content: { encoding: "utf8", data: JSON.stringify(registry) } }, { now: NOW }))
                .toEqual({ changed: true, touched: ["editor/variables.json"] });
            expect(view.get("editor/variables.json")).toEqual(registry);
        });

        it("refuses a path that is not shared, and names a transfer's bytes", () => {
            const view = memory({});
            expect(() => applyProjectOp(view, { doc: "file", path: STORY_PATH }, { op: "put-file", content: null }, { now: NOW })).toThrow(/not a file/);
            const doc = { doc: "file", path: "icon.png" } as const;
            const op = { op: "put-file", content: { blob: { transferId: "t1", digest: DIGEST, size: 9 } } } as const;
            expect(applyProjectOp(view, doc, op, { now: NOW }).changed).toBe(true);
            expect(fileBytesOf(doc, op)).toEqual({ path: "icon.png", transferId: "t1", digest: DIGEST, size: 9 });
            expect(projectOpClaimKeys(doc, op)).toEqual(["file:icon.png"]);
        });

        it("names a transfer's bytes at the path the edit was addressed to, whatever the transfer says of itself", () => {
            // The address is what was checked; a transfer that also carried a `path` used to be believed
            // over it, and the server writes the bytes wherever this answers.
            const doc = { doc: "file", path: "icon.png" } as const;
            const smuggled = { op: "put-file", content: { blob: { transferId: "t1", digest: DIGEST, size: 9, path: ".lore/config.toml" } } } as never;
            expect(fileBytesOf(doc, smuggled)).toBeUndefined();
            const view = memory({});
            expect(() => applyProjectOp(view, doc, smuggled, { now: NOW })).toThrow(/transfer is malformed/);
            expect(view.files.size).toBe(0);

            // Nothing that is not a transfer is read as one, and nothing here throws on the way.
            for (const blob of [null, "t1", 7, [], { transferId: "t1" }, { transferId: "t1", digest: "short", size: 9 }, { transferId: "t1", digest: DIGEST, size: -1 }, { transferId: 5, digest: DIGEST, size: 9 }]) {
                const op = { op: "put-file", content: { blob } } as never;
                expect(fileBytesOf(doc, op)).toBeUndefined();
                expect(() => applyProjectOp(view, doc, op, { now: NOW })).toThrow(/malformed/);
            }
            expect(fileBytesOf(doc, { op: "put-file", content: 7 } as never)).toBeUndefined();
            expect(view.files.size).toBe(0);
        });

        it("names an asset's transfers under the asset the operation is about, whatever a part says of itself", () => {
            const part = { path: null, transferId: "t1", size: 3, digest: "d", assetId: "somebody-else", assetType: "font", extra: true };
            const named = [{ assetType: "image", assetId: "a1", transferId: "t1", path: null, size: 3, digest: "d" }];
            expect(assetBytesOf({
                op: "create-assets",
                assetType: "image",
                creates: [{ record: { id: "a1", type: "image", name: "Backdrop" }, bytes: { from: "transfer", parts: [part] } }],
            })).toEqual(named);
            expect(assetBytesOf({
                op: "replace-asset-content",
                assetType: "image",
                assetId: "a1",
                record: { id: "a1", type: "image", name: "Backdrop" },
                bytes: { from: "transfer", parts: [part] },
            })).toEqual(named);
        });
    });
});

describe("the area an edit falls in", () => {
    it("names each part of a project the team grants separately", () => {
        expect(projectAreaOf(`editor/story/stories/${STORY}/storydoc.json`)).toBe("story");
        expect(projectAreaOf(STORY_LIBRARY_FILE)).toBe("story");
        expect(projectAreaOf("editor/story/animations/index.json")).toBe("story");
        expect(projectAreaOf("editor/variables.json")).toBe("story");
        expect(projectAreaOf("editor/services/character.json")).toBe("characters");
        expect(projectAreaOf("assets/assets.metadata.image.json")).toBe("assets");
        expect(projectAreaOf("assets/content/ab/abcdef")).toBe("assets");
        expect(projectAreaOf("editor/audio-tracks.json")).toBe("assets");
        expect(projectAreaOf("editor/ui/uidoc.json")).toBe("ui");
        expect(projectAreaOf("editor/localization/en.json")).toBe("localization");
        expect(projectAreaOf("editor/voice/ja.json")).toBe("localization");
        expect(projectAreaOf("editor/dictionary.json")).toBe("localization");
    });

    it("counts the project file, brand, variants and anything new as the game's configuration", () => {
        expect(projectAreaOf("project.json")).toBe("config");
        expect(projectAreaOf("editor/brand.json")).toBe("config");
        expect(projectAreaOf("editor/app-tags.json")).toBe("config");
        expect(projectAreaOf("editor/dlc.json")).toBe("config");
        expect(projectAreaOf("editor/save-schema.json")).toBe("config");
        expect(projectAreaOf("resources/icons/source/app.png")).toBe("config");
        expect(projectAreaOf("editor/something-a-later-studio-adds.json")).toBe("config");
    });
});

describe("an id that is a name every object answers to", () => {
    /** Names a plain object answers without holding: the first three reach `Object.prototype`. */
    const FORBIDDEN = ["__proto__", "constructor", "prototype"] as const;
    const INHERITED = ["toString", "hasOwnProperty"] as const;

    const SCENE = "00000000-0000-4000-8000-0000000000a1";
    const group = (id: string, childrenIds: string[] = []): StoryBlock => ({
        id, kind: "control", parentId: null, childrenIds, payload: { control: "sequence" },
    });
    const element = (id: string) => ({ id, type: "box", parentId: null, childrenIds: [], props: {} });
    const unit = { target: "x", sourceHash: "h", status: "translated" };

    function project(): KernelProjectView & { files: Map<string, unknown> } {
        const document = story();
        const first = document.chapters[0].sceneIds[0];
        const scene = { ...structuredClone(document.scenes[first]), id: SCENE };
        delete document.scenes[first];
        document.chapters[0].sceneIds = [SCENE];
        document.entrySceneId = SCENE;
        scene.blocks = { box: group("box", ["line"]), line: { ...dialogue("line", "alice"), parentId: "box" }, other: group("other") };
        scene.rootBlockIds = ["box", "other"];
        document.scenes[SCENE] = scene;
        return memory({
            [STORY_LIBRARY_FILE]: library(),
            [STORY_PATH]: document,
            "editor/services/character.json": { version: 1, characters: [{ profile: { id: "alice", name: "Alice" } }], groups: { g1: { id: "g1", name: "Cast" } } },
            "editor/localization/ja.json": { ...createEmptyLocalizationDocument("ja"), units: { t1: { ...unit } } },
            "editor/voice/ja.json": createEmptyVoiceDocument("ja"),
            "editor/localization/keys.json": { schemaVersion: 1, keys: { greeting: { sourceText: "Hello" } } },
            "editor/variables.json": { schemaVersion: VARIABLE_REGISTRY_SCHEMA_VERSION, entries: { v1: { id: "v1", name: "score" } } },
            "assets/assets.metadata.image.json": { a1: { id: "a1", type: "image", name: "bg" } },
            "assets/assets.groups.image.json": { f1: { id: "f1", name: "Backgrounds" } },
            "editor/ui/uidoc.json": {
                name: "Interface",
                elements: { e1: element("e1") },
                surfaces: [{ id: "s1", name: "Main", rootElementId: "e1" }],
                components: [{ id: "c1", name: "Card", rootElementId: "ce1", elements: { ce1: element("ce1") } }],
                structs: { st1: { id: "st1", fields: [] } },
                actions: { ac1: { id: "ac1", name: "Advance", bindings: [] } },
            },
            "editor/ui/uigraphs.json": {
                blueprintDocument: {
                    blueprints: { bp1: { id: "bp1", name: "Main", graphs: { events: { g1: { id: "g1", graph: { nodes: { n1: { id: "n1" } }, edges: [] } } }, functions: {} } } },
                    ownerRecords: { "surface:s1": { blueprintId: "bp1" } },
                },
            },
        });
    }

    /** One hostile operation per place an id is read or a record is filed, for `id`. */
    function operations(id: string): Array<{ name: string; files: boolean; opensFile?: true; run(view: KernelProjectView): void }> {
        const storyDoc = { doc: "story", storyId: STORY } as const;
        const at = (document: unknown, op: unknown, derived?: unknown) => (view: KernelProjectView) => {
            applyProjectOp(view, document as never, structuredClone(op) as never, { now: NOW }, derived as never);
        };
        const row = (blockId: string): StoryBlock => ({ ...dialogue(blockId, "alice") });
        const scene = { id, name: "Hostile", runtimeName: "hostile", rootBlockIds: [], blocks: {}, meta: { createdAt: NOW, updatedAt: NOW } };
        const ui = (parts: unknown) => at({ doc: "ui" }, { op: "write-ui", parts });
        const graphs = (parts: unknown) => at({ doc: "ui-graphs" }, { op: "write-ui-graphs", parts });
        const assets = { doc: "assets", assetType: "image" } as const;
        const folders = { doc: "asset-groups", category: "image" } as const;
        const bytes = { from: "trash" };
        return [
            // Looking a record up.
            { name: "insert-block into scene", files: false, run: at(storyDoc, { op: "insert-block", sceneId: id, block: row("new"), target: { parentId: null } }) },
            { name: "insert-block under parent", files: false, run: at(storyDoc, { op: "insert-block", sceneId: SCENE, block: row("new"), target: { parentId: id } }) },
            { name: "update-block", files: false, run: at(storyDoc, { op: "update-block", sceneId: SCENE, blockId: id, payload: row("x").payload }) },
            { name: "update-blocks scene", files: false, run: at(storyDoc, { op: "update-blocks", edits: [{ sceneId: id, blockId: "line", payload: row("x").payload }] }) },
            { name: "delete-block", files: false, run: at(storyDoc, { op: "delete-block", sceneId: SCENE, blockId: id }) },
            { name: "delete-blocks", files: false, run: at(storyDoc, { op: "delete-blocks", sceneId: SCENE, blockIds: [id] }) },
            { name: "move-block", files: false, run: at(storyDoc, { op: "move-block", sceneId: SCENE, blockId: id, target: { parentId: null } }) },
            { name: "move-block under a group", files: false, run: at(storyDoc, { op: "move-block", sceneId: SCENE, blockId: id, target: { parentId: "other" } }) },
            { name: "move-block to parent", files: false, run: at(storyDoc, { op: "move-block", sceneId: SCENE, blockId: "line", target: { parentId: id } }) },
            { name: "move-blocks", files: false, run: at(storyDoc, { op: "move-blocks", sceneId: SCENE, moves: [{ blockIds: [id], target: { parentId: null } }, { blockIds: ["line"], target: { parentId: id } }] }) },
            { name: "set-block-disabled", files: false, run: at(storyDoc, { op: "set-block-disabled", sceneId: SCENE, blockId: id, disabled: true }) },
            { name: "set-block-disabled scene", files: false, run: at(storyDoc, { op: "set-block-disabled", sceneId: id, blockId: "line", disabled: true }) },
            { name: "rename-scene", files: false, run: at(storyDoc, { op: "rename-scene", sceneId: id, name: "polluted" }) },
            { name: "update-scene", files: false, run: at(storyDoc, { op: "update-scene", sceneId: id, fields: { name: "polluted", runtimeName: "polluted", description: "polluted", defaultBackgroundAssetId: "polluted", bgm: { assetId: "polluted" } } }) },
            { name: "set-entry-scene", files: false, run: at(storyDoc, { op: "set-entry-scene", sceneId: id }) },
            { name: "delete-scene", files: false, run: at(storyDoc, { op: "delete-scene", sceneId: id }) },
            { name: "move-scene", files: false, run: at(storyDoc, { op: "move-scene", sceneId: id, chapterId: null, beforeSceneId: null }) },
            { name: "set-scene-snapshots", files: false, run: at(storyDoc, { op: "set-scene-snapshots", sceneId: id, snapshots: [{ id: "p", name: "polluted", values: {} }] }) },
            { name: "set-scene-layers", files: false, run: at(storyDoc, { op: "set-scene-layers", sceneId: id, layers: [{ id: "polluted", name: "polluted" }] }) },
            { name: "update-character", files: false, run: at({ doc: "characters" }, { op: "update-character", characterId: "alice", character: { profile: { id: "alice", name: "Alice" } } }) },
            { name: "rebind rows", files: false, run: at({ doc: "characters" }, { op: "create-character", character: { profile: { id: "alice", name: "Alice" } }, rebind: [{ storyId: STORY, sceneId: id, blockId: "line" }, { storyId: STORY, sceneId: SCENE, blockId: id }] }) },
            { name: "delete-character-group", files: false, run: at({ doc: "characters" }, { op: "delete-character-group", groupId: id }) },
            { name: "remove-key", files: false, run: at({ doc: "localization-keys" }, { op: "remove-key", name: id }) },
            { name: "update-variable", files: false, run: at({ doc: "variables" }, { op: "update-variable", variableId: id, entry: { id, name: "polluted" } }) },
            { name: "delete-variable", files: false, run: at({ doc: "variables" }, { op: "delete-variable", variableId: id }) },
            { name: "update-asset", files: false, run: at(assets, { op: "update-asset", assetType: "image", assetId: id, record: { id, name: "polluted" } }) },
            { name: "replace-asset-content", files: false, run: at(assets, { op: "replace-asset-content", assetType: "image", assetId: id, record: { id, name: "polluted" }, bytes }) },
            { name: "move-assets", files: false, run: at(assets, { op: "move-assets", assetType: "image", moves: [{ assetId: id, groupId: "polluted" }] }) },
            { name: "delete-assets", files: false, run: at(assets, { op: "delete-assets", assetType: "image", assetIds: [id] }) },
            { name: "delete-asset-folder", files: false, run: at(folders, { op: "delete-asset-folder", category: "image", folderId: id, recursive: true }) },
            // A section this kernel has never heard of gets its (empty) folder file, as it always has.
            { name: "folders of a section", files: false, opensFile: true, run: at({ doc: "asset-groups", category: id }, { op: "delete-asset-folder", category: id, folderId: "f1", recursive: true }) },
            { name: "ui order", files: false, run: ui({ surfaces: {}, surfaceOrder: ["s1", id], components: {}, componentOrder: ["c1", id] }) },
            { name: "ui component elements of", files: false, run: ui({ componentElements: { [id]: { x: element("x") } } }) },
            { name: "graphs of blueprint", files: false, run: graphs({ graphs: { [id]: { events: { g9: { slot: { id: "g9" }, nodes: { n: { id: "n" } } } } } } }) },

            // Filing a record.
            { name: "insert-block", files: true, run: at(storyDoc, { op: "insert-block", sceneId: SCENE, block: row(id), target: { parentId: null } }) },
            { name: "insert-blocks", files: true, run: at(storyDoc, { op: "insert-blocks", sceneId: SCENE, inserts: [{ block: row(id), target: { parentId: null } }] }) },
            { name: "create-scene", files: true, run: at(storyDoc, { op: "create-scene", scene, chapterId: null, beforeSceneId: null }) },
            { name: "create-chapter scenes", files: true, run: at(storyDoc, { op: "create-chapter", chapter: { id: `chapter-${id}`, name: "C", sceneIds: [id], meta: { createdAt: NOW, updatedAt: NOW } }, beforeChapterId: null, scenes: [scene], entry: id }) },
            { name: "set-character-group", files: true, run: at({ doc: "characters" }, { op: "set-character-group", groupId: id, group: { id, name: "polluted" }, members: ["alice"] }) },
            { name: "create-variable", files: true, run: at({ doc: "variables" }, { op: "create-variable", entry: { id, name: "polluted" } }) },
            { name: "create-assets", files: true, run: at(assets, { op: "create-assets", assetType: "image", creates: [{ record: { id, type: "image", name: "polluted" }, bytes }] }) },
            { name: "set-asset-folder", files: true, run: at(folders, { op: "set-asset-folder", category: "image", folderId: id, folder: { id, name: "polluted" } }) },
            { name: "restore-asset-folder", files: true, run: at(folders, { op: "restore-asset-folder", category: "image", folders: [{ id, name: "polluted" }], assets: [{ assetType: "image", record: { id, type: "image", name: "polluted" } }] }) },
            { name: "ui elements", files: true, run: ui({ elements: { [id]: element(id) } }) },
            { name: "ui component elements", files: true, run: ui({ componentElements: { c1: { [id]: element(id) } } }) },
            { name: "ui surfaces", files: true, run: ui({ surfaces: { [id]: { id, name: "polluted", rootElementId: "e1" } }, surfaceOrder: ["s1", id] }) },
            { name: "ui components", files: true, run: ui({ components: { [id]: { id, name: "polluted", rootElementId: "x" } }, componentOrder: ["c1", id] }) },
            { name: "ui structs", files: true, run: ui({ structs: { [id]: { id, fields: [] } } }) },
            { name: "ui actions", files: true, run: ui({ actions: { [id]: { id, name: "polluted", bindings: [] } } }) },
            { name: "blueprints", files: true, run: graphs({ blueprints: { [id]: { id, name: "polluted", graphs: {} } } }) },
            { name: "graph slots", files: true, run: graphs({ graphs: { bp1: { events: { [id]: { slot: { id }, nodes: { n: { id: "n" } } } }, functions: { [id]: { slot: { id } } } } } }) },
            { name: "graph nodes", files: true, run: graphs({ graphs: { bp1: { events: { g1: { nodes: { [id]: { id, polluted: true } } } } } } }) },
            { name: "blueprint owners", files: true, run: graphs({ owners: { [id]: { blueprintId: "polluted" } } }) },
        ];
    }

    const BUILT_INS: readonly object[] = [Object.prototype, Object, Function.prototype, Array.prototype];
    const globals = (): string[][] => BUILT_INS.map(target => Object.getOwnPropertyNames(target).sort());

    /** Every object a document holds, checked: a map keeps its prototype, and no built-in is filed in one. */
    function defects(value: unknown, path: string, found: string[]): string[] {
        if (value === Object.prototype || value === Object || typeof value === "function") {
            found.push(`${path} is a built-in`);
            return found;
        }
        if (value === null || typeof value !== "object") {
            return found;
        }
        const prototype = Object.getPrototypeOf(value);
        if (prototype !== (Array.isArray(value) ? Array.prototype : Object.prototype)) {
            found.push(`${path} had its prototype replaced`);
            return found;
        }
        for (const [key, child] of Object.entries(value)) {
            defects(child, `${path}/${key}`, found);
        }
        return found;
    }

    for (const id of [...FORBIDDEN, ...INHERITED]) {
        it(`names no record and reaches no built-in: ${id}`, () => {
            const untouched = globals();
            const untouchedText = JSON.stringify(untouched);
            const failures: string[] = [];
            for (const operation of operations(id)) {
                const view = project();
                const before = JSON.stringify([...view.files]);
                let threw = false;
                try {
                    operation.run(view);
                } catch {
                    threw = true;
                }
                const label = `${operation.name} (${id})`;
                if (JSON.stringify(globals()) !== untouchedText) {
                    failures.push(`${label} wrote onto a built-in`);
                    // Taken back off before anything else runs, so one failure is reported as one.
                    for (const [index, target] of BUILT_INS.entries()) {
                        for (const name of Object.getOwnPropertyNames(target)) {
                            if (!untouched[index]!.includes(name)) delete (target as Record<string, unknown>)[name];
                        }
                    }
                }
                for (const [path, document] of view.files) {
                    failures.push(...defects(document, path, []).map(defect => `${label}: ${defect}`));
                }
                const after = JSON.stringify([...view.files]);
                const forbidden = (FORBIDDEN as readonly string[]).includes(id);
                if ((!operation.files || forbidden) && !operation.opensFile && after !== before) {
                    // Nothing is there under such an id, and nothing is filed under a forbidden one.
                    failures.push(`${label} changed a document${threw ? " and then threw" : ""}`);
                }
                if (threw && after !== before) {
                    failures.push(`${label} threw with half of itself applied`);
                }
            }
            expect(failures).toEqual([]);
        });
    }

    it("files a translation or a take under any id at all, as an ordinary key", () => {
        // A unit's id is not Studio's to mint: it also arrives in a translator's exchange file, and
        // the editor keeps every one of them. Assigned, `__proto__` replaced the map's prototype
        // instead - the unit was in no file the server wrote, and every Studio held it.
        const translations = { doc: "localization", locale: "ja" } as const;
        const takes = { doc: "voice", locale: "ja" } as const;
        const take = { assetId: "v", sourceHash: "h", status: "linked" };
        const known = JSON.stringify(globals());
        for (const id of [...FORBIDDEN, ...INHERITED]) {
            for (const batch of [false, true]) {
                const view = project();
                applyProjectOp(view, translations, (batch
                    ? { op: "set-translations", locale: "ja", units: [{ unitId: id, unit: { ...unit } }] }
                    : { op: "set-translation", locale: "ja", unitId: id, unit: { ...unit } }) as never, { now: NOW });
                applyProjectOp(view, takes, (batch
                    ? { op: "set-takes", locale: "ja", units: [{ unitId: id, unit: { ...take } }] }
                    : { op: "set-take", locale: "ja", unitId: id, unit: { ...take } }) as never, { now: NOW });
                for (const [path, filed] of [["editor/localization/ja.json", unit], ["editor/voice/ja.json", take]] as const) {
                    const units = (view.get(path) as { units: Record<string, unknown> }).units;
                    expect(Object.getOwnPropertyDescriptor(units, id)?.value).toEqual(filed);
                    expect(Object.getPrototypeOf(units)).toBe(Object.prototype);
                    // And it is in the file, which is where the one under `__proto__` used to be missing.
                    const written = JSON.parse(serializeProjectFile(path, view.get(path))) as { units: object };
                    expect(Object.hasOwn(written.units, id)).toBe(true);
                }
                applyProjectOp(view, translations, { op: "set-translation", locale: "ja", unitId: id, unit: null } as never, { now: NOW });
                expect(Object.keys((view.get("editor/localization/ja.json") as { units: object }).units)).toEqual(["t1"]);
            }
            // What a paste derives is adopted the same way.
            const view = project();
            applyProjectOp(view, { doc: "variables" }, { op: "delete-variable", variableId: "nobody" }, { now: NOW }, structuredClone({ translations: { ja: { [id]: unit } }, voice: { ja: { [id]: take } } }) as never);
            for (const path of ["editor/localization/ja.json", "editor/voice/ja.json"]) {
                const units = (view.get(path) as { units: Record<string, unknown> }).units;
                expect(Object.hasOwn(units, id)).toBe(true);
                expect(Object.getPrototypeOf(units)).toBe(Object.prototype);
            }
        }
        expect(JSON.stringify(globals())).toBe(known);
    });

    it("still files a record under an ordinary word an object happens to inherit", () => {
        // `toString` is not a name anything is refused under: it is an ordinary own key once filed.
        const view = project();
        applyProjectOp(view, { doc: "variables" }, { op: "create-variable", entry: { id: "toString", name: "n" } } as never, { now: NOW });
        expect(Object.hasOwn((view.get("editor/variables.json") as { entries: object }).entries, "toString")).toBe(true);
        expect(applyProjectOp(view, { doc: "variables" }, { op: "delete-variable", variableId: "toString" }, { now: NOW }).changed).toBe(true);
        expect(Object.hasOwn((view.get("editor/variables.json") as { entries: object }).entries, "toString")).toBe(false);
    });

    it("takes a named key called constructor, which is a name an author may give one", () => {
        const view = project();
        const doc = { doc: "localization-keys" } as const;
        for (const name of ["constructor", "prototype"]) {
            expect(applyProjectOp(view, doc, { op: "set-key", name, definition: { sourceText: "word" } }, { now: NOW }).changed).toBe(true);
            const keys = (view.get("editor/localization/keys.json") as { keys: Record<string, unknown> }).keys;
            expect(Object.getOwnPropertyDescriptor(keys, name)?.value).toEqual({ sourceText: "word" });
            expect(Object.getPrototypeOf(keys)).toBe(Object.prototype);
        }
        // One that is not a key name at all is not filed, whatever it is.
        const before = JSON.stringify(view.get("editor/localization/keys.json"));
        for (const name of ["__proto__", "", "a b", "../x", 7]) {
            applyProjectOp(view, doc, { op: "set-key", name, definition: { sourceText: "polluted" } } as never, { now: NOW });
        }
        expect(JSON.stringify(view.get("editor/localization/keys.json"))).toBe(before);
        expect(Object.getPrototypeOf((view.get("editor/localization/keys.json") as { keys: object }).keys)).toBe(Object.prototype);
    });
});

describe("a path another machine names", () => {
    const UI = "editor/ui/uidoc.json";

    it("is a team file only in the one spelling every machine reads alike", () => {
        for (const path of ["scripts/main.ts", "runtimes/puppet/live2d/index.js", "editor/save-schema.json", "editor/localization/zh-CN.json", UI]) {
            expect(isTeamFilePath(path), path).toBe(true);
        }
        for (const path of [
            ".NLStudio/team/inbox/x",
            ".Lore/config.toml",
            ".GIT/hooks/pre-commit",
            "scripts/Node_Modules/x/index.js",
            "scripts/main.ts:hidden",
            "C:project.json",
            ".lore./config.toml",
            "scripts/main.ts ",
            "LORE~1/config.toml",
            "NLSTUD~1/team/x",
            "scripts/nul.ts",
            "AUX",
            "scripts/a\u0000b.ts",
            // Spellings that used to be answered with an exception rather than a no.
            "./scripts/main.ts",
            "scripts//main.ts",
            "scripts/",
            "",
        ]) {
            expect(isTeamFilePath(path), JSON.stringify(path)).toBe(false);
            expect(isWholeFilePath(path), JSON.stringify(path)).toBe(false);
        }
    });

    it("is not an ordinary file when only its case tells it from a document or a reserved file", () => {
        // On Windows and macOS each of these IS the file it is spelled after. Classed as an ordinary
        // file of the configuration, one of them let a member who may edit the configuration put a
        // whole interface document, a story or the repository's ignore file in place.
        for (const [alias, area] of [
            ["Editor/UI/uidoc.json", "ui"],
            ["editor/ui/UIDOC.JSON", "ui"],
            ["editor/ui/UIGraphs.json", "ui"],
            [`Editor/Story/Stories/${STORY}/storydoc.json`, "story"],
            [`editor/story/stories/${STORY}/StoryDoc.json`, "story"],
            ["editor/story/Index.json", "story"],
            ["Editor/variables.json", "story"],
            ["editor/Services/character.json", "characters"],
            ["Assets/assets.metadata.image.json", "assets"],
            ["assets/Assets.Groups.image.json", "assets"],
            ["editor/Localization/ja.json", "localization"],
            ["editor/localization/KEYS.json", "localization"],
            ["Editor/voice/ja.json", "localization"],
            ["editor/Dictionary.json", "localization"],
        ] as const) {
            expect(isTeamFilePath(alias), alias).toBe(false);
            expect(isWholeFilePath(alias), alias).toBe(false);
            expect(isProjectDocumentPath(alias), alias).toBe(false);
            expect(projectAreaOf(alias), alias).toBe(area);
        }
        for (const reserved of [".LoreIgnore", ".LOREIGNORE", "Editor/story-comments.json", "editor/Story-Comments.json"]) {
            expect(isTeamFilePath(reserved), reserved).toBe(false);
            expect(isWholeFilePath(reserved), reserved).toBe(false);
        }
    });

    it("is filed under the area of the folder it lands in, whatever case names that folder", () => {
        expect(projectAreaOf("Assets/content/ab/cd/sprite.png")).toBe("assets");
        expect(projectAreaOf("Editor/Story/animations/a.json")).toBe("story");
        expect(projectAreaOf("EDITOR/UI/notes.txt")).toBe("ui");
        expect(projectAreaOf("Editor/Transform-Presets.json")).toBe("story");
        expect(projectAreaOf("editor/Voice/takes.csv")).toBe("localization");
        expect(projectAreaOf("Scripts/main.ts")).toBe("config");
    });

    it("answers for any string at all without throwing", () => {
        for (const path of ["", "/", "//", ".", "..", "a//b", "a/./b", "a/", "C:/x", "\\server\share", " ", "\u0000"]) {
            expect(() => isTeamFilePath(path)).not.toThrow();
            expect(() => isWholeFilePath(path)).not.toThrow();
            expect(() => isProjectDocumentPath(path)).not.toThrow();
            expect(() => projectAreaOf(path)).not.toThrow();
            expect(isProjectDocumentPath(path), JSON.stringify(path)).toBe(false);
        }
        // A document is a document in its own spelling only.
        expect(isProjectDocumentPath(UI)).toBe(true);
        expect(isProjectDocumentPath("editor\\ui\\uidoc.json")).toBe(false);
        // A language whose code Windows keeps for a device is still that language's document: the
        // rule for whole files is not asked of an address the kernel builds itself.
        expect(isProjectDocumentPath("editor/localization/con.json")).toBe(true);
        expect(isTeamFilePath("editor/localization/con.json")).toBe(false);
    });
});
