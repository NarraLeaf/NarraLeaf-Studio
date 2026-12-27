/**
 * The round trip: print a scene, parse the script, get the scene back.
 *
 * This is the acceptance test for the parser, and it is deliberately a property rather than a set of
 * golden strings: for every scene in the corpus, `parse(print(scene))` must be the block tree the
 * printer started from, ignoring identity - a parse mints new ids, and matching them back onto a
 * document is the text view's job, not the parser's.
 *
 * The same property is asserted through a second dialect that disagrees with the default about every
 * word, preposition, fence and marker. Passing both is what proves the parser reads the dialect table
 * rather than the default language: one table, walked in two directions.
 */

import { describe, expect, it } from "vitest";

import type {
    StoryBlock,
    StoryBlockId,
    StoryExpression,
    StoryScene,
    StoryTextSegment,
    StoryVariableRef,
} from "@shared/types/story";
import { isValidStoryEntityId } from "@shared/utils/storyId";
import { createStoryExpressionScope, parseStoryExpression } from "@shared/utils/storyExpressionParser";

import { NARRALANG_DEFAULT_DIALECT, type NarralangDialect, type NarralangVerbSyntax } from "./narralangDialect";
import { printNarralangSceneWithDialect, type NarralangLookups } from "./narralangPrinter";
import { parseNarralangSceneWithDialect, type NarralangParseLookups } from "./narralangParse";
import type { NarralangVerb } from "./narralangShape";

// --- Fixtures -----------------------------------------------------------------------------------

function text(value: string, role: StoryTextSegment["role"], rich?: StoryTextSegment["rich"]): StoryTextSegment {
    return rich === undefined ? { textId: `t-${value}`, value, role } : { textId: `t-${value}`, value, role, rich };
}

/** A scene with layers of its own, which a script names and never declares. */
function withLayers(layers: StoryScene["layers"], built: StoryScene): StoryScene {
    return { ...built, layers };
}

function scene(blocks: (Omit<StoryBlock, "parentId" | "childrenIds"> & { children?: string[] })[]): StoryScene {
    const byId: Record<string, StoryBlock> = {};
    const claimed = new Set<string>();
    for (const block of blocks) {
        for (const childId of block.children ?? []) {
            claimed.add(childId);
        }
    }
    for (const block of blocks) {
        const { children, ...rest } = block;
        byId[block.id] = { ...rest, parentId: null, childrenIds: children ?? [] } as StoryBlock;
    }
    for (const block of blocks) {
        for (const childId of block.children ?? []) {
            const child = byId[childId];
            if (child) {
                (child as { parentId: string | null }).parentId = block.id;
            }
        }
    }
    return {
        id: "scene-1",
        name: "走廊 · 傍晚",
        runtimeName: "corridor_dusk",
        rootBlockIds: blocks.map((block) => block.id).filter((id) => !claimed.has(id)),
        blocks: byId,
    };
}

// --- The project the corpus is written against ----------------------------------------------------

const CHARACTERS: Record<string, string> = { "char-alice": "爱丽丝", "char-doll": "人偶" };
const ASSETS: Record<string, string> = {
    "asset-bg": "corridor_dusk",
    "asset-bgm": "evening_theme",
    "asset-voice": "alice_01",
    "asset-door": "door_close",
    "asset-bird": "bird",
    "asset-op": "opening",
    "asset-petals": "petals",
    "asset-mask": "soft_mask",
};
const APPEARANCES: Record<string, { name: string; ref: { kind: "pose"; id: string } | { kind: "tag"; axisId: string; id: string } | { kind: "puppet" } }> = {
    "pose-smile": { name: "smile", ref: { kind: "pose", id: "pose-smile" } },
    "tag-uniform": { name: "uniform", ref: { kind: "tag", axisId: "axis-outfit", id: "tag-uniform" } },
    "tag-happy": { name: "happy", ref: { kind: "tag", axisId: "axis-mood", id: "tag-happy" } },
};
const MOTIONS: Record<string, string> = { "anim-shake": "handheld shake" };
const APP_TAGS: Record<string, string> = { "tag-demo": "Demo" };
const SCENES: Record<string, string> = { "scene-2": "天台 · 夜", "scene-3": "Storeroom", "scene-4": "return" };
const SURFACES: Record<string, string> = { "surface-map": "地图" };

const lookups: NarralangLookups = {
    character: (id) => (CHARACTERS[id] ? { name: CHARACTERS[id] } : null),
    assetName: (id) => ASSETS[id] ?? null,
    appearanceName: (_characterId, refId) => APPEARANCES[refId]?.name ?? null,
    motionName: (id) => MOTIONS[id] ?? null,
    appTagName: (id) => APP_TAGS[id] ?? null,
    surfaceName: (id) => SURFACES[id] ?? null,
};

const byName = <T,>(table: Record<string, T>, pick: (entry: T) => string) => (name: string): string | null =>
    Object.entries(table).find(([, entry]) => pick(entry) === name)?.[0] ?? null;

const parseLookups: NarralangParseLookups = {
    characterId: byName(CHARACTERS, (value) => value),
    assetId: byName(ASSETS, (value) => value),
    motionId: byName(MOTIONS, (value) => value),
    appTagId: byName(APP_TAGS, (value) => value),
    sceneId: byName(SCENES, (value) => value),
    surfaceId: byName(SURFACES, (value) => value),
    appearanceRef: (_characterId, name) => {
        // A puppet's state name is owned by the model, so anything the project cannot name is one.
        const found = Object.values(APPEARANCES).find((entry) => entry.name === name);
        return found ? found.ref : { kind: "puppet" };
    },
};

/** The scope the corpus's expressions are parsed under - the one the parser rebuilds from the text. */
function scopeFor(variables: readonly { name: string; ref: StoryVariableRef }[]) {
    return createStoryExpressionScope(variables);
}

function expr(source: string, variables: readonly { name: string; ref: StoryVariableRef }[] = []): StoryExpression {
    return parseStoryExpression(source, scopeFor(variables)).expression;
}

// --- A dialect that disagrees about everything -----------------------------------------------------

function shout(verbs: NarralangDialect["verbs"]): NarralangDialect["verbs"] {
    const out = {} as Record<NarralangVerb, NarralangVerbSyntax>;
    for (const [verb, syntax] of Object.entries(verbs) as [NarralangVerb, NarralangVerbSyntax][]) {
        out[verb] = {
            keyword: syntax.keyword.toUpperCase(),
            slots: syntax.slots.map((slot) => (slot.lead === undefined ? slot : { ...slot, lead: slot.lead.toUpperCase() })),
        };
    }
    return out;
}

const SHOUTED: NarralangDialect = {
    ...NARRALANG_DEFAULT_DIALECT,
    id: "shouted",
    indent: "    ",
    sceneKeyword: "SCENE",
    block: { open: " {", close: "}" },
    prefix: { note: "//", disabled: "!", builtin: "$" },
    words: { ...NARRALANG_DEFAULT_DIALECT.words, left: "LEFT", fade: "FADE" },
    text: {
        ...NARRALANG_DEFAULT_DIALECT.text,
        open: "[",
        close: "]",
        marks: [
            { mark: "bold", tag: "B" },
            { mark: "italic", tag: "EM" },
            { mark: "color", tag: "COLOUR", arg: "raw" },
            { mark: "fontSize", tag: "SIZE", arg: "number" },
            { mark: "fontSizeStep", tag: "STEP", arg: "number" },
            { mark: "cps", tag: "CPS", arg: "number" },
            { mark: "ruby", tag: "RUBY", arg: "raw" },
            { mark: "emphasis", tag: "MARK", arg: "raw" },
            { mark: "effect", tag: "FX", arg: "effect" },
        ],
    },
    verbs: {
        ...shout(NARRALANG_DEFAULT_DIALECT.verbs),
        characterEnter: {
            keyword: "SHOW",
            slots: [
                { slot: "subject", value: "name" },
                { slot: "placement", lead: "TO", value: "word" },
                { slot: "transformTransition", lead: "WITH", value: "timedWord" },
                { slot: "transformDuration", lead: "OVER", value: "seconds" },
                { slot: "transformEasing", lead: "EASE", value: "name" },
                { slot: "appearance", value: "names" },
                { slot: "transition", lead: "WITH", value: "timedWord" },
                { slot: "transitionEasing", lead: "EASE", value: "name" },
            ],
        },
    },
};

// --- Canonical form ---------------------------------------------------------------------------------

type CanonBlock = { kind: string; disabled?: true; payload: unknown; children: CanonBlock[] };

/**
 * A block tree with identity taken out.
 *
 * Every id minted inside the scene - block ids, the storage key a declaration takes from its own row,
 * the `sourceBlockId` a stage reference binds to, the `variableId` a ref carries - becomes the block's
 * position in the tree, so two trees agree exactly when they say the same thing about the same rows.
 * Ids that come from OUTSIDE (a character, an asset, a scene) are compared as they are: those the
 * parser had to resolve, and getting one wrong must fail.
 *
 * `textId` is dropped rather than relabelled: it names a segment, and a script does not carry it.
 */
function canonicalize(rootIds: readonly StoryBlockId[], blocks: Record<StoryBlockId, StoryBlock>): CanonBlock[] {
    const labels = new Map<string, string>();
    let next = 0;
    const label = (ids: readonly StoryBlockId[]): void => {
        for (const id of ids) {
            labels.set(id, `#${next}`);
            next += 1;
            label(blocks[id]?.childrenIds ?? []);
        }
    };
    label(rootIds);

    const map = (value: unknown): unknown => {
        if (typeof value === "string") {
            return labels.get(value) ?? value;
        }
        if (Array.isArray(value)) {
            return value.map(map);
        }
        if (value && typeof value === "object") {
            const out: Record<string, unknown> = {};
            for (const [key, entry] of Object.entries(value)) {
                if (key === "textId" || entry === undefined) {
                    continue;
                }
                out[key] = map(entry);
            }
            return out;
        }
        return value;
    };

    const walk = (ids: readonly StoryBlockId[]): CanonBlock[] =>
        ids.flatMap((id) => {
            const block = blocks[id];
            if (!block) {
                return [];
            }
            const canon: CanonBlock = {
                kind: block.kind,
                payload: map(block.payload),
                children: walk(block.childrenIds),
            };
            return [block.disabled ? { ...canon, disabled: true as const } : canon];
        });
    return walk(rootIds);
}

/** Print, parse, and demand the same tree back. Returns the script, so a failure can be read. */
function roundTrip(fixture: StoryScene, dialect: NarralangDialect): string {
    // The fixture is in `scenes` too: a persistent variable's name is resolved by scanning every
    // scene's declaration rows, so a scene missing from the table cannot name its own variables.
    const printed = printNarralangSceneWithDialect(fixture, { ...lookups, scenes: { ...SCENE_TABLE, "scene-1": fixture } }, dialect);
    expect(printed.issues).toEqual([]);
    const parsed = parseNarralangSceneWithDialect(printed.text, parseLookups, dialect, { sceneLayers: fixture.layers });
    expect(parsed.diagnostics).toEqual([]);
    expect(parsed.name).toBe(fixture.name);
    expect(canonicalize(parsed.rootBlockIds, parsed.blocks)).toEqual(canonicalize(fixture.rootBlockIds, fixture.blocks));
    for (const id of Object.keys(parsed.blocks)) {
        expect(isValidStoryEntityId(id)).toBe(true);
    }
    return printed.text;
}

const SCENE_TABLE: Record<string, StoryScene> = {
    "scene-2": { id: "scene-2", name: "天台 · 夜", runtimeName: "rooftop", rootBlockIds: [], blocks: {} },
    // A name the printer has no reason to quote, so a bare word stands next to the jump's own bare
    // word - and one named after that word, which is the only way the two can be confused.
    "scene-3": { id: "scene-3", name: "Storeroom", runtimeName: "storeroom", rootBlockIds: [], blocks: {} },
    "scene-4": { id: "scene-4", name: "return", runtimeName: "return_scene", rootBlockIds: [], blocks: {} },
};

// --- The corpus ---------------------------------------------------------------------------------------

const TRUST: StoryVariableRef = { scope: "scene", variableId: "b-var" };
const VARIABLES = [{ name: "trust", ref: TRUST }];

/**
 * The stable references the rows below address their stage objects by.
 *
 * Named here rather than spelled out on twenty rows, because the point they make is one point: a row
 * that addresses an object says WHICH row declared it, and the parser resolves that from the script
 * rather than being handed it. The script carries only the name, so a round trip that came back
 * without these would be the reference silently downgrading to a name every time a line was read.
 *
 * `name` and `label` coincide because a stage object in NarraLang names itself - the stage key IS
 * what the author typed. The music channel is the one target with no declaring row, so it is
 * referenced by its built-in rather than bound to one.
 */
const BIRD = { kind: "image" as const, name: "bird", label: "bird", sourceBlockId: "s2" };
const TITLE = { kind: "text" as const, name: "title", label: "title", sourceBlockId: "s6" };
const OP = { name: "op", label: "op", sourceBlockId: "s14" };
const PETALS = { name: "petals", label: "petals", sourceBlockId: "s20" };
const DOOR = { name: "door", label: "door", sourceBlockId: "a2" };
const BGM = { builtin: "bgm" as const, name: "bgm", label: "Background music" };

const corpus: Record<string, StoryScene> = {
    "prose, characters and a menu": scene([
        { id: "b1", kind: "action", payload: { action: "setBackground", assetId: "asset-bg", transition: { kind: "dissolve", durationMs: 500 } } },
        { id: "b2", kind: "nodeAction", payload: { action: "narration", text: text("夕阳把走廊染成橘色。", "narration") } },
        { id: "b3", kind: "action", payload: { action: "character", operation: "enter", characterId: "char-alice", pose: "pose-smile", transform: { to: { position: { xalign: 0.25, yalign: 0.5 } }, durationMs: 300 } } },
        { id: "b4", kind: "nodeAction", payload: { action: "dialogue", characterId: "char-alice", text: text("你也留到这么晚啊。", "dialogue") } },
        { id: "b5", kind: "nodeAction", payload: { action: "dialogue", speakerName: "？？？", text: text("听着: 别回头。", "dialogue"), voiceAssetId: "asset-voice" } },
        { id: "b-var", kind: "declaration", payload: { scope: "scene", name: "trust", valueType: "number", defaultValue: 0, storageKey: "b-var" } },
        { id: "b6", kind: "nodeAction", payload: { action: "choice", prompt: text("要说点什么吗？", "choicePrompt") }, children: ["b7", "b9"] },
        { id: "b7", kind: "nodeAction", payload: { action: "choiceOption", text: text("「其实我在等你。」", "choiceText") }, children: ["b8"] },
        { id: "b8", kind: "action", payload: { action: "setVariable", target: TRUST, value: null, expression: expr("trust + 1", VARIABLES) } },
        {
            id: "b9",
            kind: "nodeAction",
            payload: {
                action: "choiceOption",
                text: text("「只是忘了时间。」", "choiceText"),
                hiddenWhen: { kind: "expression", expression: expr("trust > 0", VARIABLES) },
                disabledWhen: { kind: "expression", expression: expr("trust < 3", VARIABLES) },
            },
        },
        { id: "b10", kind: "note", payload: { text: text("这里以后要补一段回忆闪回", "note") } },
        { id: "b11", kind: "action", payload: { action: "character", operation: "exit", characterId: "char-alice", transform: { to: { opacity: 0 }, durationMs: 300 } } },
    ] as never),

    // A change that stands still in the middle of itself, and the two soft looks spelled apart.
    // The hold is a slot of its own on the transition tail, not part of the timed word: the word
    // says how long the whole change takes and this says how much of that is spent sitting still.
    // Before it existed the script carried the change back at the right length holding for the
    // wrong time, which is the one way a round trip can lie and still typecheck.
    "a change that holds in a colour": scene([
        { id: "h1", kind: "action", payload: { action: "setBackground", assetId: "asset-bg", transition: { kind: "throughColor", durationMs: 4000, holdMs: 2000 } } },
        //  on a whole-screen change is the crossfade, so the fade-in needs the absolute word.
        { id: "h2", kind: "action", payload: { action: "setBackground", assetId: "asset-bg", transition: { kind: "fadeIn", durationMs: 600 } } },
        { id: "h3", kind: "action", payload: { action: "character", operation: "expression", characterId: "char-alice", pose: "pose-smile", transition: { kind: "exposure", durationMs: 900, holdMs: 300, easing: "easeOut" } } },
    ] as never),

    "characters, every channel": scene([
        { id: "c1", kind: "action", payload: { action: "character", operation: "enter", characterId: "char-alice", tags: { "axis-outfit": "tag-uniform", "axis-mood": "tag-happy" }, transform: { to: { position: { xalign: 0.25, yalign: 0.5 } } }, transition: { kind: "fadeIn", durationMs: 300 } } },
        { id: "c2", kind: "action", payload: { action: "character", operation: "move", characterId: "char-alice", transform: { to: { position: { xalign: 0.5, yalign: 0.5 } }, durationMs: 400, easing: "easeInOut" } } },
        { id: "c3", kind: "action", payload: { action: "character", operation: "expression", characterId: "char-alice", pose: "pose-smile" } },
        // The commonest swap there is: two frames of one portrait crossfading. `fade` on a swap is
        // the fade-in - the outgoing frame untouched - so the crossfade is spelled absolutely, and
        // the swap is read through its OWN context rather than the character's for exactly this
        // word. Read through the character's, `dissolve` named nothing and every row carrying one
        // was reported as having no script spelling at all.
        { id: "c9", kind: "action", payload: { action: "character", operation: "expression", characterId: "char-alice", pose: "pose-smile", transition: { kind: "dissolve", durationMs: 200 } } },
        { id: "c4", kind: "action", payload: { action: "character", operation: "setName", characterId: "char-alice", displayName: "神秘的少女" } },
        { id: "c5", kind: "action", payload: { action: "character", operation: "setMotion", characterId: "char-doll", puppetName: "idle" } },
        { id: "c6", kind: "action", payload: { action: "character", operation: "setSkin", characterId: "char-doll", puppetName: "winter" } },
        { id: "c7", kind: "action", payload: { action: "character", operation: "setParams", characterId: "char-doll", params: { ParamAngleX: 12, ParamAngleY: -4 } } },
        // A placement fills the transform, so `with` here can only be the row's own transition - which is
        // what makes this line the one reading the builder accepts.
        { id: "c8", kind: "action", payload: { action: "character", operation: "exit", characterId: "char-alice", transform: { to: { position: { xalign: 0.5, yalign: 0.5 } } }, transition: { kind: "maskCircle", durationMs: 600 } } },
    ] as never),

    "audio, every verb": scene([
        { id: "a1", kind: "action", payload: { action: "audio", operation: "setBgm", assetId: "asset-bgm", volume: 0.7, fadeMs: 1500, loop: true, rate: 1.2 } },
        { id: "a2", kind: "action", payload: { action: "audio", operation: "playSound", assetId: "asset-door", objectName: "door" } },
        { id: "a3", kind: "action", payload: { action: "audio", operation: "setVolume", objectName: "door", target: DOOR, volume: 0.3, fadeMs: 1000 } },
        { id: "a4", kind: "action", payload: { action: "audio", operation: "setRate", objectName: "door", target: DOOR, rate: 1.5 } },
        { id: "a5", kind: "action", payload: { action: "audio", operation: "pauseSound", objectName: "door", target: DOOR, fadeMs: 500 } },
        { id: "a6", kind: "action", payload: { action: "audio", operation: "resumeSound", objectName: "door", target: DOOR, fadeMs: 500 } },
        { id: "a7", kind: "action", payload: { action: "audio", operation: "muteSound", objectName: "door", target: DOOR, muted: true } },
        { id: "a8", kind: "action", payload: { action: "audio", operation: "muteSound", objectName: "door", target: DOOR, muted: false } },
        { id: "a9", kind: "action", payload: { action: "audio", operation: "seekSound", objectName: "door", target: DOOR, timeMs: 12000 } },
        { id: "a10", kind: "action", payload: { action: "audio", operation: "stopSound", objectName: "door", target: DOOR, fadeMs: 500 } },
        // The music channel: a row that names no handle addresses it, and it is the one target bound
        // to a built-in rather than to a row.
        { id: "a11", kind: "action", payload: { action: "audio", operation: "stopSound", target: BGM, fadeMs: 500 } },
    ] as never),

    // The layer is the scene's, under the id every row below is bound to.
    "stage objects": withLayers([{ kind: "custom", id: "s1", name: "sky", follow: 0.6 }, { kind: "displayable" }, { kind: "background" }], scene([
        { id: "s2", kind: "action", payload: { action: "image", operation: "create", objectName: "bird", assetId: "asset-bird", layer: { kind: "custom", sourceBlockId: "s1", name: "sky" }, autoFit: true, transform: { to: { position: { xalign: 0.75, yalign: 0.5 } } } } },
        { id: "s3", kind: "action", payload: { action: "image", operation: "setSource", objectName: "bird", target: BIRD, color: "#101018" } },
        // A source swap is the stage object's portrait swap - `char(src, transition)` on both - so it
        // carries the transition tail too. Without it a transition set on this row was dropped from
        // the script without a word, and a trip through the text took it off the row.
        { id: "s3b", kind: "action", payload: { action: "image", operation: "setSource", objectName: "bird", target: BIRD, assetId: "asset-bird", transition: { kind: "dissolve", durationMs: 250 } } },
        { id: "s4", kind: "action", payload: { action: "image", operation: "show", objectName: "bird", target: BIRD, transform: { to: { position: { xalign: 0.25, yalign: 0.5 } }, durationMs: 500 }, transition: { kind: "fadeIn", durationMs: 300 } } },
        { id: "s5", kind: "action", payload: { action: "image", operation: "hide", objectName: "bird", target: BIRD, transform: { to: { opacity: 0 }, durationMs: 300 } } },
        { id: "s6", kind: "action", payload: { action: "text", operation: "create", objectName: "title", text: "第一章", layer: { kind: "default", layer: "background" }, transform: { to: { position: { xalign: 0.5, yalign: 0.5 } } } } },
        { id: "s7", kind: "action", payload: { action: "text", operation: "setText", objectName: "title", target: TITLE, text: "第二章" } },
        { id: "s8", kind: "action", payload: { action: "text", operation: "setFontSize", objectName: "title", target: TITLE, fontSize: 32 } },
        { id: "s9", kind: "action", payload: { action: "text", operation: "setFontColor", objectName: "title", target: TITLE, fontColor: "#ffffff" } },
        { id: "s10", kind: "action", payload: { action: "text", operation: "show", objectName: "title", target: TITLE, transform: { to: { opacity: 1 }, durationMs: 200 } } },
        { id: "s11", kind: "action", payload: { action: "text", operation: "hide", objectName: "title", target: TITLE } },
        { id: "s12", kind: "action", payload: { action: "layer", operation: "setZIndex", objectName: "sky", target: { kind: "custom", sourceBlockId: "s1", name: "sky" }, zIndex: 7 } },
        { id: "s13", kind: "action", payload: { action: "layer", operation: "transform", objectName: "sky", target: { kind: "custom", sourceBlockId: "s1", name: "sky" }, transform: { to: { position: { xalign: 0.25, yalign: 0.5 } }, durationMs: 400 } } },
        { id: "s14", kind: "action", payload: { action: "video", operation: "play", objectName: "op", assetId: "asset-op", muted: true } },
        { id: "s15", kind: "action", payload: { action: "video", operation: "seek", objectName: "op", target: OP, timeMs: 3000 } },
        // Played again: every play carries its file, and defines the clip rather than pointing at it.
        { id: "s16", kind: "action", payload: { action: "video", operation: "play", objectName: "op", assetId: "asset-op" } },
        { id: "s17", kind: "action", payload: { action: "video", operation: "pause", objectName: "op", target: OP } },
        { id: "s18", kind: "action", payload: { action: "video", operation: "resume", objectName: "op", target: OP } },
        { id: "s19", kind: "action", payload: { action: "video", operation: "stop", objectName: "op", target: OP } },
        { id: "s20", kind: "action", payload: { action: "vfx", operation: "create", objectName: "petals", assetId: "asset-petals", blendMode: "screen", opacity: 0.6, fit: "cover", zIndex: 3, rate: 0.5, loop: false } },
        { id: "s21", kind: "action", payload: { action: "vfx", operation: "setRate", objectName: "petals", target: PETALS, rate: 2 } },
        { id: "s22", kind: "action", payload: { action: "vfx", operation: "show", objectName: "petals", target: PETALS, durationMs: 500 } },
        { id: "s23", kind: "action", payload: { action: "vfx", operation: "hide", objectName: "petals", target: PETALS, durationMs: 500 } },
        { id: "s24", kind: "action", payload: { action: "vfx", operation: "pause", objectName: "petals", target: PETALS } },
        { id: "s25", kind: "action", payload: { action: "vfx", operation: "resume", objectName: "petals", target: PETALS } },
    ] as never)),

    "the raw effect channel": scene([
        { id: "d1", kind: "action", payload: { action: "image", operation: "create", objectName: "bird", assetId: "asset-bird" } },
        { id: "d2", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { position: { xalign: 0.75, yalign: 0.5 } }, durationMs: 500 } } },
        { id: "d3", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { maskAssetId: "asset-mask" }, durationMs: 400 } } },
        { id: "d4", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { maskAssetId: null } } } },
        { id: "d5", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { clipPath: "circle(40%)" } } } },
        { id: "d6", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { clipPath: null } } } },
        { id: "d7", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { filter: { blur: 4 } }, durationMs: 300, easing: "linear" } } },
        { id: "d8", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { filter: null } } } },
        { id: "d9", kind: "action", payload: { action: "displayable", operation: "transform", target: { builtin: "background", name: "Scene background", kind: "image" }, transform: { to: { backdropFilter: "blur(8px)" } } } },
        { id: "d10", kind: "action", payload: { action: "displayable", operation: "transform", target: { builtin: "background", name: "Scene background", kind: "image" }, transform: { to: { mixBlendMode: "multiply" } } } },
        { id: "d11", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { to: { filter: { brightness: 0.5 } } } } },
        { id: "d12", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { clipReveal: { kind: "circleReveal" }, durationMs: 600 } } },
        { id: "d13", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { clipReveal: { kind: "circleClose" } } } },
        { id: "d14", kind: "action", payload: { action: "displayable", operation: "transform", target: { kind: "image", name: "bird", sourceBlockId: "d1" }, transform: { clipReveal: { kind: "wipe" } } } },
        { id: "d15", kind: "action", payload: { action: "displayable", operation: "show", target: { builtin: "background", name: "Scene background", kind: "image" }, transform: { to: { opacity: 1 }, durationMs: 300 } } },
        { id: "d16", kind: "action", payload: { action: "displayable", operation: "hide", target: { builtin: "background", name: "Scene background", kind: "image" } } },
    ] as never),

    "camera, screen and scene verbs": scene([
        { id: "e1", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { position: { xalign: 0.25, yalign: 0.5 } }, durationMs: 800 } } },
        { id: "e2", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { zoom: 1.4 }, durationMs: 1200 } } },
        { id: "e3", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { rotation: 15 } } } },
        { id: "e4", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { filter: { brightness: 0.6 } }, durationMs: 500, easing: "easeIn" } } },
        { id: "e5", kind: "action", payload: { action: "camera", operation: "reset", durationMs: 300 } },
        { id: "e6", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "animation", animationId: "anim-shake" } } },
        { id: "e7", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { lens: { preset: "blink", inMs: 200, outMs: 200, holdMs: 100, color: "#ffffff", easing: "linear" } } } } },
        { id: "e8", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { lens: { preset: "vignettePulse", amount: 0.6 } } } } },
        { id: "e14", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { look: { preset: "moonlight", intensity: 0.8 } }, durationMs: 700 } } },
        { id: "e15", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { filterRaw: "sepia(1) blur(2px)" } } } },
        // The moving grade, with the easing its preset seeds. A look's timing is part of the look, so
        // a script that printed the grade and dropped the tempo would read back as a different row.
        { id: "e18", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { look: { preset: "hangover", intensity: 1 } }, durationMs: 650, easing: "easeInOut" } } },
        { id: "e16", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { lens: { preset: "slowBlink", inMs: 80, holdMs: 400, outMs: 900 } } } } },
        { id: "e17", kind: "action", payload: { action: "camera", operation: "transform", transform: { mode: "props", to: { lens: { preset: "vignettePulse", inner: 30, outer: 70 } } } } },
        { id: "e9", kind: "action", payload: { action: "nvl", transition: { to: { opacity: 1 }, durationMs: 400 } } },
        { id: "e10", kind: "action", payload: { action: "wait", mode: "duration", durationMs: 1500 } },
        { id: "e11", kind: "action", payload: { action: "wait", mode: "click" } },
        { id: "e12", kind: "action", payload: { action: "setBackground", color: "#101018" } },
        { id: "e13", kind: "jump", payload: { targetSceneId: "scene-2", transition: { kind: "dissolve", durationMs: 600 } } },
        // The returnable jump, alone and beside a transition: the flag is a bare word on the line, so
        // a script that carries it has to parse back to the same row.
        { id: "e14", kind: "jump", payload: { targetSceneId: "scene-2", returnable: true } },
        { id: "e15", kind: "jump", payload: { targetSceneId: "scene-2", returnable: true, transition: { kind: "fadeIn", durationMs: 400 } } },
    ] as never),

    "control flow": scene([
        { id: "f-var", kind: "declaration", payload: { scope: "scene", name: "trust", valueType: "number", defaultValue: 0, storageKey: "f-var" } },
        { id: "f1", kind: "control", payload: { control: "condition" }, children: ["f2", "f4", "f6"] },
        { id: "f2", kind: "control", payload: { control: "conditionBranch", branch: "if", condition: { kind: "expression", expression: expr("trust > 0", [{ name: "trust", ref: { scope: "scene", variableId: "f-var" } }]) } }, children: ["f3"] },
        { id: "f3", kind: "nodeAction", payload: { action: "narration", text: text("那……一起走？", "narration") } },
        { id: "f4", kind: "control", payload: { control: "conditionBranch", branch: "elseIf", condition: { kind: "expression", expression: expr("trust == 0", [{ name: "trust", ref: { scope: "scene", variableId: "f-var" } }]) } }, children: ["f5"] },
        { id: "f5", kind: "nodeAction", payload: { action: "narration", text: text("……", "narration") } },
        { id: "f6", kind: "control", payload: { control: "conditionBranch", branch: "else" }, children: ["f7"] },
        { id: "f7", kind: "nodeAction", payload: { action: "narration", text: text("那我先走了。", "narration") } },
        { id: "f8", kind: "control", payload: { control: "repeat", times: 3 }, children: ["f9"] },
        { id: "f9", kind: "control", payload: { control: "break" } },
        { id: "f10", kind: "control", payload: { control: "repeat", until: { kind: "expression", expression: expr("trust >= 10", [{ name: "trust", ref: { scope: "scene", variableId: "f-var" } }]) } }, children: ["f11"] },
        { id: "f11", kind: "action", payload: { action: "wait", mode: "click" } },
        { id: "f12", kind: "control", payload: { control: "parallel", mode: "allAsync" }, children: ["f13"] },
        { id: "f13", kind: "control", payload: { control: "sequence" }, children: ["f14"] },
        { id: "f14", kind: "control", payload: { control: "race" }, children: ["f15"] },
        { id: "f15", kind: "control", payload: { control: "label", name: "after refusal" } },
        { id: "f16", kind: "control", payload: { control: "goto", targetLabel: "after refusal" } },
        { id: "f17", kind: "control", payload: { control: "cut", appTagId: "tag-demo" } },
        // The page is spelled by name in the script and stored as an id, so this row only
        // survives the trip if both directions have a table - the printer had one first.
        { id: "f18", kind: "control", payload: { control: "quit", surfaceId: "surface-map" } },
    ] as never),

    "declarations and data": scene([
        { id: "g1", kind: "declaration", payload: { scope: "scene", name: "trust", valueType: "number", defaultValue: 0, storageKey: "g1" } },
        { id: "g2", kind: "declaration", payload: { scope: "saved", name: "met", valueType: "boolean", defaultValue: false, storageKey: "g2", description: "她对我的信任" } },
        { id: "g3", kind: "declaration", payload: { scope: "persistent", name: "player name", valueType: "string", defaultValue: "旅人", storageKey: "g3" } },
        { id: "g4", kind: "action", payload: { action: "setVariable", target: { scope: "scene", variableId: "g1" }, value: 100 } },
        { id: "g5", kind: "action", payload: { action: "setVariable", target: { scope: "saved", variableId: "g2" }, value: true } },
        { id: "g6", kind: "action", payload: { action: "setVariable", target: { scope: "persistent", variableId: "g3" }, value: "爱丽丝" } },
        {
            id: "g7",
            kind: "action",
            payload: {
                action: "setVariable",
                target: { scope: "scene", variableId: "g1" },
                value: null,
                expression: expr("trust + 1", [{ name: "trust", ref: { scope: "scene", variableId: "g1" } }]),
            },
        },
    ] as never),

    "rich text and escaping": scene([
        { id: "h-var", kind: "declaration", payload: { scope: "scene", name: "trust", valueType: "number", defaultValue: 0, storageKey: "h-var" } },
        {
            id: "h1",
            kind: "nodeAction",
            payload: {
                action: "narration",
                text: text("重要，还有", "narration", [
                    { text: "重要", marks: { bold: true, italic: true, color: "#ff8080" } },
                    { pause: 400 },
                    { interpolation: { kind: "variable", target: { scope: "scene", variableId: "h-var" } } },
                    { text: "，还有", marks: { ruby: "かのじょ", cps: 8, fontSize: 32 } },
                    { pause: true },
                    { interpolation: { kind: "expression", expression: expr("trust + 1", [{ name: "trust", ref: { scope: "scene", variableId: "h-var" } }]) }, marks: { italic: true } },
                ]),
            },
        },
        { id: "h2", kind: "nodeAction", payload: { action: "narration", text: text("show me the money", "narration") } },
        { id: "h3", kind: "nodeAction", payload: { action: "narration", text: text("他说: 你好，她说: 再见", "narration") } },
        { id: "h4", kind: "nodeAction", payload: { action: "narration", text: text("# not a note", "narration") } },
        { id: "h5", kind: "nodeAction", payload: { action: "narration", text: text("大括号 {1} 与反斜杠 \\ 都在", "narration") } },
        { id: "h6", kind: "nodeAction", payload: { action: "narration", text: text(" 缩进过的一行 ", "narration") } },
        { id: "h7", kind: "note", payload: { text: text("注释里也有: 冒号", "note") } },
        {
            id: "h12",
            kind: "nodeAction",
            payload: {
                action: "narration",
                // The two marks the type panel writes. The step carries a sign, which the number
                // argument has to print and read back as one.
                text: text("それはわたしが決めた", "narration", [
                    { text: "それは" },
                    { text: "わたし", marks: { emphasis: "dot" } },
                    { text: "が" },
                    { text: "決めた", marks: { emphasis: "under-dot", fontSizeStep: -2 } },
                ]),
            },
        },
        {
            id: "h10",
            kind: "nodeAction",
            payload: {
                action: "narration",
                // A colour function and a ruby reading both hold spaces, which is what tore the tag
                // open before the argument learned to quote itself.
                text: text("彼女", "narration", [
                    { text: "彼女", marks: { color: "rgb(56, 189, 248)", ruby: "かの じょ" } },
                ]),
            },
        },
        {
            id: "h13",
            kind: "nodeAction",
            payload: {
                action: "narration",
                // An inline effect is an id and its parameters as `key=value` words; a run inside it
                // keeps its own marks, and an effect left at its defaults carries no parameters.
                text: text("别过来！快跑提示", "narration", [
                    { text: "别过来！", marks: { effect: { id: "narraleaf.text-effects.shake", params: { intensity: 6, speed: 1.5 } } } },
                    { text: "快跑", marks: { bold: true, effect: { id: "narraleaf.text-effects.shake" } } },
                    { text: "提示", marks: { effect: { id: "narraleaf.text-effects.tip", params: { title: "A \"quoted\" note", body: "One line" } } } },
                ]),
            },
        },
        { id: "h8", kind: "nodeAction", payload: { action: "choice" }, children: ["h9", "h11"] },
        { id: "h9", kind: "nodeAction", payload: { action: "choiceOption", text: text("问她:", "choiceText") } },
        // An option whose text opens with a keyword: prose, and it has to still be prose after a trip
        // through the printer.
        { id: "h11", kind: "nodeAction", payload: { action: "choiceOption", text: text("show me the money", "choiceText") } },
    ] as never),

    // Two escaping/printing gaps found on a real project, both of the same family: a value the
    // printer wrote verbatim that the reader could not take back.
    "prose ending in the speaker separator, and a json default": scene([
        // `他说:` printed bare and read back as a speaker with nothing to say - the separator escape
        // matched "separator + space" and a line merely ENDING in one slipped through.
        { id: "j1", kind: "nodeAction", payload: { action: "narration", text: text("他说:", "narration") } },
        { id: "j2", kind: "nodeAction", payload: { action: "narration", text: text("他说: 你好，她说: 再见", "narration") } },
        // `String(value)` on an object is `[object Object]` - not a value, not reversible, not readable.
        { id: "j3", kind: "declaration", payload: { scope: "scene", name: "inv", valueType: "json", defaultValue: [1, 2], storageKey: "j3" } },
        { id: "j4", kind: "declaration", payload: { scope: "scene", name: "flags", valueType: "json", defaultValue: { a: true }, storageKey: "j4" } },
    ] as never),

    // An option's words that happen to hold a condition lead - the live ones and the retired ones.
    // Printed bare, the first two would come back as conditions and the last two would be refused.
    "option words that hold a condition lead": scene([
        { id: "k1", kind: "nodeAction", payload: { action: "choice" }, children: ["k2", "k3", "k4", "k5"] },
        { id: "k2", kind: "nodeAction", payload: { action: "choiceOption", text: text("Ask him to hide if he can", "choiceText") } },
        { id: "k3", kind: "nodeAction", payload: { action: "choiceOption", text: text("Run, and disable if caught", "choiceText") } },
        { id: "k4", kind: "nodeAction", payload: { action: "choiceOption", text: text("I'll show if you ask", "choiceText") } },
        { id: "k5", kind: "nodeAction", payload: { action: "choiceOption", text: text("enable if needed", "choiceText") } },
    ] as never),

    "disabled rows and an invalid one": scene([
        { id: "i1", kind: "action", payload: { action: "wait", mode: "duration", durationMs: 1500 }, disabled: true },
        { id: "i2", kind: "nodeAction", payload: { action: "narration", text: text("这一行被关掉了", "narration") }, disabled: true },
        { id: "i3", kind: "nodeAction", payload: { action: "choice", prompt: text("要说点什么吗？", "choicePrompt") }, disabled: true, children: ["i4"] },
        { id: "i4", kind: "nodeAction", payload: { action: "choiceOption", text: text("「说吧。」", "choiceText") } },
    ] as never),
};

// --- The property ---------------------------------------------------------------------------------------

describe("print then parse", () => {
    for (const [name, fixture] of Object.entries(corpus)) {
        it(`gives back the same blocks: ${name}`, () => {
            roundTrip(fixture, NARRALANG_DEFAULT_DIALECT);
        });

        // The same property through a table that disagrees about every word, preposition, fence and
        // marker. One table, walked in two directions.
        it(`gives back the same blocks in a swapped dialect: ${name}`, () => {
            roundTrip(fixture, SHOUTED);
        });
    }
});

describe("print, parse, print", () => {
    // The weaker property, asserted on the same corpus: whatever the parse decided, printing it again
    // must produce the script it came from. It holds for rows whose payload identity cannot survive
    // the trip (a plain run split in two, a `value` a script never carries), which is why it is worth
    // asserting separately.
    for (const [name, fixture] of Object.entries(corpus)) {
        it(`is idempotent: ${name}`, () => {
            const first = printNarralangSceneWithDialect(
                fixture,
                { ...lookups, scenes: { ...SCENE_TABLE, "scene-1": fixture } },
                NARRALANG_DEFAULT_DIALECT,
            ).text;
            const parsed = parseNarralangSceneWithDialect(first, parseLookups, NARRALANG_DEFAULT_DIALECT, { sceneLayers: fixture.layers });
            // The reparsed scene is what the second print reads its own names out of - a persistent
            // variable is named by scanning the scenes it is declared in, and those rows are new.
            const reparsed = { ...fixture, rootBlockIds: parsed.rootBlockIds, blocks: parsed.blocks };
            const again = printNarralangSceneWithDialect(
                reparsed,
                { ...lookups, scenes: { ...SCENE_TABLE, "scene-1": reparsed } },
                NARRALANG_DEFAULT_DIALECT,
            );
            expect(again.text).toBe(first);
            expect(again.issues).toEqual([]);
        });
    }
});

describe("a scene written before stable references", () => {
    /**
     * The same rows the corpus carries, with every `target` taken off - which is exactly the shape of
     * every document authored before references existed.
     */
    const legacy = scene([
        { id: "l1", kind: "action", payload: { action: "image", operation: "create", objectName: "bird", assetId: "asset-bird" } },
        { id: "l2", kind: "action", payload: { action: "image", operation: "show", objectName: "bird" } },
        { id: "l3", kind: "action", payload: { action: "text", operation: "create", objectName: "title", text: "第一章" } },
        { id: "l4", kind: "action", payload: { action: "text", operation: "setText", objectName: "title", text: "第二章" } },
        { id: "l5", kind: "action", payload: { action: "video", operation: "play", objectName: "op", assetId: "asset-op" } },
        { id: "l6", kind: "action", payload: { action: "video", operation: "pause", objectName: "op" } },
        { id: "l7", kind: "action", payload: { action: "audio", operation: "playSound", assetId: "asset-door", objectName: "door" } },
        { id: "l8", kind: "action", payload: { action: "audio", operation: "stopSound", objectName: "door" } },
    ] as never);

    it("comes back from a script round trip with them", () => {
        // The dividend of resolving a reference from the script rather than carrying one across: the
        // parse binds each addressing row to the row that really declares its object, so reading a
        // scene through the text view UPGRADES it instead of leaving it where it was.
        for (const block of Object.values(legacy.blocks)) {
            expect((block.payload as { target?: unknown }).target).toBeUndefined();
        }

        const printed = printNarralangSceneWithDialect(
            legacy,
            { ...lookups, scenes: { ...SCENE_TABLE, "scene-1": legacy } },
            NARRALANG_DEFAULT_DIALECT,
        );
        expect(printed.issues).toEqual([]);
        const parsed = parseNarralangSceneWithDialect(printed.text, parseLookups, NARRALANG_DEFAULT_DIALECT);
        expect(parsed.diagnostics).toEqual([]);

        const ids = parsed.rootBlockIds;
        const target = (index: number): unknown => (parsed.blocks[ids[index]].payload as { target?: unknown }).target;

        // A row that DECLARES an object is the one being pointed at, so it points at nothing itself.
        expect(target(0)).toBeUndefined();
        expect(target(2)).toBeUndefined();
        expect(target(4)).toBeUndefined();
        expect(target(6)).toBeUndefined();

        expect(target(1)).toEqual({ kind: "image", name: "bird", label: "bird", sourceBlockId: ids[0] });
        expect(target(3)).toEqual({ kind: "text", name: "title", label: "title", sourceBlockId: ids[2] });
        expect(target(5)).toEqual({ name: "op", label: "op", sourceBlockId: ids[4] });
        expect(target(7)).toEqual({ name: "door", label: "door", sourceBlockId: ids[6] });
    });

    it("keeps a name no row in the script declares as a name, and says nothing about it", () => {
        // A subject the language does not require to exist. Refusing it here would be the parser
        // deciding what the compiler decides - and one diagnostic refuses a whole reconcile, so an
        // author would lose an edit over a row that reads perfectly well.
        const parsed = parseNarralangSceneWithDialect("image source poster #101018", parseLookups, NARRALANG_DEFAULT_DIALECT);

        expect(parsed.diagnostics).toEqual([]);
        expect(parsed.blocks[parsed.rootBlockIds[0]].payload)
            .toEqual({ action: "image", operation: "setSource", objectName: "poster", color: "#101018" });
    });
});

describe("a scene renamed from the inspector", () => {
    /**
     * What a rename leaves behind. Only the DECLARING row's name is edited; every row that addresses
     * the object keeps the name it was written with, beside the reference that follows.
     *
     * The script view is where that gap used to be fatal rather than merely confusing: printing the
     * stored name declared `crow` and addressed `bird`, the parser found no declaration for `bird`,
     * and one `unknownName` refuses the WHOLE scene for text editing.
     */
    const renamed = scene([
        { id: "r1", kind: "action", payload: { action: "image", operation: "create", objectName: "crow", assetId: "asset-mask" } },
        {
            id: "r2",
            kind: "action",
            payload: { action: "image", operation: "show", objectName: "bird", target: { kind: "image", name: "bird", label: "bird", sourceBlockId: "r1" } },
        },
        { id: "r3", kind: "action", payload: { action: "audio", operation: "playSound", assetId: "asset-door", objectName: "gate" } },
        {
            id: "r4",
            kind: "action",
            payload: { action: "audio", operation: "stopSound", objectName: "door", target: { name: "door", label: "door", sourceBlockId: "r3" } },
        },
    ] as never);

    it("addresses the object by the name its declaring row carries now", () => {
        const printed = printNarralangSceneWithDialect(
            renamed,
            { ...lookups, scenes: { ...SCENE_TABLE, "scene-1": renamed } },
            NARRALANG_DEFAULT_DIALECT,
        );
        expect(printed.issues).toEqual([]);
        // Twice each: the row that declares the name and the row that addresses it agree.
        expect(printed.text.match(/crow/g)).toHaveLength(2);
        expect(printed.text.match(/gate/g)).toHaveLength(2);
        expect(printed.text).not.toContain("bird");
        expect(printed.text).not.toContain("door_close as door");

        // And so the scene is editable as text at all, which is the part a rename used to cost.
        const parsed = parseNarralangSceneWithDialect(printed.text, parseLookups, NARRALANG_DEFAULT_DIALECT);
        expect(parsed.diagnostics).toEqual([]);
        const ids = parsed.rootBlockIds;
        expect(parsed.blocks[ids[1]].payload)
            .toMatchObject({ action: "image", operation: "show", objectName: "crow", target: { sourceBlockId: ids[0] } });
        expect(parsed.blocks[ids[3]].payload)
            .toMatchObject({ action: "audio", operation: "stopSound", objectName: "gate", target: { sourceBlockId: ids[2] } });
    });
});

// --- The returnable jump's own line -----------------------------------------------------------------

describe("a jump that comes back", () => {
    /** The scene's printed rows, without the `scene ...:` header or the indent. */
    function rows(fixture: StoryScene): string[] {
        return roundTrip(fixture, NARRALANG_DEFAULT_DIALECT).split(/\r?\n/).slice(1).map(line => line.trim()).filter(Boolean);
    }

    it("prints the flag as a bare word after the scene name, quoted name or not", () => {
        expect(rows(scene([
            { id: "k1", kind: "jump", payload: { targetSceneId: "scene-2", returnable: true } },
            { id: "k2", kind: "jump", payload: { targetSceneId: "scene-3", returnable: true } },
        ] as never))).toEqual(["jump '天台 · 夜' return", "jump Storeroom return"]);
    });

    it("puts the flag before the transition tail, and takes both back", () => {
        expect(rows(scene([
            { id: "k1", kind: "jump", payload: { targetSceneId: "scene-2", returnable: true, transition: { kind: "fadeIn", durationMs: 400 } } },
        ] as never))).toEqual(["jump '天台 · 夜' return with fade-in 0.4"]);
    });

    it("writes nothing at all on a jump that was never flagged", () => {
        // The regression guard for every script already on disk: a plain jump prints the line it has
        // always printed, so adopting the flag is what changes a project's script file rather than
        // upgrading Studio. Compared as whole lines, because a trailing word is exactly the failure.
        expect(rows(scene([
            { id: "k1", kind: "jump", payload: { targetSceneId: "scene-2" } },
            { id: "k2", kind: "jump", payload: { targetSceneId: "scene-2", transition: { kind: "dissolve", durationMs: 600 } } },
        ] as never))).toEqual(["jump '天台 · 夜'", "jump '天台 · 夜' with fade 0.6"]);
    });

    it("tells a scene named `return` apart from the flag", () => {
        // The slots are read in order - the name binds first - so `jump return` is a plain jump to
        // the scene of that name and `jump return return` is a call to it. Nothing here quotes the
        // name, which is what makes this worth pinning: if the flag were ever read first, an author
        // with an unluckily named scene would silently get the other row.
        expect(rows(scene([
            { id: "k1", kind: "jump", payload: { targetSceneId: "scene-4" } },
            { id: "k2", kind: "jump", payload: { targetSceneId: "scene-4", returnable: true } },
        ] as never))).toEqual(["jump return", "jump return return"]);
    });
});

describe("an option's two conditions", () => {
    // The words say what the game does: `hiddenWhen` hides the option while its expression is true,
    // `disabledWhen` greys it out while its expression is true. These leads were once `show if` and
    // `enable if` over the same stored fields, which read as the exact opposite of what played.
    const menu = scene([
        { id: "o-var", kind: "declaration", payload: { scope: "scene", name: "trust", valueType: "number", defaultValue: 0, storageKey: "o-var" } },
        { id: "o1", kind: "nodeAction", payload: { action: "choice" }, children: ["o2"] },
        {
            id: "o2",
            kind: "nodeAction",
            payload: {
                action: "choiceOption",
                text: text("Stay", "choiceText"),
                hiddenWhen: { kind: "expression", expression: expr("trust > 0", [{ name: "trust", ref: { scope: "scene", variableId: "o-var" } }]) },
                disabledWhen: { kind: "expression", expression: expr("trust == 0", [{ name: "trust", ref: { scope: "scene", variableId: "o-var" } }]) },
            },
        },
    ] as never);

    it("prints hiddenWhen as `hide if` and disabledWhen as `disable if`", () => {
        const printed = roundTrip(menu, NARRALANG_DEFAULT_DIALECT);

        expect(printed).toContain("  Stay hide if trust > 0 disable if trust == 0");
        expect(printed).not.toMatch(/show if|enable if/);
    });

    it("reads `hide if` into hiddenWhen and `disable if` into disabledWhen, unnegated", () => {
        const parsed = parseNarralangSceneWithDialect(
            ["var trust: number = 0", "menu:", "  Stay hide if trust > 0 disable if trust == 0"].join("\n"),
            parseLookups,
            NARRALANG_DEFAULT_DIALECT,
        );

        expect(parsed.diagnostics).toEqual([]);
        const option = Object.values(parsed.blocks).find((block) => (block.payload as { action?: string }).action === "choiceOption");
        expect(option?.payload).toMatchObject({
            text: { value: "Stay" },
            hiddenWhen: { kind: "expression", expression: { source: "trust > 0" } },
            disabledWhen: { kind: "expression", expression: { source: "trust == 0" } },
        });
    });

    it("refuses the retired leads rather than reading them either way", () => {
        for (const line of ["  Stay show if trust > 0", "  Stay enable if trust == 0"]) {
            const parsed = parseNarralangSceneWithDialect(["var trust: number = 0", "menu:", line].join("\n"), parseLookups, NARRALANG_DEFAULT_DIALECT);

            expect(parsed.diagnostics.map((diagnostic) => diagnostic.reason)).toEqual(["retiredLead"]);
        }
    });
});
