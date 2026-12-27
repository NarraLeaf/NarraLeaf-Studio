import { afterEach, describe, expect, it } from "vitest";
import type { StoryBlock, StoryDeclarationPayload, StoryScene } from "@shared/types/story";
import { commandI18nStore, i18nStore } from "@/lib/i18n";
import { LOCALIZED_COMMANDS_DEFAULT } from "@/lib/settings/commandLanguageOptions";
import { parseCommandLine } from "./storyCommandParser";
import { resolveCommandLine, type StoryCommandContext } from "./storyCommandResolution";
import { getCommandSpec } from "./commands/registry";
import { projectStoryCommandLine, type StoryCommandLineLookups } from "./storyCommandLine";
import { storyCommandLineParts } from "./StoryCommandLineView";
import { contextForRowLine, rewriteRowFromLine } from "./storyRowRewrite";
import { rewritesRowInPlace } from "./storySceneBlockUtils";
import { parseStoryExpression, type StoryExpressionScope } from "@shared/utils/storyExpressionParser";

const NO_VARIABLES = { lookup: () => null, lookupIn: () => null } as unknown as StoryExpressionScope;

/**
 * The row reads back as the line that made it.
 *
 * Two things are asserted, and the second is the one that matters: the line LOOKS right (a handful of
 * shapes, in both command languages), and the line PARSES BACK to the same payload. A projection that
 * only looked right would be free to invent a spelling no author could type; the round trip is what
 * makes "the row shows the command" a fact rather than a resemblance.
 */

const CONTEXT: StoryCommandContext = {
    images: [{ id: "i1", name: "forest_day" }, { id: "i2", name: "night" }],
    audio: [{ id: "a1", name: "theme" }, { id: "a2", name: "hit" }],
    videos: [{ id: "v1", name: "intro" }],
    assetSets: [],
    characters: [{ id: "c1", name: "Alice" }, { id: "c2", name: "Doll" }],
    tempSpeakers: [],
    scenes: [{ id: "s1", name: "Chapter 2" }],
    choiceOptions: [],
    valueBlueprints: [],
    audioTracks: [
        { id: "bgm", name: "Music" },
        { id: "sound", name: "SFX" },
        { id: "voice", name: "Voice" },
        { id: "t_amb", name: "Ambience" },
    ],
    labels: ["intro", "after refusal"],
    appTags: [{ id: "release", name: "main" }, { id: "demo", name: "Demo" }],
    surfaces: [],
    inputActions: [],
    variables: [
        { name: "gold", ref: { scope: "scene", variableId: "var_gold" }, valueType: "number", defaultValue: 10 },
    ],
    appearanceByCharacterId: { c1: [{ id: "t1", name: "smile" }, { id: "t2", name: "angry" }], c2: [] },
    puppetCharacterIds: ["c2"],
    puppetByCharacterId: {
        c2: { motions: ["run"], expressions: ["smile"], skins: ["winter"], params: [{ id: "ParamAngleX", min: -30, max: 30, default: 0 }] },
    },
    stageObjects: { image: ["hero"], text: ["title"], layer: ["overlay"], video: ["clip"], audio: ["music"], vfx: ["petals"] },
    // The clip an earlier `/play` defined: `clip`, playing the file `intro`.
    videoClips: { clip: { assetId: "v1" } },
};

/** The scene the rows live in — it holds the `gold` declaration a `/set` row's variable ref resolves against. */
const SCENE: StoryScene = {
    id: "s1",
    name: "Chapter 2",
    blocks: {
        var_gold: {
            id: "var_gold",
            parentId: null,
            childrenIds: [],
            kind: "declaration",
            payload: { scope: "scene", name: "gold", valueType: "number", defaultValue: 10, storageKey: "var_gold" },
        },
    },
    rootBlockIds: ["var_gold"],
} as unknown as StoryScene;

const LOOKUPS: StoryCommandLineLookups = {
    character: id => (CONTEXT.characters.find(entry => entry.id === id) ?? null),
    assetName: id => [...CONTEXT.images, ...CONTEXT.audio, ...CONTEXT.videos].find(entry => entry.id === id)?.name ?? null,
    audioTrackName: id => CONTEXT.audioTracks.find(entry => entry.id === id)?.name ?? null,
    appearanceName: (characterId, refId) => CONTEXT.appearanceByCharacterId[characterId]?.find(ref => ref.id === refId)?.name ?? null,
    appearanceOptions: characterId => CONTEXT.appearanceByCharacterId[characterId] ?? [],
    commandContext: CONTEXT,
    scene: SCENE,
    scenes: { s1: SCENE },
};

let nextId = 0;
const generateId = () => `id_${nextId++}`;

/**
 * Parse → resolve → build, the exact path Enter takes. Throws if the line would not commit.
 *
 * The context is a parameter so a describe with its own scene can build rows that resolve against
 * IT — a reference is only as good as the declarations it was resolved against, and a row built
 * against the fixture above would carry none of the anchors the one below is about.
 */
function build(source: string, context: StoryCommandContext = CONTEXT): StoryBlock {
    const line = parseCommandLine(source);
    if (line.kind !== "command" || !line.def) {
        throw new Error(`not a command: ${source}`);
    }
    expect(line.issues, source).toEqual([]);
    const { args, issues } = resolveCommandLine(line, context);
    expect(issues, source).toEqual([]);
    const spec = getCommandSpec(line.def.commandId);
    if (!spec?.build) {
        throw new Error(`no build on ${line.def.commandId}`);
    }
    return spec.build(args, { generateId, context });
}

/**
 * The payload as the round trip may compare it: everything except a declaration's `storageKey`, which
 * is the block's own freshly minted id and therefore differs by construction on the second build.
 */
function comparable(block: StoryBlock): StoryBlock["payload"] {
    if (block.kind !== "declaration") {
        return block.payload;
    }
    const { storageKey, ...rest } = block.payload;
    expect(storageKey, "a declaration keys its storage by its own id").toBe(block.id);
    return rest as StoryBlock["payload"];
}

function project(source: string): string {
    const line = projectStoryCommandLine(build(source), LOOKUPS);
    if (!line) {
        throw new Error(`no command line for: ${source}`);
    }
    return line.source;
}

/**
 * A declaration row assembled from its payload, for the rows no command line can build any more — the
 * two retired project scopes — and for the shapes an author reaches by editing rather than by typing.
 */
function declarationRow(payload: Omit<StoryDeclarationPayload, "storageKey">): StoryBlock {
    return { id: "d1", parentId: null, childrenIds: [], kind: "declaration", payload: { ...payload, storageKey: "d1" } };
}

afterEach(() => {
    // The command vocabulary follows the interface locale unless the author pinned it, so setting the
    // one locale is what a test does — and restoring the preference is what keeps the tables clean.
    commandI18nStore.setPreference(LOCALIZED_COMMANDS_DEFAULT);
    i18nStore.setLocale("en");
});

describe("projectStoryCommandLine", () => {
    it.each(["hero", "title", "overlay"])("keeps %s's show position after saving and re-editing", subject => {
        const original = build(`/show ${subject} pos=0.25,0.5 xoffset=40 yoffset=-12 d=0.3 opacity=0.6`);
        const reloaded = JSON.parse(JSON.stringify(original)) as StoryBlock;
        const projected = projectStoryCommandLine(reloaded, LOOKUPS);
        expect(projected?.source).toContain("pos=0.25,0.5");
        expect(projected?.source).toContain("xoffset=40");
        expect(projected?.source).toContain("yoffset=-12");
        expect(projected?.source).toContain("opacity=0.6");
        const rebuilt = build(projected!.source);
        expect(rewritesRowInPlace(reloaded, rebuilt)).toBe(true);
        expect(JSON.parse(JSON.stringify(rebuilt.payload))).toEqual(reloaded.payload);
    });

    it.each(["en", "zh", "ja"] as const)("round-trips a positioned existing image in %s", locale => {
        i18nStore.setLocale(locale);
        const original = build("/show hero pos=right opacity=0.6");
        const projected = projectStoryCommandLine(original, LOOKUPS)!;
        expect(build(projected.source).payload).toEqual(original.payload);
    });

    it.each(["hero", "title", "overlay"])("keeps %s's explicit full opacity with its placement", subject => {
        const original = build(`/show ${subject} pos=left opacity=1 d=0.3`);
        const line = projectStoryCommandLine(original, LOOKUPS)!;
        expect(line.source).toContain("opacity=1");
        expect(build(line.source).payload).toEqual(original.payload);
    });

    it.each(["hero", "title", "overlay"])("keeps %s's precise position when its line is rebuilt", subject => {
        for (const position of ["0.123456,0.543219", "0.00000001,0.543219"]) {
            const original = build(`/show ${subject} pos=${position} xoffset=0.123456 yoffset=-0.00000001`);
            const line = projectStoryCommandLine(original, LOOKUPS)!;
            expect(build(line.source).payload).toEqual(original.payload);
        }
    });

    it.each(["hero", "title", "overlay"])("keeps %s's opacity and offsets when its placement is edited inline", subject => {
        const original = build(`/show ${subject} pos=0.25,0.5 xoffset=40 opacity=0.6 d=0.3`);
        const line = projectStoryCommandLine(original, LOOKUPS)!;
        const placement = line.edits.find(edit => edit.value === "0.25,0.5")!;
        expect(placement).toBeDefined();
        expect(placement.apply("right")).toMatchObject({
            transform: { to: { position: { xalign: 0.75, yalign: 0.5, xoffset: 40 }, opacity: 0.6 }, durationMs: 300 },
        });
    });

    it("writes the line the author typed, spelled out in full", () => {
        // The abbreviations an author may TYPE are not what the row reads back: the key is written in
        // whatever spelling the command language offers, and the seconds are the seconds.
        expect(project("/hide Alice out=fade d=1")).toBe("/hide Alice out=fade d=1s");
        expect(project("/bg forest_day t=fade d=0.5")).toBe("/bg forest_day t=fade d=0.5s");
        expect(project("/show Alice pos=left d=0.3")).toBe("/show Alice pos=left d=0.3s");
        expect(project("/wait 1.5")).toBe("/wait 1.5s");
        expect(project("/wait click")).toBe("/wait click");
    });

    /**
     * `/show <asset>` - the row that creates what it reveals.
     *
     * `name=` is on the line even where it repeats the file's own name, and that is the whole point of
     * it being there: once the row exists, the element it made answers to that word on stage, so a
     * line without the key would read back as a reveal of that element and quietly drop the source.
     * The second half of this test is that failure, prevented.
     */
    it("names the element a show row creates, so the line reads back as the row that made it", () => {
        // The house reveal fills the slots the line left empty, the same one `/show Alice` prints.
        expect(project("/show night")).toBe("/show night name=night in=fade d=0.25s");
        expect(project("/show night name=sky pos=center")).toBe("/show night name=sky pos=center d=0.25s");

        // The context as it is once the row exists: the picture is on stage under its own name.
        const staged: StoryCommandContext = {
            ...CONTEXT,
            stageObjects: { ...CONTEXT.stageObjects, image: [...CONTEXT.stageObjects.image, "night"] },
        };
        expect(comparable(build("/show night name=night", staged))).toMatchObject({
            action: "image", operation: "show", objectName: "night", assetId: "i2",
        });
        // And without the key it is a reveal of what is on stage, which is what `/show` has always meant.
        expect(comparable(build("/show night", staged)))
            .toMatchObject({ action: "image", operation: "show", objectName: "night" });
        expect((build("/show night", staged).payload as { assetId?: string }).assetId).toBeUndefined();
    });

    it("names the clip a play row creates, on the same terms as a show row", () => {
        expect(project("/play intro")).toBe("/play intro name=intro");
        expect(project("/play intro name=cutscene")).toBe("/play intro name=cutscene");
        // Playing a clip again builds a row that carries its file, so it prints as the play it is.
        expect(project("/play clip")).toBe("/play intro name=clip");

        // Once the row exists the clip answers to its own name on stage, and the key is what keeps
        // the line reading back as the row that builds it.
        const staged: StoryCommandContext = {
            ...CONTEXT,
            stageObjects: { ...CONTEXT.stageObjects, video: [...CONTEXT.stageObjects.video, "intro"] },
        };
        expect(comparable(build("/play intro name=intro", staged))).toMatchObject({
            action: "video", operation: "play", objectName: "intro", assetId: "v1",
        });
    });

    it("says how a clip leaves only where the row says something its form does not", () => {
        const lines: [typed: string, printed: string][] = [
            // The cutscene's default - clear away with the default fade - is the bare line.
            ["/play intro", "/play intro name=intro"],
            ["/play intro out=fade", "/play intro name=intro"],
            ["/play intro hide=false", "/play intro name=intro hide=false"],
            ["/play intro out=none", "/play intro name=intro out=none"],
            ["/play intro d=1.5", "/play intro name=intro out=fade d=1.5s"],
            // Every play clears its clip away by default, so only a different answer is printed.
            ["/play intro wait=false", "/play intro name=intro wait=false"],
            ["/play intro muted", "/play intro name=intro muted=true"],
            ["/play clip", "/play intro name=clip"],
            ["/play clip hide", "/play intro name=clip hide=true"],
            ["/play clip out=fade d=0.5", "/play intro name=clip out=fade d=0.5s"],
            // `/hide` cuts unless it says otherwise, so a fade on it is always written out.
            ["/hide clip", "/hide clip"],
            ["/hide clip out=fade", "/hide clip out=fade d=0.25s"],
            ["/hide clip out=none", "/hide clip out=none"],
        ];
        for (const [typed, printed] of lines) {
            expect(project(typed), typed).toBe(printed);
            // And the printed line is the same row again.
            expect(comparable(build(printed)), printed).toEqual(comparable(build(typed)));
        }
    });

    it("keeps the loop flag on the row, because it is what the row IS", () => {
        // A `loop` row does not hold the scene up, and the only thing that says so on the line is
        // the word - so it prints next to the subject rather than being inferred from the payload.
        // Spelled out as `loop=true`, which is what a bare flag reads back as everywhere: the row is
        // the full spelling of a line the author may have typed short (`/bgm theme loop` too).
        expect(project("/transform hero loop scaleY=1.02 d=0.9 repeatType=mirror"))
            .toBe("/transform hero loop=true scaleY=1.02 d=0.9s repeatType=mirror");
        // The way back, and nothing else: a `stopLoop` row holds no bag to print.
        expect(project("/transform hero stopLoop d=0.3")).toBe("/transform hero stopLoop=true d=0.3s");
        // Both round-trip: the line the row prints builds the row again.
        expect(build(project("/transform hero loop zoom=1.1 d=0.5")).payload)
            .toEqual(build("/transform hero loop zoom=1.1 d=0.5").payload);
        expect(build(project("/transform hero stopLoop d=0.3")).payload)
            .toEqual(build("/transform hero stopLoop d=0.3").payload);
    });

    it("says it in the command language, keys and values and all", () => {
        i18nStore.setLocale("zh");
        // The line the request asked for: nothing abbreviated, nothing in a language the author is not
        // writing in — and `动画持续时间=1` is a spelling their own parser accepts.
        // `转场=淡出` is the block's own transform preset — the field the engine plays and the field
        // the inspector's 变换 → 预设 edits, spelled with the inspector's own word so the two surfaces
        // read alike. `/hide`'s default block carries a fade-out.
        expect(project("/hide Alice d=1")).toBe("/隐藏 Alice 退场=淡出 动画持续时间=1秒");
        // Both spellings reach the same option: the word the row now shows, and the vocabulary's own
        // word an author may already have typed.
        expect(build("/隐藏 Alice 退场=淡出").payload).toEqual(build("/hide Alice out=fade").payload);
        expect(build("/隐藏 Alice 退场=淡变").payload).toEqual(build("/hide Alice out=fade").payload);
        // And the unit it prints is one the parser takes back — `动画持续时间=1秒` builds the same block
        // `d=1` did, which is the whole reason the unit is a vocabulary entry rather than a suffix
        // glued on at render time.
        expect(build("/隐藏 Alice 动画持续时间=1秒").payload).toEqual(build("/hide Alice d=1").payload);
        // A whole-screen fade IS a crossfade, and the inspector's transition dropdown calls it 溶解 —
        // so the row does too. The unified word `淡变` still parses; it is just not what is shown.
        expect(project("/bg forest_day t=fade")).toBe("/背景 forest_day 转场=溶解");
        expect(project("/transform camera zoom=2 d=0.4")).toBe("/变换 camera 缩放=2 动画持续时间=0.4秒");
    });

    it("keeps the canonical trigger — swapping in the author's is the view's job", () => {
        expect(project("/hide Alice").startsWith("/")).toBe(true);
    });

    it("prints the return flag only on a row that carries it", () => {
        // A row that was never flagged prints the line it always printed, so an existing project's
        // rows are unchanged by the flag existing.
        expect(project("/jump 'Chapter 2'")).toBe("/jump 'Chapter 2'");
        // Spelled out, as every bare flag reads back - the row is the full spelling of a line the
        // author may have typed short.
        expect(project("/jump 'Chapter 2' return")).toBe("/jump 'Chapter 2' return=true");
    });

    it("quotes a value the tokenizer would otherwise split — and never a greedy one", () => {
        expect(project("/jump 'Chapter 2'")).toBe("/jump 'Chapter 2'");
        // `/label`'s name is greedy: it takes the rest of the line, so quoting it would put the quotes
        // INTO the label. The round trip below is what catches that either way round.
        expect(project("/label after refusal")).toBe("/label after refusal");
    });

    it("names the appearance a row asks for, never its id", () => {
        // `/char Alice smile` stores `pose: "t1"`. The row has to say `smile` — the word the author
        // typed — and an id must never reach it.
        expect(project("/char Alice smile")).toBe("/char Alice smile");
        // And the row prints the canonical token whichever accepted spelling built it: `/face` is
        // kept as an alias for the scripts and the fingers that still carry it, not as a second row.
        expect(project("/face Alice smile")).toBe("/char Alice smile");
        expect(project("/show Alice smile")).toBe("/show Alice smile pos=center d=0.3s");
        expect(projectStoryCommandLine(build("/char Alice smile"), { ...LOOKUPS, appearanceName: () => null })?.source).toBe("/char Alice");
    });

    it("never prints an id", () => {
        // A character row stores a characterId and a background row an assetId; both resolve to names,
        // and an unresolvable one falls back to a phrase rather than leaking the id.
        expect(project("/show Alice")).toBe("/show Alice pos=center d=0.3s");
        expect(project("/bg night")).toBe("/bg night");
        const orphan = projectStoryCommandLine(build("/bg night"), { ...LOOKUPS, assetName: () => null });
        expect(orphan?.source).not.toContain("i2");
    });

    it("marks the editable values by where they sit", () => {
        const line = projectStoryCommandLine(build("/hide Alice out=fade d=1"), LOOKUPS);
        expect(line).not.toBeNull();
        const at = (edit: { span: { start: number; end: number } }) => line!.source.slice(edit.span.start, edit.span.end);
        // The subject is one of them: which character this hides is as much a choice as how.
        expect(line!.edits.map(at)).toEqual(["Alice", "fade", "1s"]);
        expect(line!.edits.map(edit => edit.control.kind)).toEqual(["choice", "enum", "number"]);
    });

    it("marks the character's face onto the name, and onto nothing else", () => {
        const faces = (source: string) => projectStoryCommandLine(build(source), LOOKUPS)!.ornaments;
        const line = projectStoryCommandLine(build("/show Alice smile pos=left d=0.3"), LOOKUPS)!;
        expect(line.ornaments).toEqual([{ at: line.source.indexOf("Alice"), kind: "character", id: "c1" }]);
        // Every character command, whichever slot it names its subject in (`target` vs `character`).
        expect(faces("/transform Alice pos=right").map(mark => mark.id)).toEqual(["c1"]);
        expect(faces("/char Alice smile").map(mark => mark.id)).toEqual(["c1"]);
        // And nowhere else: a scene, an asset or a variable is not somebody.
        expect(faces("/bg night")).toEqual([]);
        expect(faces("/wait 1.5")).toEqual([]);
    });

    it("puts the face where the renderer will look for it — the start of a coloured part", () => {
        // The way this fails is invisible: an offset landing mid-token simply draws no face, and the
        // row goes on reading correctly without one. So the join is asserted directly, in the command
        // language too — a localized verb moves every offset on the line.
        i18nStore.setLocale("zh");
        const line = projectStoryCommandLine(build("/show Alice pos=left"), LOOKUPS)!;
        const parts = storyCommandLineParts(line.source, line.edits);
        const starts = parts.map(part => part.pieces[0]?.start);
        expect(line.source).toContain("显示");
        expect(starts).toContain(line.ornaments[0]?.at);
        expect(line.source.slice(line.ornaments[0]!.at)).toMatch(/^Alice/);
    });

    it("keeps the whole value clickable, unit and all", () => {
        // The affordance fails INVISIBLY — a quick value that stops matching still renders, just as
        // plain text nobody can click. So the grouping is asserted directly: one part, carrying the
        // param, covering both the number and its unit.
        const line = projectStoryCommandLine(build("/hide Alice d=1"), LOOKUPS)!;
        const parts = storyCommandLineParts(line.source, line.edits);
        const editable = parts.filter(part => part.edit);
        // The subject, the transition word and the duration; the duration spans two coloured pieces.
        expect(editable.map(part => part.pieces.map(piece => piece.text).join(""))).toEqual(["Alice", "fade", "1s"]);
        const duration = editable[2];
        expect(duration.edit!.control.kind).toBe("number");
        // Its pieces keep their own roles inside the token: the number reads as a value, the unit
        // recedes with the scaffold.
        expect(duration.pieces.map(piece => piece.role)).toEqual(["value", "scaffold"]);
        // Joining every part back reproduces the line — no piece is dropped by the grouping.
        expect(parts.flatMap(part => part.pieces).map(piece => piece.text).join("")).toBe(line.source);
    });

    it("prints the values alone when the author asked for it, and only the keys go", () => {
        // `editor.hideParamNames`. The row is the only surface that may do this — the live field is a
        // mirror over a textarea — and it is a DISPLAY cut: `line.source` is untouched, which is why
        // the assertions below can compare the two renderings of one projection.
        const line = projectStoryCommandLine(build("/hide Alice d=1"), LOOKUPS)!;
        const text = (hide: boolean) =>
            storyCommandLineParts(line.source, line.edits, hide).flatMap(part => part.pieces).map(piece => piece.text).join("");
        expect(text(false)).toBe("/hide Alice out=fade d=1s");
        // The keys go; the spaces between the tokens, the unit and every value stay.
        expect(text(true)).toBe("/hide Alice fade 1s");
        expect(line.source).toBe("/hide Alice out=fade d=1s");
    });

    it("keeps every value clickable with the keys hidden", () => {
        // The failure this guards is silent: the edit spans are offsets into the FULL source, so a cut
        // that shifted them would leave the row looking right and quietly stop opening its editors.
        const line = projectStoryCommandLine(build("/hide Alice d=1"), LOOKUPS)!;
        const editable = storyCommandLineParts(line.source, line.edits, true).filter(part => part.edit);
        expect(editable.map(part => part.pieces.map(piece => piece.text).join(""))).toEqual(["Alice", "fade", "1s"]);
    });

    it("keeps a bare flag when the keys are hidden — there is no value behind it", () => {
        // A boolean written as `loop=true` loses its key like any other modifier; what must not happen
        // is an arg vanishing outright, which is what dropping a flag's own word would do.
        const line = projectStoryCommandLine(build("/bgm theme loop=true"), LOOKUPS)!;
        const text = storyCommandLineParts(line.source, line.edits, true).flatMap(part => part.pieces).map(piece => piece.text).join("");
        expect(line.source).toContain("loop=true");
        expect(text).toBe("/bgm theme true");
    });

    it("says nothing for a row no command owns", () => {
        // Prose is prose. A declaration is NOT in this set — `/local` owns its row as squarely as
        // `/hide` owns a hide row, and the projections below are what it reads as.
        const narration: StoryBlock = {
            id: "n1", parentId: null, childrenIds: [], kind: "nodeAction",
            payload: { action: "narration", text: { value: "hello", textId: "t1", role: "narration" } },
        };
        expect(projectStoryCommandLine(narration, LOOKUPS)).toBeNull();
    });

    it("declares in the line that declares it, type and description and all", () => {
        // The type is written even where the author left it out: it was INFERRED from the default, and
        // the row printing it is the row saying what the editor decided.
        expect(project("/local hp 100")).toBe("/local hp default=100 type=number");
        expect(project("/local met")).toBe("/local met type=boolean");
        // A description with a space in it comes back quoted — `desc=` is not greedy.
        expect(project("/local hp 100 desc='Player health'")).toBe("/local hp default=100 type=number desc='Player health'");
        // The whole vocabulary, in the author's own language: the verb carries the scope, the keys and
        // the type word are spellings their parser accepts back.
        i18nStore.setLocale("zh");
        expect(project("/local 早到分钟 7 desc=测试")).toBe("/场景变量 早到分钟 初始值=7 类型=数字 说明=测试");
        // `初始值=` is a key the parser takes back, because it comes out of the same table the parse pass
        // reads — the default is the one arg written with its key despite filling a positional slot,
        // so this is the join that would break silently if the word were ever authored by hand.
        expect(comparable(build("/场景变量 早到分钟 初始值=7"))).toEqual(comparable(build("/local 早到分钟 7")));
    });

    /**
     * The two retired declaration scopes have no command left, and their rows still have to read as
     * lines.
     *
     * `/save` and `/global` were deleted outright: a saved or persistent variable is a PROJECT-level
     * definition, authored in the variable registry, and the migration rewrites every existing row
     * into a registry entry when the project opens. It cannot rewrite one in a FROZEN project, where
     * writes silently no-op, so those rows survive — and `DECLARATION_COMMANDS` keeps pointing at
     * their command ids precisely so they keep rendering as the declarations they are.
     *
     * The defect pinned here: those ids resolve to no spec, so the verb fell through to the id and the
     * row read `/declareVar chapter type=number`. `declareVar` is a name from inside the command
     * module, and this text is also what the script export writes to disk.
     */
    it("prints a retired scope's row with the verb that would have declared it, never its command id", () => {
        const saved = declarationRow({ scope: "saved", name: "chapter", valueType: "number", defaultValue: 1 });
        const global = declarationRow({ scope: "persistent", name: "seenIntro", valueType: "boolean", defaultValue: false });
        expect(projectStoryCommandLine(saved, LOOKUPS)!.source).toBe("/save chapter default=1 type=number");
        expect(projectStoryCommandLine(global, LOOKUPS)!.source).toBe("/global seenIntro default=false type=boolean");

        // In Chinese the line stays in the source vocabulary, all of it. Localized spellings — the
        // verb, the keys, the type word — are derived from a command's catalog entry, and a retired
        // command has none; inventing one would put a word in front of the author that no menu offers
        // and no parser takes. The verb an English author would have typed is the honest answer in
        // both languages, and it is the same answer the script export needs.
        i18nStore.setLocale("zh");
        expect(projectStoryCommandLine(saved, LOOKUPS)!.source).toBe("/save chapter default=1 type=number");
        expect(projectStoryCommandLine(global, LOOKUPS)!.source).toBe("/global seenIntro default=false type=boolean");
    });

    /**
     * A `/set` row on a project-scoped variable names it.
     *
     * The defect pinned here: the row's variable slot resolved the ref by scanning DECLARATION ROWS
     * only. After the declaration migration a saved or persistent variable has no row anywhere - the
     * project registry is its one declaration site - so every such row read `/set variable 5`, and a
     * scene of them told the author nothing about what their story does.
     */
    it("names a registry-declared saved or persistent variable on a /set row", () => {
        const setSaved: StoryBlock = {
            id: "b1", parentId: null, childrenIds: [], kind: "action",
            payload: { action: "setVariable", target: { scope: "saved", variableId: "reg-affection" }, value: 5 },
        };
        const setPersistent: StoryBlock = {
            id: "b2", parentId: null, childrenIds: [], kind: "action",
            payload: { action: "setVariable", target: { scope: "persistent", variableId: "key_seen" }, value: true },
        };
        const withRegistry: StoryCommandLineLookups = {
            ...LOOKUPS,
            projectVariableName: (scope, variableId) =>
                (scope === "saved" && variableId === "reg-affection" ? "Affection"
                    : scope === "persistent" && variableId === "key_seen" ? "Seen Intro"
                        : null),
        };
        expect(projectStoryCommandLine(setSaved, withRegistry)!.source).toBe("/set Affection 5");
        expect(projectStoryCommandLine(setPersistent, withRegistry)!.source).toBe("/set 'Seen Intro' true");

        // The regression itself: with no registry in hand the row falls back to the word reserved for
        // a declaration that was DELETED, which is what every one of these rows printed.
        expect(projectStoryCommandLine(setSaved, LOOKUPS)!.source).toBe("/set variable 5");

        // In Chinese a boolean reads as the variables panel names it, and the expression parser takes
        // that spelling back, so the row still shows a line the editor accepts.
        i18nStore.setLocale("zh");
        const zhLine = projectStoryCommandLine(setPersistent, withRegistry)!.source;
        expect(zhLine.endsWith(" 真")).toBe(true);
        expect(parseStoryExpression("真", NO_VARIABLES).expression.ast).toEqual({ kind: "literal", value: true });
        expect(parseStoryExpression("假", NO_VARIABLES).expression.ast).toEqual({ kind: "literal", value: false });
    });

    /**
     * A stored scene reference reads as the scene.
     *
     * `scene:<id>` is a reference the runtime resolves wherever the value is later displayed - the
     * skeleton stores one so a save slot can say where the player was. Printed raw it put a bare
     * UUID on the second line of every new project.
     */
    it("prints a stored scene reference as the scene it names", () => {
        const setPlace: StoryBlock = {
            id: "b3", parentId: null, childrenIds: [], kind: "action",
            payload: { action: "setVariable", target: { scope: "persistent", variableId: "key_seen" }, value: "scene:s1" },
        };
        const withRegistry: StoryCommandLineLookups = {
            ...LOOKUPS,
            projectVariableName: () => "Place",
        };
        // Unquoted because the value slot is greedy: it takes the rest of the line as written.
        expect(projectStoryCommandLine(setPlace, withRegistry)!.source).toBe("/set Place Chapter 2");
    });

    it("keeps a scene reference that answers to nothing as it is stored", () => {
        const setPlace: StoryBlock = {
            id: "b4", parentId: null, childrenIds: [], kind: "action",
            payload: { action: "setVariable", target: { scope: "persistent", variableId: "key_seen" }, value: "scene:deleted" },
        };
        const withRegistry: StoryCommandLineLookups = {
            ...LOOKUPS,
            projectVariableName: () => "Place",
        };
        // Quoted, because the slot holds an EXPRESSION and a stored string is written the way it
        // would be typed. The dangling reference is still shown rather than hidden, which is the
        // point of this case; what changed is that the line it shows can now be typed back.
        expect(projectStoryCommandLine(setPlace, withRegistry)!.source).toBe('/set Place "scene:deleted"');
    });

    it("says an empty default rather than dropping it", () => {
        // An absent default and an empty one are different variables — the first is never seeded — and
        // `""` is what a retype to `string` leaves behind, so it has to be sayable.
        const empty = declarationRow({ scope: "scene", name: "title", valueType: "string", defaultValue: "", description: undefined });
        const line = projectStoryCommandLine(empty, LOOKUPS)!;
        expect(line.source).toBe("/local title default='' type=string");
        expect(comparable(build(line.source))).toEqual(comparable(empty));
    });

    /**
     * `/inc`, `/dec` and `/toggle` store the assignment they stand for, and the row reads back as the
     * command that was typed. It read `/set gold gold + (5)`: the author typed the shorthand and was
     * shown that it did not survive, on every row of a scene built from choices that add to a counter.
     */
    it("reads an increment back as the shorthand it was typed as", () => {
        expect(project("/inc gold")).toBe("/inc gold");
        expect(project("/inc gold 5")).toBe("/inc gold 5");
        expect(project("/dec gold 2")).toBe("/dec gold 2");
        // Typed longhand it stays longhand, because the line has to parse back to the row it came from.
        expect(project("/set gold gold + 5")).toBe("/set gold gold + 5");
        // A step that is an expression of its own prints as the assignment it is.
        expect(project("/inc gold gold")).toBe("/set gold gold + (gold)");

        i18nStore.setLocale("zh");
        expect(project("/inc gold 5")).toBe("/增加 gold 5");
    });

    it("moves an increment's read along with its write when the row picks another variable", () => {
        const context: StoryCommandContext = {
            ...CONTEXT,
            variables: [
                ...CONTEXT.variables,
                { name: "silver", ref: { scope: "saved", variableId: "var_silver" }, valueType: "number", defaultValue: 0 },
            ],
        };
        const lookups: StoryCommandLineLookups = { ...LOOKUPS, commandContext: context, projectVariableName: () => "silver" };
        const block = build("/inc gold 5", context);
        const edit = projectStoryCommandLine(block, lookups)!.edits.find(entry => entry.value === "scene:var_gold")!;
        const moved = { ...block, payload: edit.apply("saved:var_silver") } as StoryBlock;

        // `silver = gold + (5)` would read as an increment of one variable assigning another.
        expect(projectStoryCommandLine(moved, lookups)!.source).toBe("/inc silver 5");
        expect(comparable(moved)).toEqual(comparable(build("/inc silver 5", context)));
    });

    it("retypes from the row the way the inspector retypes", () => {
        // One rule for the zero value a retype leaves behind, or `hp: boolean = 100` — a variable whose
        // own line contradicts itself.
        const block = build("/local hp 100");
        const line = projectStoryCommandLine(block, LOOKUPS)!;
        const edit = line.edits.find(entry => entry.value === "number")!;
        expect(edit.control.kind).toBe("enum");
        expect(projectStoryCommandLine({ ...block, payload: edit.apply("boolean") } as StoryBlock, LOOKUPS)!.source)
            .toBe("/local hp default=false type=boolean");
    });

    /**
     * The other half of the contract: an inline edit writes what the line would have said.
     *
     * Asserted by round trip rather than by poking at payload fields, because that is the property
     * that matters — a writer that patched the wrong field would produce a row whose line no longer
     * says what was just chosen, and it would say so here.
     */
    it("writes an edited value back where the line reads it from", () => {
        // Addressed by the value being changed rather than by position: a row's editable values are
        // whatever it carries, and pinning them to an index would make this test about the order.
        const edited = (source: string, current: string, next: string): string => {
            const block = build(source);
            const line = projectStoryCommandLine(block, LOOKUPS)!;
            const edit = line.edits.find(entry => entry.value === current);
            if (!edit) {
                throw new Error(`${source} has no editable value "${current}" (has ${line.edits.map(e => e.value).join(", ")})`);
            }
            return projectStoryCommandLine({ ...block, payload: edit.apply(next) } as StoryBlock, LOOKUPS)!.source;
        };
        // Enums: the word chosen is the word the row reads back.
        expect(edited("/hide Alice out=fade d=1", "fade", "circle")).toBe("/hide Alice out=circle d=1s");
        expect(edited("/show Alice pos=left", "left", "right")).toBe("/show Alice pos=right d=0.3s");
        expect(edited("/bg forest_day t=fade", "fade", "blinds")).toBe("/bg forest_day t=blinds");
        // Numbers, in the seconds the line is written in — 2 seconds, not 2 milliseconds.
        expect(edited("/hide Alice d=1", "1", "2.5")).toBe("/hide Alice out=fade d=2.5s");
        expect(edited("/wait 1", "1", "3")).toBe("/wait 3s");
        expect(edited("/transform camera zoom=2", "2", "1.5")).toBe("/transform camera zoom=1.5 d=0.6s");
        // Flags and the rest of the vocabulary.
        expect(edited("/bgm theme loop", "true", "false")).toBe("/bgm theme loop=false");
        expect(edited("/bgm theme vol=0.6", "0.6", "0.2")).toBe("/bgm theme vol=0.2");
        expect(edited("/font title color=#ffcc00", "#ffcc00", "#102030")).toBe("/font title color=#102030");
        // A closed list the grammar cannot hold: this character's own looks, written back by id.
        expect(edited("/char Alice smile", "t1", "t2")).toBe("/char Alice angry");
        // The SUBJECT too: which character, which asset, which object on stage.
        expect(edited("/hide Alice", "c1", "c2")).toBe("/hide Doll out=fade d=0.25s");
        expect(edited("/bg forest_day", "i1", "i2")).toBe("/bg night");
        expect(edited("/vol music 0.5", "music", "bgm")).toBe("/vol bgm 0.5 fade=0.25s");
        expect(edited("/goto intro", "intro", "after refusal")).toBe("/goto 'after refusal'");
        // A look belongs to the character that had it, so swapping the character drops it.
        expect(edited("/char Alice smile", "c1", "c2")).toBe("/char Doll");
        // The camera's house duration fills the slot the line left empty, so this one is asked for by
        // a number none of the seeded values share.
        expect(edited("/transform camera vignette=0.45", "0.45", "0.9")).toBe("/transform camera vignette=0.9 d=0.6s");
    });

    it("prints a drawn easing curve, and opens the curve editor on it", () => {
        // A curve is stored in the same field a word is, so the row prints it as the same token —
        // and the token's control says the slot takes a curve, which is what puts the card in the
        // popover instead of a word list the value is not in.
        const block = build("/transform hero zoom=1.2 ease=cubic-bezier(0.4,0,0.2,1)");
        const line = projectStoryCommandLine(block, LOOKUPS)!;
        expect(line.source).toContain("ease=cubic-bezier(0.4,0,0.2,1)");
        const edit = line.edits.find(entry => entry.value === "cubic-bezier(0.4,0,0.2,1)")!;
        expect(edit.control.kind === "enum" && edit.control.curve).toBe(true);
        // And it retypes: the row's value is a line the parser takes back unchanged.
        expect(projectStoryCommandLine({ ...block, payload: edit.apply("easeOut") } as StoryBlock, LOOKUPS)!.source)
            .toContain("ease=easeOut");
    });

    it("offers exactly the options the grammar declares, and no writer where nothing can be edited", () => {
        const controls = (source: string) => projectStoryCommandLine(build(source), LOOKUPS)!.edits.map(edit => edit.control);
        const transition = controls("/hide Alice out=fade")[1];
        // Not a hand-written list: `/hide`'s own `out=` option set, which is why a spec growing a word
        // grows this menu on the same day.
        expect(transition.kind === "enum" && transition.options.map(option => option.value)).toContain("circle");
        // The name a create row DEFINES is what later rows address, so it is never offered — only its
        // asset is (one `choice`, for `night`; the `name=sky` beside it carries no control).
        const created = projectStoryCommandLine(build("/image night name=sky"), LOOKUPS)!;
        expect(created.edits.filter(edit => edit.control.kind === "choice").map(edit => edit.value)).toEqual(["i2"]);
        // A free-typed label is prose: `/rename`'s new name has no list and no control.
        const renamed = projectStoryCommandLine(build("/rename Alice The Stranger"), LOOKUPS)!;
        expect(renamed.edits.map(edit => edit.value)).toEqual(["c1"]);
    });

    /**
     * The contract: every line below survives block → line → block. A projection that drifts from what
     * the parser accepts fails here rather than in a scene, on an author who cannot see why their row
     * says something they cannot type.
     *
     * The two retired declaration scopes are the one documented exception and are deliberately absent:
     * `/save` and `/global` are gone from the parser on purpose (their tokens are burned in
     * `RESERVED_TOKENS`), so a surviving row of either prints a line that cannot come back. Re-reading
     * it MUST fail — it would otherwise recreate a project-scope declaration inside a story document,
     * the exact shape the retirement removes. What such a row prints is pinned above instead.
     */
    it("round-trips: what the row prints rebuilds the row", () => {
        for (const source of [
            "/bg forest_day",
            "/bg forest_day t=fade d=0.5",
            "/show Alice",
            "/show Alice pos=center d=0.4",
            "/hide Alice out=fade d=1",
            "/transform Alice pos=left d=0.4",
            "/char Doll smile",
            "/char Alice smile",
            "/show Alice smile pos=left",
            "/motion Doll run",
            "/skin Doll winter",
            "/param Doll ParamAngleX 12",
            "/rename Alice The Stranger",
            "/bgm theme vol=0.6 fade=1 loop",
            "/sound hit vol=0.8 track=Ambience",
            "/vol music 0.5 fade=1",
            "/rate music 1.25",
            "/stop music fade=1",
            "/pause music",
            "/resume music",
            "/mute music",
            "/unmute music",
            "/seek clip 12",
            "/image night name=sky pos=center",
            "/image night name=sky in=fade d=0.4",
            "/text name=title pos=center Chapter One",
            "/swap hero night",
            "/swap title A new title",
            "/font title 24",
            "/font title color=#ffcc00",
            "/video intro name=cutscene muted",
            "/play clip",
            "/vfx intro name=petals opacity=0.5",
            // A weather seed: the word IS the source, so the line has to print it.
            "/vfx snow",
            "/vfx rain name=storm opacity=0.7",
            "/transform camera zoom=2",
            "/transform camera pan=left",
            "/transform camera rot=15 d=0.5",
            "/transform camera bright=0.6",
            "/transform camera look=moonlight",
            "/reset camera",
            "/transform camera lens=blink",
            "/transform camera vignette=0.6 vignetteInner=30 vignetteOuter=70",
            "/transform camera shutter=1 shutterColor=#000000",
            "/nvl in=fade d=0.4",
            "/wait 1.5",
            "/wait click",
            "/set gold 100",
            "/set gold gold + 5",
            "/inc gold",
            "/inc gold 5",
            "/dec gold 2",
            "/inc gold gold",
            "/jump 'Chapter 2' t=fade d=0.6",
            "/jump 'Chapter 2' return",
            "/jump 'Chapter 2' return t=fade d=0.6",
            "/goto intro",
            "/label after refusal",
            "/cut Demo",
            "/transform hero d=0.5",
            "/transform hero pos=left zoom=1.4 rot=8 opacity=0.6",
            "/transform hero blur=4 gray=1 sat=1.6",
            "/transform hero flip=on",
            "/transform hero blend=screen backdrop=blur(4px)",
            "/transform hero d=0.4 ease=easeInOut delay=0.2 repeat=2 repeatDelay=0.1",
            "/transform hero opacity=1 from='opacity=0 zoom=1.2'",
            "/transform backgroundLayer opacity=0.4",
            "/reset hero",
            "/reset hero d=0.5",
            "/hide petals d=0.5",
            "/show title in=fade d=0.2",
            // The raise: the subject is the whole line, so the round trip is what catches a projection
            // that quietly grew a `d=` the payload has nowhere to store.
            "/front hero",
            "/front Alice",
            // The declarations: every type, with and without a default, and the shapes that have to
            // survive the tokenizer — a spaced description, a bracketed json default, a string default
            // that reads as something else.
            "/local hp 100",
            "/local met",
            "/local hp 100 type=number desc='Player health'",
            "/local code 100 type=string",
            "/local inv \"[1, 2]\" type=json",
            "/local blank '' type=string",
            "/local shape {} type=json",
        ]) {
            const first = build(source);
            const line = projectStoryCommandLine(first, LOOKUPS);
            expect(line, source).not.toBeNull();
            expect(comparable(build(line!.source)), `${source} → ${line!.source}`).toEqual(comparable(first));
        }
    });

    /**
     * Edit as text (F2): the row opens as its line, and committing it unchanged must hand back the row
     * it came from - the same payload, built into a block the row can take in place, so the row keeps
     * its id and its disabled flag. A line edited into a container takes the row's place instead.
     */
    it("a row opened as its line commits back into the same row", () => {
        for (const source of ["/char Alice smile t=fade d=0.4", "/bg forest_day t=fade d=0.5", "/vfx intro name=petals"]) {
            const row = build(source);
            const line = projectStoryCommandLine(row, LOOKUPS);
            const again = build(line!.source);
            expect(rewritesRowInPlace(row, again), source).toBe(true);
            expect(comparable(again), source).toEqual(comparable(row));
        }
        expect(rewritesRowInPlace(build("/char Alice smile"), build("/parallel"))).toBe(false);
    });

    /**
     * Every field a line does not print survives an edit of the line. The fields here are ones only
     * the inspector writes; what they are does not matter to the rule, only that the line is silent.
     */
    it("an edit of the line keeps what the line does not say", () => {
        const edit = (row: StoryBlock, rewrite: (line: string) => string) => {
            const before = projectStoryCommandLine(row, LOOKUPS)!.source;
            const ids: string[] = [];
            const after = parseCommandLine(rewrite(before));
            if (after.kind !== "command" || !after.def) throw new Error("not a command");
            const built = getCommandSpec(after.def.commandId)!.build!(resolveCommandLine(after, CONTEXT).args, {
                generateId: () => {
                    ids.push(generateId());
                    return ids[ids.length - 1];
                },
                context: CONTEXT,
            });
            return rewriteRowFromLine({
                row, before, built, commandId: after.def.commandId, builtIds: ids, generateId, context: CONTEXT,
            });
        };
        const holding = (row: StoryBlock): StoryBlock => ({
            ...row,
            payload: { ...row.payload, onlyTheInspectorSaysThis: { parts: [1, 2] } },
        } as unknown as StoryBlock);

        const bg = holding(build("/bg forest_day t=fade d=0.5"));
        const night = edit(bg, line => line.replace("forest_day", "night"));
        expect(night.id).toBe(bg.id);
        expect(night.payload).toEqual({ ...build("/bg night t=fade d=0.5").payload, onlyTheInspectorSaysThis: { parts: [1, 2] } });

        // A parameter taken off the line comes off the row; the rest stays.
        const plain = edit(bg, line => line.replace(/ d=\S+/, ""));
        expect(plain.payload).toEqual({ ...build("/bg forest_day t=fade").payload, onlyTheInspectorSaysThis: { parts: [1, 2] } });

        // A declaration keeps the key its saves are stored under.
        const met = build("/local met 0");
        const renamed = edit(met, line => line.replace("met", "greeted"));
        expect(renamed.payload).toMatchObject({ name: "greeted", storageKey: (met.payload as StoryDeclarationPayload).storageKey });

        // Another command is another row: nothing of the old one is carried into it.
        const hidden = edit(holding(build("/show hero")), () => "/hide hero");
        expect(hidden.payload).not.toHaveProperty("onlyTheInspectorSaysThis");
    });

    it("a declaration's own line is not a second declaration of its name", () => {
        const gold = SCENE.blocks.var_gold;
        const issues = (context: StoryCommandContext) => resolveCommandLine(parseCommandLine("/local gold 5"), context).issues;
        expect(issues(CONTEXT)).toHaveLength(1);
        expect(issues(contextForRowLine(CONTEXT, gold))).toEqual([]);
        expect(contextForRowLine(CONTEXT, build("/bg night"))).toBe(CONTEXT);
    });

    it("round-trips in Chinese too — the localized line is a line the parser takes", () => {
        i18nStore.setLocale("zh");
        for (const source of [
            "/hide Alice out=fade d=1",
            "/bg forest_day t=fade d=0.5",
            "/transform camera pan=left",
            "/bgm theme vol=0.6 loop",
            "/local hp 100 desc='生命值 上限'",
            "/local inv \"[1, 2]\" type=json",
        ]) {
            const first = build(source);
            const line = projectStoryCommandLine(first, LOOKUPS);
            expect(comparable(build(line!.source)), `${source} → ${line!.source}`).toEqual(comparable(first));
        }
    });

    it("does not repeat a unit its key already names — ja printed 「秒=0.6秒」", () => {
        i18nStore.setLocale("ja");
        const row = build("/hide Alice out=fade d=0.6");
        const line = projectStoryCommandLine(row, LOOKUPS)!.source;
        expect(line).toContain("秒=0.6");
        expect(line).not.toContain("秒=0.6秒");
        expect(comparable(build(line))).toEqual(comparable(row));
        // zh and en keep the unit: their keys do not name it.
        i18nStore.setLocale("zh");
        expect(projectStoryCommandLine(build("/hide Alice out=fade d=0.6"), LOOKUPS)!.source).toContain("=0.6秒");
        i18nStore.setLocale("en");
        expect(projectStoryCommandLine(build("/hide Alice out=fade d=0.6"), LOOKUPS)!.source).toContain("d=0.6s");
    });
});

/**
 * The line a row prints after its object was renamed somewhere else.
 *
 * A rename edits the DECLARING row only. Every row addressing the object keeps the name it was
 * written with, beside a reference that follows - and the line used to print that stored name, so an
 * author who renamed `poster` to `bg` read a scene full of rows still addressing `poster` while the
 * compiler had already moved on. Its own describe because it needs a scene with declarations in it,
 * which the fixture above deliberately does not have.
 */
describe("projectStoryCommandLine — a layered character's look", () => {
    /**
     * A `/char` row changes the axes it names and nothing else, and its value is one tag. Picking a
     * tag of ANOTHER axis on that value merged it in beside the first, so the row went from
     * 「@外观 美绪 笑」 to holding two tags - and a row with two prints no value at all: 「@外观 美绪」.
     */
    const options = [
        { id: "smile", name: "笑", axisId: "face" },
        { id: "calm", name: "平静", axisId: "face" },
        { id: "navy", name: "蓝卫衣", axisId: "outfit" },
    ];
    const lookups: StoryCommandLineLookups = {
        ...LOOKUPS,
        character: id => (id === "c3" ? { id: "c3", name: "Mio" } : LOOKUPS.character(id)),
        appearanceName: (characterId, refId) => (characterId === "c3" ? options.find(option => option.id === refId)?.name ?? null : null),
        appearanceOptions: characterId => (characterId === "c3" ? options : []),
    };
    const row = (tags: Record<string, string>) => ({
        id: "r", parentId: null, childrenIds: [], kind: "action",
        payload: { action: "character", operation: "expression", characterId: "c3", tags },
    }) as unknown as StoryBlock;

    it("replaces the one tag it holds, whichever axis the new one is on", () => {
        const block = row({ face: "smile" });
        const line = projectStoryCommandLine(block, lookups)!;
        expect(line.source).toBe("/char Mio 笑");
        const look = line.edits.find(entry => entry.value === "smile")!;
        const picked = look.apply("navy") as Extract<StoryBlock, { kind: "action" }>["payload"];
        expect(picked).toMatchObject({ action: "character" });
        expect((picked as { tags?: unknown }).tags).toEqual({ outfit: "navy" });
        expect(projectStoryCommandLine({ ...block, payload: picked } as StoryBlock, lookups)!.source).toBe("/char Mio 蓝卫衣");
        // The same axis is a replacement too, as it always was.
        expect(look.apply("calm")).toMatchObject({ tags: { face: "calm" } });
    });
});

describe("projectStoryCommandLine — after a rename", () => {
    const DECLARED_SCENE = {
        id: "s1",
        name: "Chapter 2",
        rootBlockIds: ["d_img", "d_snd"],
        blocks: {
            d_img: {
                id: "d_img", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "image", operation: "create", objectName: "bg", assetId: "i1" },
            },
            d_snd: {
                id: "d_snd", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "audio", operation: "playSound", objectName: "keys", assetId: "a1" },
            },
        },
    } as unknown as StoryScene;

    /** The context that scene produces: the names on stage, and which row declares each. */
    const RENAMED_CONTEXT: StoryCommandContext = {
        ...CONTEXT,
        stageObjects: { ...CONTEXT.stageObjects, image: ["bg"], audio: ["keys"] },
        stageObjectSources: { image: { bg: "d_img" }, text: {}, layer: {}, video: {}, audio: { keys: "d_snd" }, vfx: {} },
    };

    const RENAMED_LOOKUPS: StoryCommandLineLookups = {
        ...LOOKUPS,
        commandContext: RENAMED_CONTEXT,
        scene: DECLARED_SCENE,
        scenes: { s1: DECLARED_SCENE },
    };

    const row = (payload: StoryBlock["payload"]): StoryBlock =>
        ({ id: "r", parentId: null, childrenIds: [], kind: "action", payload } as StoryBlock);

    /** The stale pair a rename leaves behind: the old name stored, the reference still bound. */
    const staleImage = row({
        action: "image", operation: "show", objectName: "poster",
        target: { kind: "image", name: "poster", label: "poster", sourceBlockId: "d_img" },
    });
    const staleSound = row({
        action: "audio", operation: "stopSound", objectName: "piano",
        target: { name: "piano", label: "piano", sourceBlockId: "d_snd" },
    });

    it("addresses the object by the name its declaring row carries now", () => {
        expect(projectStoryCommandLine(staleImage, RENAMED_LOOKUPS)!.source).toBe("/show bg");
        expect(projectStoryCommandLine(staleSound, RENAMED_LOOKUPS)!.source).toBe("/stop keys");
    });

    it("prints a spelling the line would take back, which is the whole invariant", () => {
        // Not "it looks right": the name printed has to be one the resolver accepts and binds to the
        // same declaring row, or the row would be showing a command the editor would refuse.
        for (const block of [staleImage, staleSound]) {
            const source = projectStoryCommandLine(block, RENAMED_LOOKUPS)!.source;
            const line = parseCommandLine(source);
            expect(line.kind, source).toBe("command");
            const { args, issues } = resolveCommandLine(line as never, RENAMED_CONTEXT);
            expect(issues, source).toEqual([]);
            const rebuilt = getCommandSpec((line as { def: { commandId: string } }).def.commandId)!
                .build!(args, { generateId, context: RENAMED_CONTEXT });
            expect((rebuilt.payload as { target?: { sourceBlockId?: string } }).target?.sourceBlockId, source)
                .toBe((block.payload as { target?: { sourceBlockId?: string } }).target!.sourceBlockId);
        }
    });

    it("leaves a document written before references reading exactly as it did", () => {
        expect(projectStoryCommandLine(row({ action: "image", operation: "show", objectName: "poster" }), RENAMED_LOOKUPS)!.source)
            .toBe("/show poster");
        expect(projectStoryCommandLine(row({ action: "audio", operation: "stopSound", objectName: "piano" }), RENAMED_LOOKUPS)!.source)
            .toBe("/stop piano");
    });

    it("shows the last name an author saw once the declaring row is gone, never a key", () => {
        const gone: StoryCommandLineLookups = { ...RENAMED_LOOKUPS, scene: { ...DECLARED_SCENE, blocks: {} } as StoryScene };
        expect(projectStoryCommandLine(staleImage, gone)!.source).toBe("/show poster");
        // An unnamed sound's registry key is its asset id, so `name` here is a UUID and only `label`
        // is printable. This is the case that reference pair exists for.
        const orphan = row({
            action: "audio", operation: "stopSound", objectName: "piano",
            target: { name: "a1", label: "piano", sourceBlockId: "gone" },
        });
        const source = projectStoryCommandLine(orphan, gone)!.source;
        expect(source).toBe("/stop piano");
        expect(source).not.toContain("a1");
    });

    it("re-points the reference too when a subject is picked from the row", () => {
        // The other half of reading the reference: an inline edit that changed only `objectName` used
        // to leave the anchor behind, so the line went on printing - and the compiler on acting on -
        // the object just replaced.
        const line = projectStoryCommandLine(staleImage, RENAMED_LOOKUPS)!;
        const edit = line.edits.find(entry => entry.value === "bg");
        expect(edit, "the subject is offered as a choice").toBeDefined();
        expect(edit!.apply("hero")).toMatchObject({ objectName: "hero", target: { kind: "image", name: "hero", label: "hero" } });
    });
});

/**
 * What a word on the line POINTS AT — the third string the projection records beside its edits and
 * its faces.
 *
 * Its own describe because the whole subject is references, and a reference needs a scene with
 * declarations in it: the fixture at the top of this file deliberately has none, which is exactly the
 * state in which nothing may link. Both halves are asserted here — that a resolvable name yields a
 * link over the right stretch of the line, and that an unresolvable one yields none at all. The
 * second is the one worth the words: the line already prints an unresolvable reference as something
 * readable, so a link offered on one of those would look correct and open the wrong thing.
 */
describe("projectStoryCommandLine — the player's-hands rows", () => {
    const context: StoryCommandContext = { ...CONTEXT, inputActions: [{ id: "act_confirm", name: "Confirm" }] };
    const lookups: StoryCommandLineLookups = { ...LOOKUPS, commandContext: context };
    const row = (payload: StoryBlock["payload"]): StoryBlock =>
        ({ id: "r1", parentId: null, childrenIds: [], kind: "action", payload } as StoryBlock);

    it("names the action a wait is for", () => {
        const block = build("/hold Confirm 2", context);
        expect(projectStoryCommandLine(block, lookups)!.source).toBe("/hold Confirm 2s");
    });

    it("says an action is gone rather than reading as a wait for any action", () => {
        const gone = row({ action: "input", operation: "hold", actionId: "act_deleted", holdMs: 2000 });
        const source = projectStoryCommandLine(gone, lookups)!.source;
        // Blank, this would be `/hold 2s` - the any-action row, which is what retyping it would build.
        expect(source).toBe("/hold 'unknown input action' 2s");
        const line = parseCommandLine(source);
        expect(resolveCommandLine(line, context).issues.map(issue => issue.code)).toEqual(["unknownInputAction"]);
        // A row that names no action still reads as the any-action row it is.
        expect(projectStoryCommandLine(row({ action: "input", operation: "hold", holdMs: 2000 }), lookups)!.source)
            .toBe("/hold 2s");
    });

    it("clamps a motor edited on the line to 0-1, as the inspector does", () => {
        const block = build("/rumble custom left=0.5 right=0.3", context);
        const line = projectStoryCommandLine(block, lookups)!;
        const left = line.edits.find(entry => entry.value === "0.5")!;
        const right = line.edits.find(entry => entry.value === "0.3")!;
        expect(left.apply("2")).toMatchObject({ strongMagnitude: 1 });
        expect(right.apply("-0.5")).toMatchObject({ weakMagnitude: 0 });
        expect(left.apply("0.25")).toMatchObject({ strongMagnitude: 0.25 });
    });
});

describe("projectStoryCommandLine — what a word points at", () => {
    /** A scene that DECLARES one of everything, so every kind of reference has something to resolve to. */
    const LINK_SCENE = {
        id: "s1",
        name: "Chapter 2",
        rootBlockIds: ["d_char", "d_img", "d_text", "d_video", "d_snd", "d_vfx", "l_intro", "var_gold"],
        // The layer is the scene's own, under the id the references below are bound to.
        layers: [{ kind: "custom", id: "d_layer", name: "overlay" }, { kind: "displayable" }, { kind: "background" }],
        blocks: {
            d_char: {
                id: "d_char", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "character", operation: "enter", characterId: "c1", objectName: "Alice" },
            },
            d_img: {
                id: "d_img", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "image", operation: "create", objectName: "bg", assetId: "i1" },
            },
            d_text: {
                id: "d_text", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "text", operation: "create", objectName: "title", text: { value: "Chapter One", textId: "t1" } },
            },
            d_video: {
                id: "d_video", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "video", operation: "play", objectName: "clip", assetId: "v1" },
            },
            d_snd: {
                id: "d_snd", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "audio", operation: "playSound", objectName: "keys", assetId: "a1" },
            },
            d_vfx: {
                id: "d_vfx", parentId: null, childrenIds: [], kind: "action",
                payload: { action: "vfx", operation: "create", objectName: "petals", assetId: "v1" },
            },
            l_intro: {
                id: "l_intro", parentId: null, childrenIds: [], kind: "control",
                payload: { control: "label", name: "intro" },
            },
            var_gold: {
                id: "var_gold", parentId: null, childrenIds: [], kind: "declaration",
                payload: { scope: "scene", name: "gold", valueType: "number", defaultValue: 10, storageKey: "var_gold" },
            },
        },
    } as unknown as StoryScene;

    const LINK_CONTEXT: StoryCommandContext = {
        ...CONTEXT,
        stageObjects: {
            image: ["bg"], text: ["title"], layer: ["overlay"],
            video: ["clip"], audio: ["keys"], vfx: ["petals"],
        },
        stageObjectSources: {
            image: { bg: "d_img" }, text: { title: "d_text" }, layer: { overlay: "d_layer" },
            video: { clip: "d_video" }, audio: { keys: "d_snd" }, vfx: { petals: "d_vfx" },
        },
        characterSources: { c1: { blockId: "d_char", name: "Alice" } },
    };

    const LINK_LOOKUPS: StoryCommandLineLookups = {
        ...LOOKUPS,
        commandContext: LINK_CONTEXT,
        scene: LINK_SCENE,
        scenes: { s1: LINK_SCENE },
    };

    const row = (payload: StoryBlock["payload"]): StoryBlock =>
        ({ id: "r", parentId: null, childrenIds: [], kind: "action", payload } as StoryBlock);

    /** Every link on the row's line, as the word it covers and what that word means. */
    function links(block: StoryBlock, lookups: StoryCommandLineLookups = LINK_LOOKUPS) {
        const line = projectStoryCommandLine(block, lookups)!;
        return line.links.map(link => ({ text: line.source.slice(link.span.start, link.span.end), ref: link.ref }));
    }

    /** The same, for a line the author could have typed against this scene. */
    const typed = (source: string, lookups: StoryCommandLineLookups = LINK_LOOKUPS) =>
        links(build(source, LINK_CONTEXT), lookups);

    it("points a character's name at the cast member, not at the row they walk on in", () => {
        // The row already offers a picker on this word. The link is the OTHER intention — who Alice
        // is — and it lands on the same token without replacing the first.
        expect(typed("/show Alice")).toContainEqual({ text: "Alice", ref: { kind: "character", characterId: "c1" } });
        expect(typed("/char Alice smile")).toContainEqual({ text: "Alice", ref: { kind: "character", characterId: "c1" } });
        // The `displayable` arm reaches the same answer from the other side: its target carries the
        // entering row's id, and that row is what says which character it is.
        expect(typed("/front Alice")).toEqual([{ text: "Alice", ref: { kind: "character", characterId: "c1" } }]);
    });

    it("points an asset's name at the asset, wherever the line names one", () => {
        expect(typed("/bg forest_day")).toEqual([{ text: "forest_day", ref: { kind: "asset", assetId: "i1" } }]);
        expect(typed("/bgm theme")).toContainEqual({ text: "theme", ref: { kind: "asset", assetId: "a1" } });
        expect(typed("/video intro name=cutscene")).toContainEqual({ text: "intro", ref: { kind: "asset", assetId: "v1" } });
        expect(typed("/vfx intro name=rain")).toContainEqual({ text: "intro", ref: { kind: "asset", assetId: "v1" } });
        // The one prop on a transform bag that names a project file.
        expect(typed("/transform bg mask=night")).toContainEqual({ text: "night", ref: { kind: "asset", assetId: "i2" } });
        // And the picture a rule transition plays in the order of — an asset id like any other, in
        // the one slot that reaches it through a transition rather than through the row's own field.
        expect(typed("/bg forest_day rule=night")).toContainEqual({ text: "night", ref: { kind: "asset", assetId: "i2" } });
    });

    it("points a jump's scene name at that scene", () => {
        expect(typed("/jump 'Chapter 2'")).toEqual([{ text: "'Chapter 2'", ref: { kind: "scene", sceneId: "s1" } }]);
    });

    it("points a /set at the variable's own reference, and no further", () => {
        // The ref, not a destination: a scene variable is declared by a row and a project one by the
        // registry, so where it opens is the navigation layer's decision.
        expect(typed("/set gold 100")).toEqual([
            { text: "gold", ref: { kind: "variable", target: { scope: "scene", variableId: "var_gold" } } },
        ]);
    });

    it("points a /goto at the label row it lands on", () => {
        expect(typed("/goto intro")).toEqual([{ text: "intro", ref: { kind: "block", blockId: "l_intro" } }]);
    });

    it("points a stage object's name at the row that declares it, in every kind", () => {
        expect(typed("/hide bg")).toContainEqual({ text: "bg", ref: { kind: "block", blockId: "d_img" } });
        expect(typed("/font title 24")).toContainEqual({ text: "title", ref: { kind: "block", blockId: "d_text" } });
        expect(typed("/seek clip 12")).toContainEqual({ text: "clip", ref: { kind: "block", blockId: "d_video" } });
        expect(typed("/stop keys")).toContainEqual({ text: "keys", ref: { kind: "block", blockId: "d_snd" } });
        expect(typed("/hide petals")).toContainEqual({ text: "petals", ref: { kind: "block", blockId: "d_vfx" } });
        // The layer is declared by the scene, not by a row, so through neither of its rows - the
        // `layer` action the inspector writes, or the `displayable` one a `/transform` line builds -
        // is there a row to take the reader to.
        expect(links(row({ action: "layer", operation: "show", objectName: "overlay", target: { kind: "custom", name: "overlay", sourceBlockId: "d_layer" } })))
            .toEqual([]);
        expect(typed("/transform overlay opacity=0.4")).not.toContainEqual(expect.objectContaining({ text: "overlay" }));
    });

    it("leaves an overlay another scene started unlinked, like any other object of another scene", () => {
        // An overlay leaves the stage with its scene, so its declaration index is this scene's alone:
        // rain another scene started is not something this one can point at.
        expect(links(row({ action: "vfx", operation: "hide", objectName: "rain" }))).toEqual([]);
    });

    it("resolves an old document by name, since that is what the engine does with it", () => {
        // No reference at all — every row written before anchors existed. The name still resolves,
        // through the same declaration index the compiler matches on.
        expect(links(row({ action: "image", operation: "show", objectName: "bg" })))
            .toEqual([{ text: "bg", ref: { kind: "block", blockId: "d_img" } }]);
        expect(links(row({ action: "audio", operation: "stopSound", objectName: "keys" })))
            .toEqual([{ text: "keys", ref: { kind: "block", blockId: "d_snd" } }]);
    });

    it("gives no link at all when the name answers to nothing", () => {
        // A name nothing declares: the row prints it, because it is the last word the author saw, and
        // it leads nowhere.
        expect(links(row({ action: "image", operation: "show", objectName: "poster" }))).toEqual([]);
        // A dangling anchor beside a name nothing declares either — the pair a deleted create row
        // leaves behind.
        expect(links(row({
            action: "image", operation: "show", objectName: "poster",
            target: { kind: "image", name: "poster", label: "poster", sourceBlockId: "gone" },
        }))).toEqual([]);
        // An asset id the library no longer holds. The row says "this image is gone" in words; a link
        // on those words would be a way through to nothing.
        expect(links(build("/bg night", LINK_CONTEXT), { ...LINK_LOOKUPS, assetName: () => null })).toEqual([]);
        // A `/set` on a variable nothing declares — the row prints the fallback word, which is not a
        // name and not a destination.
        expect(links(row({ action: "setVariable", target: { scope: "saved", variableId: "gone" }, value: 1 }))).toEqual([]);
        // A jump whose scene was deleted.
        expect(links({ id: "j", parentId: null, childrenIds: [], kind: "jump", payload: { targetSceneId: "s_gone" } } as unknown as StoryBlock))
            .toEqual([]);
    });

    it("gives no link to a stage singleton, which no row declares", () => {
        // `bgm` is the engine's music channel and the two default layers ship with every scene —
        // reserved words, not names an author gave anything, so there is nothing to open.
        expect(typed("/vol bgm 0.5")).toEqual([]);
        expect(typed("/transform backgroundLayer opacity=0.4")).toEqual([]);
    });

    it("never points a create row at itself — a definition is not a reference", () => {
        // The name a create row DEFINES is the row the reader is already looking at. Its asset is a
        // reference and does link; its own name does not.
        expect(typed("/image night name=sky")).toEqual([{ text: "night", ref: { kind: "asset", assetId: "i2" } }]);
        expect(typed("/label chorus")).toEqual([]);
    });

    it("says nothing at all with no project in hand", () => {
        // The projection is pure, and a surface with no scene and no context (the Dev Mode timeline,
        // a clipboard preview) resolves nothing — which must read as "no links", never as a guess.
        const bare: StoryCommandLineLookups = { character: () => null };
        expect(projectStoryCommandLine(build("/hide bg", LINK_CONTEXT), bare)!.links).toEqual([]);
    });

    it("covers the whole token, and exactly the token an edit would cover", () => {
        // The two spans come from the same two offsets of the same arg, which is the property the
        // renderer's grouping rests on: identical or disjoint, never overlapping by halves.
        const line = projectStoryCommandLine(build("/show Alice pos=left d=0.3", LINK_CONTEXT), LINK_LOOKUPS)!;
        const link = line.links[0];
        expect(line.source.slice(link.span.start, link.span.end)).toBe("Alice");
        const edit = line.edits.find(entry => entry.value === "c1")!;
        expect(edit.span).toEqual(link.span);
        // And a link never lands on a value the line only prints: the placement and the duration are
        // edits and nothing more.
        expect(line.links).toHaveLength(1);
    });

    it("groups a token that is both an edit and a link into one part", () => {
        // The failure this guards is the one the edit grouping already guards against, doubled: a run
        // split in two would put the picker on one half of the word and the link on the other.
        const line = projectStoryCommandLine(build("/show Alice pos=left", LINK_CONTEXT), LINK_LOOKUPS)!;
        const parts = storyCommandLineParts(line.source, line.edits, false, line.links);
        const both = parts.filter(part => part.edit && part.link);
        expect(both.map(part => part.pieces.map(piece => piece.text).join(""))).toEqual(["Alice"]);
        // Nothing is dropped by the wider grouping.
        expect(parts.flatMap(part => part.pieces).map(piece => piece.text).join("")).toBe(line.source);
    });

    it("groups a token that is only a link, with no editor behind it", () => {
        // `mask=` prints an asset's name and has no writer — it is re-pointed from the inspector — so
        // this is a part the old grouping had no reason to collect at all.
        const line = projectStoryCommandLine(build("/transform bg mask=night", LINK_CONTEXT), LINK_LOOKUPS)!;
        const parts = storyCommandLineParts(line.source, line.edits, false, line.links);
        const linkOnly = parts.filter(part => part.link && !part.edit);
        expect(linkOnly.map(part => part.pieces.map(piece => piece.text).join(""))).toEqual(["bg", "night"]);
        expect(parts.flatMap(part => part.pieces).map(piece => piece.text).join("")).toBe(line.source);
    });

    it("leaves the grouping exactly as it was when no links are passed", () => {
        // Every existing caller passes at most three arguments. The fourth defaulting to none is what
        // keeps the row rendering identical until a surface asks for the links.
        const line = projectStoryCommandLine(build("/show Alice pos=left", LINK_CONTEXT), LINK_LOOKUPS)!;
        expect(storyCommandLineParts(line.source, line.edits)).toEqual(storyCommandLineParts(line.source, line.edits, false, []));
        expect(storyCommandLineParts(line.source, line.edits).some(part => part.link)).toBe(false);
    });
});

/**
 * `xoffset=` / `yoffset=`: the pixel halves of the engine's align position, which the line could not
 * spell before - a row carrying one printed nothing for its position, so the story file wrote it as an
 * opaque `»` line. Two rules are held here: an offset is only ever written with both shares of
 * `pos=` beside it, and the line the row prints builds the same row again.
 */
describe("pixel offsets beside a position", () => {
    function issueCodes(source: string): string[] {
        const line = parseCommandLine(source);
        if (line.kind !== "command") {
            throw new Error(`not a command: ${source}`);
        }
        return [...line.issues, ...resolveCommandLine(line, CONTEXT).issues].map(issue => issue.code);
    }

    it("prints the pair beside every offset, and the line rebuilds the row", () => {
        const lines: [typed: string, printed: string][] = [
            ["/transform hero pos=0.5,0.5 xoffset=40 yoffset=-12 d=0.4", "/transform hero pos=0.5,0.5 xoffset=40 yoffset=-12 d=0.4s"],
            // A word with pixels on top is no longer the word's position, so the shares are spelled out.
            ["/transform hero pos=left xoffset=40", "/transform hero pos=0.25,0.5 xoffset=40"],
            ["/transform Alice pos=0.3,0.2 yoffset=24", "/transform Alice pos=0.3,0.2 yoffset=24"],
            ["/show Alice pos=0.25,0.5 xoffset=-40", "/show Alice pos=0.25,0.5 xoffset=-40 d=0.3s"],
            ["/show Alice smile pos=right yoffset=16 d=0.4", "/show Alice smile pos=0.75,0.5 yoffset=16 d=0.4s"],
            ["/show night name=sky pos=0.5,0.5 yoffset=20", "/show night name=sky pos=0.5,0.5 yoffset=20 d=0.25s"],
            ["/image night name=sky pos=0.5,0.6 xoffset=12", "/image night name=sky pos=0.5,0.6 xoffset=12"],
            ["/text name=title pos=0.5,0.8 yoffset=-8 Chapter One", "/text name=title pos=0.5,0.8 yoffset=-8 Chapter One"],
            // The camera is one more subject of the same bag.
            ["/transform camera pan=0.5,0.5 xoffset=30", "/transform camera pos=0.5,0.5 xoffset=30 d=0.6s"],
        ];
        for (const [typed, printed] of lines) {
            const first = build(typed);
            expect(project(typed), typed).toBe(printed);
            expect(comparable(build(printed)), printed).toEqual(comparable(first));
            // And once more, from the printed line: print → parse → print is a fixed point.
            expect(project(printed), printed).toBe(printed);
        }
    });

    it("stores the offsets as design pixels on the position the shares name", () => {
        const transform = (build("/transform hero pos=0.5,0.5 xoffset=40 yoffset=-12").payload as { transform?: { to?: unknown } }).transform;
        expect(transform?.to).toEqual({ position: { xalign: 0.5, yalign: 0.5, xoffset: 40, yoffset: -12 } });
        const enter = (build("/show Alice pos=left xoffset=-40").payload as { transform?: { to?: { position?: unknown } } }).transform;
        expect(enter?.to?.position).toEqual({ xalign: 0.25, yalign: 0.5, xoffset: -40 });
    });

    it("refuses an offset with no pos= to shift", () => {
        expect(issueCodes("/transform hero xoffset=40")).toEqual(["offsetWithoutPosition"]);
        expect(issueCodes("/transform hero yoffset=10 zoom=1.2")).toEqual(["offsetWithoutPosition"]);
        expect(issueCodes("/show Alice xoffset=40 yoffset=10")).toEqual(["offsetWithoutPosition", "offsetWithoutPosition"]);
        expect(issueCodes("/image night name=sky yoffset=10")).toEqual(["offsetWithoutPosition"]);
        // The pair beside it is still held to the stage's reach.
        expect(issueCodes("/show Alice pos=100,200 xoffset=4")).toEqual(["positionOutOfRange"]);
        // And a stopped loop states no destination, offsets included.
        expect(issueCodes("/transform hero stopLoop pos=0.5,0.5 xoffset=4")).toContain("conflictingParams");
    });

    it("prints no position for an offset beside a half-stated pair, rather than one that drops it", () => {
        // The inspector writes a single share when a portrait is dragged along one axis. The line has
        // no spelling for "keep the other share", so the position stays the inspector's - and the story
        // file's echo check writes such a row as `»` with its payload, losing nothing.
        const block = build("/transform hero zoom=1.2");
        const payload = block.payload as { transform?: { to?: Record<string, unknown> } };
        const row = { ...block, payload: { ...payload, transform: { ...payload.transform, to: { ...payload.transform?.to, position: { xalign: 0.4, xoffset: 40 } } } } } as StoryBlock;
        expect(projectStoryCommandLine(row, LOOKUPS)?.source).toBe("/transform hero zoom=1.2");
    });

    it("edits an offset in place, and keeps the offsets when only the anchor moves", () => {
        const edited = (source: string, current: string, next: string): string => {
            const block = build(source);
            const line = projectStoryCommandLine(block, LOOKUPS)!;
            const edit = line.edits.find(entry => entry.value === current);
            if (!edit) {
                throw new Error(`${source} has no editable value "${current}" (has ${line.edits.map(e => e.value).join(", ")})`);
            }
            return projectStoryCommandLine({ ...block, payload: edit.apply(next) } as StoryBlock, LOOKUPS)!.source;
        };
        expect(edited("/transform hero pos=0.5,0.5 xoffset=40", "40", "-8")).toBe("/transform hero pos=0.5,0.5 xoffset=-8");
        expect(edited("/transform hero pos=0.5,0.5 xoffset=40", "0.5,0.5", "right")).toBe("/transform hero pos=0.75,0.5 xoffset=40");
        expect(edited("/show Alice pos=0.25,0.5 yoffset=16", "16", "24")).toBe("/show Alice pos=0.25,0.5 yoffset=24 d=0.3s");
        expect(edited("/show Alice pos=0.25,0.5 yoffset=16", "0.25,0.5", "0.4,0.5")).toBe("/show Alice pos=0.4,0.5 yoffset=16 d=0.3s");
    });

    it("takes the offsets in the command language too", () => {
        i18nStore.setLocale("zh");
        expect(build("/transform hero pos=0.5,0.5 横向偏移像素=40 纵向偏移像素=-12").payload)
            .toEqual(build("/transform hero pos=0.5,0.5 xoffset=40 yoffset=-12").payload);
        expect(build(project("/show Alice pos=0.25,0.5 xoffset=-40")).payload)
            .toEqual(build("/show Alice pos=0.25,0.5 xoffset=-40").payload);
    });
});
