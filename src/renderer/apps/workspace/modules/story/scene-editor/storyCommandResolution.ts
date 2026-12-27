import type { StoryLiteralValue, StoryVariableRef, StoryVariableValueType } from "@shared/types/story";
import { parseStoryBooleanWord, STORY_BOOLEAN_WORDS, storyVariableRefKey } from "@shared/types/story";
import { inferStoryExpressionType } from "@shared/utils/storyExpressionEval";
import type { StoryExpressionScope } from "@shared/utils/storyExpressionParser";
import {
    createStoryExpressionScope,
    formatStoryExpressionName,
    isAdvisoryStoryExpressionIssue,
    parseStoryExpression,
} from "@shared/utils/storyExpressionParser";
import {
    allowsFreeValue,
    enumFreeformValue,
    freeTargetKind,
    paramTypes,
    type StoryCommandParam,
    type StoryCommandParamType,
} from "./storyCommandGrammar";
import type { StoryCommandLine, StoryCommandSpan } from "./storyCommandParser";
import { getCommandSpec } from "./commands/registry";
import { matchEnumOptionLocalized } from "./commands/localizedEnums";
import { matchReservedTargetName } from "./commands/reservedTargetNames";
import { numberValueOfLocalized } from "./commands/localizedUnits";
import type {
    StoryCommandContext,
    StoryCommandAppearanceRef,
    StoryCommandNamedRef,
    StoryCommandResolution,
    StoryCommandResolutionIssue,
    StoryCommandStageObjectKind,
    StoryCommandTargetValue,
    StoryCommandValue,
} from "./storyCommandValues";
import { assetChoices, BGM_OBJECT_NAME } from "./storyCommandValues";

/**
 * Resolution: parsed args → values the payload can hold.
 *
 * This is the half the parser deliberately cannot do. It turns author-typed *names* into the *ids*
 * the document stores, and performs every check that needs project state - does this asset exist, is
 * `100` a legal value for `gold`. An arg that parses is not yet an arg that resolves.
 *
 * Still pure: the project is injected as {@link StoryCommandContext}, never read from a service here.
 * The same context is what the candidate list reads, so the two can never disagree about what a name
 * means. Command-specific checks live on the specs (`validate` / `deriveArgs`) - this layer stays
 * generic and calls them blind.
 */

export type {
    StoryCommandContext,
    StoryCommandAppearanceRef,
    StoryCommandNamedRef,
    StoryCommandResolution,
    StoryCommandResolutionIssue,
    StoryCommandStageObjectKind,
    StoryCommandTargetValue,
    StoryCommandValue,
} from "./storyCommandValues";
export type { StoryCommandVariableEntry, StoryCommandStageObjects, StoryCommandStageObjectSources, StoryCommandCharacterSources, StoryCommandVideoClips, StoryCommandResolvedArgs } from "./storyCommandValues";
export { EMPTY_STORY_COMMAND_CONTEXT, EMPTY_STORY_COMMAND_STAGE_OBJECTS, EMPTY_STORY_COMMAND_STAGE_OBJECT_SOURCES } from "./storyCommandValues";

/**
 * Exact, case-insensitive match by name.
 *
 * Returns "ambiguous" rather than guessing when a name is not unique: asset names are not unique in a
 * project, and a command line addresses them by name, so `/bg forest` with two "forest" images does
 * not say which. Picking the first would silently bind to whichever happened to sort first and change
 * under the author later. Failing loudly is the honest answer.
 */
function findByName(entries: readonly StoryCommandNamedRef[], raw: string): StoryCommandNamedRef | "ambiguous" | null {
    const needle = raw.trim().toLowerCase();
    const matches = entries.filter(entry => entry.name.trim().toLowerCase() === needle
        || (entry.aliases ?? []).some(alias => alias.trim().toLowerCase() === needle));
    if (matches.length === 0) {
        return null;
    }
    return matches.length > 1 ? "ambiguous" : matches[0];
}

/**
 * The characters a name on the line means. Names first, then aliases: a spelling that is one
 * character's name never reaches another through an alias, and one that several share as an alias is
 * ambiguous rather than whichever comes first.
 */
function findCharacters(context: StoryCommandContext, raw: string): readonly StoryCommandNamedRef[] {
    const needle = raw.trim().toLowerCase();
    const named = context.characters.filter(entry => entry.name.trim().toLowerCase() === needle);
    return named.length > 0
        ? named
        : context.characters.filter(entry => (entry.aliases ?? []).some(alias => alias.trim().toLowerCase() === needle));
}

/** A character a target slot resolved to, with the row that brought it on stage when there is one. */
function characterTarget(entry: StoryCommandNamedRef, context: StoryCommandContext): StoryCommandTargetValue {
    // The entering row, when this scene holds one. It carries the stage key as well as its id: a
    // character's key is the row's own stage name (or the character id when it has none), which the
    // cast name this matched on cannot be turned back into.
    const declaration = context.characterSources?.[entry.id];
    return {
        type: "character",
        characterId: entry.id,
        name: entry.name,
        ...(declaration ? { stageName: declaration.name, sourceBlockId: declaration.blockId } : {}),
    };
}

/**
 * Parse a bare token into the scalar it denotes: `true` / `12` / anything else stays a string.
 *
 * A value that *opens* like JSON is additionally offered to `JSON.parse`, so a declaration can carry a
 * list or an object as its default. Without it `/local inv "[1, 2]" type=json` declared a json
 * variable holding the STRING `"[1, 2]"` - the declared type and the stored value disagreeing in the
 * one place the author has no way to see it.
 *
 * Two properties keep this from guessing. The attempt is gated on the FIRST character rather than on
 * "contains a bracket", so `min(1, 2)` and ordinary prose are never candidates - a constant must not
 * read or compute anything, and a lenient gate is how that rule would erode. And a failed parse falls
 * back to the raw text instead of throwing, so `/local note "[draft]"` is still the string it reads as.
 */
export function parseLiteral(raw: string): StoryLiteralValue {
    const trimmed = raw.trim();
    // Exact spellings only (`真`, never a case-folded `TRUE`), as `true` / `false` always were.
    if ((STORY_BOOLEAN_WORDS.true as readonly string[]).includes(trimmed)) {
        return true;
    }
    if ((STORY_BOOLEAN_WORDS.false as readonly string[]).includes(trimmed)) {
        return false;
    }
    // `null` for the same reason as the JSON arm below, and it is the value that arm is missing: a
    // json default of `null` is what the inspector's editor produces the moment it is opened on a
    // declaration with no default, so the row's own line has to be able to say it back.
    if (trimmed === "null") {
        return null;
    }
    if (trimmed !== "" && Number.isFinite(Number(trimmed))) {
        return Number(trimmed);
    }
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
        try {
            return JSON.parse(trimmed) as StoryLiteralValue;
        } catch {
            // Looked like JSON, is not. The author typed words that begin with a bracket.
        }
    }
    return raw;
}



/** The character an owner param resolved to, whether it came through a `character` or a `target` slot. */
export function ownerCharacterId(owner: StoryCommandValue | undefined): string | null {
    if (owner?.kind === "character") {
        return owner.characterId;
    }
    if (owner?.kind === "target" && owner.target.type === "character") {
        return owner.target.characterId;
    }
    return null;
}

/**
 * Resolve a generic verb's subject: a character or a stage object, whichever `accepts` allows and
 * the name turns out to be. One name matching several worlds is ambiguous, not first-match.
 */
function resolveTarget(
    type: Extract<StoryCommandParamType, { kind: "target" }>,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
    filled: ReadonlySet<string>,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } {
    const needle = value.trim().toLowerCase();
    const matches: StoryCommandTargetValue[] = [];

    // A line that names the element it is creating is a line that creates one, so the library is read
    // before the stage - see the grammar's `namedBy`. It is the only way a row of this shape reads
    // back as itself: the object it made answers to a name of its own from the moment it exists.
    const namesNewObject = Boolean(type.namedBy && filled.has(type.namedBy));
    if (namesNewObject) {
        const asset = resolveTargetAsset(type, value, span, context);
        if (asset) {
            return asset;
        }
    }

    // The reserved words go first, and unconditionally. They name stage singletons the engine
    // addresses without a creator block, so nothing in `stageObjects` can ever spell one and there is
    // no ambiguity to weigh - a slot that offers `camera` means the camera by that word, always.
    const reserved = (type.reserved ?? []).find(name => name.toLowerCase() === needle);
    if (reserved) {
        return { value: { kind: "target", target: { type: "reserved", name: reserved } } };
    }

    if (type.accepts.includes("character")) {
        const found = context.characters.filter(entry => entry.name.trim().toLowerCase() === needle);
        if (found.length > 1) {
            return { issue: { code: "ambiguousName", span, value } };
        }
        if (found.length === 1) {
            matches.push(characterTarget(found[0], context));
        }
    }

    for (const kind of type.accepts) {
        if (kind === "character") {
            continue;
        }
        // The background-music channel answers to the reserved name; it is always "on stage". It
        // carries no `sourceBlockId` because there is no row to carry: a scene declares its music on
        // its own record, so the channel is referenced as a built-in rather than bound to a block.
        if (kind === "audio" && needle === BGM_OBJECT_NAME) {
            matches.push({ type: "stageObject", objectKind: "audio", name: BGM_OBJECT_NAME, known: true });
            continue;
        }
        const names = context.stageObjects[kind] ?? [];
        const found = names.find(name => name.trim().toLowerCase() === needle);
        if (found !== undefined) {
            // The declaring row, when the scene holds one - a name that exists only because some row
            // mentions it resolves without an id rather than anchoring to a row that does not
            // declare it. Keyed on `needle`, which is already trimmed and lower-cased.
            const sourceBlockId = context.stageObjectSources?.[kind]?.[needle];
            matches.push({ type: "stageObject", objectKind: kind, name: found, known: true, ...(sourceBlockId ? { sourceBlockId } : {}) });
        }
    }

    if (matches.length > 1) {
        return { issue: { code: "ambiguousName", span, value } };
    }
    if (matches.length === 1) {
        return { value: { kind: "target", target: matches[0] } };
    }

    // A reserved word's name in the command language (镜头 for `camera`). After the stage rather than
    // with the words themselves: an author can name a picture 背景, and a name they gave something
    // must keep meaning that thing. The row then prints the word, as if it had been typed.
    const named = matchReservedTargetName(type.reserved ?? [], value);
    if (named) {
        return { value: { kind: "target", target: { type: "reserved", name: named } } };
    }

    // Nothing on stage answers, so a verb that can make its own subject looks in the library. After
    // the stage and before the refusals: a picture already on stage is what `/show` has always meant,
    // and only a name the scene cannot place is a name the project might hold a file for.
    if (!namesNewObject) {
        const asset = resolveTargetAsset(type, value, span, context);
        if (asset) {
            return asset;
        }
    }

    // A character's alias, after everything that goes by the name itself: an object or a file the
    // author called that keeps the name it was given.
    if (type.accepts.includes("character")) {
        const found = findCharacters(context, value);
        if (found.length > 1) {
            return { issue: { code: "ambiguousName", span, value } };
        }
        if (found.length === 1) {
            return { value: { kind: "target", target: characterTarget(found[0], context) } };
        }
    }

    // A kind the slot resolves only so it can refuse it. Checked AFTER the accepted kinds, so a name
    // two worlds share still lands on the world this verb can act on rather than on the complaint.
    for (const kind of type.refuses ?? []) {
        const named = kind === "character"
            ? context.characters.some(entry => entry.name.trim().toLowerCase() === needle)
            : (context.stageObjects[kind] ?? []).some(name => name.trim().toLowerCase() === needle);
        if (named) {
            return { issue: { code: "unsupportedTarget", span, value, kind } };
        }
    }

    // Nothing on stage answers. A free-typed name can stand only where its kind is knowable anyway
    // (made dynamically, or in another scene) - one possible kind, or a declared fallback.
    const freeKind = freeTargetKind(type);
    if (freeKind && value.trim() !== "") {
        return { value: { kind: "target", target: { type: "stageObject", objectKind: freeKind, name: value.trim(), known: false } } };
    }
    return { issue: { code: "unknownTarget", span, value } };
}

/**
 * The file a target slot's name answers to, or null when no library it reads holds one.
 *
 * Sets are legal here for the same reason they are on `/image`: the id lands in the payload's
 * `assetId`, which is one of the fields assembly resolves a set for, so naming one reaches the player
 * as a file rather than as an id nothing answers.
 *
 * One name in two libraries is ambiguous rather than first-match, exactly as one name in two worlds
 * on stage is: the line does not say which, and picking one would be a guess the author cannot see.
 */
function resolveTargetAsset(
    type: Extract<StoryCommandParamType, { kind: "target" }>,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } | null {
    const needle = value.trim().toLowerCase();
    const found: StoryCommandTargetValue[] = [];
    for (const assetType of type.assets ?? []) {
        for (const entry of assetChoices(context, assetType, true)) {
            if (entry.name.trim().toLowerCase() === needle) {
                found.push({ type: "asset", assetType, assetId: entry.id, name: entry.name });
            }
        }
    }
    if (found.length > 1) {
        return { issue: { code: "ambiguousName", span, value } };
    }
    return found.length === 1 ? { value: { kind: "target", target: found[0] } } : null;
}

/** Resolve a `/swap` content by what its target turned out to be: an asset for image, words for text. */
function resolveContent(
    type: Extract<StoryCommandParamType, { kind: "content" }>,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
    resolved: Record<string, StoryCommandValue>,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } {
    const owner = resolved[type.dependsOn];
    const target = owner?.kind === "target" ? owner.target : null;
    if (!target || target.type !== "stageObject" || target.objectKind === "text") {
        // Text content, or an unresolved target whose own issue already stands: pass the words through.
        return { value: { kind: "text", value } };
    }
    const assetType = target.objectKind === "video" ? "video" : "image";
    const found = findByName(assetChoices(context, assetType, type.allowSets), value);
    if (found === "ambiguous") {
        return { issue: { code: "ambiguousName", span, value } };
    }
    if (!found) {
        return { issue: { code: "unknownAsset", span, value, assetType, ...(type.allowSets ? { allowSets: type.allowSets } : {}) } };
    }
    return { value: { kind: "asset", assetId: found.id } };
}

/**
 * Resolve one value against one branch of a param's type union. Returns the value, or an issue, or
 * `null` meaning "this branch does not accept it" so the caller can try the next branch.
 */
function resolveAgainstType(
    type: StoryCommandParamType,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
    resolved: Record<string, StoryCommandValue>,
    filled: ReadonlySet<string>,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } | null {
    switch (type.kind) {
        case "asset": {
            const found = findByName(assetChoices(context, type.assetType, type.allowSets), value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found ? { value: { kind: "asset", assetId: found.id } } : null;
        }
        case "color":
            return /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(value.trim())
                ? { value: { kind: "color", color: value.trim() } }
                : null;
        case "character": {
            const found = findCharacters(context, value);
            if (found.length > 1) {
                return { issue: { code: "ambiguousName", span, value } };
            }
            if (found.length === 1) {
                return { value: { kind: "character", characterId: found[0].id } };
            }
            // No character by that name. A speaker may still stand as a bare name; a portrait may not.
            return type.allowTemp
                ? { value: { kind: "speakerName", speakerName: value.trim() } }
                : { issue: { code: "unknownCharacter", span, value } };
        }
        case "characterForm": {
            const characterId = ownerCharacterId(resolved[type.dependsOn]);
            if (!characterId) {
                // The owner is unresolved, a temp speaker, or a stage object - there are no forms to
                // check against. Not this param's error to report; the owner's own issue (or the
                // spec's validate) already stands.
                return { value: { kind: "characterForm", refId: null, label: value.trim() } };
            }
            const refs = context.appearanceByCharacterId[characterId] ?? [];
            const match = refs.find(ref => ref.name.trim().toLowerCase() === value.trim().toLowerCase());
            if (match) {
                // The row stores the id, so renaming a pose or a tag later leaves it resolving.
                return { value: { kind: "characterForm", refId: match.id, label: match.name, axisId: match.axisId } };
            }
            const characterName = context.characters.find(entry => entry.id === characterId)?.name ?? "";
            return { issue: { code: "unknownForm", span, value, characterName } };
        }
        case "puppetName": {
            const characterId = ownerCharacterId(resolved[type.dependsOn]);
            // Decline rather than complain when the owner is not a runtime-drawn character: on `/face`
            // this is the second branch of a union whose first branch has already reported (or
            // resolved) properly, and on `/motion` / `/skin` the fault is the CHARACTER, which the
            // spec's `validate` reports against the slot the author actually got wrong.
            if (!characterId || !context.puppetCharacterIds.includes(characterId)) {
                return null;
            }
            const name = value.trim();
            return name === "" ? null : { value: { kind: "puppetName", channel: type.channel, name } };
        }
        case "puppetParam": {
            // Same rule as `puppetName` one arm above, for the same reason: the ids belong to the model,
            // so an unknown one is not a resolution failure. What can fail is the character, and the
            // spec's `validate` reports that on the character's own slot.
            const characterId = ownerCharacterId(resolved[type.dependsOn]);
            if (!characterId || !context.puppetCharacterIds.includes(characterId)) {
                return null;
            }
            const id = value.trim();
            return id === "" ? null : { value: { kind: "puppetParam", id } };
        }
        case "scene": {
            const found = findByName(context.scenes, value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found ? { value: { kind: "scene", sceneId: found.id } } : { issue: { code: "unknownScene", span, value } };
        }
        case "audioTrack": {
            const found = findByName(context.audioTracks, value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found
                ? { value: { kind: "audioTrack", trackId: found.id } }
                : { issue: { code: "unknownAudioTrack", span, value } };
        }
        case "label": {
            // The engine matches labels exactly, so an exact hit always wins - with both `start` and
            // `Start` declared (which the engine allows), folding first would silently aim the jump at
            // whichever was declared earlier. A fold is only a typing convenience for the case where
            // nothing matched exactly, and it still STORES the declared spelling, so the payload always
            // spells the name the engine will match.
            const exact = context.labels.find(name => name.trim() === value.trim());
            const needle = value.trim().toLowerCase();
            const found = exact ?? context.labels.find(name => name.trim().toLowerCase() === needle);
            return found ? { value: { kind: "label", name: found } } : { issue: { code: "unknownLabel", span, value } };
        }
        case "appTag": {
            // By name, the way a scene is - the author types what the variant is called and the row
            // keeps its id, so a later rename does not reach the stored row at all.
            const found = findByName(context.appTags, value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found
                ? { value: { kind: "appTag", appTagId: found.id } }
                : { issue: { code: "unknownAppTag", span, value } };
        }
        case "surface": {
            // By name, exactly as a variant and a scene are: the author types what the page is
            // called and the row keeps its id, so a rename never reaches the stored row.
            const found = findByName(context.surfaces, value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found
                ? { value: { kind: "surface", surfaceId: found.id } }
                : { issue: { code: "unknownSurface", span, value } };
        }
        case "inputAction": {
            // By name, as a page is: the author types what the action is called and the row keeps
            // its id, so renaming the action in the input settings never reaches the stored row.
            const found = findByName(context.inputActions, value);
            if (found === "ambiguous") {
                return { issue: { code: "ambiguousName", span, value } };
            }
            return found
                ? { value: { kind: "inputAction", actionId: found.id } }
                : { issue: { code: "unknownInputAction", span, value } };
        }
        case "variable": {
            const needle = value.trim().toLowerCase();
            const matches = context.variables.filter(entry => entry.name.trim().toLowerCase() === needle);
            if (matches.length > 1) {
                return { issue: { code: "ambiguousName", span, value } };
            }
            if (matches.length === 0) {
                return { issue: { code: "unknownVariable", span, value } };
            }
            return { value: { kind: "variable", ref: matches[0].ref, valueType: matches[0].valueType, name: matches[0].name, defaultValue: matches[0].defaultValue } };
        }
        case "target":
            return resolveTarget(type, value, span, context, filled);
        case "content":
            return resolveContent(type, value, span, context, resolved);
        case "enum": {
            const option = matchEnumOptionLocalized(type, value);
            // Normalizing the alias to its canonical value happens here, not in the parser: the parser
            // stays faithful to what was typed, the payload gets what it can store. A translated
            // spelling normalizes on exactly the same step, so `t=淡变` banks `fade` and the
            // project file never carries a locale.
            if (option) {
                return { value: { kind: "enum", value: option.value } };
            }
            // A shape the word list cannot hold - a drawn easing curve - banked in the spelling the
            // slot canonicalizes it to, for the same reason an alias is.
            const freeform = enumFreeformValue(type, value);
            return freeform === null ? null : { value: { kind: "enum", value: freeform } };
        }
        case "keyword":
            return value.trim().toLowerCase() === type.value.toLowerCase()
                ? { value: { kind: "keyword", value: type.value } }
                : null;
        case "number": {
            // Through the grammar's own reader, so a unit the parser accepted (`d=1s`) is a unit the
            // payload gets the number out of, rather than a NaN nobody reported.
            const parsed = numberValueOfLocalized(type, value);
            return parsed === null ? null : { value: { kind: "number", value: parsed } };
        }
        case "boolean": {
            // The human spellings collapse to the canonical pair here.
            const normalized = value.trim().toLowerCase();
            if (parseStoryBooleanWord(normalized) === true || ["on", "yes"].includes(normalized)) {
                return { value: { kind: "boolean", value: true } };
            }
            if (parseStoryBooleanWord(normalized) === false || ["off", "no"].includes(normalized)) {
                return { value: { kind: "boolean", value: false } };
            }
            return null;
        }
        case "literal":
        // A constant resolves exactly like a literal - the difference between them is what each
        // *offers* and what each *forbids*, both of which are settled before we get here.
        case "constant":
            return { value: { kind: "literal", value: parseLiteral(value), source: value } };
        case "expression":
            return resolveExpression(type, value, span, context, resolved);
        case "text":
            return { value: { kind: "text", value } };
    }
}

/**
 * Parse an expression against the variables this project declares.
 *
 * The compound-assignment sugar is desugared here rather than in the expression language, because
 * `+=` is a property of *assignment*, not of values. Rewriting `/set gold += 1` into the source
 * `gold + (1)` also means the stored tree is exactly the one the longhand would have produced.
 */
function resolveExpression(
    type: Extract<StoryCommandParamType, { kind: "expression" }>,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
    resolved: Record<string, StoryCommandValue>,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } {
    let source = value;
    const compound = type.assignTo ? matchCompoundAssignment(value) : null;
    if (compound) {
        const target = resolved[type.assignTo!];
        if (target?.kind !== "variable") {
            // `+= 1` with no variable to add to: the target's own issue already stands, and inventing
            // a second one here would double-report the same mistake.
            return { issue: { code: "compoundWithoutTarget", span, value } };
        }
        // The name goes back through the expression lexer, so it must be spelled the way the lexer
        // reads one reference: bare when it can be, `'…'`-quoted when a space or dot would split it.
        source = `${formatStoryExpressionName(target.name)} ${compound.op} (${compound.rest})`;
    }

    const { expression, issues } = parseStoryExpression(source, expressionScope(context));
    // Advisory issues carry a perfectly good tree, so they must not stop a line committing - a
    // comparison against a variant that was deleted on purpose is a note, not a broken row. The
    // condition editor's field renders them, and the project sweep reports every one of them.
    const blocking = issues.filter(issue => !isAdvisoryStoryExpressionIssue(issue));
    if (blocking.length > 0) {
        return { issue: { code: "expressionError", span, value: source, issue: blocking[0] } };
    }

    if (type.expects === "boolean") {
        const inferred = inferStoryExpressionType(expression.ast, ref => variableTypeOf(context, ref));
        // `unknown` passes: a `json` variable or a mixed ternary defeats inference, and refusing a
        // correct condition is worse than letting a truthy number through.
        if (inferred !== "boolean" && inferred !== "unknown") {
            return { issue: { code: "expressionNotBoolean", span, value: source, received: inferred } };
        }
    }

    return { value: { kind: "expression", expression, source } };
}

/** `+= 1` → `{ op: "+", rest: "1" }`. Anything else is an ordinary expression. */
function matchCompoundAssignment(value: string): { op: "+" | "-" | "*" | "/"; rest: string } | null {
    const match = /^\s*([+\-*/])=\s*(.*)$/.exec(value);
    return match && match[2].trim() !== "" ? { op: match[1] as "+" | "-" | "*" | "/", rest: match[2] } : null;
}

/**
 * The scope chain an expression's identifiers resolve through, built from the same context everything
 * else reads - now including the three name tables that are not variables at all: scenes for
 * `visited(…)`, choice options for `picked(…)`, and value blueprints for a call.
 *
 * One builder for all four, rather than a second resolution pass, for the reason this whole module
 * exists: the candidate list reads the same context, so the menu can never offer a scene name that
 * then fails to resolve.
 */
export function expressionScope(context: StoryCommandContext): StoryExpressionScope {
    return createStoryExpressionScope(
        context.variables.map(entry => ({ name: entry.name, ref: entry.ref })),
        {
            scenes: context.scenes,
            options: context.choiceOptions,
            blueprints: context.valueBlueprints,
            appTags: context.appTags,
        },
    );
}

function variableTypeOf(context: StoryCommandContext, ref: StoryVariableRef): StoryVariableValueType | undefined {
    const key = storyVariableRefKey(ref);
    return context.variables.find(entry => storyVariableRefKey(entry.ref) === key)?.valueType;
}

/**
 * Resolve every arg on a parsed command line.
 *
 * Params resolve in grammar order so a dependent param (a form, a swap's content) sees the value it
 * depends on already resolved. After the generic pass, the owning spec gets its say: `deriveArgs`
 * fills what the author may omit (auto-names), `validate` reports what no single param can know.
 */
export function resolveCommandLine(line: StoryCommandLine, context: StoryCommandContext): StoryCommandResolution {
    const issues: StoryCommandResolutionIssue[] = [];
    const resolved: Record<string, StoryCommandValue> = {};
    if (line.kind !== "command" || !line.def) {
        return { args: resolved, issues };
    }

    // Which slots the line fills, read once before anything resolves. It is a property of the LINE
    // rather than of the resolution, which is what lets a slot ask about a key that is declared after
    // it: the grammar's order decides what sees what *resolved*, and a slot that only has to know
    // whether another was written must not be made to wait for it.
    const filled = new Set(
        line.args
            .filter(arg => arg.param && (arg.value.trim() || arg.quoted))
            .map(arg => arg.param!.name),
    );

    for (const param of line.def.params) {
        const arg = line.args.find(candidate => candidate.param?.name === param.name);
        // An empty value is a slot the author has not filled yet (`d=`, mid-keystroke) and resolves to
        // nothing - UNLESS they quoted it, which is the only way to WRITE the empty string and the
        // only thing that tells the two apart.
        if (!arg || (!arg.value && !arg.quoted)) {
            continue;
        }
        const outcome = resolveParam(param, arg.value, arg.valueSpan, context, resolved, filled);
        if ("issue" in outcome) {
            issues.push(outcome.issue);
            continue;
        }
        resolved[param.name] = outcome.value;
    }

    const spec = getCommandSpec(line.def.commandId);
    if (spec?.deriveArgs) {
        Object.assign(resolved, spec.deriveArgs(resolved, context));
    }
    if (spec?.validate) {
        const spanOf = (paramName: string): StoryCommandSpan | undefined =>
            line.args.find(arg => arg.param?.name === paramName)?.valueSpan;
        issues.push(...spec.validate(resolved, { context, spanOf }));
    }

    return { args: resolved, issues };
}

function resolveParam(
    param: StoryCommandParam,
    value: string,
    span: StoryCommandSpan,
    context: StoryCommandContext,
    resolved: Record<string, StoryCommandValue>,
    /** Which of this line's slots carry a value - read by a target slot that can create its subject. */
    filled: ReadonlySet<string>,
): { value: StoryCommandValue } | { issue: StoryCommandResolutionIssue } {
    const types = paramTypes(param);
    const deferred: StoryCommandResolutionIssue[] = [];
    for (const type of types) {
        const outcome = resolveAgainstType(type, value, span, context, resolved, filled);
        if (outcome && "value" in outcome) {
            return outcome;
        }
        if (outcome && "issue" in outcome) {
            // Hold it: another branch of the union may still accept the value.
            deferred.push(outcome.issue);
        }
    }
    if (deferred.length > 0) {
        return { issue: deferred[0] };
    }
    // Nothing accepted and nothing complained. Report against the first branch that must resolve;
    // if every branch tolerates a free value there is nothing to report.
    const strict = types.find(type => !allowsFreeValue(type));
    if (!strict) {
        return { value: { kind: "text", value } };
    }
    return { issue: issueForUnresolvable(strict, value, span) };
}

function issueForUnresolvable(type: StoryCommandParamType, value: string, span: StoryCommandSpan): StoryCommandResolutionIssue {
    switch (type.kind) {
        case "asset":
            return { code: "unknownAsset", span, value, assetType: type.assetType, ...(type.allowSets ? { allowSets: type.allowSets } : {}) };
        case "scene":
            return { code: "unknownScene", span, value };
        case "audioTrack":
            return { code: "unknownAudioTrack", span, value };
        case "label":
            return { code: "unknownLabel", span, value };
        case "appTag":
            return { code: "unknownAppTag", span, value };
        case "surface":
            return { code: "unknownSurface", span, value };
        case "inputAction":
            return { code: "unknownInputAction", span, value };
        case "variable":
            return { code: "unknownVariable", span, value };
        case "target":
            return { code: "unknownTarget", span, value };
        default:
            return { code: "unknownCharacter", span, value };
    }
}
