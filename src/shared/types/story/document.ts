import type { StoryExpression } from "./expression";
import type { StoryInputActionPayload } from "./input";
import { resolveAssetVariantMember, type AssetVariantMap } from "../assetSet";
import type { WeatherSeedRef } from "../../weather/model";

// v2 gives a library entry an optional `dlcId`: the DLC the story belongs to, absent on a story
// the game itself carries. Additive, and a v1 index cannot contain one, so the migration is the
// stamp and nothing else.
// The bump is still not optional, and the reason is what an older Studio would BUILD. It has no
// reading for the field, so it would compile a DLC's story into the base package and ship the
// content the author had sold separately - silently, in the one direction nobody checks. Refusing
// the document is the point.
export const STORY_LIBRARY_INDEX_SCHEMA_VERSION = 2 as const;
// What follows is the story document's version log. It is kept in full, and deliberately, even for
// versions this build can no longer open: most entries say what the model IS and why, not only what
// a converter did, and that is the only written record of several of these decisions. Read it as
// history, not as a list of shapes the code still handles.
// The ladder itself stops at STORY_DOCUMENT_MIN_SUPPORTED_VERSION - see
// `@shared/story/migrateStoryDocument`, which explains why a floor is the honest answer for a
// product with no releases behind it. A document below that floor is refused by name.
// v4 adds the `invalid` block kind and dialogue's `speakerName`. Both are additive - v3 documents
// load unchanged - but a v3 Studio would silently drop an unresolved command line and render a
// temp-speaker line with no speaker, so the bump makes it refuse the document instead.
// v5 replaces the expression condition's inert `source: string` with a parsed `StoryExpression`, and
// adds `setVariable.expression` / the `expression` interpolation. Only the condition needs migrating
// (the other two are additive); a v4 Studio reading a v5 document would see a condition object it
// cannot evaluate, so the bump makes it refuse rather than test false forever.
// v6: variable declarations became explicit rows. The persisted per-scene/per-document registries
// (`sceneVariables` / `savedVariables`) are gone; a `declaration` block IS the variable, the maps
// are derived by scanning (see `declarations.ts`), and deleting the row deletes the variable. The
// migration synthesizes a declaration block per registry entry, with the block id taking over the
// old `variableId` so every stored ref keeps resolving.
// v7 adds the block-level `disabled` flag (a compiled-out, build-tolerated row — distinct from
// `invalid` and `note`). Purely additive: a v6 document loads with every block enabled, so the
// migration is a no-op version bump. The bump exists only so a v6 Studio refuses a v7 document
// rather than silently compiling a row the author meant to skip.
// v8 adds the `event` rich-text run (a zero-width inline reveal-time event — expression switch
// and/or SE — see `StoryInlineEvent`). Purely additive: a v7 document simply has no event runs, so
// the migration is a no-op version bump. The bump exists only so a v7 Studio refuses a v8 document
// rather than dropping event tokens it does not understand.
// v9 (M-VAR) symmetrizes `StoryVariableRef`: the persistent arm now addresses by `variableId` like
// the scene/saved arms, replacing the old `storageKey`. The migration renames the field on every
// persistent ref with the identical value (a persistent variable's id equals its storage key), so
// old references keep resolving unchanged - `storyVariableRefKey` collapses to `scope:variableId`.
// v10 follows the character appearance rework: a character no longer has forms, so a row can no
// longer name one. `formName` + `variants` become `pose` (a preset character's pose id) or `tags`
// (a layered character's tag per axis). The migration derives the pose id from the old
// `(formName, variantName)` pair with the same deterministic function the character migration used,
// so the two migrations need not run together, or even in the same session. A row whose derived id
// names no pose compiles to a diagnostic — which is the point: the model this replaced answered an
// unresolvable differential with an arbitrary other image.
// v11 is a burned number. It added a `{action:"plugin"}` marker block for plugin compile passes;
// that feature was withdrawn (designed against a Studio that has since moved, and never validated
// by a consumer), but the number stays spent: documents saved while it existed carry
// `schemaVersion: 11`, and `assertSupportedStoryDocument` refuses anything newer than this
// constant. Since v11's migration was a pure no-op bump, such a document is shape-identical to a
// v10 one, so keeping the number costs nothing and reclaiming it would lock those projects out.
// v12 adds `StoryDocument.unassignedSceneIds`: the order of the scenes no chapter claims, which
// until now was only the key order of the `scenes` record. The bump is not additive in the way v7
// and v8 were. A v11 Studio would ignore the field and fall back to key order, which the canonical
// serializer sorts by UUID - so it would open the document, show the scenes in a random order, and
// save that as if the author had arranged it. Refusing the document is the point.
// v13 does two things at once, because both change what a block may BE and one migration has to see
// the other's output. (a) The `code` block kind is gone. It had a language picker and a source
// editor and had never run: the compiler skipped every one of them with a warning, so the whole
// affordance was a promise the runtime never kept. Its rows migrate to `note` with the source
// carried over verbatim - authors typed real code into them, and dropping it would be silent data
// loss. (b) A `repeat` group may now carry `until` (a condition, compiled to the engine's
// `whileLoop`) instead of `times`, and there is a new `{control:"break"}` row.
// Neither half is additive, and in opposite directions. A v12 Studio reading a v13 document would
// find a control payload whose `control` is `"break"` and an `until` it does not know, and would
// compile the loop as a one-shot `repeat` with no iteration at all - a scene that runs, silently
// wrong. Reading the other way, a v12 document's `code` rows no longer typecheck as blocks at all.
// So the bump makes an older Studio refuse rather than reinterpret.
// v14 adds two node kinds to the story expression language: `array` (the `[1, 2, 3]` literal) and
// `index` (the `inv[0]` / `flags["ch1"]` subscript), which together are what finally lets a `json`
// variable be READ - it could always be stored, and until now every use of one had to detour through
// a blueprint. The whitelist grows by 22 collection and string functions in the same change, but
// functions need no version: an unknown name has always parsed to `invalid`, which is a tree the
// compiler refuses, so an older Studio fails loudly on those already.
// No migration. A v13 document cannot contain either node - they did not exist to be written - so
// there is nothing to rewrite and the ladder in `migrateStoryDocumentToLatest` gets no new step,
// only the unconditional stamp it already ends with.
// The bump is still not optional, and this is the one direction that matters: a v13 Studio reading a
// v14 expression would meet a node kind absent from every one of its switches. `isStoryExpressionEvaluable`
// returns `undefined` for it, the compiler reads that as falsy and quietly drops the expression, and
// the evaluator's exhaustive switch falls through to `undefined` - so an inventory check would read
// as empty rather than as broken. Refusing the document is the point.
// v15 adds two more node kinds to the story expression language, and both are *references* rather
// than computations: `visited` (`visited(序章)` / `picked(那句拒绝)`, a read of the visited record in
// `runtime/game/storyVisited.ts`) and `invoke` (`bonus()`, a call to a `mode:"value"` Story Action
// Blueprint whose Return Value becomes the expression's). Between them they close the last two
// places where an expression had to detour through a blueprint: a route/one-shot check, which only
// the blueprint nodes could ask, and an assignment right-hand side, which was the one slot of the
// three that could not name a blueprint at all (interpolation and conditions both already could).
// Both store an id and carry the author's name for display and repair only - the same convention as
// `var` / `StoryVariableRef` / `StoryLayerRef` - so renaming a scene, rewording an option or
// renaming a blueprint cannot break a reference.
// No migration, for the same reason v14 needed none: a v14 document cannot contain either node, so
// the ladder in `migrateStoryDocumentToLatest` gains no step, only the stamp it already ends with.
// The bump is about the other direction, and here the silent-wrong-answer is worse than v14's. A
// v14 Studio reading `visited(序章)` meets a node kind absent from every switch it has:
// `isStoryExpressionEvaluable` returns `undefined`, the compiler reads that as falsy and drops the
// expression, and the branch it guarded stops being taken. The author sees a route lock that never
// engages and a one-shot option that never greys out - i.e. a story that runs, plausibly, and gates
// nothing. An `invoke` fails the same way, silently turning a computed bonus into "no bonus".
// Refusing the document is the point.
// v16 adds `AppTag` to the story expression language: the build variant a package is being produced
// as, readable as a string (`AppTag == "Demo"`). It is a compile-time constant, not a value the game
// has - the transform in `@shared/story/appTagFold` replaces every mention with the variant's name
// while the bundle is assembled, and a build refuses any mention it could not replace.
// No migration: a v15 document cannot contain the node, so the ladder in
// `migrateStoryDocumentToLatest` gains no step, only the stamp it already ends with.
// The bump is not additive, and it is the same silent-wrong-answer as v14 and v15, one layer down.
// `AppTag` is stored as a `call` node with a `fn` older Studios have never heard of - which is
// exactly why it is a `call` and not a new node kind: every switch over `kind` would have returned
// `undefined` for a new kind and dropped the expression, while every switch over `fn` is exhaustive
// over a closed union that the compiler checks. But a v15 Studio still meets `fn: "appTag"` at
// runtime, falls off the end of `evaluateCall` with `undefined`, and reads `AppTag == "Demo"` as
// false - a demo-only branch that silently never runs, in a story that otherwise plays. Refusing the
// document is the point.
// v16 also carries the `cut` control payload, which would not have needed a version of its own: an
// older Studio reads it as an ordinary group with no children and compiles nothing, which is not a
// wrong answer, only an incomplete one. It rides along because the two shipped together and one
// stamp cannot describe half a document.
// v17 brings back the `{action:"plugin"}` marker block - the row a plugin's story action inserts and
// its own compile pass reads back. This is the second time the shape exists: v11 added it, the
// feature was withdrawn, and the number stayed spent (see above). What is different now is the only
// thing that was wrong then - there is a consumer. The shape is unchanged from v11's, deliberately,
// so a project written during that window migrates by the stamp alone.
// No migration step: no document written before this can contain the block, and a v11 one already
// carries it in exactly this shape.
// The bump is not optional, and the failure it prevents is the silent kind. A v16 Studio meets an
// `action` it has never heard of, falls through `compileStoryAction`'s chain to the `/effect`
// fallback, and emits an effect with an `undefined` name: the marker vanishes and every darken its
// pass would have injected vanishes with it, in a scene that otherwise compiles and plays. Refusing
// the document is the point.
// v18 removes the two closed enums that stood between an author and the one thing the engine can
// animate. `StoryTransformPreset` (20 values) and the `displayable` payload's `operation` (15) both
// described a bag of props NarraLeaf-React already has one name for - `ImageTransformProps` - and
// both described only a hand-picked slice of it: a row could be `scale` or `rotate` but never both,
// could `darken` or `filter` but never dim and blur together, and could not reach `maskSize`,
// `delay` or `repeat` at all, though the engine has always taken them.
// Every preset becomes its prop expansion (`left` is a position, `darken` is a `brightness`, `flip` is
// a negative `scaleX`), and every effect operation becomes the prop it set (`mask` a `maskAssetId`,
// `clearFilter` a `filter: null`). The three clip-path presets - `circleReveal`, `circleClose`,
// `wipe` - are the exception, and deliberately not forced into the bag: they synthesize a new
// clip-path per frame rather than setting one, so they stay named generators under
// `StoryTransformRef.clipReveal`. They never worked as presets anyway; every path needing settled
// props reported `presetNotFoldable` and folded nothing.
// The migration is total and mechanical - all 20 presets and all 12 collapsed operations have a
// determinate expansion, none needs judgement - and it is the reason the bump is not optional in
// EITHER direction. A v17 Studio meeting `operation: "transform"` with a `to.filter` record would
// compile a transform with a prop it cannot read and drop the grade; a v18 Studio meeting
// `operation: "mask"` has no branch for it at all. Refusing the document is the point.
// v19 folds the stage camera into the same prop bag every other subject already writes, and removes
// the scene's `screenEffect` layer. The camera's arm spelled its state as one operation plus that
// operation's own field (`pan` + `position`, `zoom` + `zoom`, ...), so a camera row could state one
// channel where a sprite states a bag: no row could pan and zoom together, and the eight filter
// functions v18 opened up were reachable on every subject except the one whose whole job is grading
// the stage. The arm is now `transform` + a {@link StoryTransformRef}, and the six operations have a
// determinate expansion apiece (`darken` is the `brightness` the compiler already emitted for it,
// `look` is the two fields it always carried, `motion` IS a ref). `reset` stays, because it is a
// separate engine primitive rather than a bag of neutral values - see the arm's own note.
// `screenEffect` goes with it: the eyelids and the vignette are now lens props on the camera's bag
// (`shutter`, `vignette`, and the four that dress them), so they compose with a grade and a pan
// instead of being a one-shot the scene played on a layer of its own.
// The bump is not optional in either direction. A v18 Studio meeting `operation: "transform"` on the
// camera arm has no branch for it and drops the row; a v19 Studio meeting `operation: "pan"` has
// none for that. Refusing the document is the point.
// v20 adds the `empty` block kind: a row that holds nothing, compiles to nothing, and is not text.
// It is the blank line a script has always had and a story document never did - what Backspace on a
// row leaves standing in its place, waiting to be typed into. Until now that job fell to an empty
// narration row, which is a line of prose with nothing in it and behaves like one: it drew
// narration's placeholder ("double-click to type narration"), so the editor named the line before
// the author had; `text/empty` reported every one of them, so ordinary editing accrued lint; and
// turning it back into an action meant clearing the prose first. An `empty` row has no payload, no
// text segment and no references, so there is nothing downstream to read out of it - the compiler
// skips it, the text and localization rules never see it, and the script formats print it as the
// blank line it is.
// No migration. A v19 document cannot contain one - there was no way to write one - so the ladder
// gets no new step, only the unconditional stamp it already ends with. The bump is still not
// optional: nearly every switch over `StoryBlockKind` is exhaustive, so a v19 Studio meeting an
// `empty` row would crash in one and silently drop the row in the next, depending which it reached
// first. Refusing the document is the point.
// v21 adds the `ending` control payload: the row that says the story has reached one of its endings,
// records it, and hands the player back to a page. Endings were derived until now - a scene nothing
// leaves was read as one - which meant a story could not tell a finished ending from a branch its
// author had not written yet, and nothing could name one: no id to record, so no gallery could ask
// whether it had been reached, and no test could ask whether every path arrives at one.
// No migration. A v20 document cannot contain one, so the ladder gets no new step. The bump is not
// optional, and unlike `cut` the reason is what a v20 Studio would *play*: it reads an unknown
// control payload as an ordinary group and compiles it to nothing, so the story would run straight
// past the ending into whatever follows it, recording nothing. Refusing the document is the point.
// v22 gives a transition its hold as a length of time: `StoryTransitionRef.holdMs`, beside the
// duration and in the same unit, replacing the `props.hold` percentage `throughColor` and `exposure`
// carried. A percentage could not say how long the colour is actually held - it was a share of the
// run, so the seconds it bought moved whenever the duration did - and worse, the engine spent it as a
// share of *eased* progress, which crosses the middle at its fastest: a nominal 30% hold played as
// 17.8% of the wall clock. The step converts each stored percentage against that row's own duration,
// so a row keeps the hold it was actually getting rather than the one it claimed.
// The same step retires `maskWipe` into `softWipe` with `feather: 0`. The two compile to the identical
// engine call, but no `t=` word ever named `maskWipe`, so a row carrying it printed `t=maskWipe` and
// re-parsed as a soft wipe with the default feather of 12 - a hard edge lost to editing the row.
// The bump is not optional: a v21 Studio meeting `holdMs` ignores it and plays a hold it was not asked
// for, then writes the document back without it. Refusing the document is the point.
// v23 gives a jump the choice of coming back: `StoryJumpPayload.returnable`. A returnable jump
// suspends the scene it leaves instead of unloading it, plays the scene it names, and resumes at the
// row after itself - the shape every other engine in this genre calls call/return, and the one this
// story model had no way to write. Until now the only way to reuse a fixed sequence was to copy it
// into every scene that needed it, because the jump that reached it could not come back and each
// caller would have needed a branch of its own to be jumped back to.
// No migration: a v22 document cannot carry the field, and absent reads as `false`, which is the
// jump it has always been. The bump is not optional, and the reason is what a v22 Studio would
// *play*: it would ignore the field, compile a plain jump, and run the called scene as the end of
// the story rather than as a detour - so every row after the jump, in every scene that made one,
// would silently never run. Refusing the document is the point.
// v24 lets a variable condition compare rather than only match: `greaterThan`, `greaterOrEqual`,
// `lessThan` and `lessOrEqual` join the operators a `{kind:"variable"}` condition can carry. The
// picker could previously say only "equals" and "does not equal", so every threshold - the most
// common test a branch makes - had to be written in the expression tier instead.
// No migration: a v23 document cannot carry one of the four. The bump is not optional, and the
// reason is what a v23 Studio would *play*: every operator switch in the compiler, the preview and
// the script projections ends in a `default` that evaluates false, so a threshold branch would
// silently never be taken. Refusing the document is the point.
// v25 adds the `quit` control payload: the row that ends the playthrough and hands the player a
// page, without claiming the story reached an ending. It is what a hub-shaped game is built out of
// - a scene plays, the run stops, a map or a chapter select takes the screen, and `Start Game` on
// that page opens the next scene - and until now the only row that could leave a scene for a page
// was `/ending`, which also names itself, records itself into the endings the player has collected,
// and is what the endings test walks towards. A hub passed through twenty times is none of that.
// No migration. A v24 document cannot contain one, so the ladder gets no new step. The bump is not
// optional, and the reason is the same one `ending` gives: a v24 Studio reads an unknown control
// payload as an ordinary group and compiles it to nothing, so the story would run straight past the
// row into whatever follows it and never leave the scene. Refusing the document is the point.
// v26 lets a `show` row name its own source: an `image` or `video` `show` carrying an `assetId`
// creates the element it reveals, so a picture that is not on stage yet takes one row rather than a
// `create` row followed by a `show` row. `/show Alice` always worked in one line; `/show poster` did
// not, and nothing on screen drew the boundary between them.
// No migration: a v25 document cannot carry an `assetId` on a `show` row - the command line never
// wrote one there and the inspector's asset field only reached rows that read it. The bump is not
// optional, and the reason is what a v25 Studio would *play*: it reads the operation, ignores the
// source, finds no object of that name on stage and compiles the row to nothing - so the picture the
// author put on the line would simply not appear, and lint would call the row a dangling reference.
// Refusing the document is the point.
// v27 makes `play` the only row that puts a clip on the stage. A story video used to be modelled as
// a picture is - declared (`create`), revealed (`show`), run (`play`) and hidden - and a clip could
// come into existence on any of three rows, while `play` itself meant "build, reveal, run and clear
// away" when it carried a file and "run whatever an earlier row left" when it only named one, with a
// different default for whether the clip stayed afterwards. Every `play` now carries its file and
// defines its clip, the later rows (`pause`, `resume`, `seek`, `stop`, `hide`) name the clip a play
// defined, and a play can let the story move on while the clip runs (`waitForEnd: false`).
// The step folds each clip's `create` / `show` rows into the first `play` of it that follows them in
// the scene, gives every `play` that only named a clip that clip's file, and turns what can no longer
// be said - a clip declared and never played, a row addressing a clip nothing plays - into a note
// quoting the line, so nothing leaves the document unannounced. The bump is not optional, and the
// reason is what a v26 Studio would *play*: a `play` that no longer has a `create` above it, and does
// not carry `hideOnEnd`, would be read as the bare transport verb and leave its last frame over every
// scene after it, and a non-waiting play would hold the story for the length of the clip.
// v28 adds the `input` action payload: the rows that address the player's hands rather than the
// stage - `/rumble` shakes the pad, `/input lock` takes the story out of the player's hands for a
// passage, and `/waitinput`, `/hold` and `/mash` wait for one gesture (optionally against a deadline,
// writing whether the player made it into a boolean variable). None of it could be written before:
// the closest a story came was `/wait click`, which takes any click and cannot fail.
// No migration. A v27 document cannot contain one, so the ladder gets no new step. The bump is not
// optional, and the reason is what a v27 Studio would *play*: `compileStoryAction` ends in an
// unconditional `return []`, so every waiting row would compile to nothing - a QTE the story runs
// straight through, its result variable never written, and the branch after it always taking the
// same arm. Refusing the document is the point.
// v29 lets a layer sit at a distance from the camera: `depth` on a `layer` row - on the `create`
// row of a custom layer, or on a new `setDepth` row for the scene's built-in background layer, which
// has no `create` row - and the camera's pans and zooms are shared out among the layers by it, so a
// flat stage reads as deep (the engine's layer `parallax`, narraleaf-react 1.4.0).
// No migration: a v28 document cannot carry the field or the op, and absent reads as `follow`, which
// is how every layer has always moved. The bump is not optional, and the reason is what a v28 Studio
// would *play*: it would ignore `depth` and move every layer with the camera, and treat a `setDepth`
// row as an operation it does not know - the scene the author built in depth would play flat, with
// nothing anywhere saying why. Refusing the document is the point.
// v30 makes a scene's layers part of the scene, not rows in its story: `scene.layers`, the scene's
// layer stack front to back, where each layer has one value - how much of the camera's movement it
// follows - and the order the stage draws them in is the stack's order, which that value can never
// contradict. The `create` and `setDepth` layer rows are gone, and so are the five depth words: a
// layer is declared once for the whole scene (which is what a `create` row always meant, wherever it
// stood), and what used to take a z number, a depth word and a warning when the two disagreed is one
// place in one list. Migrated: every `create` row becomes a layer of its scene under the row's own
// id, so every reference bound to the row is bound to the layer without being touched; its z number
// becomes its place in the stack and its depth word the share the word stood for, and the scene's
// `setDepth` row becomes the background layer's share. The bump is not optional: a v29 Studio would
// find no `create` row for a layer every picture names, and build none of them.
// v31 adds the `page` action payload: `/page Phone into=reply` opens a page over the stage, holds the
// story until the page closes, and writes what it closed with into a variable - the round trip a
// phone chat, a map or a puzzle needs, which before could only be built by a blueprint polling a
// variable from inside a Game UI.
// No migration. A v30 document cannot contain one. The bump is not optional, and the reason is what a
// v30 Studio would *play*: `compileStoryAction` would compile the row to nothing, so the story would
// run straight past the page it was meant to wait on, its variable never written. Refusing the
// document is the point.
// v32 adds the `customCommand` action payload: a row that plays one of the project's own commands
// (`editor/story/commands.json`). No migration, for the reason v31 gave: a v31 Studio would compile
// the row to nothing and the story would run past it, so refusing the document is the point.
// v33 lets a line's rich text carry an inline image: the `{ image }` run. No migration, since a v32
// document cannot contain one. The bump is not optional: a v32 Studio reads a run it does not know as
// a pause with no length, so the picture would become a wait for a click the first time the line was
// edited, and a line that is only a picture would not play at all. Refusing the document is the point.
export const STORY_DOCUMENT_SCHEMA_VERSION = 33 as const;
/** Story animation index/asset schema version (independent of the story document version). */
export const STORY_ANIMATION_SCHEMA_VERSION = 1 as const;

export type StoryLibraryIndexVersion = typeof STORY_LIBRARY_INDEX_SCHEMA_VERSION;
export type StoryDocumentVersion = typeof STORY_DOCUMENT_SCHEMA_VERSION;
export type StoryAnimationSchemaVersion = typeof STORY_ANIMATION_SCHEMA_VERSION;

export type StoryId = string;
export type StoryAnimationAssetId = string;
export type StoryChapterId = string;
export type StorySceneId = string;
export type StoryBlockId = string;
export type StoryTextId = string;

export type StoryLibraryIndex = {
    schemaVersion: StoryLibraryIndexVersion;
    stories: StoryLibraryEntry[];
    defaultStoryId?: StoryId;
    meta?: StoryMeta;
};

export type StoryLibraryEntry = {
    id: StoryId;
    name: string;
    documentPath: string;
    createdAt: string;
    updatedAt: string;
    importSource?: StoryImportSource;
    exportMeta?: StoryExportMeta;
    /**
     * The DLC this story belongs to (schema v2), absent on a story the game itself carries.
     *
     * On the library entry rather than inside the document because it is a fact about how the story
     * is shipped, not about what it says: a build reads it to decide whether the document goes in
     * the package at all, and reading it from inside would mean loading what it may not ship.
     *
     * An id naming no DLC is reported rather than refused, the way a cut point naming no variant is.
     * The failure direction is the same - the story rejoins the base build - and refusing here would
     * make deleting a DLC lock the project.
     */
    dlcId?: string;
};

export type StoryImportSource = {
    kind: "package" | "project" | "manual";
    label?: string;
    importedAt?: string;
};

export type StoryExportMeta = {
    packageFormat?: string;
    exportedAt?: string;
    sourceStoryId?: StoryId;
};

export type StoryDocument = {
    schemaVersion: StoryDocumentVersion;
    id: StoryId;
    name: string;
    entrySceneId?: StorySceneId;
    chapters: StoryChapter[];
    scenes: Record<StorySceneId, StoryScene>;
    /**
     * Authoring order of the scenes no chapter claims (schema v12). `chapters[].sceneIds` orders
     * everything inside a chapter; this orders what is left, so that no scene's position depends on
     * the key order of `scenes` - which the canonical serializer sorts by UUID.
     *
     * Deliberately NOT a document-wide list of every scene. That would state a chaptered scene's
     * position twice, and the two arrays would drift the first time someone reordered a chapter and
     * forgot the other one. Here every scene's order is stated in exactly one place, and the two
     * arrays compose (see `listSceneIdsInDocumentOrder`).
     *
     * Absent means "no unclaimed scenes", which is the normal case - Studio's own paths always file
     * a new scene under a chapter, so unclaimed scenes come from imports and hand edits. Reads must
     * tolerate its absence and `normalizeStoryDocument` is its only writer; nothing that mutates
     * chapters has to remember it exists.
     */
    unassignedSceneIds?: StorySceneId[];
    meta?: StoryMeta;
};

export type StoryMeta = {
    createdAt?: string;
    updatedAt?: string;
    [key: string]: unknown;
};

export type StoryChapter = {
    id: StoryChapterId;
    name: string;
    sceneIds: StorySceneId[];
    meta?: StoryMeta;
};

export type StoryScene = {
    id: StorySceneId;
    name: string;
    /**
     * The name the engine knows this scene by, which is what its scene variables are stored under
     * (`local:<runtimeName>`, in the game and in every save). Chosen once, when the scene is made,
     * unique within the story, and never changed by a rename - see `mintSceneRuntimeName`. Read it
     * through `sceneRuntimeName`, which answers for a document that left it empty.
     */
    runtimeName: string;
    description?: string;
    defaultBackgroundAssetId?: string;
    /**
     * The music this scene opens with. The engine plays it as part of the scene's own init, so it is
     * already going when the first row runs — which is what "this scene's track" means and what a
     * leading `/bgm` row can never be (the row plays *after* the scene is on screen).
     *
     * Additive: no document written before this carries it, so no schema bump — the same rule
     * `camera` and `vfx` were added under. Absent means the scene inherits whatever is already
     * playing, which is how a story that changes music with `/bgm` rows has always behaved.
     */
    bgm?: StorySceneBgm;
    /**
     * The layers this scene's stage is built from, front to back (schema v30).
     *
     * Part of the scene rather than rows in its story, because that is what a layer is: the engine
     * builds every layer a scene has when the scene starts and takes them all down when it ends, so a
     * layer is never a step the story takes. Read it through `sceneLayerStack`, which always answers a
     * well-formed stack - both built-in layers present, the background behind the characters, and
     * each layer following no more of the camera than the one in front of it.
     *
     * Absent is the stack every scene had before custom layers: the characters' layer in front of the
     * background layer, both moving exactly with the camera.
     */
    layers?: StorySceneLayer[];
    rootBlockIds: StoryBlockId[];
    blocks: Record<StoryBlockId, StoryBlock>;
    /**
     * Named "Scene Snapshots" (变量快照): author-authored sets of variable values used to launch a
     * mid-story preview under conditions the editor cannot analyse statically (e.g. global flags).
     * Per-scene and additive (no schema bump); the scene-variable rows shown re-bind per scene.
     */
    sceneSnapshots?: StorySceneSnapshot[];
    /**
     * What each asset set the SCENE itself names resolves to, per locale.
     *
     * The same thing `StoryBlock.assetVariants` is, one level up, and for the same two fields a scene
     * owns rather than a row: its opening background and its music. **Never authored and never on
     * disk under `editor/`** - written while a package is assembled and present only in the bundle a
     * game runs from.
     *
     * A separate map rather than a row's, because these two fields belong to no row: the compiler
     * resolves them while it is building the scene, before any block has run.
     */
    assetVariants?: StoryAssetVariants;
    meta?: StoryMeta;
};

/**
 * One named variable snapshot. `values` holds only the explicit overrides, keyed by
 * `storyVariableRefKey(ref)` (spanning scene / saved / persistent scopes); anything unset falls back
 * to the variable's declared default at launch time.
 */
export type StorySceneSnapshot = {
    id: string;
    name: string;
    values: Record<string, StoryLiteralValue>;
};

/**
 * A scene's opening background music.
 *
 * `loop` defaults to true because a scene's music is meant to still be playing when the player
 * reaches the end of the scene, and because the in/out points an author marks on the asset only
 * become a loop region when it loops.
 *
 * Volume and fade live here rather than being read off the asset: the same track can open a quiet
 * scene and a loud one, and the fade is a property of *this* transition into *this* scene.
 */
export type StorySceneBgm = {
    assetId: string;
    /**
     * The project audio track this music plays on (`ProjectAudioTrack.id`).
     *
     * Spelled `audioTrackId` rather than `trackId` because `trackId` already keys a Story Motion
     * timeline row, and one spelling for two unrelated things would make "how many rows use this
     * audio track" unanswerable. Absent resolves to the `music` built-in, which is the bus and the
     * defaults a scene's music has always used.
     */
    audioTrackId?: string;
    /** 0-1 as authored. Multiplied by the track's gain at compile time. Absent = the track's gain alone. */
    volume?: number;
    /** Absent = whatever the track's own loop default says (`music` loops). */
    loop?: boolean;
    /**
     * In milliseconds: the fade this music comes in with as the scene starts, and the fade the scene's
     * music goes out with when the story leaves the scene. Absent = 0, a hard cut.
     */
    fadeMs?: number;
};

export type StorySceneUpdate = {
    name?: string;
    description?: string;
    defaultBackgroundAssetId?: string | null;
    /** `null` clears the scene's music; a partial patch replaces the whole record. */
    bgm?: StorySceneBgm | null;
};

/**
 * Story-declarable variable classes:
 *  - "scene": per-scene, backed by NLR `Scene.local` (survives save/load); declared on `StoryScene`.
 *  - "saved": per save-file, backed by NLR `Storable`; declared on `StoryDocument`; serializable-only.
 *  - "persistent": app-level, shared with UI blueprints via the project variable registry
 *     (`VariableRegistry`, `@shared/types/variables/registry`), referenced by stable `storageKey`;
 *     serializable-only. Not stored in the story document. (The former
 *     `BlueprintDocument.persistentVariables` map was deleted in the M-VAR registry migration; it now
 *     survives only as a legacy migration seed - see `variableRegistryModel.ts`.)
 * The blueprint-local "var" class is a Blueprint concern (`Blueprint.members.variables`), not a story scope.
 */
export type StoryVariableScope = "scene" | "saved" | "persistent";
export type StoryVariableValueType = "boolean" | "number" | "string" | "json";
export type StoryStageObjectKind = "image" | "text" | "layer" | "video" | "vfx";
/**
 * The stage objects that ARE Displayables, and so answer `/transform` and `/fx`.
 *
 * Video and Vfx are `Actionable`s in the engine, not Displayables: they carry no transform pipeline
 * at all. Excluding them here is what makes "a vfx cannot be transformed" a fact of the type system
 * rather than a rule every target picker has to remember.
 */
export type StoryDisplayableTargetKind = Exclude<StoryStageObjectKind, "video" | "vfx"> | "character";

/**
 * What a Story Motion asset animates. Every displayable kind, plus the stage camera.
 *
 * Deliberately NOT the same type as {@link StoryDisplayableTargetKind}: that one is the input to
 * `targetParam(accepts)` and to the command sidebar's subject cut, so widening it would list the
 * camera as a candidate target for `/transform` and `/fx`. The camera has its own command
 * (`/camera motion`), and only the motion *library* needs to know that a camera shot is a thing a
 * motion can be authored for.
 */
export type StoryMotionTargetKind = StoryDisplayableTargetKind | "camera";

/** Declaration for a scene variable (backed by NLR `Scene.local`). */
export type StorySceneVariableDefinition = {
    id: string;
    /** Author-facing, proper-case label. Displayed to users; the id/storageKey are never shown. */
    name: string;
    valueType: StoryVariableValueType;
    defaultValue?: StoryLiteralValue;
    /** Stable runtime key; defaults to `id` and never changes on rename so saves stay valid. */
    storageKey: string;
    meta?: StoryMeta;
};

/** Declaration for a saved variable (per save-file, backed by NLR `Storable`). Serializable-only. */
export type StorySavedVariableDefinition = {
    id: string;
    name: string;
    valueType: StoryVariableValueType;
    defaultValue?: StoryLiteralValue;
    /** Stable runtime key within the saved namespace; defaults to `id`, unchanged on rename. */
    storageKey: string;
    meta?: StoryMeta;
};

export type StoryLiteralValue = string | number | boolean | null | StoryLiteralValue[] | { [key: string]: StoryLiteralValue };

export type StoryBlockKind = "nodeAction" | "action" | "control" | "jump" | "note" | "invalid" | "declaration" | "empty";

export type StoryBlock =
    | StoryNodeActionBlock
    | StoryActionBlock
    | StoryControlBlock
    | StoryJumpBlock
    | StoryNoteBlock
    | StoryInvalidBlock
    | StoryDeclarationBlock
    | StoryEmptyBlock;

export type StoryBlockBase<TKind extends StoryBlockKind, TPayload> = {
    id: StoryBlockId;
    kind: TKind;
    parentId: StoryBlockId | null;
    childrenIds: StoryBlockId[];
    payload: TPayload;
    diagnosticsMeta?: StoryDiagnosticsMeta;
    /**
     * A disabled row (schema v7) is skipped by the compiler — with its whole subtree, if it is a
     * container — and is invisible at runtime, but the build does not reject it (unlike `invalid`) and
     * it keeps its payload (unlike `note`). Absent means enabled; the three states are disjoint.
     */
    disabled?: boolean;
    /**
     * What each asset set this row names resolves to, per locale.
     *
     * **Never authored and never on disk under `editor/`.** It is written while a package is being
     * assembled (`materializeStoryAssetSets`) and exists only in the bundle a game runs from, which
     * is why editing a row cannot produce one and why version control never sees it.
     *
     * It sits on the row rather than in a project-wide table for two reasons, both in that module's
     * own note: a table would enumerate every localized asset the project has, which is the one
     * thing a protected pack refuses to disclose; and a map inside the row is inside the bytes the
     * trimmer scans, so every locale's member is carried by the rule that is already there.
     *
     * Keyed by the set id the payload still names - the payload keeps the set id, so a row whose map
     * is missing fails loudly at a resolver rather than quietly fetching one language's picture.
     */
    assetVariants?: StoryAssetVariants;
};

/**
 * A materialised asset set reference: set id, then locale, then the asset that locale resolves to.
 *
 * Total over the project's locales by construction - see `materializeStoryAssetSets` - so reading it
 * is a lookup and not a search.
 *
 * The shape moved to `@shared/types/assetSet` when the interface began carrying one too; the name
 * stays here because the story documents are where it is written and read most.
 */
export type StoryAssetVariants = AssetVariantMap;

/**
 * The asset a row's set reference resolves to for `locale`, or null when the row does not name a
 * set at all.
 *
 * A thin name over {@link resolveAssetVariantMember}, kept so the story call sites read in story
 * terms; the rule (locale, then the source locale, then nothing) is one implementation for every
 * kind of record that carries an answer.
 */
export function resolveStoryAssetVariant(
    variants: StoryAssetVariants | undefined,
    assetId: string,
    locale: string | undefined,
    sourceLocale?: string,
): string | null {
    return resolveAssetVariantMember(variants, assetId, locale, sourceLocale);
}

export type StoryNodeActionBlock = StoryBlockBase<"nodeAction", StoryNodeActionPayload>;
export type StoryActionBlock = StoryBlockBase<"action", StoryActionPayload>;
export type StoryControlBlock = StoryBlockBase<"control", StoryControlPayload>;
export type StoryJumpBlock = StoryBlockBase<"jump", StoryJumpPayload>;
export type StoryNoteBlock = StoryBlockBase<"note", StoryNotePayload>;
export type StoryInvalidBlock = StoryBlockBase<"invalid", StoryInvalidPayload>;
export type StoryDeclarationBlock = StoryBlockBase<"declaration", StoryDeclarationPayload>;

/**
 * A blank line (schema v20).
 *
 * The row a script has and a scene did not: it holds nothing, says nothing and compiles to nothing.
 * Backspace on a row leaves one where the row stood, so the line keeps its place in the scene while
 * the author decides what goes there - and it survives Escape and the focus leaving, because it is a
 * row and not an open editor.
 *
 * It is deliberately not an empty narration row, which is what stood in for it before v20: prose
 * with nothing in it is still prose, so it drew narration's own placeholder, `text/empty` reported
 * it, and typing an action into it meant clearing the prose first. An `empty` row has no payload for
 * anything to read, so every rule that walks text, assets, references or translations passes it by.
 */
export type StoryEmptyBlock = StoryBlockBase<"empty", StoryEmptyPayload>;

/**
 * An empty row's payload: nothing, and nothing may be put in it.
 *
 * `Record<never, never>` rather than `Record<string, never>`, and the difference is the whole point:
 * the latter carries an index signature, so `payload.text` on a union that includes it typechecks
 * (as `never`) and every place that reads a payload without asking the kind first goes on compiling.
 * With no index signature the compiler reports each one, which is how the arms that had to learn
 * about this kind were found at all.
 */
export type StoryEmptyPayload = Record<never, never>;

/**
 * A variable declaration, as a row (schema v6).
 *
 * The row IS the variable: its block id is the `variableId` refs point at, scanning the document is
 * how the variable tables are built, and deleting the row deletes the variable - there is no second
 * registry to leak orphans into. A declaration has no runtime behaviour of its own (the compiler
 * skips it and reads the scanned table for defaults); it exists so a script reader can SEE where a
 * variable comes from, in the same place everything else lives.
 *
 * Scope decides where the scan looks: "scene" declarations bind within their scene, "saved" and
 * "persistent" are document-wide wherever the row sits. Blueprint-declared persistent variables
 * remain in the blueprint document - the one class not authored as a story row.
 */
export type StoryDeclarationPayload = {
    scope: StoryVariableScope;
    /** Author-facing, proper-case label. Displayed to users; the id/storageKey are never shown. */
    name: string;
    valueType: StoryVariableValueType;
    defaultValue?: StoryLiteralValue;
    description?: string;
    /** Stable runtime key; defaults to the block id and never changes on rename so saves stay valid. */
    storageKey: string;
};

/**
 * A command line the author left unresolved - they dismissed the candidates, or nothing matched, and
 * the text does not parse into an action.
 *
 * It is deliberately not a note and not narration: it has no runtime behaviour, and it is an *error*,
 * not a comment. Committing one of these is how the editor refuses to silently turn a half-typed
 * `/set` into a line of prose the author never meant to write - the text survives verbatim in
 * `source`, re-editing the row resumes command entry from it, and nothing about it is quiet: preview
 * skips it with an error diagnostic, and a production build refuses to compile at all.
 */
export type StoryInvalidPayload = {
    /** The raw line as typed, so re-entering the row resumes command entry from exactly it. */
    source: string;
};

/**
 * Who a dialogue row is attributed to.
 *
 * The two arms are mutually exclusive by construction: a row carries a Studio character, or a bare
 * name, never both. Anything that creates or re-points a line of speech takes this rather than a
 * lone `characterId`, so a temporary speaker travels the same paths a real character does.
 */
export type StoryDialogueSpeaker =
    | { characterId: string }
    | { speakerName: string };

export type StoryNodeActionPayload =
    | {
          action: "narration";
          text: StoryTextSegment;
          /**
           * The line declines to set off character behaviours (`@shared/story/characterBehaviours`):
           * nobody's start or stop runs here and the last speaker stays who it was, as though the
           * floor had not changed hands. Absent is the ordinary case, a line that takes part.
           *
           * Additive: no document written before this carries it, so no schema bump.
           */
          skipCharacterBehaviours?: true;
      }
    | {
          action: "dialogue";
          characterId?: string;
          /**
           * A speaker with no Studio character behind it, carried as a bare name.
           *
           * NarraLeaf's dialogue box does not bind to Studio's `Character` abstraction - it displays
           * whatever name its `Character` instance carries - so an unknown name is a perfectly valid
           * line, not an error. That is what lets the speaker picker always offer the typed name back
           * as a candidate: "nothing matched" stops being a state the editor has to have an answer
           * for. Ignored when `characterId` resolves.
           */
          speakerName?: string;
          text: StoryTextSegment;
          voiceAssetId?: string;
          /**
           * The line declines to set off character behaviours (`@shared/story/characterBehaviours`):
           * nobody's start or stop runs here and the last speaker stays who it was, as though the
           * floor had not changed hands. Absent is the ordinary case, a line that takes part.
           *
           * Additive: no document written before this carries it, so no schema bump.
           */
          skipCharacterBehaviours?: true;
      }
    | {
          action: "choice";
          prompt?: StoryTextSegment;
      }
    | {
          action: "choiceOption";
          text: StoryTextSegment;
          hiddenWhen?: StoryConditionRef;
          disabledWhen?: StoryConditionRef;
      };

export type StoryActionPayload =
    | {
          action: "setBackground";
          assetId?: string;
          color?: string;
          transition?: StoryTransitionRef;
      }
    | {
          action: "character";
          /**
           * `setName` is the one operation that touches no portrait: it renames the *speaker label*
           * (NLR `Character.setName`), which is how "？？？" becomes a real name mid-scene. Every other
           * operation acts on the character's stage image.
           *
           * `setMotion` and `setSkin` are the two state channels only a `puppet` character has — the
           * named loop it settles into and the costume it wears. They are here rather than in an
           * action kind of their own because the *subject* is the character: the row reads, colours,
           * indexes and inspects as a character row, and a puppet participates in a scene the way any
           * other character does. On a character Studio draws itself they are a compile diagnostic.
           */
          operation: "enter" | "move" | "exit" | "expression" | "setName" | "setMotion" | "setSkin" | "setParams";
          characterId?: string;
          assetId?: string;
          objectName?: string;
          /** `preset` character: which finished sprite to show. */
          pose?: string;
          /**
           * `layered` character: the tag chosen on each axis. Deliberately partial on `expression` —
           * it names only the axes the author touched, and the engine leaves the rest alone, so
           * changing the mood keeps the outfit. `enter` resolves it out to every axis first.
           */
          tags?: StoryCharacterTagSelection;
          /**
           * `puppet` character: the state its backend is asked for — the expression on `expression`,
           * the motion on `setMotion`, the skin on `setSkin`. The third arm of the same question
           * `pose` and `tags` answer for the other two appearance kinds.
           *
           * A **name the backend owns**, stored verbatim rather than as an id, because there is no id
           * to store: which names a model has is only knowable from the live model (the engine's
           * `PuppetInstance.describe`), so nothing in the project can be renamed out from under it and
           * nothing here can be validated against a catalogue.
           *
           * Absent (or blank) is the engine's `null`: the *absence* of a request, which visibly clears
           * that channel — `/motion Doll` with no name puts the model back to rest. That is why this
           * is one optional field and not a "clear" flag; the engine's own vocabulary already has
           * exactly this shape (`PuppetState`).
           *
           * Additive: no document written before this carries it, so no schema bump — the same rule
           * `camera` and `vfx` were added under.
           */
          puppetName?: string;
          /**
           * `setParams` — the numeric parameters of the model this row sets, keyed by the model's own id.
           *
           * **A map rather than one pair per row, because one gesture is several parameters.** Turning a
           * head is `ParamAngleX`, `ParamAngleY` and `ParamAngleZ` moving together; a row each would
           * make three rows out of one authorial act. The engine's `Puppet.setParam` *merges* — it sets
           * one id and leaves every other alone — so N calls from one row are exactly equivalent to the
           * row's intent, and the compiler emits one per entry.
           *
           * Unlike the three named channels there is no `null` here: the engine's `PuppetState.params`
           * documents an absent key as "keep the model's own default for it", so clearing a parameter
           * means dropping the key rather than nulling it. Dropping every key leaves a row that asks for
           * nothing, which compiles to nothing.
           *
           * Additive, like `puppetName` above: no document written before this carries it.
           */
          params?: Record<string, number>;
          /** `setName` — the label shown from this row on. Empty is legal: some reveals hide the name again. */
          displayName?: string;
          transition?: StoryTransitionRef;
          transform?: StoryTransformRef;
      }
    | {
          action: "audio";
          operation:
              | "setBgm"
              | "playSound"
              | "stopSound"
              | "pauseSound"
              | "resumeSound"
              | "setVolume"
              | "setRate"
              | "muteSound"
              | "seekSound";
          objectName?: string;
          /**
           * Which sound handle a control op addresses, bound to the `playSound` row that created it
           * so the row follows a rename - or `{ builtin: "bgm" }` for the music channel, which is the
           * one target with no block to bind to (see {@link StoryActionableBuiltin}).
           *
           * Additive beside `objectName`, on the same terms as the `image` arm's `target`. Note the
           * legacy fallback is not simply `objectName`: a `playSound` row with no name keys on its
           * `assetId`, so consumers must go through the shared stage-name rule rather than read the
           * field directly.
           */
          target?: StoryActionableTargetRef;
          assetId?: string;
          /**
           * The project audio track this row plays on (`ProjectAudioTrack.id`) — the bus it lands on,
           * the multiplier applied to {@link volume}, and the fade/loop defaults it inherits.
           *
           * Only the rows that CREATE a sound (`setBgm`, `playSound`) carry one: a later `/vol piano`
           * addresses a handle that already has a track, and letting it name a second would be two
           * answers to one question (the compiler reports that as a conflict rather than picking).
           *
           * Spelled `audioTrackId`, not `trackId`: the latter is Story Motion's key for a timeline row,
           * and sharing it would make reference counting across documents ambiguous.
           *
           * Additive: no document written before this carries it, so no schema bump. Absent — and a
           * dangling id, since a track can be deleted — resolves to the built-in for the operation's
           * natural bus, which is exactly what the compiler hard-coded before tracks existed.
           */
          audioTrackId?: string;
          /**
           * Fade for this row, in milliseconds, applied in whichever direction the operation goes.
           * Absent = the track's own `fadeInMs` / `fadeOutMs`.
           */
          fadeMs?: number;
          /** 0-1 as authored. Multiplied by the track's gain at compile time. */
          volume?: number;
          rate?: number;
          muted?: boolean;
          /** Absent = the track's own loop default. */
          loop?: boolean;
          /**
           * `playSound` - hold the script on this row until the clip finishes.
           *
           * Absent and `false` both mean the next row runs as soon as the clip is playing. A sound
           * effect written between two lines is not a wait, and a long one used to stop the script
           * for its whole length with a finished stage on screen. A row that means "hold here"
           * says so.
           *
           * Additive: no document written before this carries it, and every one of them means the
           * new answer. Ignored on a looping clip, which never ends.
           */
          waitForEnd?: boolean;
          /** `seekSound` — where to move the play head, in milliseconds (seconds on the line). */
          timeMs?: number;
      }
    | {
          action: "setVariable";
          target: StoryVariableRef;
          value: StoryLiteralValue;
          /**
           * A computed right-hand side (`/set gold gold + 1`). **When present it wins**, and `value`
           * is never read by the compiler. A row written with an expression stores `null` there;
           * older rows may hold the `true` a new assignment block starts with.
           *
           * Why not fold the literal case in here too: `/set gold 100` is the overwhelmingly common
           * row, `value` is what the inspector's literal editor binds to, and every document written
           * before expressions existed already stores it. So a bare literal stays a bare literal and
           * this field is the escape hatch - which keeps the migration empty and the blast radius of
           * expressions confined to rows that actually use one.
           */
          expression?: StoryExpression;
      }
    | {
          action: "wait";
          mode: "duration" | "click";
          durationMs?: number;
      }
    | {
          /**
           * An image on stage.
           *
           * **`create` DECLARES; it does not show.** The row names the object, gives it a source and
           * settles its pose, and nothing appears until a `show` row reveals it — the rule every
           * stage object follows (`text`, `video`, `vfx`) with one exception, `layer`, because a
           * layer is a container and one that mounted invisible would take its contents with it.
           *
           * The engine mounts every element a scene mentions at scene start, at opacity zero, so a
           * declaration is not merely bookkeeping: the picture is fetched and decoded by the time
           * something shows it, which is the other half of why the two are separate rows.
           *
           * ⚠ This changed. Documents written before it have `create` rows that were expected to
           * reveal, and they are NOT migrated: such a row now declares and the object stays
           * invisible until a `show` row is added. `story/declared-never-shown` reports the ones
           * that never are.
           *
           * **A `show` that carries {@link assetId} is the one-row form**, and it is the exception the
           * two-row rule needed: showing a picture that is not on stage yet otherwise meant going back
           * for a `create` row, while `/show Alice` worked straight away - the same verb with a
           * boundary nothing on screen drew. Such a row creates the image, names it via
           * {@link objectName}, sources it and reveals it. It is not a second operation on purpose:
           * one verb, one row shape, and the object it leaves behind is addressable by every later
           * row exactly as a `create` row's is.
           */
          action: "image";
          operation: "create" | "setSource" | "show" | "hide";
          objectName: string;
          /**
           * Which image a non-`create` op acts on, bound to the block that created it so the row
           * follows a rename. `create` names a new image via {@link objectName}.
           *
           * Additive, and `objectName` keeps being written beside it: the stage key is what the
           * NarraLang script view shows and the only identity a typed line can carry, so it stays the
           * legacy fallback rather than being replaced. Absent - every document written before this -
           * means "resolve by `objectName`", which is what every consumer did already.
           */
          target?: StoryDisplayableTargetRef;
          assetId?: string;
          color?: string;
          layer?: StoryLayerRef;
          autoFit?: boolean;
          transition?: StoryTransitionRef;
          transform?: StoryTransformRef;
      }
    | {
          /**
           * Everything you can do to a thing on the stage that is not creating it.
           *
           * Three verbs, where there were fifteen. `mask` / `clip` / `filter` / `backdrop` / `blend` /
           * `darken` and their four `clear*` twins were never operations - they were single props of
           * the one bag the engine interpolates, each with a verb of its own and its own payload field,
           * which is why no row could ever dim AND blur, and why the inspector needed a different form
           * per verb to edit one shape. v18 folds all twelve into `transform` + {@link StoryTransformProps}.
           *
           * `circleReveal` / `circleClose` / `wipe` are gone from here too, but not into the bag: they
           * are clip-path GENERATORS, and they live on the transform ref as {@link StoryClipReveal}.
           *
           * Timing moved with them. It lives on the transform ref now - one home for one question -
           * rather than on the payload for effects and on the ref for shows, which is the split the
           * command line had to comment on because `/fx blur d=` and `/show d=` wrote different fields.
           */
          action: "displayable";
          /**
           * `bringToFront` is the fourth, and it is not a transform: it moves the element to the top
           * of the stacking order WITHIN its own layer, in one frame, with no state in between to
           * interpolate - so it carries no `transform` and no duration. It is the only ordering
           * control there is, deliberately: an absolute z on a displayable needs an editor to be
           * usable, while "put this in front" says what it does on the line that writes it, and any
           * arrangement is reachable by bringing each element forward back-to-front in turn.
           *
           * Additive: no document written before it carries the value, so no schema bump - the same
           * rule `camera` and `vfx` came in under.
           *
           * `loop` and `stopLoop` are the fifth and sixth, and they are the one pair here that is not
           * a pose the story waits for. A loop repeats until something ends it, so the row states it
           * and the scene carries straight on; `stopLoop` ends it and eases the element back to the
           * pose it kept underneath. Anything else addressed at the same element - a `transform`, a
           * `show`, a `reset` - ends the loop too, because an element carries one transform at a time.
           *
           * Additive (narraleaf-react 0.32.0's `Displayable.loop` / `stopLoop`): no document written
           * before this carries either value, so no schema bump - the same rule `bringToFront` came
           * in under.
           */
          operation: "show" | "hide" | "transform" | "bringToFront" | "loop" | "stopLoop";
          target: StoryDisplayableTargetRef;
          transform?: StoryTransformRef;
      }
    | {
          action: "text";
          /**
           * `setFont` is the combined op: it sets whichever of {@link fontSize}, {@link fontColor} and
           * {@link outline} the row states, so one `/font` line can say all three. The two single ops
           * stay for the rows that hold them and for a line that names one value alone.
           *
           * Additive: no document written before it carries the value, so no schema bump - the same
           * rule `bringToFront` came in under.
           */
          operation: "create" | "setText" | "show" | "hide" | "setFontSize" | "setFontColor" | "setFont";
          objectName: string;
          /** Which text a non-`create` op acts on. Same rule as the `image` arm's `target`. */
          target?: StoryDisplayableTargetRef;
          text?: string;
          fontSize?: number;
          fontColor?: string;
          /**
           * The outline drawn round the glyphs, read by `setFont`. `null` takes an outline away
           * (`outline=0`); absent leaves whatever the text has.
           */
          outline?: StoryTextOutline | null;
          layer?: StoryLayerRef;
          transform?: StoryTransformRef;
      }
    | {
          action: "layer";
          /**
           * A step the story takes with one of the scene's layers. Declaring a layer is not one: the
           * scene's layers are `StoryScene.layers` (v30), and `create` / `setDepth` are gone with it.
           *
           * `setZIndex` is kept for the rows that hold it and is no longer offered: it moves a layer in
           * the stacking order part way through a scene, which the scene's stack - one order, the same
           * as the layers' distances - has no way to say. A row that holds it still plays as it did.
           */
          operation: "setZIndex" | "show" | "hide" | "transform";
          /** The layer's name as the row was written, the fallback when {@link target} does not resolve. */
          objectName: string;
          /** Which layer the row acts on - a built-in (`background` / `displayable`) or one of the scene's own. */
          target?: StoryLayerRef;
          zIndex?: number;
          transform?: StoryTransformRef;
      }
    | {
          /**
           * A `Video` — an Actionable, not a Displayable, which is why it has its own verb set rather
           * than sharing `displayable`'s.
           *
           * **`play` is the only row that puts a clip on the stage** (v27). It carries the file
           * ({@link assetId}) and defines the clip under {@link objectName}: it reveals the clip, runs
           * it, and - unless {@link hideOnEnd} says otherwise - takes it off the stage when it ends. A
           * second `play` of the same name and file runs that clip again.
           *
           * Every other operation names a clip a `play` defined: `pause`, `resume`, `seek`, `stop`
           * (end it now, as though it had reached its end - the defining play then hides it or holds
           * its frame, as it says) and `hide`. A video is a cutscene the story plays, not an object it
           * stages, so there is no row that declares or reveals a clip without running it; v27
           * folded the `create` and `show` rows that used to into the plays that followed them.
           */
          action: "video";
          operation: "hide" | "play" | "pause" | "resume" | "stop" | "seek";
          objectName: string;
          /**
           * Which clip a control operation addresses, bound to the `play` that defines it. Same rule
           * as the `image` arm's `target`. A `play` carries none: it defines its clip itself.
           */
          target?: StoryActionableTargetRef;
          /** `play` — the clip it plays. Required: a play with no file plays nothing. */
          assetId?: string;
          /** `play` — whether the clip plays without sound. */
          muted?: boolean;
          /** `seek` — where to jump to, in milliseconds. The engine's `seek` takes seconds; the compiler converts. */
          timeMs?: number;
          /**
           * `play` — whether the story waits for the clip to end before it moves on.
           *
           * Absent means it waits, which is what every `play` written before this field did. `false`
           * lets the next row run at once while the clip plays on; the clip still leaves the stage
           * when it ends, as {@link hideOnEnd} says. `videoPlayWaits` is the one reading of this field.
           *
           * Added with v27; a v26 document cannot carry it.
           */
          waitForEnd?: boolean;
          /**
           * `play` — whether the clip leaves the stage once it has played to the end.
           *
           * Absent means it does: a clip that ends holds its last frame above every scene, across a
           * jump too, so clearing itself away is what a cutscene is expected to do. `false` holds that
           * last frame until a `hide` row takes it away. `videoPlayHidesOnEnd` is the one reading of
           * this field.
           */
          hideOnEnd?: boolean;
          /**
           * How long the clip takes to fade out, in milliseconds - on a `hide`, and on a `play` that
           * hides its clip when it ends. `0` is a cut.
           *
           * Unset, a `hide` cuts, as it always did, and a hiding `play` fades over the default every
           * other hide row is seeded with. `videoLeaveFadeMs` is the one reading of this field.
           */
          durationMs?: number;
      }
    | {
          /**
           * The story's stage camera (`story.camera`) — a Displayable like any other in the engine, but
           * its own action kind here because an author does not file "move the camera" next to "move a
           * sprite".
           *
           * **One prop bag, like every other subject.** v19 replaced the six operations with the same
           * {@link StoryTransformRef} `/transform` writes, so a camera row states as many channels as it
           * likes: pan and zoom in one move, a grade and a defocus together. `pan` was a position, `zoom`
           * a zoom, `rotate` a rotation, `darken` the `brightness` the compiler already emitted for it,
           * `look` the {@link StoryTransformProps.look} field, and `motion` was already a ref.
           *
           * Two facts this payload cannot state but every consumer must respect: the camera is a
           * **story-level singleton** whose pose survives a scene change (and rides the save file), and
           * its CSS `filter` channel grades the WHOLE stage — backgrounds, sprites and videos together,
           * never the dialogue box.
           */
          action: "camera";
          /**
           * `transform` writes the bag; `reset` puts the camera back.
           *
           * **`reset` is not "a bag of neutral values", and that is why it survived the fold.** It
           * compiles to the engine's own `camera.resetCamera()`, a separate primitive whose 0.29.0
           * release fixed the sweep through the colour wheel on the way out of a grade: it drops the
           * filter in a zero-duration sequence and eases only the pose. Writing neutral values into a
           * ref instead would put the filter back in the same transform as the pose and walk the picture
           * blue → cyan → green → olive again, which is the defect that fix exists for.
           *
           * `loop` and `stopLoop` are the camera's half of narraleaf-react 0.32.0's looping
           * transform - a handheld sway, a slow drift - and carry the same {@link transform} a
           * `transform` row does. Additive on the same terms as the `displayable` arm's pair.
           */
          operation: "transform" | "reset" | "loop" | "stopLoop";
          /**
           * `transform` — where the camera ends up, in the same shape `/transform` hands a sprite.
           *
           * Read in both of the ref's modes: `props` for a settled pose, `animation` for a whole
           * keyframed shot (what the `motion` operation was), whose timing lives in its own keyframes.
           */
          transform?: StoryTransformRef;
          /**
           * `reset` — how long the camera takes to get back, and on what curve.
           *
           * Only `reset` reads these: a `transform` row carries its timing inside the ref, and a second
           * copy out here would be a number the compile does not read.
           */
          durationMs?: number;
          easing?: string;
      }
    | {
          /**
           * A `Vfx` (NLR 0.16.0) — a full-screen looping video overlay for ambience: falling petals,
           * rain, dust, light flares. An `Actionable`, **not** a Displayable: it has no transform
           * pipeline, which is why `StoryDisplayableTargetKind` excludes it and `/transform` `/fx`
           * never offer it as a target.
           *
           * `create` DECLARES the overlay: it registers the name every later verb addresses, settles
           * how the clip composites, and preloads it - `Vfx.preload()` - without showing anything.
           * `show` is the only row that puts it on screen. The two are separate because an overlay
           * is one thing across the whole story: rain declared once is shown, hidden and shown again
           * from anywhere, and every one of those rows points back at the row that declared it.
           * Additive: no document before A3 carries it, so no schema bump.
           */
          action: "vfx";
          operation: "create" | "show" | "hide" | "pause" | "resume" | "setRate";
          objectName: string;
          /** Which overlay a non-`create` op addresses. Same rule as the `image` arm's `target`. */
          target?: StoryActionableTargetRef;
          /** The looping clip — a video asset, the same pipeline `/video` uses. */
          assetId?: string;
          /**
           * The overlay's clip, generated from a weather seed instead of imported.
           *
           * Mutually exclusive with {@link assetId}: an overlay has one source, and a row carrying
           * both would leave whichever the compiler read last deciding what the player sees. The
           * seed and its parameters are all that is stored — the clip they describe is a build
           * product, produced when something needs to play one and never entering the asset library,
           * because the library holds what the author brought.
           *
           * Additive: no document written before this carries one, so no schema bump.
           */
          seed?: WeatherSeedRef;
          /**
           * How the overlay composites. The choice IS the material route: `screen` for glow
           * rendered on black, `multiply` for shadow rendered on white, `normal` for a clip that is
           * opaque and meant to cover what is under it.
           *
           * **No option carries an alpha channel through.** WebKit decodes a WebM carrying alpha and
           * composites its RGB plane opaquely, discarding the transparency - VP9 and VP8 alike, on
           * iOS and on macOS Safari (measured 2026-08-18 against iOS 18.7 and Safari 26.3; Chromium
           * honours the very same files). A transparent clip left on `normal` therefore looks
           * correct on every Chromium target and is a full-screen opaque rectangle in the iOS shell
           * and the web build. Transparency is expressed as an opaque clip on black plus `screen`.
           *
           * `portability/vfx-alpha` reports a row that has done it the other way, reading the alpha
           * channel off the clip's own bytes. It is an error, so such a project does not build for
           * a Safari-engine target until the row is changed.
           */
          blendMode?: StoryVfxBlendMode;
          /**
           * How strongly the overlay reads.
           *
           * On a `create` row it is the overlay's own - a property of the material, how heavy that
           * rain IS - and it is what every plain showing goes back to. On a `show` row it is that
           * showing's alone: the same rain faint behind a memory and full strength in the storm.
           * Nothing else reads it, which is why `hide` does not offer it (a fade out ends at zero).
           */
          opacity?: number;
          loop?: boolean;
          fit?: "cover" | "contain" | "fill";
          zIndex?: number;
          /**
           * Playback speed; 0.5 drifts slowly, 2 falls twice as fast. On `setRate` it is the change;
           * on `show` it is that showing's own, restated every time so it cannot leak into the next;
           * on `create` it is the loop's resting speed — and only the last of the three survives a
           * save, since the engine does not persist a runtime rate change.
           *
           * For a weather seed this is a playback trim on top of the baked `fallSpeed`, not the way
           * to make it rain harder: playing the clip faster shortens the loop and speeds the sway
           * with it, while the baked speed leaves both alone. See `@shared/weather/model`.
           */
          rate?: number;
          /** `show` / `hide` — the fade the action waits out. */
          durationMs?: number;
          easing?: string;
      }
    | {
          action: "nvl";
          transition?: StoryTransformRef;
      }
    | {
          action: "blueprint";
          /** Owner blueprint id of the implicit Story Action Blueprint bound 1:1 to this action. */
          blueprintId: string;
      }
    | {
          /**
           * A marker a plugin's story action left behind, for that same plugin's compile pass to read.
           *
           * This is the one block kind whose meaning lives outside the document, and the exception is
           * deliberate. Everything else a plugin contributes through `story.actions` is a standard
           * block: the action is a *shortcut for typing*, and once typed the document owes the plugin
           * nothing - uninstall it and the scene still plays. A marker cannot work that way, because
           * what it asks for is not a thing that happens at one point in the scene but a rule about
           * every line after it, and no fixed set of rows expresses that while the author keeps
           * editing. So the row records the *request* and the plugin's pass answers it at compile
           * time.
           *
           * The consequence is a real dependency, and it is declared rather than discovered:
           * `ProjectDependencyService` scans these blocks and reports the plugin as required, so a
           * project that would compile differently without it says so before the build, not after.
           * A marker whose plugin is absent compiles to nothing and lints as a missing dependency -
           * never to a guess about what it meant.
           */
          action: "plugin";
          /** The plugin that owns this marker. The document hard-depends on it; see above. */
          pluginId: string;
          /** The plugin's story-action id, itself namespaced by `pluginId`. */
          actionId: string;
          /**
           * What the author filled in on the row, for the owning plugin to interpret. Studio never
           * interprets it - the keys are the plugin's vocabulary - and writes a key only through a
           * field the plugin's action declares (`params` on its registration). It is only constrained
           * to be JSON, which is what makes the row survive a round trip through the project file.
           */
          params: Record<string, StoryPluginActionParamValue>;
      }
    /** The player's hands: a pad that shakes, a locked passage, a row that waits for a gesture. */
    | StoryInputActionPayload
    | {
          /**
           * Open one of the project's pages over the stage (`/page`), hold the story until the page
           * closes, and go on from the row after it - a phone, a map, a letter the player reads.
           *
           * The page is shown exactly as `Show Layer` shows one from a blueprint, so the page closes
           * itself with `Close This Layer`, and what it closes with is the row's answer. Unlike
           * `/quit`, the scene is not left: the story is where it was when the page goes away.
           */
          action: "page";
          /**
           * The page, by id - never by name, so a rename keeps the row on the same page, as `/quit`
           * keeps naming its page.
           */
          surfaceId: string;
          /**
           * A variable to write what the page closed with. A boolean, a number or a text variable
           * takes the result converted to its own type; a page closed with no result (Back on a
           * dismissible page, a load, the story rolled back past the row) writes nothing, so the
           * variable keeps the value it had. Absent writes nothing at all.
           */
          resultTarget?: StoryVariableRef;
      }
    | {
          /**
           * A call to one of the project's own story commands (`editor/story/commands.json`): the
           * author wrote a few rows once, named them, and this row plays them here.
           *
           * By id, never by name, so renaming the command keeps every call on it. What the rows are
           * is read from the command at compile time, not copied in: editing the command changes
           * every call, which is the difference between a command and a snippet. See
           * `@shared/story/customCommands` for how the rows are expanded.
           */
          action: "customCommand";
          commandId: string;
          /**
           * What the call passes, keyed by the command's parameter name: each value as the command
           * line resolved it (a number, a character, an option), so a rename of the character it
           * names leaves the call pointing at the same character. A parameter left out takes the
           * command's default.
           */
          args: Record<string, StoryCustomCommandArg>;
      };

/**
 * One value a call passes to a custom command, as the command line resolved it - `{kind:"number",
 * value:10}`, `{kind:"character", characterId}` - kept as plain JSON so the expansion, which runs in
 * the shipped game, can read it without the editor's command layer.
 */
export type StoryCustomCommandArg = { kind: string; [key: string]: StoryPluginActionParamValue };

/** A JSON-serializable parameter value carried by a `{action:"plugin"}` block. */
export type StoryPluginActionParamValue =
    | string
    | number
    | boolean
    | null
    | StoryPluginActionParamValue[]
    | { [key: string]: StoryPluginActionParamValue };

/** Mirrors NLR's `VfxBlendMode`; the compiler passes it straight through to the overlay's CSS. */
export type StoryVfxBlendMode = "normal" | "screen" | "multiply" | "lighten" | "color-dodge" | "overlay";

export type StoryControlPayload =
    | {
          control: "condition";
      }
    | {
          control: "conditionBranch";
          branch: "if" | "elseIf" | "else";
          condition?: StoryConditionRef;
      }
    | {
          control: "sequence" | "parallel" | "race" | "repeat";
          mode?: "do" | "doAsync" | "all" | "allAsync" | "any";
          times?: number;
          /**
           * A conditional loop (schema v13), on `repeat` only: run the body over and over **until**
           * this condition becomes true. Mutually exclusive with {@link times} - `until` present is
           * what selects the conditional form, and the two together are a command-line error.
           *
           * Read the name literally, because the engine's is the opposite. `until` is a STOP
           * condition; NLR's `Control.whileLoop` takes a CONTINUE condition, so the compiler passes
           * it the negation. Anything that evaluates this - a preview, a lint, a second compiler -
           * has to do the same, and getting it backwards produces a loop that runs zero times or
           * forever rather than an error anyone can see.
           *
           * The body is not guaranteed to run: like a while loop, the condition is tested first, so
           * an `until` that is already true skips the group entirely. There is deliberately no
           * "test at the end" variant - one loop shape is enough, and the author can put the row
           * before the group.
           */
          until?: StoryConditionRef;
      }
    | {
          /**
           * Leave the innermost enclosing loop (`Control.breakLoop`) - the escape hatch a conditional
           * loop needs, since an `until` that a body can no longer satisfy has no other way out.
           *
           * Carries nothing and takes no children: it is a single instruction, so unlike every other
           * `control` row it is not a container. Legal only inside a `repeat` body; the compiler
           * diagnoses a stray one rather than emitting it, because the engine's own error for a
           * `breakLoop` with no loop around it arrives at play time, on the player's screen.
           */
          control: "break";
      }
    | {
          /**
           * A named point inside a scene (`Control.label`). Invisible at runtime — it passes straight
           * through to the next row — and it is the only thing `goto` can address.
           *
           * Names are scoped to their scene, so the same name may recur in another one; declaring it
           * twice within a scene is an error the engine's build rejects, which is why the compiler
           * diagnoses it here first.
           */
          control: "label";
          name: string;
      }
    | {
          /**
           * Move the play head to a `label` in the SAME scene (`Control.jump`). Distinct from a
           * `jump` block, which changes scene and therefore unloads and re-initializes one — this
           * unloads nothing, so it is the loop and the retry, not the transition.
           */
          control: "goto";
          targetLabel: string;
      }
    | {
          /**
           * Where one build variant's story ends. The rest of the scene, and everything the story
           * reaches after it, is not in that variant's package; every other variant does not have
           * this row at all.
           *
           * Control flow rather than a block kind of its own: it says where playback of an edition
           * stops, which is the same question `break` and `goto` answer for a loop and a scene. Not
           * a container — it carries nothing and takes no children, so `canAcceptChildren` refuses
           * it the way it refuses the other three single-instruction control rows.
           *
           * Names the variant by its id, under the field name every stored reference to a variant
           * uses (`APP_TAG_REFERENCE_FIELDS`), so renaming a variant cannot invalidate the
           * row and the "how many things use this variant" sweep counts it without being taught
           * about story rows. An id no variant answers to resolves to release, and a cut point
           * naming release cuts nothing — which is what makes deleting a variant safe to do with
           * its rows still written.
           *
           * **Needed no version of its own.** The payload is additive: a document that predates it
           * simply has no such row, so the migration ladder gains no step. It is the one direction
           * that decides this, and here it is benign - an older Studio meets an unknown control
           * payload, reads the row as an ordinary group and compiles it as one, which emits nothing
           * because the row has no children. Nothing it can do with the document is silently wrong;
           * it just does not know what the row means. It is stamped v16 because `AppTag` shipped in
           * the same document and that one does have to be refused.
           */
          control: "cut";
          appTagId: string;
      }
    | {
          /**
           * One of the story's endings: the row records that the player reached it and hands them
           * back to a page (schema v21).
           *
           * Control flow, and single-instruction like the three rows above it: playback stops here.
           * Rows written after it never run, which is what makes it an ending rather than a marker -
           * a row that merely noted the ending and let the scene continue would be a `/set` with
           * extra steps.
           *
           * **The ending IS the row.** Its identity is `StoryBlock.id`, the same convention a
           * declaration row and a `choiceOption` row already follow, so {@link name} is display text
           * an author may rewrite at any time without breaking a single reference - not least the
           * unlock record, which a rename must never invalidate. There is deliberately no registry
           * of endings anywhere in the project: the list is a scan (`listStoryEndings`), so an
           * ending exists exactly as long as its row does and deleting the row deletes the ending.
           */
          control: "ending";
          /**
           * What this ending is called, for the author and for the player.
           *
           * Blank is legal while a line is being typed and is what the row's overview reports as
           * unnamed; nothing resolves through it, so nothing breaks.
           */
          name: string;
          /**
           * Where the player lands afterwards, or absent to use the build's own ending page
           * (`AppTagDocument.endingSurfaceId`).
           *
           * Three states rather than an optional id, because "the project's page" and "no page at
           * all" are both real answers and an empty string cannot say which one an author meant. A
           * `none` here overrides a project-level page - the last frame stays on screen, which is
           * what a bad end that just stops wants.
           */
          page?: StoryEndingPage;
      }
    | {
          /**
           * Leave the playthrough and hand the player a page (schema v25).
           *
           * The row an author writes when a scene is *over* without the story being over: the run
           * ends, the stage goes, and a page takes the screen - a map, a chapter select, a hub the
           * next scene is chosen from. `Start Game` on that page begins the next run, and its scene
           * pin is what makes the page a launcher rather than a menu.
           *
           * Deliberately not an `/ending` with the recording switched off. An ending is a thing a
           * player collects: it has a name, it goes into the endings record a gallery reads, it is
           * what `reachable-endings` walks towards and what `story/ending-name-duplicate` compares.
           * A hub the story passes through twenty times is none of those, and spelling it as an
           * unnamed unrecorded ending would put twenty entries into every one of those readers.
           *
           * Control flow, and single-instruction like `ending` above it: playback stops here, and
           * rows written after it in the same list are dropped at compile time.
           */
          control: "quit";
          /**
           * The page the player lands on, by UI surface id.
           *
           * Required, unlike an ending's - which is three-state because "the build's own ending
           * page" and "no page at all" are both answers an ending can want. Neither is an answer
           * here: quitting to nothing would leave the last frame on screen with no story behind it
           * and nothing to touch, which is not a state a player can leave. Blank is an unfinished
           * row, reported by `story/quit-page-missing`, not a decision.
           */
          surfaceId: string;
      };

/**
 * What an `ending` row shows once it has recorded itself.
 *
 * Shaped like {@link StoryLayerRef} rather than as a nullable id: the two non-inheriting answers are
 * distinct decisions, and a reader that has to tell them apart should not have to know which falsy
 * value means which.
 */
export type StoryEndingPage =
    /** Show nothing. The last frame stays, overriding whatever page the build declares. */
    | { kind: "none" }
    /** A surface of this project's UI document. */
    | { kind: "surface"; surfaceId: string };

export type StoryJumpPayload = {
    targetSceneId: StorySceneId;
    transition?: StoryTransitionRef;
    /**
     * Come back to the row after this one when the scene it names runs out (schema v23).
     *
     * Absent or `false` is the jump this row has always been: the scene it is written in is unloaded
     * and nothing after the row ever runs. `true` suspends that scene instead - it keeps its stage,
     * its sprites and its scene-local variables, its background music is paused, and it stops
     * painting - and the story resumes here when the called scene runs out of rows.
     *
     * Written as a flag rather than as a second block kind on purpose. What a row does is decided by
     * a word the author typed on it and the row prints back, not by the *kind* of thing the target
     * is - which is the distinction `/goto` and `/jump` are two commands over (see the note on the
     * `goto` spec). Every reader that only wants to know where the row points reads
     * `targetSceneId` and is unaffected; the readers that care whether control comes back are the
     * ones that ask for this.
     *
     * Two consequences the engine enforces and the lint rules mirror, both from a suspended scene
     * being one real scene rather than a saved position: a scene already on the call stack cannot be
     * called (so `A -> B -> A` throws rather than recursing), and a plain jump taken while a call is
     * open gives the call up and unloads everything parked behind it.
     */
    returnable?: boolean;
};

export type StoryNotePayload = {
    text: StoryTextSegment;
};

export type StoryTextSegment = {
    textId: StoryTextId;
    /** Plain-text projection of the segment (concatenation of rich text runs). Always kept in sync. */
    value: string;
    role: "narration" | "dialogue" | "choicePrompt" | "choiceText" | "note";
    /**
     * Optional rich-text runs. When absent the segment is plain (`value`). When present, `value`
     * is the derived plain-text projection and `rich` is the source of truth for styling. Maps to
     * NarraLeaf `Sentence`/`Word`/`Pause` at compile time.
     */
    rich?: StoryRichRun[];
};

/**
 * Emphasis marks set beside every character of a run — how East Asian typography stresses a phrase.
 * The four values name the conventions rather than the CSS behind them; see
 * `STORY_TEXT_EMPHASIS_VALUES` in `@shared/utils/storyTextMarks`.
 */
export type StoryTextEmphasis = "dot" | "circle" | "sesame" | "under-dot";

export type StoryTextMarks = {
    bold?: boolean;
    italic?: boolean;
    color?: string;
    ruby?: string;
    cps?: number;
    /**
     * An absolute size in pixels. Legacy: it survives in documents that carry it and in scripts that
     * spell it, but nothing in the editor writes one. A size pinned in pixels does not follow the
     * dialogue box it is set in, and it defeats the text scaling that keeps a long line inside its
     * box; `fontSizeStep` is what the size control writes.
     */
    fontSize?: number;
    /**
     * The run's size as a number of steps away from the line's, positive for larger. A step is
     * `STORY_FONT_SIZE_STEP_RATIO`. Relative rather than absolute, so the run keeps its weight
     * against the rest of the line at whatever size the line is set.
     */
    fontSizeStep?: number;
    emphasis?: StoryTextEmphasis;
    /** An inline effect a plugin contributes, such as shaking text. */
    effect?: StoryTextEffect;
};

/** A value an inline effect's parameter takes. Numbers today; the type leaves room for a toggle. */
export type StoryTextEffectParamValue = number | string | boolean;

/**
 * An inline text effect on a run: a plugin-contributed way of drawing the run's characters.
 *
 * `id` is the contributed effect id, prefixed with the plugin id (`narraleaf.text-effects.shake`).
 * It compiles to the engine's word renderer of the same id, which the plugin's runtime entry
 * registers; a game without that plugin draws the run as plain text. `params` holds the values of
 * the parameters the effect declares, keyed by parameter key, and is absent when every parameter is
 * at its default.
 */
export type StoryTextEffect = {
    id: string;
    params?: Record<string, StoryTextEffectParamValue>;
};

/**
 * Inline text interpolation (phase 2): a rich-text run that renders a computed value.
 *  - "variable": the current value of a scene/saved/persistent variable (NLR dynamic word).
 *  - "blueprint": the Return Value of a Story Action Blueprint's On Call graph.
 */
export type StoryInterpolationRef =
    | { kind: "variable"; target: StoryVariableRef }
    | { kind: "blueprint"; blueprintId: string }
    /**
     * A computed inline run - the `{gold + bonus}` an author types mid-sentence. A bare `{gold}`
     * normalizes to `kind: "variable"` instead, so there is exactly one representation of "show this
     * variable" and the existing variable-interpolation UI keeps working unchanged.
     */
    | { kind: "expression"; expression: StoryExpression };

/**
 * An inline reveal-time event (phase B1): a zero-width dialogue token that fires a restricted,
 * closed set of side effects the instant the typewriter reveals it — the editor analogue of NLR's
 * `TextEvent`. It is NOT a general action escape hatch; only an expression switch and/or a sound
 * effect. `expression` targets the speaking character (the row's `characterId`) and reuses the
 * `pose`/`tags` selection every `/show` `/face` action already uses.
 */
export type StoryInlineEvent = {
    expression?: {
        characterId: string;
        pose?: string;
        tags?: StoryCharacterTagSelection;
        /**
         * How long the swap cross-fades, in milliseconds; 0 swaps instantly. Absent means the token
         * sets none and takes the fade in effect before it in the scene, which starts at 0 - so a
         * document written before this field, where no token sets one, swaps instantly as it did.
         * The carrying-forward is worked out in `@shared/story/inlineExpressionFade`. It compiles to
         * a `Dissolve` the engine plays only when the typewriter reaches the token: a skipped line, or
         * one shown all at once, still swaps instantly. Additive, so no schema step.
         */
        fadeMs?: number;
    };
    sound?: { assetId: string };
};

/**
 * An inline image or small icon token. The engine draws it as a custom word: the underlying word is
 * one object-replacement character, so the typewriter reveals it atomically, while `alt` names it
 * for assistive technology and for editor surfaces that have no picture to show.
 */
export type StoryInlineImage = {
    /** Project asset id of the image. */
    assetId: string;
    /** Alternative text. Not part of the line's plain-text projection. */
    alt?: string;
    /** Height relative to the surrounding font size, clamped by the editor and compiler. */
    heightEm?: number;
};

export type StoryRichRun =
    | { text: string; marks?: StoryTextMarks }
    | { pause: number | true }
    /** An inline value (variable/blueprint), stylable like a word: bold/italic/color apply to its text. */
    | { interpolation: StoryInterpolationRef; marks?: StoryTextMarks }
    /** A zero-width reveal-time event (expression switch and/or SE). Projects to no plain text. */
    | { event: StoryInlineEvent }
    /** An inline image or icon token. Counts as one unit in the editor's unit model. */
    | { image: StoryInlineImage };

export type StoryVariableRef =
    | { scope: "scene"; variableId: string }
    | { scope: "saved"; variableId: string }
    // v9 (M-VAR): symmetric with the other scopes. `variableId` is the persistent variable's identity
    // (registry entry id, or declaration block id for a story `/persis` row) - which equals its storage
    // key, so the resolver still hands that value to the host persistence bridge.
    | { scope: "persistent"; variableId: string };

/**
 * The stage singletons every scene has without a creator block: the scene background image
 * (`Scene.background`) and NarraLeaf-React's two built-in layers. All are Displayables, so any of
 * them can be a transform / show / hide / effect target.
 */
export type StoryDisplayableBuiltin = "background" | "backgroundLayer" | "displayableLayer";

export type StoryDisplayableTargetRef = {
    kind?: StoryDisplayableTargetKind;
    name: string;
    /**
     * The last-known AUTHOR-FACING name, for the case where the reference cannot be resolved.
     *
     * `name` above is the stage KEY, and the two are not interchangeable: a character with no stage
     * name keys on its `characterId`, so `name` can be a UUID. While the reference resolves, the
     * creator block supplies both halves and this field is not read; once it dangles, `name` is the
     * only thing left to show - and showing a UUID is how a deleted creator block turns into a row
     * the author cannot read. Same `name`/`label` split `displayableSourceIdentity` states.
     *
     * Additive: a reference written before this carries none, and falls back to `name` exactly as it
     * always did.
     */
    label?: string;
    /**
     * Stable identity of the displayable: the id of the action block that introduced it
     * (character enter / image / text), or for a layer the id of the scene layer (v30: a layer is
     * declared by the scene, under the id its `create` row had). Displayables can only be declared
     * statically, so this always points at a real declaration. When present it is the source of
     * truth - the current stage name is resolved from it, so the reference survives renames.
     * `name` remains as a legacy fallback and last-known label when the source is unresolvable.
     */
    sourceBlockId?: StoryBlockId;
    /**
     * A built-in stage singleton (scene background / built-in layer) that has no creator block.
     * When set it is the source of truth; `name`/`kind`/`sourceBlockId` are display fallbacks only.
     */
    builtin?: StoryDisplayableBuiltin;
};

/**
 * Reference to the render layer an image/text is placed on: one of the layers of the scene's stack
 * ({@link StoryScene.layers}), so every valid target is discoverable from the scene - never free-text.
 *  - "default": one of NLR `Scene.backgroundLayer` / `Scene.displayableLayer` (the characters' layer,
 *    and the default). An absent ref is equivalent to `{ kind: "default", layer: "displayable" }`.
 *  - "custom": one of the scene's own layers, bound to its id - which for a layer migrated from a v29
 *    `create` row is that row's id, hence the field's name. The layer's current name is resolved at
 *    every read site so the reference survives renames; `name` is only a fallback / last-known label.
 */
export type StoryLayerRef =
    | { kind: "default"; layer: "background" | "displayable" }
    | { kind: "custom"; sourceBlockId?: StorySceneLayerId; name?: string };

/** A scene layer's id: minted with the layer, and the one thing a {@link StoryLayerRef} binds to. */
export type StorySceneLayerId = string;

/**
 * One layer of a scene's stack ({@link StoryScene.layers}).
 *
 * A layer has one setting beside its name: `follow`, how much of the camera's movement it follows.
 * `1` moves with the camera exactly, as the characters do; `0` does not move at all, like a sky at
 * infinity; between the two the layer is behind the characters and moves less, above 1 it is in front
 * of them and moves more. It is the share the engine's layer `parallax` takes, and it is also the
 * layer's place in the stack: a layer never follows more of the camera than the one in front of it,
 * so the order the stage draws them in and how far away each one is are the same answer.
 *
 * The two built-ins are in every stack exactly once. The characters' layer (`displayable`) is the
 * stage the camera is aimed at, so it follows the camera exactly and has no setting; the background
 * layer, where the scene's background picture is, is always behind it.
 */
export type StorySceneLayer =
    | { kind: "custom"; id: StorySceneLayerId; name: string; follow?: number }
    | { kind: "background"; follow?: number }
    | { kind: "displayable" };

/** The three stage objects that are `Actionable`s rather than Displayables, and so cannot use {@link StoryDisplayableTargetRef}. */
export type StoryActionableKind = "video" | "vfx" | "audio";

/**
 * A stage singleton an `Actionable` row can address without any creator block of its own.
 *
 * Only the background-music channel qualifies: a scene declares its music on the scene record, and
 * the reserved name `bgm` addresses that handle whether or not this scene holds a `/bgm` row - so a
 * reference to it can never be bound to a block the way a named sound is. Same role `builtin` plays
 * on {@link StoryDisplayableTargetRef}, for the same reason.
 */
export type StoryActionableBuiltin = "bgm";

/**
 * Reference to a video / vfx / sound handle, the `Actionable` counterpart of
 * {@link StoryDisplayableTargetRef}: `sourceBlockId` is the identity, `name` the legacy fallback and
 * last-known label, `builtin` the escape hatch for a singleton that has no creator block.
 *
 * A sibling type rather than a widening of {@link StoryDisplayableTargetRef}, because that type's
 * `kind` is {@link StoryDisplayableTargetKind}, which deliberately excludes video and vfx so that "a
 * vfx cannot be transformed" stays a fact of the type system. This ref carries no `kind` at all: the
 * owning payload's `action` already states it, and a second answer to one question is how the two
 * drift apart. {@link StoryLayerRef} omits it for exactly the same reason.
 */
export type StoryActionableTargetRef = {
    /**
     * The stage key as it stood when the row was written. Read only when `sourceBlockId` resolves to
     * nothing - a document authored before stable ids, or a creator block since deleted.
     */
    name: string;
    /**
     * The last-known AUTHOR-FACING name, for the case where the reference cannot be resolved.
     *
     * Not a duplicate of `name`: an unnamed `playSound` row registers its handle under its `assetId`,
     * so a sound's stage key can be an asset UUID. One field cannot be both the registry key that
     * finds the handle and the word a person reads, which is why {@link StoryDisplayableTargetRef}
     * carries the same pair.
     *
     * Additive: a reference written before this carries none, and falls back to `name`.
     */
    label?: string;
    /** Id of the action block that created this handle (`video`/`vfx` create, `audio` playSound). */
    sourceBlockId?: StoryBlockId;
    /** When set it is the source of truth; `name`/`sourceBlockId` are display fallbacks only. */
    builtin?: StoryActionableBuiltin;
};

/** Tag id per axis id. Partial selections are legal and mean "leave every other axis alone". */
export type StoryCharacterTagSelection = Record<string, string>;

export type StoryConditionRef =
    | {
          kind: "variable";
          target: StoryVariableRef;
          /**
           * The comparisons the picker offers, in the order it lists them. The four ordered ones
           * hold whatever `<`, `<=`, `>` and `>=` mean in an expression - the same {@link
           * compareStoryValues} rule - so a branch built from dropdowns and one typed as
           * `gold >= 100` test the value the same way.
           */
          operator:
              | "isTrue"
              | "isFalse"
              | "equals"
              | "notEquals"
              | "greaterThan"
              | "greaterOrEqual"
              | "lessThan"
              | "lessOrEqual"
              | "exists";
          value?: StoryLiteralValue;
      }
    | {
          /**
           * Blueprint-backed condition: the boolean is computed by an implicit Story Action Blueprint's
           * "On Call" graph (owner kind `storyAction`, mode `condition`), mirroring how a blueprint
           * interpolation evaluates a value. The graph's `Return Value` is typed boolean and coerced
           * with `Boolean(...)` at evaluation. `blueprintId` is created lazily on first edit.
           */
          kind: "blueprint";
          blueprintId: string;
      }
    | {
          /**
           * Expression-backed condition: `/if gold >= 100`. Carries a parsed {@link StoryExpression},
           * not raw script - the tree is built once when the row commits, so the compiler evaluates
           * rather than parses and a condition cannot fail to compile on data that already saved.
           *
           * Schema v4 stored a bare `source: string` here and every consumer refused it (the compiler
           * returned a constant false). v5 re-parses that source on load; anything that no longer
           * resolves becomes an `invalid` tree, which faults visibly instead of silently testing false.
           */
          kind: "expression";
          expression: StoryExpression;
      };

/**
 * The CSS filter functions Studio stores STRUCTURALLY, one number each.
 *
 * The set is not a taste: it is exactly the CSS `<filter-function>`s whose argument is a single
 * scalar. `drop-shadow()` takes an offset/blur/spread/colour tuple and `url()` names a document
 * fragment, so neither can be one number, neither can be interpolated key-by-key by
 * {@link splitStoryTransformChange}, and both belong in `filterRaw` instead.
 *
 * Spelling: `hueRotate` here, `hue-rotate(…)` in the emitted CSS. Identifiers are camelCase the whole
 * way down this file; the hyphen belongs to the stylesheet, not to the document.
 */
export type StoryFilterFunction =
    | "grayscale"
    | "sepia"
    | "hueRotate"
    | "invert"
    | "saturate"
    | "contrast"
    | "brightness"
    | "opacity"
    | "blur";

/** A structured filter chain: a value per function, emitted in one fixed order. */
export type StoryFilterProps = Partial<Record<StoryFilterFunction, number>>;

/**
 * **The bag.** One animation concept, one shape.
 *
 * NarraLeaf-React has exactly one animation primitive: interpolate a bag of props over a duration
 * (`TransformDefinitions.ImageTransformProps = CommonDisplayableConfig & VisualEffectTransformProps`,
 * with `TextTransformProps` adding `fontColor`). This type is that bag with Studio-side value types -
 * an asset id where the engine takes a resolved URL, a structured record where CSS takes a string.
 *
 * `undefined` means "leave this channel as it stands", exactly as it does in the engine's
 * `Partial<TransformProps>`. `null` - legal only on the discrete appearance channels - means "put this
 * channel back to neutral", which is what the engine's `clearMask` / `clearClip` / `clearFilter` do.
 * The two are genuinely different instructions and a single `undefined` could not spell both.
 *
 * ## Why `filter` is a record and not a string
 *
 * Two reasons, and the second is the load-bearing one.
 *
 * 1. **A string cannot be read back.** `"brightness(0.6) blur(2px)"` is the *output* of a dim and a
 *    defocus; nothing in it says which control produced which term, so a value an author set through
 *    one surface becomes unreachable from every other. The row could be shown but not edited, and a
 *    command line could print it but never parse it back.
 * 2. **It makes interpolability decidable.** Whether a filter change may be tweened depends on which
 *    functions move and by how much, and `1e626400` measured what happens when that question is not
 *    asked: easing the `moonlight` grade on or off walks the picture blue → cyan → green → olive,
 *    because `hue-rotate` unwinds 185 degrees of the wheel while `grayscale` simultaneously lets the
 *    source's own hues back in. The midpoint is a green face. A record lets
 *    {@link splitStoryTransformChange} see the angle and cut instead; a string can only be diffed as
 *    text, which answers the wrong question.
 *
 * `filterRaw` is the escape hatch for what the record cannot hold - `drop-shadow()`, a chain whose
 * ORDER matters (the camera look library's recipes are ordered pipelines, and the record has no
 * order), or anything Studio has not spelled out. It is mutually exclusive with `filter`: carrying
 * both is a conflict, the way `/font` refuses a size and a colour in one row, because two writers of
 * one CSS channel means whichever the emitter happens to read last wins silently.
 */
export type StoryTransformProps = {
    // --- Geometry: `CommonDisplayableConfig`. Numeric, continuous, always interpolable. ---
    position?: StoryAlignPositionValue;
    zoom?: number;
    /** Negative mirrors. NLR maps the pair onto `scale(zoom*scaleX, zoom*scaleY)`. */
    scaleX?: number;
    scaleY?: number;
    /** Degrees. */
    rotation?: number;
    opacity?: number;

    // --- Appearance: `VisualEffectTransformProps`. Discrete unless stated otherwise. ---
    /**
     * The mask image, as an ASSET ID rather than the `url(...)` the engine takes. The compiler resolves
     * it through `Displayable.mask`, which also registers the source for preload - writing
     * `maskImage` into a raw Transform would skip that and the first frame would show no mask.
     */
    maskAssetId?: string | null;
    maskSize?: string | null;
    maskPosition?: string | null;
    maskRepeat?: string | null;
    maskMode?: string | null;
    clipPath?: string | null;
    backdropFilter?: string | null;
    mixBlendMode?: string | null;

    // --- Text only: `TextTransformProps`. ---
    fontColor?: string;

    // --- Filter: structured, raw, or a named grade. Never more than one. ---
    filter?: StoryFilterProps | null;
    filterRaw?: string | null;
    /**
     * A colour grade from the camera look library, kept by NAME rather than as the chain it expands
     * to.
     *
     * The third writer of the CSS `filter` channel, and mutually exclusive with the other two for the
     * reason they are exclusive with each other: two writers of one channel means whichever the
     * emitter reads last wins with no diagnostic anywhere.
     *
     * It is the name and not the CSS because the string is the *output*. A row storing
     * `grayscale(1) sepia(1) hue-rotate(185deg) saturate(4) brightness(0.55)` cannot say which grade
     * an author picked, so every surface that wants to re-open on the choice had to rebuild every
     * recipe the library can produce and match the string back. Keeping the name deletes that index
     * outright, and it is what lets a row read `Look memory` instead of a wall of filter terms.
     *
     * `null` clears the channel, exactly as `filter: null` does - the spelling `/reset` and
     * `look=none` write is `filter: null`, so nothing produces this one, but the channel is nullable
     * like every other appearance channel rather than being the one exception.
     *
     * The library lives in `lib/ui-editor/runtime/game/cameraLookPresets.ts` and cannot be imported
     * from `@shared`, so the resolution is injected: see `foldStoryTransformLook`.
     */
    look?: StoryCameraLookRef | null;

    // --- Lens: the camera's own glass. Camera only. ---
    /**
     * The shutter, 0 (open) to 1 (shut): two eyelids closing symmetrically over the whole stage.
     *
     * Rendered by the camera's own lens overlay, which is a SIBLING of the camera's transform node -
     * so the shutter does not zoom or rotate with the shot. That is what makes it a camera prop rather
     * than a full-screen object: an overlay standing on the stage would be graded, panned and scaled
     * with everything else on it, and would cover the dialogue box.
     *
     * These six are refused on every other subject, because no other subject has a lens.
     */
    shutter?: number;
    shutterColor?: string;
    /** The vignette's strength, 0 (none) to 1: the frame darkening at its edges. */
    vignette?: number;
    vignetteColor?: string;
    /**
     * Where the vignette's mask starts and finishes fading, as CSS lengths (`"44%"`).
     *
     * Percentages, so the falloff means the same thing at every stage size. `inner` is the clear
     * centre and `outer` the fully-dark edge, so an inner above the outer is not a wide vignette - it
     * is a `radial-gradient` whose stops run backwards, which the browser drops whole, taking the mask
     * and the effect with it. Ordered at compile time.
     */
    vignetteInner?: string;
    vignetteOuter?: string;
    /**
     * A named lens gesture: the eyes blinking, the frame pulsing dark at its edges.
     *
     * A gesture is not a settled value, which is why it is a preset and not a number an author dials.
     * A blink is in, hold, out - three timings and a colour - and asking an author to keyframe that by
     * hand every time they want a character to blink is the shape this field exists to refuse. The
     * library is `lib/ui-editor/runtime/game/cameraLensPresets.ts`; the fields beside `preset` override
     * one number each and absent means "the preset's own".
     */
    lens?: StoryCameraLensRef | null;
};

/**
 * A gesture from the camera lens library, with the numbers an author may take over.
 *
 * Every override is optional and absent means the preset's own value, which is what keeps a row that
 * only names a gesture readable as the gesture: `lens=blink` is a blink, and the numbers only appear
 * on a row where somebody changed one.
 */
export type StoryCameraLensRef = {
    preset: string;
    /** The move in, the pause at full, and the move out. Milliseconds. */
    inMs?: number;
    holdMs?: number;
    outMs?: number;
    easing?: string;
    /** What the shutter or the vignette is drawn in. */
    color?: string;
    /** How far the gesture goes: 1 is fully shut, or the preset's nominal vignette strength. */
    amount?: number;
    /** The vignette's gradient stops, as percentages of the frame. */
    inner?: number;
    outer?: number;
};

/**
 * A grade from the camera look library: which recipe, and how far up.
 *
 * `preset` is a `StoryCameraLookPresetId`, spelled as a plain string here because the library is a
 * renderer module and this type is read by the main process too. A preset id no longer in the library
 * is a diagnostic at compile time, never a silent substitution - a row asked for a specific look.
 */
export type StoryCameraLookRef = {
    preset: string;
    /** 0 is no grade, 1 the preset's nominal strength. Clamped to the library's range at compile time. */
    intensity?: number;
};

/**
 * The three clip-path animations that are NOT props, kept as named generators.
 *
 * `Displayable.circleReveal` / `circleClose` / `wipe` do not SET a clip-path, they synthesize a new
 * one every frame from an interpolated radius or edge. The bag can hold one `clipPath` string, which
 * is a state; a generator is not a state, and the two are not the same kind of thing. They were
 * `StoryTransformPreset` values until now and never worked there - every path that needs a
 * transform's props up front reported `presetNotFoldable` and folded nothing - which is the same fact
 * from the other side.
 *
 * So they stay verbs. On `displayable` they keep their own `operation`; on a transform ref they live
 * here, beside the bag rather than inside it.
 */
export type StoryClipReveal = {
    kind: "circleReveal" | "circleClose" | "wipe";
    /** `circleReveal` / `circleClose` - the centre, as a CSS position (`"50% 50%"`). */
    center?: string;
    /** `circleReveal` / `circleClose` - start and end radii. */
    fromRadius?: number;
    toRadius?: number;
    /** `wipe` - which edge it travels from. */
    direction?: "left" | "right" | "top" | "bottom";
    reverse?: boolean;
};

/**
 * What a row asks the stage to animate, and over how long.
 *
 * Two modes and no third. `props` states a destination bag (and optionally a start one) with one
 * timing; `animation` names a Story Motion, a whole keyframed shot whose timing lives in its own
 * keyframes. There is no longer a closed list of named looks between the author and the bag: v18
 * expanded every `StoryTransformPreset` into the props it always stood for.
 *
 * `delayMs`, `repeat`, `repeatDelayMs` and `from` are new in v18 and were never a gap in the engine -
 * `CommonTransformProps.delay` and `TransformConfig.repeat/repeatDelay` have always been there and
 * Studio simply never passed them.
 */
/**
 * How a repeat plays each time round - the engine's `TransformDefinitions.RepeatType`.
 *
 * A value tuple as well as a type for the same reason {@link STORY_TRANSITION_KINDS} is one: the
 * command layer needs the closed set at runtime to offer it as an enum, and a second hand-written
 * list would drift.
 */
export const STORY_TRANSFORM_REPEAT_TYPES = ["loop", "reverse", "mirror"] as const;

export type StoryTransformRepeatType = (typeof STORY_TRANSFORM_REPEAT_TYPES)[number];

/**
 * An outline round a story text's glyphs - Ren'Py's `outlines [(width, color, 0, 0)]`.
 *
 * `width` is in design pixels. The runtime draws it on the text's CSS `filter` channel (a chain of
 * offset drop shadows, which dilates the glyphs evenly), so a later row that writes that channel - a
 * `/transform` filter or a look - replaces the outline, as any two writers of one channel do.
 */
export type StoryTextOutline = {
    width: number;
    color: string;
};

export type StoryTransformRef = {
    /** Absent means `"props"`. Only a Story Motion has to say which it is. */
    mode?: "props" | "animation";
    /** Where the target ends up. */
    to?: StoryTransformProps;
    /**
     * Where it starts, when the author says so rather than letting it start from wherever it stands.
     * Also what makes a filter change decidable: {@link splitStoryTransformChange} can only compare
     * two known endpoints, and an absent `from` is read as the neutral bag.
     */
    from?: StoryTransformProps;
    durationMs?: number;
    easing?: string;
    delayMs?: number;
    repeat?: number;
    repeatDelayMs?: number;
    /**
     * Which way each repeat runs - see {@link StoryTransformRepeatType}. Read by a finite `repeat`
     * and by a `loop` row alike; absent is the engine's default, which restarts from the first pose.
     *
     * Additive (narraleaf-react 0.32.0): no document written before it carries one.
     */
    repeatType?: StoryTransformRepeatType;
    /** A clip-path generator - see {@link StoryClipReveal}. Runs on this ref's own timing. */
    clipReveal?: StoryClipReveal;
    animationId?: StoryAnimationAssetId;
};

/**
 * Every transition kind a document may name, as a value rather than only a type.
 *
 * {@link StoryTransitionRef} derives its `kind` from this tuple, so the two cannot drift. The
 * runtime copy exists because a stored `kind` is just a string on disk: a document written by a
 * newer Studio, or one carrying a kind that has since been retired, holds a word no build here can
 * play, and only a value can be asked whether it contains that word.
 * {@link isPlayableStoryTransitionKind} is what asks, on behalf of `story/transition-unavailable`.
 */
export const STORY_TRANSITION_KINDS = [
    "none",
    "dissolve",
    "fadeIn",
    "maskCircle",
    "maskWipe",
    "softWipe",
    "blinds",
    "slide",
    "softIris",
    // 0.16.0 Mask-vocabulary additions (engine `Reveal` + `Mask.*`). Additive: existing documents
    // never carry these, so no schema bump is needed.
    "barnDoor",
    "clock",
    "fan",
    "dots",
    "blurDissolve",
    // 0.28.0: engine `Exposure` — the frame burns out per channel instead of
    // being covered. Additive, like the mask additions above.
    "exposure",
    // 0.30.0: engine `RuleReveal` — a greyscale picture decides the order the frame changes
    // over. Additive as well; the picture it needs is {@link StoryTransitionRef.ruleAssetId}.
    "ruleReveal",
    "throughColor",
    "darkness",
    "custom",
] as const;

export type StoryTransitionKind = (typeof STORY_TRANSITION_KINDS)[number];

/**
 * Members of the union above that no build can actually play.
 *
 * Exactly one, and it stays one by construction: the story compiler's `createTransition` switch is
 * exhaustive over {@link StoryTransitionKind}, so a kind added to the tuple without an engine behind
 * it fails to compile there rather than reaching an author. `custom` is the standing exception - a
 * transition that is nothing but its `props`. Nothing writes one, but the union has always allowed
 * it, so documents may carry it and it is handled rather than removed.
 */
export const UNPLAYABLE_STORY_TRANSITION_KINDS = ["custom"] as const satisfies readonly StoryTransitionKind[];

/**
 * Whether a stored `kind` names a transition this build will actually play.
 *
 * `false` covers both ways a row can name one it will not get: a word outside the union entirely -
 * a document written by a newer Studio, or one carrying a kind that has since been retired - and a
 * member of the union with nothing behind it. The author sees the same thing either way, so the two
 * are one question. `none` is playable: it is the author saying "cut", and it gets a cut.
 */
export function isPlayableStoryTransitionKind(kind: string): boolean {
    return (STORY_TRANSITION_KINDS as readonly string[]).includes(kind)
        && !(UNPLAYABLE_STORY_TRANSITION_KINDS as readonly string[]).includes(kind);
}

export type StoryTransitionRef = {
    kind: StoryTransitionKind;
    durationMs?: number;
    easing?: string;
    /**
     * `ruleReveal` — the greyscale picture that decides the order.
     *
     * A first-class field rather than an entry in {@link props} because it is an asset id, and the
     * reference index only walks named asset fields: parked in `props` it would be invisible to
     * "what uses this image", and the unreferenced-asset lint would tell the author to delete a
     * picture their scene changes depend on.
     */
    ruleAssetId?: string;
    /**
     * How long the transition sits at its extreme before finishing, in milliseconds.
     *
     * Read by the three transitions that have an extreme to sit at: `throughColor` holds the colour,
     * `exposure` holds the blown-out frame, `darkness` holds at its starting darkness. It is taken
     * out of {@link durationMs} rather than added to it, split evenly off the two moving halves, so
     * `{durationMs: 4000, holdMs: 2000}` is one second in, two of colour, one out.
     *
     * A first-class field and not a `props` entry, for the reason `ruleAssetId` is one: `props` is the
     * per-kind bag, and everything that reads a transition generically - the script export, the
     * command line - reads the named fields and reports the bag as something it cannot spell. A hold
     * is a timing, it belongs beside the duration, and a script has to be able to carry it.
     *
     * Absent means the transition's own default: 30% of the duration for `throughColor`, nothing for
     * the other two.
     */
    holdMs?: number;
    props?: Record<string, StoryLiteralValue>;
};

/**
 * The transition a stored ref actually names, with "it names none" read as `none`.
 *
 * `kind` is required by the type above and absent on disk all the same. The v17→v18 migration used
 * to run a `StoryTransitionRef` through the transform migration - the two answer to the same field
 * name on different payloads - and returned `{mode: "props", to: {}}`: the row kept its transition
 * field and lost the only word in it. That is fixed where it was written, but every document a
 * build with the defect migrated still carries such a ref, and the word is not recoverable, because
 * nothing else in the row says which transition it was.
 *
 * A row that names no transition is a row that plays a cut, which is exactly what `none` means, so
 * it is read as `none` rather than as a transition this build cannot find. The change lands
 * instantly either way; the difference is that an author is no longer told to fix a row whose only
 * fault is a field that was eaten, on a build where picking `none` writes no `kind` either.
 *
 * Every reader of a stored `kind` asks through here - the story compiler, the
 * `story/transition-unavailable` lint rule, the inspector's picker, the quick-edit chips and the
 * script export - so none of them can reach a different verdict about the same row.
 */
export function storyTransitionKindOf(transition: { kind?: unknown } | null | undefined): StoryTransitionKind {
    const kind = transition?.kind;
    // A blank string is the same statement as an absent one, and reaches here the same way.
    if (typeof kind !== "string" || kind.trim() === "") {
        return "none";
    }
    // Not necessarily a member of the union: a word off disk this build has never heard of stays
    // itself, so {@link isPlayableStoryTransitionKind} can still report it. The declared type of
    // `StoryTransitionRef.kind` already makes the same claim about the same string.
    return kind as StoryTransitionKind;
}

export type StoryDiagnosticsMeta = {
    sourceLine?: number;
    sourceColumn?: number;
    tags?: string[];
};

export type StoryAnimationIndex = {
    schemaVersion: StoryAnimationSchemaVersion;
    animations: StoryAnimationIndexEntry[];
    meta?: StoryMeta;
};

export type StoryAnimationIndexEntry = {
    id: StoryAnimationAssetId;
    name: string;
    targetKind: StoryMotionTargetKind;
    documentPath: string;
    createdAt: string;
    updatedAt: string;
};

export type StoryAnimationAsset = {
    schemaVersion: StoryAnimationSchemaVersion;
    id: StoryAnimationAssetId;
    name: string;
    targetKind: StoryMotionTargetKind;
    timeline?: StoryAnimationTimeline;
    sequences: StoryAnimationSequence[];
    config?: StoryAnimationConfig;
    /**
     * Editor-only image asset rendered as the motion target in the Story Motion preview.
     * This is a visualization hint and is NOT an animation target binding - it is
     * ignored by the compiler and never affects the produced Transform.
     */
    previewAssetId?: string;
    /** Editor-only image asset rendered as the stage background in the Story Motion preview. */
    previewBackgroundAssetId?: string;
    meta?: StoryMeta;
};

export type StoryAnimationConfig = {
    repeat?: number;
    repeatDelayMs?: number;
};

export type StoryAnimationSequence = {
    id: string;
    props: StoryTransformSequenceProps;
    options?: StoryAnimationSequenceOptions;
};

export type StoryAnimationTimeline = {
    fps?: number;
    durationMs?: number;
    tracks: StoryAnimationTrack[];
};

export type StoryAnimationTrackProperty = keyof StoryTransformSequenceProps;

export type StoryAnimationTrack = {
    id: string;
    property: StoryAnimationTrackProperty;
    keyframes: StoryAnimationKeyframe[];
};

export type StoryAnimationKeyframe = {
    id: string;
    timeMs: number;
    value: StoryAnimationKeyframeValue;
    easing?: string;
};

export type StoryAnimationKeyframeValue = StoryAlignPositionValue | number | string;

export type StoryTransformSequenceProps = {
    position?: StoryAlignPositionValue;
    opacity?: number;
    zoom?: number;
    scaleX?: number;
    scaleY?: number;
    rotation?: number;
    fontColor?: string;
    maskImage?: string;
    maskSize?: string;
    maskPosition?: string;
    maskRepeat?: string;
    maskMode?: string;
    clipPath?: string;
    filter?: string;
    backdropFilter?: string;
    mixBlendMode?: string;
};

export type StoryAlignPositionValue = {
    xalign?: number;
    yalign?: number;
    xoffset?: number;
    yoffset?: number;
};

export type StoryAnimationSequenceOptions = {
    durationMs?: number;
    easing?: string;
    delayMs?: number;
    at?: number | `+${number}` | `-${number}`;
};

export type StoryPackageCapability = {
    supported: false;
    reason: "not_implemented";
};
