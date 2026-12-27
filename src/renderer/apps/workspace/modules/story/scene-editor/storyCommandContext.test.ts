import { afterEach, describe, expect, it } from "vitest";
import type { StoryActionPayload, StoryBlock, StoryDocument } from "@shared/types/story";
import { STORY_DOCUMENT_SCHEMA_VERSION } from "@shared/types/story";
import { BUILTIN_AUDIO_TRACKS } from "@shared/types/audioTrack";
import { commandI18nStore, i18nStore } from "@/lib/i18n";
import { LOCALIZED_COMMANDS_DEFAULT } from "@/lib/settings/commandLanguageOptions";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import { Character } from "@/lib/workspace/services/character/Character";
import { CharacterProfile } from "@/lib/workspace/services/character/CharacterProfile";
import { buildStoryCommandContext, listPuppetCharacterIds } from "./storyCommandContext";
import { getCommandCandidates } from "./storyCommandCandidates";
import { getCommandCursor } from "./storyCommandCursor";
import { parseCommandLine } from "./storyCommandParser";
import { resolveCommandLine } from "./storyCommandResolution";

/** One action block per line, in root order - enough to exercise the stage-object collection. */
function documentWith(payloads: Record<string, StoryActionPayload>): StoryDocument {
    const blocks: Record<string, StoryBlock> = {};
    const rootBlockIds: string[] = [];
    for (const [id, payload] of Object.entries(payloads)) {
        blocks[id] = { id, kind: "action", parentId: null, childrenIds: [], payload };
        rootBlockIds.push(id);
    }
    return {
        schemaVersion: STORY_DOCUMENT_SCHEMA_VERSION,
        id: "story-1",
        name: "Story",
        chapters: [{ id: "chapter-1", name: "Chapter", sceneIds: ["scene-1"] }],
        scenes: { "scene-1": { id: "scene-1", name: "Scene", runtimeName: "scene", rootBlockIds, blocks } },
    };
}

describe("buildStoryCommandContext - stage objects", () => {
    it("collects the named objects an author can reference, per kind", () => {
        const document = documentWith({
            b1: { action: "image", operation: "create", objectName: "hero", assetId: "img-1" },
            b2: { action: "text", operation: "create", objectName: "title", text: "Hi" },
            b4: { action: "video", operation: "play", objectName: "clip", assetId: "vid-1" },
            b5: { action: "audio", operation: "playSound", objectName: "music", assetId: "aud-1" },
            b6: { action: "vfx", operation: "create", objectName: "rain", assetId: "vid-2" },
        });
        // A layer is declared by the scene, not by a row.
        document.scenes["scene-1"].layers = [{ kind: "custom", id: "b3", name: "fx" }, { kind: "displayable" }, { kind: "background" }];

        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
        });

        // This is what makes `/show`, `/swap`, `/stop` a pick rather than a guess - image/text/layer
        // via the shared displayable collector; video, audio and vfx are scanned off the blocks,
        // since none of the three is a Displayable and the shared collector does not know them.
        expect(context.stageObjects.image).toEqual(["hero"]);
        expect(context.stageObjects.text).toEqual(["title"]);
        expect(context.stageObjects.layer).toEqual(["fx"]);
        expect(context.stageObjects.video).toEqual(["clip"]);
        expect(context.stageObjects.audio).toEqual(["music"]);
        expect(context.stageObjects.vfx).toEqual(["rain"]);
    });

    it("does not offer an ambience overlay another scene started", () => {
        // An overlay leaves the stage with the scene that started it, like every other kind here, so
        // the scene the author is standing in has no rain unless it starts its own.
        const document = documentWith({
            b1: { action: "image", operation: "create", objectName: "hero", assetId: "img-1" },
            b2: { action: "vfx", operation: "create", objectName: "petals", assetId: "vid-1" },
        });
        document.scenes["scene-2"] = {
            id: "scene-2",
            name: "Second",
            runtimeName: "second",
            rootBlockIds: ["c1"],
            blocks: {
                c1: {
                    id: "c1", kind: "action", parentId: null, childrenIds: [],
                    payload: { action: "vfx", operation: "create", objectName: "rain", assetId: "vid-9" },
                },
            },
        };

        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
        });

        expect(context.stageObjects.vfx).toEqual(["petals"]);
        expect(context.stageObjects.image).toEqual(["hero"]);
    });

    it("is empty, not undefined, when there is no scene", () => {
        const context = buildStoryCommandContext({ assets: undefined, characters: [], document: null, sceneId: null, scene: null });
        expect(context.stageObjects).toEqual({ image: [], text: [], layer: [], video: [], audio: [], vfx: [] });
    });

    it("names the row that declares each object, and only a row that declares one", () => {
        const document = documentWith({
            b1: { action: "image", operation: "show", objectName: "poster" },
            b2: { action: "image", operation: "create", objectName: "hero", assetId: "img-1" },
            b3: { action: "video", operation: "play", objectName: "Clip", assetId: "vid-1" },
            b4: { action: "audio", operation: "playSound", objectName: "music", assetId: "aud-1" },
            b5: { action: "audio", operation: "setVolume", objectName: "ambience", volume: 0.5 },
        });

        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
        });

        // Neither `poster` nor `ambience` has a declaration to bind to. Image candidates also
        // exclude the undeclared `poster`, which the runtime cannot look up.
        expect(context.stageObjectSources).toEqual({
            image: { hero: "b2" },
            text: {},
            layer: {},
            video: { clip: "b3" },
            audio: { music: "b4" },
            vfx: {},
        });
        expect(context.stageObjects.image).toEqual(["hero"]);
    });

    it("offers an image that a show row declares with its own asset", () => {
        const document = documentWith({
            b1: { action: "image", operation: "show", objectName: "poster", assetId: "img-1" },
        });
        const context = buildStoryCommandContext({
            assets: undefined, characters: [], document, sceneId: "scene-1", scene: document.scenes["scene-1"],
        });

        expect(context.stageObjects.image).toEqual(["poster"]);
        expect(context.stageObjectSources?.image).toEqual({ poster: "b1" });
    });

    it("indexes characters by id, and carries the stage key their entrance derives", () => {
        const document = documentWith({
            b1: { action: "character", operation: "enter", characterId: "c1", objectName: "Alice" },
            // No stage name: the portrait is registered under the character id, and nothing but this
            // table can say so - the cast name a line is matched on cannot be turned back into it.
            b2: { action: "character", operation: "enter", characterId: "c2" },
            // Not an entrance, so not a declaration: it addresses a portrait it did not create.
            b3: { action: "character", operation: "expression", characterId: "c3", pose: "p1" },
            b4: { action: "character", operation: "enter", characterId: "c1", objectName: "Alice again" },
        });

        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
        });

        // A separate table from `stageObjectSources`, keyed by an id the project owns rather than by
        // a stage name - and first entrance wins, the same rule the stage-object scan follows.
        expect(context.characterSources).toEqual({
            c1: { blockId: "b1", name: "Alice" },
            c2: { blockId: "b2", name: "c2" },
        });
    });
});

describe("buildStoryCommandContext - variables", () => {
    /**
     * Both project scopes are two-surface. The persistent arm has always merged the registry with the
     * story rows; the saved arm read only the document, so a `/set` naming a registry-declared saved
     * variable reported "unknown variable" for a variable the compiler resolves perfectly well - and
     * after the declaration migration that is every saved variable in the project.
     *
     * The two ARE addressed differently on purpose: saved by entry id, persistent by storage key.
     */
    it("offers registry-declared saved variables, addressed by entry id", () => {
        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document: null,
            sceneId: null,
            scene: null,
            savedVariables: [
                { id: "sv-1", name: "Affection", scope: "saved", valueType: "number", storageKey: "sk-1", defaultValue: 0 },
            ],
            persistentVariables: [
                { id: "pv-1", name: "Playthroughs", scope: "persistent", valueType: "number", storageKey: "pk-1" },
            ],
        });

        expect(context.variables).toEqual([
            { name: "Affection", ref: { scope: "saved", variableId: "sv-1" }, valueType: "number", defaultValue: 0 },
            { name: "Playthroughs", ref: { scope: "persistent", variableId: "pk-1" }, valueType: "number", defaultValue: undefined },
        ]);
    });
});

describe("buildStoryCommandContext - audio tracks", () => {
    afterEach(() => {
        commandI18nStore.setPreference(LOCALIZED_COMMANDS_DEFAULT);
        i18nStore.setLocale("en");
    });

    const tracks = [
        ...BUILTIN_AUDIO_TRACKS,
        { id: "t_narra", name: "Narra", parentId: "voice", volume: 1, loop: false },
    ];

    function contextIn(locale: "en" | "zh") {
        i18nStore.setLocale(locale);
        const document = documentWith({});
        return buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
            audioTracks: tracks,
        });
    }

    it("offers a seeded track by the command language's word, and still answers to its stored name", () => {
        const context = contextIn("zh");
        expect(context.audioTracks.map(track => track.name)).toEqual(["音乐", "音效", "语音", "Narra"]);

        // A line typed before the words changed keeps naming the same track, and so does the new word.
        for (const word of ["Music", "音乐"]) {
            const line = parseCommandLine(`/bgm theme track=${word}`);
            if (line.kind !== "command") {
                throw new Error("not a command");
            }
            const resolved = resolveCommandLine(line, { ...context, audio: [{ id: "a1", name: "theme" }] });
            expect(resolved.issues).toEqual([]);
            expect(resolved.args.track).toEqual({ kind: "audioTrack", trackId: "bgm" });
        }
    });

    it("keeps a renamed seeded track's own name, and adds nothing in English", () => {
        expect(contextIn("en").audioTracks.map(track => [track.name, track.aliases])).toEqual([
            ["Music", undefined], ["SFX", undefined], ["Voice", undefined], ["Narra", undefined],
        ]);
        i18nStore.setLocale("zh");
        const document = documentWith({});
        const renamed = buildStoryCommandContext({
            assets: undefined,
            characters: [],
            document,
            sceneId: "scene-1",
            scene: document.scenes["scene-1"],
            audioTracks: tracks.map(track => (track.id === "bgm" ? { ...track, name: "Score" } : track)),
        });
        expect(renamed.audioTracks[0]).toEqual({ id: "bgm", name: "Score" });
    });
});

/**
 * Who counts as a puppet, read off real characters rather than off a hand-written context.
 *
 * Every command-line test downstream of here is handed `puppetCharacterIds` ready-made, so none of
 * them could see that the scene editor was building its own list with `getKind() === "puppet"` - and
 * that a Live2D character, whose kind is `live2d`, was never on it. Her model was never described,
 * and `/motion Hiyori` offered nothing although the model had ten motions to give.
 */
describe("buildStoryCommandContext - a layered character's layer pictures", () => {
    /**
     * PSD-imported layers are ordinary image assets, and `/show` listed 美绪's body and face layers
     * beside the backgrounds - an invitation to put one layer on the stage as a picture.
     */
    it("leaves them out of /show's list, and still resolves one named", () => {
        const mio = Character.fromJSON({ profile: CharacterProfile.create("mio", "Mio", "layered").toJSON() });
        const appearance = mio.profile.appearance;
        const axis = appearance.createAxis("Face")!;
        const body = appearance.createLayer("Body")!;
        appearance.setLayerAsset(body.id, "layer-body");
        const face = appearance.createLayer("Face", axis.id)!;
        const tag = appearance.createTag(axis.id, "Smile")!;
        appearance.setLayerOption(face.id, tag.id, "layer-face");
        const asset = (id: string, name: string) => ({ id, name, type: AssetType.Image });
        const context = buildStoryCommandContext({
            assets: { [AssetType.Image]: {
                "layer-body": asset("layer-body", "mio-body"),
                "layer-face": asset("layer-face", "mio-face"),
                classroom: asset("classroom", "classroom"),
            } } as never,
            characters: [mio],
            document: null,
            sceneId: null,
            scene: null,
        });
        const offered = getCommandCandidates(getCommandCursor("/show ", 6), context, {}).map(candidate => candidate.value);
        expect(offered).toContain("classroom");
        expect(offered).not.toContain("mio-body");
        expect(offered).not.toContain("mio-face");
        // Still a name the line answers to.
        expect(resolveCommandLine(parseCommandLine("/show mio-body"), context).issues).toEqual([]);
    });
});

describe("buildStoryCommandContext - runtime-drawn characters", () => {
    function characterOf(id: string, name: string, kind: Parameters<typeof CharacterProfile.create>[2]): Character {
        return Character.fromJSON({ profile: CharacterProfile.create(id, name, kind).toJSON() });
    }

    it("counts every runtime-drawn kind as a puppet, not only the one spelled `puppet`", () => {
        const cast = [
            characterOf("c-preset", "Alice", "preset"),
            characterOf("c-live2d", "Hiyori", "live2d"),
            characterOf("c-layered", "Mio", "layered"),
            characterOf("c-spine", "Doll", "spine"),
            characterOf("c-puppet", "Robot", "puppet"),
        ];
        expect(listPuppetCharacterIds(cast)).toEqual(["c-live2d", "c-spine", "c-puppet"]);
        expect(buildStoryCommandContext({
            assets: undefined,
            characters: cast,
            document: null,
            sceneId: null,
            scene: null,
        }).puppetCharacterIds).toEqual(["c-live2d", "c-spine", "c-puppet"]);
    });

    it("offers a Live2D character's own motions on `/motion` once her model has described itself", () => {
        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [characterOf("hiyori", "Hiyori", "live2d")],
            document: null,
            sceneId: null,
            scene: null,
            puppetByCharacterId: {
                hiyori: { motions: ["Idle_0", "Idle_6", "TapBody_0"], expressions: [], skins: [], params: [] },
            },
        });
        expect(context.puppetByCharacterId.hiyori?.motions).toEqual(["Idle_0", "Idle_6", "TapBody_0"]);

        const line = parseCommandLine("/motion Hiyori");
        if (line.kind !== "command") {
            throw new Error("not a command");
        }
        const resolved = resolveCommandLine(line, context);
        expect(resolved.issues).toEqual([]);
        const typed = "/motion Hiyori ";
        const candidates = getCommandCandidates(getCommandCursor(typed, typed.length), context, resolved.args);
        expect(candidates.map(candidate => candidate.value)).toEqual(["Idle_0", "Idle_6", "TapBody_0"]);
    });

    /**
     * A Live2D motion's name is `<group>_<index>`, which says nothing about the motion; the list
     * shows the file's name where Studio could read one, and still inserts the name a row stores.
     */
    it("lists a motion by its file's name with the motion's own beside it, and inserts the motion's", () => {
        const context = buildStoryCommandContext({
            assets: undefined,
            characters: [characterOf("hiyori", "Hiyori", "live2d")],
            document: null,
            sceneId: null,
            scene: null,
            puppetByCharacterId: {
                hiyori: {
                    motions: ["Idle_0", "Idle_3", "TapBody_0", "Flick_0"],
                    motionLabels: { Idle_0: "Hiyori m01", Idle_3: "Hiyori m05", TapBody_0: "Hiyori m04" },
                    expressions: [],
                    skins: [],
                    params: [],
                },
            },
        });
        const offered = (typed: string) => {
            const line = parseCommandLine(typed.trimEnd());
            if (line.kind !== "command") {
                throw new Error("not a command");
            }
            const resolved = resolveCommandLine(line, context);
            return getCommandCandidates(getCommandCursor(typed, typed.length), context, resolved.args)
                .map(candidate => ({ value: candidate.value, label: candidate.label, detail: candidate.detail }));
        };

        expect(offered("/motion Hiyori ")).toEqual([
            { value: "Idle_0", label: "Hiyori m01", detail: "Idle_0" },
            { value: "Idle_3", label: "Hiyori m05", detail: "Idle_3" },
            { value: "TapBody_0", label: "Hiyori m04", detail: "TapBody_0" },
            // A motion with no label is listed by its name, as before.
            { value: "Flick_0", label: "Flick_0", detail: undefined },
        ]);
        // Typed as the file or as the motion, the same one is found.
        expect(offered("/motion Hiyori m05").map(candidate => candidate.value)).toEqual(["Idle_3"]);
        expect(offered("/motion Hiyori Tap").map(candidate => candidate.value)).toEqual(["TapBody_0"]);
    });
});

describe("a character's aliases on a command line", () => {
    function castMember(id: string, name: string, ...aliases: string[]): Character {
        const profile = CharacterProfile.create(id, name);
        aliases.forEach(alias => profile.addNickname(alias));
        return Character.fromJSON({ profile: profile.toJSON() });
    }

    /** 饼姐 is one character's alias, 小编 two characters', and 主编 one's alias and another's name. */
    const ALIASED_CAST = [castMember("editor", "责编", "饼姐", "小编", "主编"), castMember("intern", "实习生", "小编"), castMember("chief", "主编")];
    const context = buildStoryCommandContext({ assets: undefined, characters: ALIASED_CAST, document: null, sceneId: null, scene: null });
    const resolve = (line: string) => resolveCommandLine(parseCommandLine(line), context);
    const candidates = (line: string) => getCommandCandidates(getCommandCursor(line, line.length), context).map(item => [item.label, item.detail ?? null]);

    it("name the speaker of a line, after names, and refuse one that is shared", () => {
        expect(resolve("/say 饼姐 开会了").args.character).toEqual({ kind: "character", characterId: "editor" });
        expect(resolve("/say 主编 散会").args.character).toEqual({ kind: "character", characterId: "chief" });
        expect(resolve("/say 小编 收到").issues.map(issue => issue.code)).toEqual(["ambiguousName"]);
        expect(resolve("/say 路人 散会").args.character).toEqual({ kind: "speakerName", speakerName: "路人" });
    });

    it("name whom a command acts on, unless something on stage goes by that name", () => {
        expect(resolve("/hide 饼姐").args.target).toMatchObject({ kind: "target", target: { type: "character", characterId: "editor", name: "责编" } });
        expect(resolve("/hide 小编").issues.map(issue => issue.code)).toContain("ambiguousName");
        const document = documentWith({ b1: { action: "image", operation: "create", objectName: "饼姐", assetId: "img-1" } });
        const staged = buildStoryCommandContext({ assets: undefined, characters: ALIASED_CAST, document, sceneId: "scene-1", scene: document.scenes["scene-1"] });
        expect(resolveCommandLine(parseCommandLine("/hide 饼姐"), staged).args.target).toMatchObject({ target: { type: "stageObject", objectKind: "image", name: "饼姐" } });
    });

    it("list the character by name, with the alias beside it", () => {
        expect(candidates("/say 饼")[0]).toEqual(["责编", "饼姐"]);
        expect(candidates("/hide 饼")[0]).toEqual(["责编", "饼姐"]);
    });
});
