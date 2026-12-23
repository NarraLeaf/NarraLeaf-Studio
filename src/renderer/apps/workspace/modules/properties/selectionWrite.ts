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
    if (!("appearance" in patch) || same(before.appearance, appearance)) {
        return next;
    }
    const was = before.appearance as AppearanceModel | null | undefined;
    const now = appearance as AppearanceModel | null | undefined;
    const own = target.appearance as AppearanceModel | null | undefined;
    if (!isUsableAppearanceModel(now)) {
        next.appearance = appearance;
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
