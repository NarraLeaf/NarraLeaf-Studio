import { afterEach, describe, expect, it } from "vitest";
import { commandI18nStore, i18nStore, translate, translateCommand } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n";
import { LOCALIZED_COMMANDS_DEFAULT } from "@/lib/settings/commandLanguageOptions";
import type { StoryBlock, StoryDocument, StoryScene } from "@shared/types/story";
import {
    describeStoryBlock,
    getStoryContainerHeaderInfo,
    projectStoryRow,
    storyBlockBadge,
    storyContainerChain,
    storyRowAccentColor,
    storyRowSentence,
    storyRowSpeaker,
    storyConditionSummary,
    storyTextSegmentPlain,
    type StoryRowLookups,
} from "./storyRowProjection";

const bare: StoryRowLookups = { character: () => null };

function withCharacters(names: Record<string, string>): StoryRowLookups {
    return { character: id => (names[id] ? { name: names[id] } : null) };
}

function action(payload: Extract<StoryBlock, { kind: "action" }>["payload"], id = "b"): StoryBlock {
    return { id, kind: "action", parentId: null, childrenIds: [], payload };
}

function control(payload: Extract<StoryBlock, { kind: "control" }>["payload"], id = "c"): StoryBlock {
    return { id, kind: "control", parentId: null, childrenIds: [], payload };
}

function narration(text: string, id = "n"): StoryBlock {
    return {
        id, kind: "nodeAction", parentId: null, childrenIds: [],
        payload: { action: "narration", text: { textId: `t-${id}`, value: text, role: "narration" } },
    };
}

afterEach(() => {
    commandI18nStore.setPreference(LOCALIZED_COMMANDS_DEFAULT);
    i18nStore.setLocale("en");
});

describe("the verb a row reads back", () => {
    /**
     * The seam this closes: the row named the payload's *operation* out of a vocabulary of its own, so
     * an author who typed 显示 read 入场 back. The word a row says is now the word its command is
     * called, in the COMMAND language - the same string the menu, the manual and the parser share.
     */
    it("says the command's own name, in the command language", () => {
        const enter = action({ action: "character", operation: "enter", characterId: "c1" });
        const exit = action({ action: "character", operation: "exit", characterId: "c1" });
        i18nStore.setLocale("zh");
        expect(storyRowSentence(enter, withCharacters({ c1: "Nattou" }))).toBe("显示 Nattou");
        expect(storyRowSentence(exit, withCharacters({ c1: "Nattou" }))).toBe("隐藏 Nattou");
    });

    it("is vocabulary, so it follows the command language and not the interface", () => {
        const enter = action({ action: "character", operation: "enter", characterId: "c1" });
        i18nStore.setLocale("zh");
        commandI18nStore.setPreference(false);
        // A Chinese interface with an English vocabulary: the row reads back what this author types.
        expect(storyRowSentence(enter, withCharacters({ c1: "Nattou" }))).toBe("Show Nattou");
    });

    it("names the command for every action that has one, not the raw enum", () => {
        i18nStore.setLocale("zh");
        // These four used to interpolate `payload.operation` straight into the sentence, so a Chinese
        // author read "setBgm piano" and "show Sign".
        expect(storyRowSentence(action({ action: "image", operation: "show", objectName: "Sign" }), bare)).toContain("显示");
        expect(storyRowSentence(action({ action: "video", operation: "play", objectName: "Intro" }), bare)).toContain("播放");
        expect(storyRowSentence(action({ action: "audio", operation: "setBgm", objectName: "Piano" }), bare)).toContain("背景音乐");
        expect(storyRowSentence(action({ action: "layer", operation: "show", objectName: "Fog" }), bare)).toContain("图层");
    });
});

describe("storyRowSentence — the sentence the editor shows", () => {
    it("names a character entrance rather than printing its enums", () => {
        const block = action({ action: "character", operation: "enter", characterId: "c1" });
        // The old debug projection said `character enter · character` here. The word is the
        // COMMAND's name, not the payload operation's: the author typed `/show`, so the row says Show.
        expect(storyRowSentence(block, withCharacters({ c1: "Nattou" }))).toBe("Show Nattou");
    });

    it("resolves a background's asset id to its name, and keeps the quick-param token in the line", () => {
        const block = action({
            action: "setBackground",
            assetId: "asset-1",
            transition: { kind: "dissolve", durationMs: 5000 },
        });
        const lookups: StoryRowLookups = { ...bare, assetName: id => (id === "asset-1" ? "outside_s.jpg" : null) };
        expect(storyRowSentence(block, lookups)).toBe("Set background outside_s.jpg d 5s");
    });

    it("names the Story Motion a camera row is driving, and degrades to the operation without a table", () => {
        // Several `/camera motion` rows in one scene are otherwise all just "Motion". The Dev Mode
        // timeline is the caller with no motion table, and it must still read as a camera row rather
        // than printing a uuid.
        const block = action({
            action: "camera",
            operation: "transform",
            transform: { mode: "animation", animationId: "anim-1" },
        });
        expect(storyRowSentence(block, { ...bare, motionName: id => (id === "anim-1" ? "Camera Shake" : null) }))
            .toBe("Motion Camera Shake");
        expect(storyRowSentence(block, bare)).toBe("Motion");
        expect(storyRowSentence(block, { ...bare, motionName: () => null })).toBe("Motion");
        // An unbound motion row has nothing to name, table or not.
        expect(storyRowSentence(action({ action: "camera", operation: "transform", transform: { mode: "animation" } }), { ...bare, motionName: () => "x" }))
            .toBe("Motion");
    });

    it("says what a layer row does to its layer, and where a z-index row moves it", () => {
        expect(describeStoryBlock(action({ action: "layer", operation: "hide", objectName: "Fog" }), bare)).toBe("Hide layer Fog");
        expect(describeStoryBlock(action({ action: "layer", operation: "setZIndex", objectName: "Fog", zIndex: 3 }), bare)).toBe("Layer Fog to z-index 3");
        i18nStore.setLocale("zh");
        expect(describeStoryBlock(action({ action: "layer", operation: "setZIndex", objectName: "Fog", zIndex: 3 }), bare)).toBe("图层 Fog 层级改为 3");
    });

    it("names a blueprint row by its blueprint, and only by its kind when there is nothing to say", () => {
        const row = (blueprintId: string) => action({ action: "blueprint", blueprintId });
        const lookups: StoryRowLookups = { ...bare, blueprintName: id => ({ a: "Confirm sound", b: "Back sound" } as Record<string, string>)[id] ?? null };
        expect(describeStoryBlock(row("a"), lookups)).toBe("Blueprint Confirm sound");
        expect(describeStoryBlock(row("b"), lookups)).toBe("Blueprint Back sound");
        expect(describeStoryBlock(row("c"), lookups)).toBe("Blueprint");
        // No blueprint yet, or no table to ask: the kind, never the id.
        expect(describeStoryBlock(row(""), lookups)).toBe("Blueprint");
        expect(describeStoryBlock(row("a"), bare)).toBe("Blueprint");
        i18nStore.setLocale("zh");
        expect(describeStoryBlock(row("a"), lookups)).toBe("蓝图 Confirm sound");
    });

    it("falls back to the id when the caller has no asset table, and says so when the table misses", () => {
        const block = action({ action: "setBackground", assetId: "asset-1" });
        expect(storyRowSentence(block, bare)).toBe("Set background asset-1");
        expect(storyRowSentence(block, { ...bare, assetName: () => null })).toBe("Set background Missing image");
    });

    it("keeps an inline value chip in the line instead of dropping it with the plain text", () => {
        const declaration: StoryBlock = {
            id: "decl", kind: "declaration", parentId: null, childrenIds: [],
            payload: { scope: "scene", name: "a", valueType: "number", defaultValue: 0, storageKey: "a" },
        };
        const line: StoryBlock = {
            id: "line", kind: "nodeAction", parentId: null, childrenIds: [],
            payload: {
                action: "narration",
                text: {
                    textId: "t", role: "narration", value: "OK ",
                    rich: [
                        { text: "OK " },
                        { interpolation: { kind: "variable", target: { scope: "scene", variableId: "decl" } } },
                    ],
                },
            },
        };
        const scene: StoryScene = {
            id: "s1", name: "First Day", runtimeName: "first",
            rootBlockIds: ["decl", "line"],
            blocks: { decl: declaration, line },
        };
        const document = { id: "story", scenes: { s1: scene } } as unknown as StoryDocument;
        expect(storyRowSentence(line, { ...bare, scene, scenes: document.scenes, document })).toBe("OK a");
    });

    it("shows a pause chip as its seconds and a click pause as nothing, exactly like the chip", () => {
        const segment = {
            textId: "t", role: "narration" as const, value: "ab",
            rich: [{ text: "a" }, { pause: 1500 }, { pause: true as const }, { text: "b" }],
        };
        // `1.5s` is what `createPauseChip` writes into the chip; a click pause's chip is icon-only.
        expect(storyTextSegmentPlain(segment, bare)).toBe("a1.5sb");
    });

    it("names the appearance an inline event switches to, and never falls back to its id", () => {
        const segment = {
            textId: "t", role: "dialogue" as const, value: "ab",
            rich: [
                { text: "a" },
                { event: { expression: { characterId: "alice", pose: "pro5swd" } } },
                { text: "b" },
            ],
        };
        const named: StoryRowLookups = { ...bare, appearanceName: (_id, refId) => (refId === "pro5swd" ? "平常" : null) };
        expect(storyTextSegmentPlain(segment, named)).toBe("a平常b");
        // A surface with no lookup — the Dev Mode timeline — says nothing rather than `apro5swdb`.
        expect(storyTextSegmentPlain(segment, bare)).toBe("ab");
        expect(storyTextSegmentPlain(segment, { ...bare, appearanceName: () => null })).toBe("ab");
    });

    it("shows an inline image by its alternative text, then its asset name, then a placeholder", () => {
        const segment = {
            textId: "t", role: "narration" as const, value: "ab",
            rich: [{ text: "a" }, { image: { assetId: "img-star", alt: "star" } }, { text: "b" }],
        };
        expect(storyTextSegmentPlain(segment, bare)).toBe("astarb");
        const unnamed = {
            textId: "t", role: "narration" as const, value: "ab",
            rich: [{ text: "a" }, { image: { assetId: "img-star" } }, { text: "b" }],
        };
        expect(storyTextSegmentPlain(unnamed, { ...bare, assetName: id => (id === "img-star" ? "Star icon" : null) }))
            .toBe("aStar iconb");
        expect(storyTextSegmentPlain(unnamed, bare)).toBe("aimageb");
    });

    it("leads a container with its plain-language pill, not the raw control enum", () => {
        expect(storyRowSentence(control({ control: "repeat", times: 3 }), bare)).toBe("Repeat 3 times");
        expect(storyRowSentence(control({ control: "parallel", mode: "all" }), bare)).toBe("Parallel");
        const option: StoryBlock = {
            id: "o", kind: "nodeAction", parentId: null, childrenIds: [],
            payload: { action: "choiceOption", text: { textId: "t", role: "choiceText", value: "Left" } },
        };
        expect(storyRowSentence(option, bare)).toBe("Option Left");
    });

    it("shows an empty text row's placeholder, which is what the editor draws there", () => {
        expect(storyRowSentence(narration(""), bare)).toBe("Click to enter narration");
    });

    it("drops that placeholder for a read-only surface, which has no double-click to offer", () => {
        expect(storyRowSentence(narration(""), bare, { editingPlaceholders: false })).toBe("");
        // Only the empty case changes: a row with words reads identically on both surfaces.
        expect(storyRowSentence(narration("Rain."), bare, { editingPlaceholders: false })).toBe("Rain.");
    });
});

describe("a row that addresses a renamed stage object", () => {
    /**
     * The gap an author reported: renaming `poster` to `bg` moved the object and the compiler followed
     * the reference, while every row addressing it went on saying `poster`. The rows read the reference
     * now, so what they say is what they act on.
     */
    function sceneWith(blocks: StoryBlock[]): StoryScene {
        return {
            id: "s1", name: "Scene", runtimeName: "scene",
            rootBlockIds: blocks.map(block => block.id),
            blocks: Object.fromEntries(blocks.map(block => [block.id, block])),
        } as StoryScene;
    }

    const declarations = [
        action({ action: "image", operation: "create", objectName: "bg" }, "d_img"),
        action({ action: "text", operation: "create", objectName: "chapter" }, "d_txt"),
        action({ action: "video", operation: "play", objectName: "opening", assetId: "v1" }, "d_vid"),
        action({ action: "vfx", operation: "create", objectName: "rain" }, "d_vfx"),
        action({ action: "audio", operation: "playSound", objectName: "keys" }, "d_snd"),
    ];
    const scene = sceneWith(declarations);
    const lookups: StoryRowLookups = { ...bare, scene };

    it("says the name the declaring row carries now, on every kind", () => {
        // Each row still stores the name it was written with; only the reference knows better.
        expect(storyRowSentence(action({ action: "image", operation: "show", objectName: "poster", target: { kind: "image", name: "poster", label: "poster", sourceBlockId: "d_img" } }), lookups))
            .toBe("Show image bg");
        expect(storyRowSentence(action({ action: "text", operation: "setText", objectName: "title", text: "Hi", target: { kind: "text", name: "title", label: "title", sourceBlockId: "d_txt" } }), lookups))
            .toBe("Swap text chapter");
        expect(storyRowSentence(action({ action: "video", operation: "pause", objectName: "intro", target: { name: "intro", label: "intro", sourceBlockId: "d_vid" } }), lookups))
            .toBe("Pause video opening");
        expect(storyRowSentence(action({ action: "vfx", operation: "pause", objectName: "petals", target: { name: "petals", label: "petals", sourceBlockId: "d_vfx" } }), lookups))
            .toBe("Pause ambience rain");
        expect(storyRowSentence(action({ action: "audio", operation: "stopSound", objectName: "piano", target: { name: "piano", label: "piano", sourceBlockId: "d_snd" } }), lookups))
            .toBe("Stop keys");
    });

    it("leaves a document written before references reading exactly as it did", () => {
        expect(storyRowSentence(action({ action: "image", operation: "show", objectName: "poster" }), lookups))
            .toBe("Show image poster");
        expect(storyRowSentence(action({ action: "audio", operation: "stopSound", objectName: "piano" }), lookups))
            .toBe("Stop piano");
    });

    it("shows the last name an author saw when the declaring row is gone, never a key", () => {
        // The reference outlives its row. `label` is what stands, and for an unnamed sound `name`
        // would be the asset id - which is the whole reason the two halves are stored apart.
        const empty: StoryRowLookups = { ...bare, scene: sceneWith([]) };
        expect(storyRowSentence(action({ action: "image", operation: "show", objectName: "poster", target: { kind: "image", name: "poster", label: "poster", sourceBlockId: "gone" } }), empty))
            .toBe("Show image poster");
        const sentence = storyRowSentence(action({ action: "audio", operation: "stopSound", objectName: "piano", target: { name: "asset-7", label: "piano", sourceBlockId: "gone" } }), empty);
        expect(sentence).toBe("Stop piano");
        expect(sentence).not.toContain("asset-7");
    });
});

describe("speaker", () => {
    const dialogue = (payload: Record<string, unknown>): StoryBlock => ({
        id: "d", kind: "nodeAction", parentId: null, childrenIds: [],
        payload: {
            action: "dialogue",
            text: { textId: "t", role: "dialogue", value: "hi" },
            ...payload,
        } as Extract<StoryBlock, { kind: "nodeAction" }>["payload"],
    });

    it("is the resolved character, and is left out of the sentence itself", () => {
        const block = dialogue({ characterId: "c1" });
        expect(storyRowSpeaker(block, withCharacters({ c1: "Youk" }))).toEqual({ name: "Youk" });
        expect(storyRowSentence(block, withCharacters({ c1: "Youk" }))).toBe("hi");
    });

    it("falls back to a bare speaker name when there is no character record", () => {
        expect(storyRowSpeaker(dialogue({ speakerName: "Stranger" }), bare)).toEqual({ name: "Stranger" });
    });

    it("is null on every row that is not dialogue", () => {
        expect(storyRowSpeaker(narration("hi"), bare)).toBeNull();
        expect(storyRowSpeaker(action({ action: "wait", mode: "click" }), bare)).toBeNull();
    });
});

describe("colour", () => {
    it("gives a row the hue of its command group", () => {
        expect(storyRowAccentColor(action({ action: "setBackground" }))).toBe("#8fa9c7");
        expect(storyRowAccentColor(action({ action: "audio", operation: "setBgm" }))).toBe("#bd97a3");
    });

    it("marks an invalid row as an error rather than as another kind of action", () => {
        const invalid: StoryBlock = {
            id: "i", kind: "invalid", parentId: null, childrenIds: [],
            payload: { source: "/nope" },
        };
        expect(storyBlockBadge(invalid).group).toBeNull();
        expect(storyRowAccentColor(invalid)).toBe("rgb(var(--nl-danger))");
    });
});

describe("a group's header", () => {
    it("names the group by how it runs, which its stored mode decides", () => {
        expect(getStoryContainerHeaderInfo(control({ control: "parallel", mode: "all" }))?.commandId).toBe("parallel");
        expect(getStoryContainerHeaderInfo(control({ control: "sequence" }))?.commandId).toBe("sequence");
        expect(getStoryContainerHeaderInfo(control({ control: "race" }))?.commandId).toBe("race");
        // Rows the earlier inspector let disagree with themselves read as they play.
        expect(getStoryContainerHeaderInfo(control({ control: "sequence", mode: "all" }))?.commandId).toBe("parallel");
        expect(getStoryContainerHeaderInfo(control({ control: "parallel", mode: "do" }))?.commandId).toBe("sequence");
    });

    it("marks a group the rows after it do not wait for, and only that", () => {
        expect(getStoryContainerHeaderInfo(control({ control: "parallel", mode: "allAsync" }))?.groupWaits).toBe(false);
        expect(getStoryContainerHeaderInfo(control({ control: "sequence", mode: "doAsync" }))?.groupWaits).toBe(false);
        expect(getStoryContainerHeaderInfo(control({ control: "parallel", mode: "all" }))?.groupWaits).toBeUndefined();
        expect(getStoryContainerHeaderInfo(control({ control: "race", mode: "any" }))?.groupWaits).toBeUndefined();
    });

    it("describes a group and a branch in the header's words, never by the stored enum", () => {
        expect(describeStoryBlock(control({ control: "sequence", mode: "all" }), bare)).toBe("Parallel");
        expect(describeStoryBlock(control({ control: "race" }), bare)).toBe("Race, first to finish");
        expect(describeStoryBlock(control({ control: "conditionBranch", branch: "elseIf" }), bare)).toBe("Else if branch");
    });
});

describe("storyContainerChain", () => {
    it("walks parentId outward and reports only the rows that are containers", () => {
        const outer = control({ control: "repeat", times: 2 }, "outer");
        outer.childrenIds = ["label", "inner"];
        const label = control({ control: "label", name: "top" }, "label");
        label.parentId = "outer";
        const inner = control({ control: "parallel", mode: "all" }, "inner");
        inner.parentId = "outer";
        inner.childrenIds = ["leaf"];
        const leaf = { ...narration("body", "leaf"), parentId: "inner" };
        const scene: StoryScene = {
            id: "s", name: "S", runtimeName: "s",
            rootBlockIds: ["outer"],
            blocks: { outer, label, inner, leaf },
        };
        expect(storyContainerChain(scene, "leaf").map(rung => rung.info.pill))
            .toEqual(["Repeat", "Parallel"]);
        expect(storyContainerChain(scene, "outer")).toEqual([]);
    });

    it("does not hang on a corrupted parentId cycle", () => {
        const a = control({ control: "sequence", mode: "do" }, "a");
        const b = control({ control: "sequence", mode: "do" }, "b");
        a.parentId = "b";
        b.parentId = "a";
        const scene: StoryScene = { id: "s", name: "S", runtimeName: "s", rootBlockIds: ["a"], blocks: { a, b } };
        expect(storyContainerChain(scene, "a")).toHaveLength(2);
    });
});

describe("projectStoryRow", () => {
    it("answers the three things a row surface needs in one pass", () => {
        const block = action({ action: "character", operation: "enter", characterId: "c1" });
        expect(projectStoryRow(block, withCharacters({ c1: "Nattou" }))).toEqual({
            sentence: "Show Nattou",
            speaker: null,
            containerPill: null,
        });
    });

    it("keeps describeStoryBlock as the base sentence for rows with no tokens", () => {
        const block = action({ action: "wait", mode: "click" });
        expect(storyRowSentence(block, bare)).toBe(describeStoryBlock(block, bare));
    });
});

describe("storyConditionSummary", () => {
    const scene: StoryScene = { id: "s", name: "S", runtimeName: "s", rootBlockIds: [], blocks: {} };
    const registry = {
        scene,
        scenes: { s: scene },
        projectVariableName: (scopeName: "saved" | "persistent", variableId: string) =>
            scopeName === "persistent" && variableId === "gold" ? "Gold" : null,
    };

    /**
     * The defect this guards: a branch on a persistent variable printed the SCOPE - "persistent
     * equals 1" - because the summary had no way to reach the project registry the variable is
     * declared in. Every persistent branch in a story read as the same line.
     */
    it("names a persistent variable rather than its scope", () => {
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "equals", value: 1 },
            registry,
        )).toBe("Gold equals 1");
    });

    it("falls back to the scope word only when the registry does not know the variable", () => {
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "unknown" }, operator: "isTrue" },
            registry,
        )).toBe("persistent is true");
    });

    /**
     * A boolean is one word per language wherever the author reads one. A branch stored as
     * `equals true` (the picker no longer offers it for a boolean, but documents carry it) printed
     * the code spelling beside a switch that said something else.
     */
    it("prints a compared boolean in the interface's words for it", () => {
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "equals", value: true },
            registry,
        )).toBe("Gold equals true");
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "notEquals", value: false },
            registry,
        )).toBe("Gold does not equal false");
        i18nStore.setLocale("zh");
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "equals", value: true },
            registry,
        )).toBe("Gold 等于 真");
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "isFalse" },
            registry,
        )).toBe("Gold 为假");
    });

    it("prints each ordered comparison with its value", () => {
        const summary = (operator: "greaterThan" | "greaterOrEqual" | "lessThan" | "lessOrEqual") =>
            storyConditionSummary(
                { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator, value: 100 },
                registry,
            );
        expect(summary("greaterThan")).toBe("Gold is greater than 100");
        expect(summary("greaterOrEqual")).toBe("Gold is at least 100");
        expect(summary("lessThan")).toBe("Gold is less than 100");
        expect(summary("lessOrEqual")).toBe("Gold is at most 100");
    });

    it("prints no value for the operators that compare against nothing", () => {
        expect(storyConditionSummary(
            { kind: "variable", target: { scope: "persistent", variableId: "gold" }, operator: "exists" },
            registry,
        )).toBe("Gold is set");
    });
});

/**
 * A stored scene reference is `scene:<id>`, and the row used to print exactly that - so a save
 * slot's "place" assignment read `Location = scene:f306e2d5-…` wherever the row was projected
 * (the version comparison's script halves among them), while the row editor beside it printed the
 * scene's name. The interface never shows a uuid.
 */
describe("an assignment that stores a scene", () => {
    const corridor: StoryScene = { id: "f306e2d5-70c0-421b-ba8a-c7b2d3ce9d33", name: "The corridor", runtimeName: "corridor", rootBlockIds: [], blocks: {} };
    const assign = (value: string) => action({
        action: "setVariable",
        target: { scope: "saved", variableId: "place" },
        value,
    } as Extract<StoryBlock, { kind: "action" }>["payload"]);

    it("reads as the scene's name", () => {
        const sentence = storyRowSentence(assign(`scene:${corridor.id}`), { ...bare, scenes: { [corridor.id]: corridor } });

        expect(sentence).toContain("The corridor");
        expect(sentence).not.toContain(corridor.id);
    });

    it("reads as an unknown scene when the scene is gone, and still never as its id", () => {
        const sentence = storyRowSentence(assign(`scene:${corridor.id}`), { ...bare, scenes: {} });

        expect(sentence).not.toContain(corridor.id);
        expect(sentence).toContain("unknown scene");
    });

    it("leaves a plain string alone", () => {
        expect(storyRowSentence(assign("scenery"), { ...bare, scenes: { [corridor.id]: corridor } })).toContain("scenery");
    });
});

/**
 * A jump whose target scene was deleted. The editor's token reads the unknown-scene word; the shared
 * sentence used to fall back to the stored id, so Dev Mode's issue list quoted the row as
 * `Jump to c083e0f3-…` while the editor named the same row `Jump to unknown scene`.
 */
describe("a jump to a scene that is gone", () => {
    const clubroom: StoryScene = { id: "5143dcd8-bebc-4468-b4e2-00f6d5781af6", name: "The clubroom", runtimeName: "clubroom", rootBlockIds: [], blocks: {} };
    const goneId = "c083e0f3-8665-451a-800a-6d2cd5650d33";
    const jump = (targetSceneId: string): StoryBlock => ({ id: "j", kind: "jump", parentId: null, childrenIds: [], payload: { targetSceneId } });

    it("names a scene that is there", () => {
        expect(storyRowSentence(jump(clubroom.id), { ...bare, scenes: { [clubroom.id]: clubroom } })).toContain("The clubroom");
    });

    it("reads as an unknown scene, never as the stored id", () => {
        const sentence = storyRowSentence(jump(goneId), { ...bare, scenes: { [clubroom.id]: clubroom } });

        expect(sentence).not.toContain(goneId);
        expect(sentence).toContain("unknown scene");
    });
});

describe("the subject line of a staging row, in zh", () => {
    /**
     * What the inspector's header and the row list say about a row. Each of these read wrong in a
     * Chinese project: an English unit, the command's own noun where the verb goes, and an English
     * placeholder where the character's name belongs.
     */
    it("writes a wait in seconds as the rest of the interface does", () => {
        i18nStore.setLocale("zh");
        expect(describeStoryBlock(action({ action: "wait", mode: "duration", durationMs: 1000 }), bare)).toBe("等待 1 秒");
        i18nStore.setLocale("en");
        expect(describeStoryBlock(action({ action: "wait", mode: "duration", durationMs: 1000 }), bare)).toBe("Wait 1s");
    });

    it("says what a create row does, not the command's noun twice", () => {
        const vfx = action({ action: "vfx", operation: "create", objectName: "樱花" });
        const text = action({ action: "text", operation: "create", objectName: "title" });
        i18nStore.setLocale("zh");
        expect(describeStoryBlock(vfx, bare)).toBe("创建 氛围特效 樱花");
        i18nStore.setLocale("ja");
        expect(describeStoryBlock(vfx, bare)).toBe("環境演出 樱花 を作成");
        i18nStore.setLocale("en");
        expect(describeStoryBlock(text, bare)).toBe("Create text title");
        // Every other operation still reads as its own command.
        expect(describeStoryBlock(action({ action: "vfx", operation: "show", objectName: "rain" }), bare)).toBe("Show ambience rain");
    });

    it("calls a camera reset by the verb its line is written with", () => {
        // The line says 重置 (`/reset camera`); the subject and the inspector said 复位.
        const reset = action({ action: "camera", operation: "reset" });
        for (const [locale, subject] of [["zh", "重置镜头"], ["en", "Reset camera"], ["ja", "カメラをリセット"]] as const) {
            i18nStore.setLocale(locale);
            expect(describeStoryBlock(reset, bare), locale).toBe(subject);
            const verb = translateCommand("story.command.reset.label" as TranslationKey);
            expect(subject.toLowerCase(), locale).toContain(verb.toLowerCase());
            expect(translate("storyInspector.cameraOperation.reset" as TranslationKey).toLowerCase(), locale).toContain(verb.toLowerCase());
        }
    });

    it("names a transform's subject as the author knows it", () => {
        const enter = action({ action: "character", operation: "enter", characterId: "c1" }, "enter");
        const scene = {
            id: "s1", name: "Scene", runtimeName: "scene", rootBlockIds: ["enter"], blocks: { enter },
        } as unknown as StoryScene;
        const lookups: StoryRowLookups = { ...withCharacters({ c1: "Narra" }), scene };
        const walk = action({ action: "displayable", operation: "transform", target: { kind: "character", name: "c1", label: "Character", sourceBlockId: "enter" } });
        i18nStore.setLocale("zh");
        // Walked on without a typed stage name: her cast name, not the placeholder "Character".
        expect(describeStoryBlock(walk, lookups)).toBe("变换 Narra");
        // A built-in in the interface's language, not its stored English label.
        const camera = action({ action: "displayable", operation: "transform", target: { builtin: "background", kind: "image", name: "Scene background", label: "Scene background" } });
        expect(describeStoryBlock(camera, lookups)).toBe("变换 背景");
        i18nStore.setLocale("en");
        expect(describeStoryBlock(camera, lookups)).toBe("Transform Scene background");
    });
});

describe("a row written into a file", () => {
    const action = (payload: object): StoryBlock => ({ id: "row", kind: "action", parentId: null, childrenIds: [], payload } as unknown as StoryBlock);

    it("names the page, the command and the switch, and never prints an id", () => {
        const named: StoryRowLookups = { character: () => null, surfaceName: () => "Phone", customCommandName: () => "Shake", projectVariableName: () => "met" };
        expect(describeStoryBlock(action({ action: "page", surfaceId: "4b645b59" }), named)).toContain("Phone");
        expect(describeStoryBlock(action({ action: "page", surfaceId: "4b645b59" }), { character: () => null })).not.toContain("4b645b59");
        expect(describeStoryBlock(action({ action: "customCommand", commandId: "c1", args: {} }), named)).toBe("Shake");
        i18nStore.setLocale("zh");
        try {
            expect(describeStoryBlock(action({ action: "setVariable", target: { scope: "saved", variableId: "v" }, value: true }), named)).toBe("met = 真");
        } finally {
            i18nStore.setLocale("en");
        }
    });
});
