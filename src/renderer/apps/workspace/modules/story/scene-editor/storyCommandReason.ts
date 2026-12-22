import type { TranslationKey } from "@shared/i18n";
import { i18nStore } from "@/lib/i18n";
import { missingCoreParams, parseCommandLine, type StoryCommandIssue, type StoryCommandLine } from "./storyCommandParser";
import { paramHintKey, paramTypes } from "./storyCommandGrammar";
import { customParamNameOfHint } from "./commands/customCommandState";
import { localizedCommandToken, suggestCommandDef } from "./commands/registry";
import type { StoryExpressionIssue } from "@shared/utils/storyExpressionParser";
import { ownerCharacterId, resolveCommandLine, type StoryCommandContext, type StoryCommandResolutionIssue } from "./storyCommandResolution";
import { puppetChannelNames, type StoryCommandValue } from "./storyCommandValues";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";

/**
 * Why a command line will not commit, in one sentence.
 *
 * Every issue the parser and the resolver can raise used to collapse into a single "won't build"
 * badge. That is fine as a *verdict* and useless as *feedback*: an author sitting on `/var gold 1`
 * where `gold` is already taken has no way to learn that from the editor, and the failure looks
 * identical to a syntax error. So the same issue objects that already decide committability are now
 * also read for their reason.
 *
 * Returns a translation key plus its params rather than a string: this file is pure, the catalog is
 * compile-time checked, and the caller already holds `t`.
 */

export type StoryCommandReason = {
    key: TranslationKey;
    params: Record<string, string | number>;
    /**
     * When set, the caller translates this hint key and substitutes it for `params.slot` — in the
     * COMMAND language, not the interface one. `params.slot` carries the untranslated fallback so a
     * caller that does not care still renders something.
     */
    paramHintKey?: TranslationKey;
    /**
     * The params that hold a value type id (`number`, `string`...). The caller writes them in the
     * interface language with {@link storyCommandReasonParams}, the words a variable's type is shown
     * with everywhere else.
     */
    valueTypeParams?: readonly string[];
    /**
     * Params that are a word of the sentence rather than something off the line - the kind of asset
     * a name was looked up in - each with the catalog entry it reads as. The caller writes them in
     * the interface language, like the sentence; `params` keeps the raw id as the fallback.
     */
    wordParams?: Readonly<Record<string, TranslationKey>>;
};

/**
 * A reason's params as the sentence reads them: each value type param written the way the variables
 * panel and a blueprint pin write that type, and each word param in the interface language. Every
 * other param is passed through.
 */
export function storyCommandReasonParams(
    reason: StoryCommandReason,
    t: (key: TranslationKey, params?: Record<string, string | number>) => string,
): Record<string, string | number> {
    if (!reason.valueTypeParams?.length && !reason.wordParams) {
        return reason.params;
    }
    const params = { ...reason.params };
    for (const name of reason.valueTypeParams ?? []) {
        const value = params[name];
        if (typeof value === "string") {
            params[name] = formatBlueprintValueTypeLabel(value, t);
        }
    }
    for (const [name, key] of Object.entries(reason.wordParams ?? {})) {
        params[name] = t(key);
    }
    return params;
}

const reasonKey = (code: string): TranslationKey => `storyExpr.reason.${code}` as TranslationKey;

/**
 * The resolution issues that only say "no such name": the ones a value still being typed raises on
 * every keystroke until it is spelled out (`N` on its way to `Narra`, `room` on its way to
 * `room-warm`).
 */
const NAME_LOOKUP_CODES: ReadonlySet<StoryCommandResolutionIssue["code"]> = new Set<StoryCommandResolutionIssue["code"]>([
    "unknownAsset",
    "unknownCharacter",
    "unknownScene",
    "unknownAudioTrack",
    "unknownLabel",
    "unknownAppTag",
    "unknownSurface",
    "unknownInputAction",
    "unknownVariable",
    "unknownForm",
    "unknownTarget",
]);

/** The parser issues a word at the end of the line raises while it is still being typed. */
const TYPED_WORD_CODES: ReadonlySet<StoryCommandIssue["code"]> = new Set<StoryCommandIssue["code"]>(["badValue", "extraPositional"]);

/**
 * The first problem with this line, or null when it is fine (or is not a command at all).
 *
 * `typing` is the line being typed in the slot, as opposed to a line that has been committed (a
 * draft row's reason): a name the author is still typing is not reported yet - see below.
 */
export function getCommandLineReason(
    source: string,
    context: StoryCommandContext,
    options: { typing?: boolean } = {},
): StoryCommandReason | null {
    if (!source.startsWith("/")) {
        return null;
    }
    const line = parseCommandLine(source);
    if (line.kind !== "command") {
        return null;
    }
    // An unfinished command token is not an error — the author is still choosing. Complaining about
    // `/va` while they type toward `/var` would put a red line under every keystroke.
    if (!line.def) {
        const unknown = line.issues.find(issue => issue.code === "unknownCommand");
        return unknown && looksComplete(source) ? parserReason(line, unknown) : null;
    }
    // A word at the end of the line is still being typed: `t=淡` on its way to 淡入 while the menu
    // already lights it, or `转` on its way to `转场=`. The same signal as for a name below - a space
    // after it is the decision - so it is not reported yet, and whatever else the line says still is.
    const stillTyped = (issue: (typeof line.issues)[number]) =>
        Boolean(options.typing) && TYPED_WORD_CODES.has(issue.code) && issue.span.end >= source.length;
    const parserIssue = line.issues.find(issue => !stillTyped(issue));
    if (parserIssue) {
        return parserReason(line, parserIssue);
    }
    const resolution = resolveCommandLine(line, context);
    const resolutionIssue = resolution.issues[0];
    if (!resolutionIssue) {
        // Said once the slot is reached - after the space that ends the character's name - and on a
        // committed line: before that, the name may still be on its way to another character's.
        return !options.typing || /\s$/.test(source)
            ? emptyPuppetChannelReason(line, context, resolution.args)
            : null;
    }
    // The same rule for a name as for the command word above, and the same signal: the value at the
    // end of the line with nothing after it is still being typed (`/show N` toward `/show Narra`,
    // while the candidates already list her), and a space after it is the decision. A name followed
    // by more of the line, or a committed line, is reported.
    if (options.typing && NAME_LOOKUP_CODES.has(resolutionIssue.code) && resolutionIssue.span.end >= source.length) {
        return null;
    }
    return resolutionReason(resolutionIssue, line.token ?? "");
}

/**
 * Why this line landed as a draft instead of a row - the reason a draft row shows.
 *
 * A superset of {@link getCommandLineReason}: an error-free line can still be missing its required
 * core, which is not worth a red line while typing (the ghost hint already names the next
 * slot) but is exactly what the draft row must say. `paramHintKey` names the missing slot's hint for
 * the caller to translate.
 */
export function getCommandLineDraftReason(source: string, context: StoryCommandContext): StoryCommandReason | null {
    const live = getCommandLineReason(source, context);
    if (live) {
        return live;
    }
    const line = parseCommandLine(source);
    if (line.kind !== "command") {
        return null;
    }
    // A committed line is not on its way to anything, so its command word needs no space after it to
    // be judged.
    if (!line.def) {
        const unknown = line.issues.find(issue => issue.code === "unknownCommand");
        return unknown ? parserReason(line, unknown) : null;
    }
    const missing = missingCoreParams(line);
    if (missing.length === 0) {
        return null;
    }
    const hint = paramHintKey(missing[0]);
    const custom = customParamNameOfHint(hint);
    if (custom !== null) {
        return { key: "storyExpr.reason.missingCore" as TranslationKey, params: { token: line.token ?? "", slot: custom } };
    }
    return {
        key: "storyExpr.reason.missingCore" as TranslationKey,
        params: { token: line.token ?? "", slot: hint },
        paramHintKey: `story.paramHint.${hint}` as TranslationKey,
    };
}

/**
 * The line still needs a name its character's model was asked for and has none of - `/char` on a
 * Live2D model that defines no expressions. The slot offers nothing and nothing typed would be
 * one of the model's names, so the line says why instead of only that the slot is empty.
 *
 * Only for a model that answered: a model nobody could ask (no runtime here, still loading) has no
 * list either, and saying it has no expressions would be a guess.
 */
function emptyPuppetChannelReason(
    line: Extract<StoryCommandLine, { kind: "command" }>,
    context: StoryCommandContext,
    resolved: Readonly<Record<string, StoryCommandValue>>,
): StoryCommandReason | null {
    const missing = missingCoreParams(line)[0];
    if (!missing) {
        return null;
    }
    for (const type of paramTypes(missing)) {
        if (type.kind !== "puppetName" || type.channel !== "expression") {
            continue;
        }
        const characterId = ownerCharacterId(resolved[type.dependsOn]);
        if (!characterId || !context.puppetCharacterIds.includes(characterId) || !context.puppetByCharacterId[characterId]) {
            continue;
        }
        if (puppetChannelNames(context, characterId, type.channel).length > 0) {
            continue;
        }
        const name = context.characters.find(entry => entry.id === characterId)?.name ?? "";
        return { key: reasonKey("puppetNoExpressions"), params: { value: name } };
    }
    return null;
}

/**
 * Whether the author has stopped typing the command token.
 *
 * A trailing space is the signal: `/va` is in progress, `/va ` is a decision. Without this the row
 * would report "there is no /v command" on the first keystroke after the slash.
 */
function looksComplete(source: string): boolean {
    return source.trimEnd().length < source.length;
}

function parserReason(line: Extract<StoryCommandLine, { kind: "command" }>, issue: StoryCommandIssue): StoryCommandReason {
    const token = line.token ?? "";
    switch (issue.code) {
        case "unknownCommand": {
            // The word an author typed is often a word the catalogue still knows - the spelling they
            // stopped short on, a typo, or the name a renamed command's own description still uses.
            // Naming it is the difference between "that is not a command" and "this is".
            //
            // Spelled in the COMMAND language, like every other word an author would have to type;
            // the sentence around it is prose and follows the interface.
            const near = suggestCommandDef(issue.token);
            return near
                ? { key: reasonKey("unknownCommandNear"), params: { token: issue.token, suggestion: localizedCommandToken(near) } }
                : { key: reasonKey(issue.code), params: { token: issue.token } };
        }
        case "unknownParam":
        case "duplicateParam":
            return { key: reasonKey(issue.code), params: { token, key: issue.key } };
        case "extraPositional":
        case "badValue":
            return { key: reasonKey(issue.code), params: { token, value: issue.value } };
        case "unterminatedQuote":
            return { key: reasonKey(issue.code), params: {} };
    }
}

/** The expression language's own issues, which carry their own params. */
export function expressionReason(issue: StoryExpressionIssue): StoryCommandReason {
    const key = `storyExpr.issue.${issue.code}` as TranslationKey;
    switch (issue.code) {
        case "unexpectedToken":
            return { key, params: { text: issue.text } };
        case "unknownVariable":
        case "unknownFunction":
        // Reachable only through a surface that renders advisory issues: the command line filters
        // them out before a reason is asked for, because this one does not stop a line committing.
        case "unknownAppTagName":
            return { key, params: { name: issue.name } };
        case "unknownQualifiedVariable":
            return { key, params: { name: issue.name, scope: issue.scope } };
        case "unknownScopePrefix":
            return { key, params: { prefix: issue.prefix } };
        case "badArity":
            return { key, params: { fn: issue.fn, expected: issue.expected, received: issue.received } };
        case "unknownVisitedTarget":
            // `call` is the author's own word (`visited` / `picked`), not a translated label: it is
            // what they typed, and echoing it is what makes the message point at their line.
            return { key, params: { call: issue.call, name: issue.name } };
        case "unknownBlueprint":
        case "blueprintTakesNoArguments":
        case "ambiguousReference":
        case "blueprintShadowsFunction":
            return { key, params: { name: issue.name } };
        case "unexpectedEnd":
        case "unterminatedString":
        case "unbalancedParen":
            return { key, params: {} };
    }
}

/**
 * `token` is the verb as the author spelled it on this line - an alias included, because the message
 * quotes it back. Only {@link StoryCommandResolutionIssue} codes that several commands can raise need
 * it; the rest are about the value alone and read the same wherever they come from.
 */
function resolutionReason(issue: StoryCommandResolutionIssue, token: string): StoryCommandReason {
    switch (issue.code) {
        case "unknownAsset":
            // A slot that would have taken a set says so, or the author reads "no image named X" and
            // goes looking in the library for a row that was never going to be there.
            //
            // The kind is a word of the sentence, so it is written in the sentence's language: the raw
            // id read "没有名为「room」的 image 资产" to a Chinese author.
            return {
                key: reasonKey(issue.allowSets ? "unknownAssetOrSet" : issue.code),
                params: { value: issue.value, assetType: issue.assetType },
                wordParams: { assetType: `storyExpr.assetType.${issue.assetType}` as TranslationKey },
            };
        case "unknownCharacter":
        case "unknownScene":
        case "unknownAudioTrack":
        case "unknownLabel":
        case "unknownAppTag":
        case "unknownSurface":
        case "unknownInputAction":
        case "unknownVariable":
        case "duplicateVariable":
        case "reservedVariableName":
        case "duplicateLayer":
        case "reservedLayerName":
            return { key: reasonKey(issue.code), params: { value: issue.value } };
        case "unknownForm":
            return { key: reasonKey(issue.code), params: { value: issue.value, characterName: issue.characterName } };
        case "unknownTarget":
        case "ambiguousName":
        case "notPuppetCharacter":
            return { key: reasonKey(issue.code), params: { value: issue.value } };
        case "unsupportedParam":
            return { key: reasonKey(issue.code), params: { key: issue.key, kind: issue.kind } };
        case "unsupportedTarget":
            // Every slot that resolves a kind in order to REFUSE it raises this one code, so the
            // message has to hold for each of them. Two things make it: the sentence names the verb
            // on the line rather than assuming one, and the advice is picked by what the name turned
            // out to BE - a video and an ambience overlay answer to show / hide / play / rate, a
            // layer's front-to-back is `/layer z=`. The single message this replaced was written for
            // `/transform` alone, and told a `/front` author their layer had no transform.
            return {
                key: reasonKey(issue.kind === "layer" ? "unsupportedTargetLayer" : issue.code),
                params: { token, value: issue.value, kind: issue.kind },
            };
        case "unsupportedOption":
            return { key: reasonKey(issue.code), params: { value: issue.value, allowed: i18nStore.getTranslator().formatList([...issue.allowed], { style: "narrow" }) } };
        case "conflictingParams":
            return { key: reasonKey(issue.code), params: { keys: issue.keys.join(" / ") } };
        case "repeatTimesAndUntil":
            return { key: reasonKey(issue.code), params: {} };
        case "positionOutOfRange":
            return { key: reasonKey(issue.code), params: { value: issue.value } };
        case "offsetWithoutPosition":
            return { key: reasonKey(issue.code), params: { key: issue.key } };
        case "expressionError":
            // Report the *inner* issue directly rather than wrapping it: "no variable named gold" is
            // the whole message, and a generic "invalid expression: …" prefix adds nothing.
            return expressionReason(issue.issue);
        case "expressionNotBoolean":
            return { key: reasonKey(issue.code), params: {} };
        case "compoundWithoutTarget":
            return { key: "storyExpr.check.compoundWithoutTarget" as TranslationKey, params: {} };
        case "expressionTypeMismatch":
            // `variable`, not `value`: the variable is what holds a declared type. The message used to
            // fill that role with the expression source and read back as a contradiction
            // (`This produces string, but "upper("a")" holds number.`).
            return {
                key: reasonKey(issue.code),
                params: { variable: issue.variable, expected: issue.expected, received: issue.received },
                valueTypeParams: ["expected", "received"],
            };
    }
}
