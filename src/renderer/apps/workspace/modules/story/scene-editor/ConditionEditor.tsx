/**
 * Shared editor for a story control-flow condition (`StoryConditionRef`). Three tiers, in order of
 * how much they let the author say:
 *  - "Expression": type a boolean expression against declared variables (`gold >= 100 && !met`). The
 *    general case, and the same thing `/if` writes from the command line — so a condition typed as a
 *    command and one built here are the same object, and each can edit the other's work.
 *  - "Variable": pick a declared scene/saved/persistent variable, an operator, and (when comparing) a
 *    value. Strictly less expressive than an expression, kept because dropdowns are discoverable in a
 *    way a syntax is not. Scope is inferred from the chosen variable — the author never picks a scope.
 *  - "Graph": bind a Story Action Blueprint (owner `storyAction`, mode `condition`) whose boolean
 *    Return Value is evaluated each time the branch is tested. The graph is created lazily on open and
 *    removed again when the author switches away, so its lifecycle matches variable evaluation.
 *    Internal ids are never shown to the author.
 *
 * The tiers only ever change on an explicit switch. That is not a nicety: before expressions had a
 * tier here, an `expression` condition fell through to "Variable", rendered as a *blank* variable
 * condition, and the first edit overwrote it — so opening the inspector on `/if gold >= 100` silently
 * destroyed it. Any future fourth kind must add a case to {@link conditionKindOf} for the same reason.
 */

import { useEffect, useMemo, useState } from "react";
import type {
    StoryConditionRef,
    StoryDocument,
    StoryLiteralValue,
    StorySceneId,
    StoryVariableRef,
    StoryVariableValueType,
} from "@shared/types/story";
import { formatStoryLiteral } from "@shared/types/story";
import type { TranslationKey, Translator } from "@shared/i18n";
import type { StoryExpressionIssue, StoryExpressionScope } from "@shared/utils/storyExpressionParser";
import { createStoryExpressionScope, parseStoryExpression } from "@shared/utils/storyExpressionParser";
import { Input, Select, Switch, type SelectOption } from "@/lib/components/elements";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { useWorkspace } from "@/apps/workspace/context";
import { useTranslation } from "@/lib/i18n";
import { formatBlueprintValueTypeLabel } from "@/lib/ui-editor/blueprint-nodes/structTypeLabels";
import { Services } from "@/lib/workspace/services/services";
import { AppTagService } from "@/lib/workspace/services/appTag/AppTagService";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import { useOpenBlueprintTarget } from "@/apps/workspace/modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { StoryActionBlueprintPreviewCard } from "./StoryActionBlueprintPreviewCard";
import type { BlueprintOpenOptions } from "@/apps/workspace/modules/blueprint-lite/hooks/useOpenBlueprintTarget";
import { choiceOptionRefs, valueBlueprintRefs } from "./storyCommandContext";
import { expressionReason } from "./storyCommandReason";
import {
    collectStoryVariableOptions,
    type PersistentVariableOption,
    type SavedVariableOption,
    type StoryVariableOption,
} from "./storyInterpolation";

type ConditionKind = "expression" | "variable" | "blueprint";

type VariableCondition = Extract<StoryConditionRef, { kind: "variable" }>;

type ConditionOperator = VariableCondition["operator"];

/**
 * The expression each comparing operator is the picker's spelling of.
 *
 * One table rather than a chain of ternaries because it answers both questions the tiers ask: which
 * operators take a value at all (the keys), and what the same test reads as once it is written out
 * (the values, used when the author switches to the expression tier). `isTrue`, `isFalse` and
 * `exists` are absent because none of them compares against anything.
 */
const CONDITION_OPERATOR_SYMBOLS: Partial<Record<ConditionOperator, string>> = {
    equals: "==",
    notEquals: "!=",
    greaterThan: ">",
    greaterOrEqual: ">=",
    lessThan: "<",
    lessOrEqual: "<=",
};

const CONDITION_OPERATORS_WITH_VALUE = new Set<ConditionOperator>(
    Object.keys(CONDITION_OPERATOR_SYMBOLS) as ConditionOperator[],
);

/** Every operator the picker knows, in the order it lists them. */
const ALL_OPERATORS: readonly ConditionOperator[] = [
    "isTrue",
    "isFalse",
    "equals",
    "notEquals",
    "greaterThan",
    "greaterOrEqual",
    "lessThan",
    "lessOrEqual",
    "exists",
];

/**
 * The operators the picker offers for a variable of this type, the first being the one a freshly
 * chosen variable starts on.
 *
 * A boolean has two values, so it is tested for one of them. "Equals true" is the same test spelled
 * longer, and listing both put four ways to ask one question in front of the author. "Is set" stays:
 * a flag declared without a default holds nothing until a row assigns it, and neither "is true" nor
 * "is false" holds for it then.
 *
 * Every other type is compared against a value. "Is true" and "is false" are not offered for them:
 * both test for the boolean itself (`=== true`), which no number, string or object ever is, so for
 * those types they could only answer no. Thresholds apply to numbers and strings; `json` compares by
 * shape, and ordering it would answer through a numeric coercion of an object, which is `false` for
 * every pair.
 *
 * `undefined` - no variable chosen, or one that no longer resolves - offers everything, because
 * nothing is known about what the condition can mean.
 */
function operatorsForType(valueType: StoryVariableValueType | undefined): readonly ConditionOperator[] {
    switch (valueType) {
        case "boolean":
            return ["isTrue", "isFalse", "exists"];
        case "number":
        case "string":
            return ["equals", "notEquals", "greaterThan", "greaterOrEqual", "lessThan", "lessOrEqual", "exists"];
        case "json":
            return ["equals", "notEquals", "exists"];
        default:
            return ALL_OPERATORS;
    }
}

/**
 * What the operator dropdown lists for a variable of this type, in listing order.
 *
 * The stored operator is always among them, even where the type says otherwise: a condition written
 * before the variable was retyped, or before the picker stopped offering that operator for the type,
 * still means what it says and still runs as it did - and a dropdown that cannot show its own value
 * reads as empty.
 */
export function listedConditionOperators(
    valueType: StoryVariableValueType | undefined,
    stored: ConditionOperator,
): ConditionOperator[] {
    const offered = operatorsForType(valueType);
    return ALL_OPERATORS.filter(operator => offered.includes(operator) || operator === stored);
}

/** The operator a condition starts on once a variable of this type is chosen. */
export function initialConditionOperator(valueType: StoryVariableValueType): ConditionOperator {
    return operatorsForType(valueType)[0];
}


const DEFAULT_VARIABLE_CONDITION: VariableCondition = {
    kind: "variable",
    target: { scope: "scene", variableId: "" },
    operator: "isTrue",
};

/**
 * An empty expression condition — `invalid` until the author types something that parses.
 *
 * Exported because a `/repeat until` loop needs a value that means "conditional form, condition not
 * written yet": dropping the field instead would turn the row back into a counted loop, which is a
 * different construct, chosen silently.
 */
export const EMPTY_EXPRESSION_CONDITION: StoryConditionRef = {
    kind: "expression",
    expression: { source: "", ast: { kind: "invalid", source: "" } },
};

/**
 * Which tier a stored condition belongs to.
 *
 * Total over `StoryConditionRef["kind"]` on purpose. The previous form of this was a ternary that
 * treated everything not `blueprint` as `variable`, which is how an expression condition ended up
 * being rendered — and then overwritten — as a blank variable condition.
 */
export function conditionKindOf(value: StoryConditionRef | undefined): ConditionKind {
    switch (value?.kind) {
        case "blueprint":
            return "blueprint";
        case "expression":
            return "expression";
        case "variable":
            return "variable";
        default:
            // A brand-new condition. Expressions are the general tier and what `/if` produces, so a
            // condition created here starts in the same place a condition created by typing does.
            return "expression";
    }
}

/**
 * Read the project registry's variables - BOTH project scopes - and keep them live.
 *
 * Saved variables belong here for exactly the reason persistent ones do: the registry is a first-class
 * declaration site with no story row behind it, so a picker that reads only the document offers a
 * strictly smaller list than the command line accepts, and the author cannot select a variable a
 * typed `/if` resolves happily.
 */
function useProjectVariables(): { saved: SavedVariableOption[]; persistent: PersistentVariableOption[] } {
    const { context, isInitialized } = useWorkspace();
    const [variables, setVariables] = useState<{ saved: SavedVariableOption[]; persistent: PersistentVariableOption[] }>(
        { saved: [], persistent: [] },
    );
    useEffect(() => {
        if (!context || !isInitialized) return;
        const service = context.services.get<LocalBlueprintService>(Services.LocalBlueprint);
        // One state object, so a re-read cannot briefly pair the new saved list with the old
        // persistent one and re-render the picker against a list that never existed.
        const read = () =>
            setVariables({
                saved: service.listSavedVariables().map(variable => ({
                    id: variable.id,
                    name: variable.name,
                    valueType: (variable.valueType as StoryVariableValueType) ?? "string",
                })),
                persistent: service.listPersistentVariables().map(variable => ({
                    storageKey: variable.storageKey,
                    name: variable.name,
                    valueType: (variable.valueType as StoryVariableValueType) ?? "string",
                })),
            });
        read();
        return service.onBlueprintHistoryChanged(read);
    }, [context, isInitialized]);
    return variables;
}

function flattenVariables(options: {
    scene: StoryVariableOption[];
    saved: StoryVariableOption[];
    persistent: StoryVariableOption[];
}) {
    return [
        ...options.scene.map(v => ({ key: `scene:${v.id}`, scope: "scene" as const, id: v.id, name: v.name, valueType: v.valueType })),
        ...options.saved.map(v => ({ key: `saved:${v.id}`, scope: "saved" as const, id: v.id, name: v.name, valueType: v.valueType })),
        ...options.persistent.map(v => ({ key: `persistent:${v.id}`, scope: "persistent" as const, id: v.id, name: v.name, valueType: v.valueType })),
    ];
}

function variableRefKey(ref: StoryVariableRef): string {
    return `${ref.scope}:${ref.variableId}`;
}

function makeVariableRef(scope: "scene" | "saved" | "persistent", id: string): StoryVariableRef {
    return { scope, variableId: id };
}

export function ConditionEditor(props: {
    document: StoryDocument;
    sceneId: StorySceneId;
    value: StoryConditionRef | undefined;
    onChange: (condition: StoryConditionRef | undefined) => void;
    /** Menu z-index for portalled Select menus (popover contexts need a high value). */
    menuZIndex?: number;
    menuDataAttributes?: Record<`data-${string}`, string>;
    /** Called right before navigating to the blueprint editor, so the caller can commit/close. */
    onBeforeOpenBlueprint?: () => void;
}) {
    const { t } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    const openBlueprint = useOpenBlueprintTarget();
    const kindOptions: SelectOption[] = useMemo(() => [
        // Expression leads: it is the general tier, the one `/if` writes, and the only one that can
        // express "gold >= 100 && !met" at all.
        { value: "expression", label: t("story.condition.kindExpression") },
        { value: "variable", label: t("story.interpolation.kindVariable") },
        { value: "blueprint", label: t("story.condition.kindGraph") },
    ], [t]);
    const allOperatorOptions: SelectOption[] = useMemo(() => [
        { value: "isTrue", label: t("story.condition.opIsTrue") },
        { value: "isFalse", label: t("story.condition.opIsFalse") },
        { value: "equals", label: t("story.condition.opEquals") },
        { value: "notEquals", label: t("story.condition.opNotEquals") },
        // The four thresholds sit between the two matches and "is set", which is the order they are
        // reached for in practice and keeps the two value-taking groups together.
        { value: "greaterThan", label: t("story.condition.opGreaterThan") },
        { value: "greaterOrEqual", label: t("story.condition.opGreaterOrEqual") },
        { value: "lessThan", label: t("story.condition.opLessThan") },
        { value: "lessOrEqual", label: t("story.condition.opLessOrEqual") },
        { value: "exists", label: t("story.condition.opExists") },
    ], [t]);
    const appTagService = useMemo(
        () => (context && isInitialized ? context.services.get<AppTagService>(Services.AppTags) : null),
        [context, isInitialized],
    );
    const blueprintService = useMemo(
        () => (context && isInitialized ? context.services.get<LocalBlueprintService>(Services.LocalBlueprint) : null),
        [context, isInitialized],
    );
    const projectVariables = useProjectVariables();
    const variableOptions = useMemo(
        () => collectStoryVariableOptions(
            props.document,
            props.sceneId,
            projectVariables.persistent,
            projectVariables.saved,
        ),
        [props.document, props.sceneId, projectVariables],
    );
    const allVariables = useMemo(() => flattenVariables(variableOptions), [variableOptions]);

    const kind = conditionKindOf(props.value);
    const variableValue: VariableCondition = props.value?.kind === "variable" ? props.value : DEFAULT_VARIABLE_CONDITION;
    const blueprintId = props.value?.kind === "blueprint" ? props.value.blueprintId : "";
    const expressionSource = props.value?.kind === "expression" ? props.value.expression.source : "";

    /**
     * The scope an expression's identifiers resolve through — the same three variable scopes and same
     * precedence, plus the three name tables that are not variables: scenes for `visited(…)`, choice
     * options for `picked(…)`, and value blueprints for a call.
     *
     * Built from the same collectors `buildStoryCommandContext` uses, so a name that resolves in this
     * panel resolves identically on the command line. A panel with its own smaller table would let an
     * author write `visited(序章)` in one surface and be told it does not exist in the other.
     */
    const expressionScope = useMemo(
        () => createStoryExpressionScope(
            allVariables.map(option => ({ name: option.name, ref: makeVariableRef(option.scope, option.id) })),
            {
                scenes: Object.values(props.document.scenes ?? {}).map(scene => ({ id: scene.id, name: scene.name })),
                options: choiceOptionRefs(props.document),
                blueprints: valueBlueprintRefs(blueprintService?.getBlueprintDocument()),
                // Stored names, release included and untranslated: `AppTag == "…"` is compared as a
                // string inside the shipped game, which has no catalogue. Omitted rather than empty
                // when no project is open - see `hasAppTagName` on the scope for why the two differ.
                ...(appTagService ? { appTags: appTagService.listTags() } : {}),
            },
        ),
        [allVariables, appTagService, blueprintService, props.document],
    );

    /** The chosen variable's declared type, or `undefined` when none is chosen or it no longer resolves. */
    const resolvedValueType: StoryVariableValueType | undefined =
        allVariables.find(option => variableRefKey(variableValue.target) === option.key)?.valueType;
    const currentValueType: StoryVariableValueType = resolvedValueType ?? "string";

    /** The operators this variable can take, plus the stored one (see {@link listedConditionOperators}). */
    const operatorOptions = useMemo(() => {
        const listed = listedConditionOperators(resolvedValueType, variableValue.operator);
        return allOperatorOptions.filter(option => listed.includes(option.value as ConditionOperator));
    }, [allOperatorOptions, resolvedValueType, variableValue.operator]);

    const setKind = async (nextKind: ConditionKind) => {
        if (nextKind === kind) {
            return;
        }
        // Leaving the graph tier deletes the graph, and the graph lives in the blueprint store, out of
        // reach of this scene's undo. One slip in the dropdown used to throw away an authored graph,
        // so a graph with anything in it asks first; an untouched one goes quietly.
        if (blueprintId && blueprintService && storyBlueprintHasContent(blueprintService, blueprintId)) {
            const ui = context?.services.get<UIService>(Services.UI);
            const confirmed = ui
                ? await ui.showConfirm(t("storyInspector.condition.discardGraph"), t("storyInspector.condition.discardGraphDetail"))
                : false;
            if (!confirmed) {
                return;
            }
        }
        if (nextKind === "blueprint") {
            // Do NOT create the blueprint here — creating mutates the document and re-renders the row,
            // dropping this uncommitted switch. It is created lazily on open (mirrors interpolation).
            props.onChange({ kind: "blueprint", blueprintId: "" });
            return;
        }
        // Leaving the graph tier: drop the now-unused condition blueprint so it does not linger.
        if (blueprintId) {
            blueprintService?.removeStoryActionBlueprint(blueprintId);
        }
        if (nextKind === "expression") {
            // Switching from the variable picker carries the comparison across rather than blanking
            // the field: the author asked for "the same test, as text", not for a fresh start.
            props.onChange(
                kind === "variable"
                    ? expressionFromVariableCondition(variableValue, allVariables, expressionScope)
                    : EMPTY_EXPRESSION_CONDITION,
            );
            return;
        }
        props.onChange(DEFAULT_VARIABLE_CONDITION);
    };

    const setExpressionSource = (source: string) => {
        // Re-parsed on every keystroke. Cheap (the language is tiny), and it means the stored tree is
        // never out of step with the text beside it — the invariant the compiler leans on.
        props.onChange({ kind: "expression", expression: parseStoryExpression(source, expressionScope).expression });
    };

    const setVariableByKey = (key: string) => {
        const option = allVariables.find(v => v.key === key);
        if (!option) return;
        const target = makeVariableRef(option.scope, option.id);
        if (option.valueType === resolvedValueType) {
            // Another variable of the same type: the test the author built still reads the same.
            props.onChange({ ...variableValue, target });
            return;
        }
        // A different type asks a different question, so the comparison starts over on that type's
        // first operator rather than keeping one its picker does not list (a boolean's "is true" on a
        // number) or a value of the wrong type.
        props.onChange({ kind: "variable", target, operator: initialConditionOperator(option.valueType) });
    };

    const openEditor = (options?: BlueprintOpenOptions) => {
        let id = blueprintId;
        if (!id) {
            id = blueprintService?.ensureStoryActionBlueprint({ mode: "condition" }) ?? "";
            props.onChange({ kind: "blueprint", blueprintId: id });
        }
        if (!id) {
            return;
        }
        props.onBeforeOpenBlueprint?.();
        openBlueprint({ blueprintId: id, ownerKind: "storyAction", title: t("story.condition.title") }, options);
    };

    const variableSelectOptions: SelectOption[] = allVariables.length
        ? allVariables.map(option => ({
            value: option.key,
            label: option.name,
            // The type names the variables panel uses, so a variable is the same kind of thing in both
            // places. A registry entry is read from disk, so its type is only as good as the file: one
            // no catalogue names is shown as it is spelled.
            secondaryLabel: formatBlueprintValueTypeLabel(option.valueType, t, "option"),
        }))
        : [{ value: "", label: t("story.interpolation.noVariables") }];

    const showValueField = CONDITION_OPERATORS_WITH_VALUE.has(variableValue.operator);

    return (
        // The one place an author writes an expression by hand, wherever it is hosted from - the
        // inspector, the popover on a row. `F1` in it asks about expressions, not about the row.
        <div className="flex flex-col gap-2" data-help-topic="storyExpressions">
            <Select
                options={kindOptions}
                value={kind}
                onChange={value => void setKind(value as ConditionKind)}
                size="sm"
                fullWidth
                portalMenu
                menuZIndex={props.menuZIndex}
                menuDataAttributes={props.menuDataAttributes}
            />
            {kind === "expression" ? (
                <ConditionExpressionField
                    source={expressionSource}
                    scope={expressionScope}
                    variableNames={allVariables.map(option => option.name)}
                    onChange={setExpressionSource}
                />
            ) : kind === "variable" ? (
                <>
                    <Select
                        options={variableSelectOptions}
                        value={variableRefKey(variableValue.target)}
                        onChange={value => setVariableByKey(String(value))}
                        placeholder={t("story.interpolation.selectVariable")}
                        size="sm"
                        fullWidth
                        portalMenu
                        menuZIndex={props.menuZIndex}
                        menuDataAttributes={props.menuDataAttributes}
                    />
                    <Select
                        options={operatorOptions}
                        value={variableValue.operator}
                        onChange={value =>
                            props.onChange({ ...variableValue, operator: value as VariableCondition["operator"] })
                        }
                        size="sm"
                        fullWidth
                        portalMenu
                        menuZIndex={props.menuZIndex}
                        menuDataAttributes={props.menuDataAttributes}
                    />
                    {showValueField ? (
                        <ConditionValueField
                            valueType={currentValueType}
                            value={variableValue.value ?? ""}
                            onChange={next => props.onChange({ ...variableValue, value: next })}
                        />
                    ) : null}
                </>
            ) : (
                <StoryActionBlueprintPreviewCard
                    blueprintId={blueprintId}
                    onOpen={openEditor}
                    variant="detailed"
                    ariaLabel={blueprintId ? t("story.condition.openGraphAria") : t("story.condition.createGraphAria")}
                />
            )}
        </div>
    );
}

/**
 * The expression tier: a text field that re-parses as you type, plus the first thing that went wrong.
 *
 * Errors are shown but never block editing — a half-typed `gold >` is an ordinary intermediate state,
 * not a mistake, so it earns a quiet note rather than a red field. What it does not do is let a
 * non-boolean through silently: a condition that is not a comparison is almost always unfinished, the
 * same rule `/if` applies, so it says so.
 */
function issueText(issue: StoryExpressionIssue, t: Translator["t"]): string {
    const reason = expressionReason(issue);
    return t(reason.key, reason.params);
}

function ConditionExpressionField(props: {
    source: string;
    scope: StoryExpressionScope;
    variableNames: readonly string[];
    onChange: (source: string) => void;
}) {
    const { t, formatList } = useTranslation();
    const parsed = useMemo(() => parseStoryExpression(props.source, props.scope), [props.scope, props.source]);
    const problem = props.source.trim() === ""
        ? null
        : parsed.issues[0]
            ? issueText(parsed.issues[0], t)
            : null;

    return (
        <div className="flex flex-col gap-1">
            <Input
                value={props.source}
                onChange={event => props.onChange(event.target.value)}
                placeholder={t("story.condition.expressionPlaceholder")}
                size="sm"
                fullWidth
                className="font-mono"
            />
            {problem ? (
                <p className="text-2xs text-warning">{problem}</p>
            ) : (
                /* With no error there is still something worth saying: which names are in scope. That
                   is the one thing a text field cannot show and a dropdown gets for free. */
                <p className="truncate text-2xs text-fg-subtle">
                    {props.variableNames.length
                        ? t("story.condition.expressionVariables", { names: formatList(props.variableNames.slice(0, 6), { style: "narrow" }) })
                        : t("story.interpolation.noVariables")}
                </p>
            )}
        </div>
    );
}

/**
 * Rewrite a variable-picker condition as the expression text that means the same thing, so switching
 * tiers keeps the author's work instead of blanking the field.
 *
 * Falls back to an empty expression when the picker was never filled in — there is no honest text for
 * "no variable chosen", and inventing one would put a broken expression in front of the author.
 */
function expressionFromVariableCondition(
    condition: VariableCondition,
    variables: readonly { key: string; name: string }[],
    scope: StoryExpressionScope,
): StoryConditionRef {
    const name = variables.find(option => option.key === variableRefKey(condition.target))?.name;
    if (!name) {
        return EMPTY_EXPRESSION_CONDITION;
    }
    const literal = formatStoryLiteral(condition.value ?? null);
    const comparison = CONDITION_OPERATOR_SYMBOLS[condition.operator];
    const source =
        condition.operator === "isTrue" ? name
            : condition.operator === "isFalse" ? `!${name}`
                : comparison ? `${name} ${comparison} ${literal}`
                    : `${name} != null`;
    return { kind: "expression", expression: parseStoryExpression(source, scope).expression };
}

/** Value input whose control matches the compared variable's declared type. */
function ConditionValueField(props: {
    valueType: StoryVariableValueType;
    value: StoryLiteralValue;
    onChange: (value: StoryLiteralValue) => void;
}) {
    const { t } = useTranslation();
    if (props.valueType === "boolean") {
        return (
            <label className="flex items-center gap-2 text-sm text-fg-muted">
                <Switch checked={props.value === true} onCheckedChange={checked => props.onChange(checked)} />
                <span>{props.value === true ? t("story.condition.valueTrue") : t("story.condition.valueFalse")}</span>
            </label>
        );
    }
    if (props.valueType === "number") {
        // A draft field like every other number in the inspector. The native number input this
        // replaces wrote 0 the moment it was emptied and would not hold a lone "-", so a value could
        // be neither cleared to retype nor started negative.
        return (
            <NumericDraftEnhancedInput
                size="sm"
                type="text"
                inputMode="decimal"
                committedDisplay={typeof props.value === "number" ? String(props.value) : ""}
                placeholder="0"
                onFiniteNumber={props.onChange}
                onEmpty={() => props.onChange(0)}
                popoverWhenNarrow={false}
            />
        );
    }
    return (
        <Input
            size="sm"
            fullWidth
            value={String(props.value ?? "")}
            placeholder={t("story.condition.valuePlaceholder")}
            onChange={event => props.onChange(event.target.value)}
        />
    );
}

/**
 * Whether a condition's graph holds more than the call head it was created with. The head is the
 * one node every new story blueprint starts from; anything past it - another node, an edge, a
 * function - is something the author built.
 */
function storyBlueprintHasContent(service: LocalBlueprintService, blueprintId: string): boolean {
    const realId = service.getStoryActionBlueprintId(blueprintId);
    const blueprint = realId ? service.getBlueprintDocument().blueprints[realId] : undefined;
    if (!blueprint) {
        return false;
    }
    if (Object.keys(blueprint.graphs.functions ?? {}).length > 0) {
        return true;
    }
    let nodes = 0;
    for (const layer of Object.values(blueprint.graphs.events ?? {})) {
        const graph = layer.graph;
        nodes += Object.keys(graph?.nodes ?? {}).length;
        if ((graph?.edges?.length ?? 0) > 0) {
            return true;
        }
    }
    return nodes > 1;
}
