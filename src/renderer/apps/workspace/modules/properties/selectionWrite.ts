import type { UIElement } from "@shared/types/ui-editor/document";
import type {
    AppearanceModel,
    AppearancePropertyGroup,
    AppearanceRowValue,
    AppearanceValueRow,
    AppearanceVariant,
} from "@shared/types/ui-editor/appearance";
import { isUsableAppearanceModel } from "@/lib/ui-editor/widget-modules/shared/appearance/initialAppearanceModel";

/**
 * Carrying one inspector write from the element it was made on to the others in the selection.
 *
 * What an inspector hands the document is wider than what the author touched: a font size arrives with
 * the whole appearance model it sits in, and some widgets send every prop they have. Written as it is
 * to the other elements, that replaces their colours, states and fills with those of the first one. So
 * the write is compared with what the element held before it, and only what moved is applied to what
 * each other element holds.
 */

type Json = Record<string, unknown>;

/**
 * What the write about to be made is about, when its field showed that the selection differs there.
 *
 * Comparing the write with what the first element held cannot tell: choosing the very value that one
 * already has moves nothing on it, and is still an answer for all of them.
 */
export type SelectionTouched =
    /** A value read off the element's own fields. */
    | { kind: "value"; read: (element: UIElement) => unknown }
    /** Properties of an appearance, in one variant: their default rows, or their rows for a single state. */
    | { kind: "rows"; variantId: string; keys: readonly string[]; state: string | null };

export type SelectionTouch = {
    /** Holds for the writes made right after it, in the same turn. */
    set(touched: SelectionTouched): void;
    current(): SelectionTouched | null;
};

export function createSelectionTouch(): SelectionTouch {
    let held: SelectionTouched | null = null;
    return {
        set: touched => {
            held = touched;
            queueMicrotask(() => {
                if (held === touched) held = null;
            });
        },
        current: () => held,
    };
}

function isRecord(value: unknown): value is Json {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function same(a: unknown, b: unknown): boolean {
    return a === b || JSON.stringify(a) === JSON.stringify(b);
}

/** Two records of one shape: a gradient's fields mean nothing in a picture fill. */
function sameShape(a: Json, b: Json): boolean {
    return a.kind === b.kind && a.type === b.type;
}

/** A copy without the fields that name one of `partIds`. */
function copyWithoutParts(value: unknown, partIds: ReadonlySet<string>): unknown {
    if (Array.isArray(value)) {
        return value.map(item => copyWithoutParts(item, partIds));
    }
    if (!isRecord(value)) {
        return value;
    }
    return Object.fromEntries(
        Object.entries(value)
            .filter(([, item]) => typeof item !== "string" || !partIds.has(item))
            .map(([key, item]) => [key, copyWithoutParts(item, partIds)]),
    );
}

/**
 * `target` with the difference between `before` and `after` made to it.
 *
 * `partIds` are the elements inside the one the write was made on. A slider that has just been given
 * its track names it by id, and that track is not a part of any other slider.
 */
export function applyChange(before: unknown, after: unknown, target: unknown, partIds: ReadonlySet<string>): unknown {
    if (same(before, after) || (typeof after === "string" && partIds.has(after))) {
        return target;
    }
    // A record the element did not have yet is added to what the other one has, which may be more.
    const start = before ?? {};
    if (isRecord(start) && isRecord(after) && isRecord(target) && sameShape(after, target) && (before == null || sameShape(start, after))) {
        const next: Json = { ...target };
        for (const key of new Set([...Object.keys(start), ...Object.keys(after)])) {
            if (same(start[key], after[key])) {
                continue;
            }
            const value = applyChange(start[key], after[key], target[key], partIds);
            if (value === undefined) {
                delete next[key];
            } else {
                next[key] = value;
            }
        }
        return next;
    }
    return copyWithoutParts(after, partIds);
}

const conditionKey = (row: AppearanceValueRow): string => {
    const conditions = row.conditions;
    return !conditions || Object.keys(conditions).length === 0 ? "" : JSON.stringify(conditions);
};

const rowFor = (group: AppearancePropertyGroup, key: string) => group.rows.find(row => conditionKey(row) === key);
const groupFor = (variant: AppearanceVariant, key: string) => variant.propertyGroups.find(group => group.key === key);

/** The value an element paints from when its appearance has no row for `key`. */
function flatValue(props: Json, key: string): unknown {
    return props[key] ?? (isRecord(props.effects) ? props.effects[key] : undefined);
}

function applyGroupChange(
    before: AppearancePropertyGroup,
    after: AppearancePropertyGroup,
    variant: AppearanceVariant,
    props: Json,
    partIds: ReadonlySet<string>,
): void {
    if (same(before, after)) {
        return;
    }
    let target = groupFor(variant, after.key);
    if (!target) {
        const own = flatValue(props, after.key);
        target = { key: after.key, rows: own === undefined ? [] : [{ conditions: null, value: own }] } as AppearancePropertyGroup;
        variant.propertyGroups.push(target);
    }
    const primaryDefault = rowFor(before, "")?.value;
    for (const row of after.rows) {
        const key = conditionKey(row);
        const previous = rowFor(before, key);
        if (previous && same(previous.value, row.value)) {
            continue;
        }
        const own = rowFor(target, key);
        const start = previous ? previous.value : primaryDefault;
        // A state just added starts as a copy of the default, here as on the element it was added to.
        const value = applyChange(start, row.value, (own ?? rowFor(target, ""))?.value, partIds);
        const written = (value === undefined ? row.value : value) as AppearanceRowValue;
        if (own) {
            own.value = written;
        } else {
            target.rows.push({ ...row, value: written });
        }
    }
    const kept = new Set(after.rows.map(conditionKey));
    const removed = new Set(before.rows.map(conditionKey).filter(key => !kept.has(key)));
    target.rows = target.rows.filter(row => !removed.has(conditionKey(row)));
    if (!same(before.transition, after.transition)) {
        if (after.transition === undefined) {
            delete target.transition;
        } else {
            target.transition = after.transition;
        }
    }
    if (!rowFor(target, "")) {
        // A property with no default row cannot be drawn or edited; it goes on following the props.
        variant.propertyGroups = variant.propertyGroups.filter(group => group !== target);
    }
}

function applyAppearanceChange(
    before: AppearanceModel,
    after: AppearanceModel,
    target: AppearanceModel,
    props: Json,
    partIds: ReadonlySet<string>,
): AppearanceModel {
    const next = structuredClone(target);
    const defaultOf = (model: AppearanceModel) =>
        model.variants.find(variant => variant.id === model.defaultVariantId) ?? model.variants[0];
    const beforeDefault = defaultOf(before);
    const targetDefault = defaultOf(next);
    for (const variant of after.variants) {
        const known = before.variants.find(item => item.id === variant.id);
        const previous = known ?? beforeDefault;
        if (known && same(known, variant)) {
            continue;
        }
        let own = known === beforeDefault ? targetDefault : next.variants.find(item => item.id === variant.id);
        if (!own) {
            own = { ...structuredClone(targetDefault), id: variant.id, name: variant.name };
            next.variants.push(own);
        } else if (known && known.name !== variant.name) {
            own.name = variant.name;
        }
        for (const group of variant.propertyGroups) {
            const old = groupFor(previous, group.key);
            // One the model did not have before was filled in from this element's own props.
            if (old) {
                applyGroupChange(old, group, own, props, partIds);
            }
        }
    }
    for (const variant of before.variants) {
        if (variant !== beforeDefault && !after.variants.some(item => item.id === variant.id)) {
            next.variants = next.variants.filter(item => item === targetDefault || item.id !== variant.id);
        }
    }
    if (before.defaultVariantId !== after.defaultVariantId && next.variants.some(item => item.id === after.defaultVariantId)) {
        next.defaultVariantId = after.defaultVariantId;
    }
    return next;
}

/** The parts of an element a value may be read from. An appearance is compared by its rows instead. */
const READ_FROM = ["props", "extra", "animation", "navigation"] as const;

/** Every place `a` and `b` hold differently, as paths; two records of one shape are looked into. */
function differingPaths(a: unknown, b: unknown, path: readonly string[] = []): string[][] {
    if (same(a, b)) {
        return [];
    }
    if (!isRecord(a) || !isRecord(b) || !sameShape(a, b)) {
        return [[...path]];
    }
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
        .filter(key => !(path.length === 1 && path[0] === "props" && key === "appearance"))
        .flatMap(key => differingPaths(a[key], b[key], [...path, key]));
}

function valueAt(root: unknown, path: readonly string[]): unknown {
    return path.reduce<unknown>((at, key) => (isRecord(at) ? at[key] : undefined), root);
}

function withValueAt(root: Json, [key, ...rest]: readonly string[], value: unknown): Json {
    if (key === undefined) {
        return root;
    }
    const next = { ...root };
    if (rest.length > 0) {
        next[key] = withValueAt(isRecord(root[key]) ? root[key] : {}, rest, value);
    } else if (value === undefined) {
        delete next[key];
    } else {
        next[key] = value;
    }
    return next;
}

/** Differs from every value a row can hold, so the row it stands in counts as moved. */
const UNSETTLED = "\u0000unsettled";

function withRowsUnsettled(model: AppearanceModel, { variantId, keys, state }: Extract<SelectionTouched, { kind: "rows" }>): AppearanceModel {
    const next = structuredClone(model);
    let variant = next.variants.find(item => item.id === variantId);
    if (!variant) {
        // The state gets its variant with this write, as a copy of the default one.
        const resting = next.variants.find(item => item.id === next.defaultVariantId) ?? next.variants[0];
        variant = { ...structuredClone(resting), id: variantId };
        next.variants.push(variant);
    }
    const conditions = state === null ? null : { [state]: true };
    for (const key of keys) {
        const group = groupFor(variant, key);
        if (!group) {
            continue;
        }
        const row = rowFor(group, conditionKey({ conditions } as AppearanceValueRow));
        if (row) {
            row.value = UNSETTLED;
        } else {
            group.rows.push({ conditions, value: UNSETTLED } as AppearanceValueRow);
        }
    }
    return next;
}

/**
 * `before`, the element a write is made on, as it has to look for the write to count as a change for
 * `other`: where the two differ in what was touched, it holds what `other` does.
 */
export function beforeTouched(before: UIElement, other: UIElement, touched: SelectionTouched): UIElement {
    if (touched.kind === "rows") {
        const own = (before.props ?? {}) as Json;
        const model = own.appearance as AppearanceModel | null | undefined;
        if (!isUsableAppearanceModel(model)) {
            return before;
        }
        const props: Json = { ...own, appearance: withRowsUnsettled(model, touched) };
        // A widget that keeps a property beside its appearance as well writes both.
        for (const key of touched.keys) {
            if (key in own) {
                props[key] = (other.props as Json | undefined)?.[key];
            }
        }
        return { ...before, props } as UIElement;
    }
    const shown = touched.read(before);
    let next = before as unknown as Json;
    for (const part of READ_FROM) {
        for (const path of differingPaths(before[part] ?? {}, other[part] ?? {}, [part])) {
            const value = valueAt(other, path);
            // Only what the field reads: the rest of what differs is not what the author answered for.
            if (!same(touched.read(withValueAt(before as unknown as Json, path, value) as unknown as UIElement), shown)) {
                next = withValueAt(next, path, value);
            }
        }
    }
    return next as unknown as UIElement;
}

/** The default rows that moved, for an element that has no appearance and is painted from its props. */
function movedDefaultRows(before: AppearanceModel, after: AppearanceModel): [string, unknown][] {
    const variantOf = (model: AppearanceModel) => model.variants.find(item => item.id === model.defaultVariantId);
    const old = variantOf(before);
    return (variantOf(after)?.propertyGroups ?? []).flatMap((group): [string, unknown][] => {
        const was = old && groupFor(old, group.key);
        const value = rowFor(group, "")?.value;
        return was && value !== undefined && !same(rowFor(was, "")?.value, value) ? [[group.key, value]] : [];
    });
}

/**
 * The patch that makes `patch`, a write to an element holding `before`, on an element holding `target`.
 * Empty when nothing the write moved concerns it.
 */
export function patchForOtherElement(
    before: Json,
    patch: Json,
    target: Json,
    partIds: ReadonlySet<string>,
): Json {
    const next: Json = {};
    const { appearance, ...rest } = patch;
    for (const [key, value] of Object.entries(rest)) {
        if (same(before[key], value)) {
            continue;
        }
        const own = applyChange(before[key], value, target[key], partIds);
        if (!same(own, target[key])) {
            next[key] = own;
        }
    }
    const moved = !same(before.appearance, appearance);
    // Not moved, a row may still have to follow a prop: the value chosen was the first element's own.
    if (!("appearance" in patch) || (!moved && Object.keys(next).length === 0)) {
        return next;
    }
    const was = before.appearance as AppearanceModel | null | undefined;
    const now = appearance as AppearanceModel | null | undefined;
    const own = target.appearance as AppearanceModel | null | undefined;
    if (!isUsableAppearanceModel(now)) {
        if (moved) {
            next.appearance = appearance;
        }
        return next;
    }
    if (!isUsableAppearanceModel(own)) {
        for (const [key, value] of isUsableAppearanceModel(was) ? movedDefaultRows(was, now) : []) {
            if (key.startsWith("effect")) {
                next.effects = { ...((next.effects ?? target.effects ?? {}) as Json), [key]: value };
            } else {
                next[key] = value;
            }
        }
        return next;
    }
    const model = isUsableAppearanceModel(was) ? applyAppearanceChange(was, now, own, target, partIds) : structuredClone(own);
    // A prop the inspector also wrote as a row is painted from the row: the two move together.
    const nowDefault = now.variants.find(item => item.id === now.defaultVariantId);
    const ownDefault = model.variants.find(item => item.id === model.defaultVariantId);
    for (const [key, value] of Object.entries(next)) {
        const written = nowDefault && groupFor(nowDefault, key);
        const row = ownDefault && rowFor(groupFor(ownDefault, key) ?? { key, rows: [] } as unknown as AppearancePropertyGroup, "");
        if (written && row && same(rowFor(written, "")?.value ?? null, patch[key] ?? null)) {
            row.value = (value ?? null) as AppearanceRowValue;
        }
    }
    if (!same(model, own)) {
        next.appearance = model;
    }
    return next;
}
