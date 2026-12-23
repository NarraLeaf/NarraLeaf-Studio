import { characterAvatarTargets, type CharacterAvatarTarget } from "@shared/utils/characterAvatar";
import { mapCharacterStoreEntriesToSummaries } from "@shared/utils/characterSummaries";
import { translate } from "@/lib/i18n";
import { AssetType } from "../assets/assetTypes";
import { Services, type WorkspaceContext } from "../services";
import type { AssetsService } from "../core/AssetsService";
import type { CharacterService } from "../core/CharacterService";
import type { ConsoleService } from "../core/ConsoleService";
import type { UIService } from "../core/UIService";
import { Character } from "./Character";
import type { PortraitCrop, StoredCharacter } from "./types";

/**
 * Framing dialog avatars on the head the detector finds: the Characters panel's "Auto-frame all", the
 * button beside a portrait's framing, the character editor after a picture is added or replaced, and
 * the `character_avatars_autoframe` agent tool all run this.
 *
 * What it writes is an ordinary per-differential framing - a preset pose's `portrait`, a layered
 * look's avatar-entry `portrait` - the same field the framing box writes. So everything downstream is
 * unchanged: the bake cuts the avatar with it, the box shows it and can adjust it, and "Clear
 * framing" takes it back to the automatic crop. It is the box placed for the author, not a new kind
 * of framing that would need its own rank in the bake's order.
 *
 * Each character lands as one step of undo through `commitCharacterRecord`, shaped on a fresh copy of
 * the live record at that moment: detection takes seconds, and an edit made meanwhile is kept. The
 * run that follows a picture the author added or replaced is part of that edit's step.
 */

/** Locates a head in a stack of layers drawn centred; null when there is none. */
export type HeadFrameDetector = (layers: readonly ImageBitmap[]) => Promise<PortraitCrop | null>;

/** Why a differential was left as it was. */
export type AutoFrameSkip =
    /** The author drew this avatar; there is no framing to set. */
    | "override"
    /** It already has its own framing and the run was told to keep framings. */
    | "framed"
    /** Nothing draws for it, so there is nothing to look at. */
    | "empty";

export type AutoFrameOutcome =
    | { key: string; label: string; result: "framed"; crop: PortraitCrop }
    | { key: string; label: string; result: "noHead" }
    | { key: string; label: string; result: "unreadable" }
    | { key: string; label: string; result: "skipped"; reason: AutoFrameSkip };

export type AutoFrameCharacterReport = {
    characterId: string;
    name: string;
    outcomes: AutoFrameOutcome[];
};

export type AutoFrameReport = {
    characters: AutoFrameCharacterReport[];
    framed: number;
    noHead: number;
    kept: number;
};

/** One differential to look at. */
export type AutoFramePlanItem = {
    key: string;
    label: string;
    selection: CharacterAvatarTarget["selection"];
    /** The asset ids to draw, bottom to top. */
    layers: string[];
    skip?: AutoFrameSkip;
    /** The framing it had when the plan was read, null for none; what `autoFrameAvatars` writes over. */
    framing: PortraitCrop | null;
};

/**
 * The differentials of one character and what the run will do with each. Live2D, Spine and other
 * runtime-drawn characters have none: their avatar is the profile's default picture.
 */
export function planAutoFrame(character: Character, overwrite: boolean): AutoFramePlanItem[] {
    const appearance = character.profile.appearance;
    const kind = appearance.getKind();
    if (kind !== "preset" && kind !== "layered") {
        return [];
    }
    const summary = mapCharacterStoreEntriesToSummaries([character.toJSON()])[0];
    const tagNames = new Map(appearance.getAxes().flatMap(axis => axis.tags.map(tag => [tag.id, tag.name] as const)));
    return characterAvatarTargets(summary?.appearance).map(target => {
        const entry = appearance.getAvatar(target.key);
        const label = target.selection.poseId
            ? appearance.getPose(target.selection.poseId)?.name ?? target.key
            : Object.values(target.selection.tags ?? {}).map(tag => tagNames.get(tag) ?? tag).join("+");
        const layers = appearance.resolveDrawList(target.selection).filter((asset): asset is string => Boolean(asset));
        const framing = framingOf(character, target.key, target.selection);
        const skip: AutoFrameSkip | undefined = entry?.overrideAssetId?.trim()
            ? "override"
            : layers.length === 0
                ? "empty"
                : framing && !overwrite
                    ? "framed"
                    : undefined;
        return { key: target.key, label, selection: target.selection, layers, skip, framing };
    });
}

/** The framing a differential has of its own: the bake's order, an avatar entry's before a pose's. */
function framingOf(character: Character, key: string, selection: CharacterAvatarTarget["selection"]): PortraitCrop | null {
    const appearance = character.profile.appearance;
    return appearance.getAvatar(key)?.portrait
        ?? (selection.poseId ? appearance.getPose(selection.poseId)?.portrait : undefined)
        ?? null;
}

function sameFraming(a: PortraitCrop | null, b: PortraitCrop | null): boolean {
    return a === null || b === null ? a === b : sameCrop(a, b);
}

/**
 * Write found framings onto a copy of the character's record. A preset pose's framing lives on the
 * pose; an avatar-entry framing on the same key would outrank it in the bake, so it is cleared.
 */
export function applyAutoFrames(character: Character, frames: ReadonlyMap<string, { selection: CharacterAvatarTarget["selection"]; crop: PortraitCrop }>): StoredCharacter {
    const draft = Character.fromJSON(structuredClone(character.toJSON()));
    const appearance = draft.profile.appearance;
    for (const [key, { selection, crop }] of frames) {
        if (selection.poseId) {
            if (!appearance.getPose(selection.poseId)) continue;
            appearance.setPosePortrait(selection.poseId, { ...crop });
            if (appearance.getAvatarPortrait(key)) {
                appearance.setAvatarPortrait(key, null);
            }
        } else {
            appearance.setAvatarPortrait(key, { ...crop });
        }
    }
    return draft.toJSON() as StoredCharacter;
}

export type AutoFrameOptions = {
    /** Character ids, or every character with differentials when omitted. */
    characterIds?: readonly string[];
    /** Only these differentials of the (single) character; every one when omitted. */
    keys?: readonly string[];
    /** Replace framings a differential already has. Without it they are kept. */
    overwrite: boolean;
    detect: HeadFrameDetector;
    onProgress?: (done: number, total: number) => void;
    /** The run follows an edit of the pictures it looks at, and belongs to that edit's step of undo. */
    followsArtEdit?: boolean;
    /** Asked before each character is written; throwing stops the run there. */
    beforeCommit?: () => void;
};

async function decodeLayer(assets: AssetsService, assetId: string): Promise<ImageBitmap | null> {
    const asset = assets.getAssets()[AssetType.Image]?.[assetId];
    if (!asset) return null;
    const fetched = await assets.fetch(asset).catch(() => null);
    if (!fetched?.success || !fetched.data) return null;
    return createImageBitmap(new Blob([new Uint8Array((fetched.data as { data: Uint8Array }).data)])).catch(() => null);
}

/** Let the window paint between pictures: looking at one holds this thread for a fraction of a second. */
const yieldToWindow = () => new Promise<void>(resolve => setTimeout(resolve, 0));

export async function autoFrameAvatars(ctx: WorkspaceContext, options: AutoFrameOptions): Promise<AutoFrameReport> {
    const cast = ctx.services.get<CharacterService>(Services.Character);
    const assets = ctx.services.get<AssetsService>(Services.Assets);
    const characters = options.characterIds
        ? options.characterIds.map(id => cast.getCharacter(id)).filter((item): item is Character => Boolean(item))
        : cast.listCharacter();
    const plans = characters.map(character => ({
        character,
        items: planAutoFrame(character, options.overwrite)
            .filter(item => !options.keys || options.keys.includes(item.key)),
    }));
    const total = plans.reduce((sum, plan) => sum + plan.items.filter(item => !item.skip).length, 0);
    let done = 0;
    options.onProgress?.(done, total);

    const report: AutoFrameReport = { characters: [], framed: 0, noHead: 0, kept: 0 };
    for (const { character, items } of plans) {
        if (items.length === 0) continue;
        const outcomes: AutoFrameOutcome[] = [];
        const frames = new Map<string, { selection: CharacterAvatarTarget["selection"]; crop: PortraitCrop }>();
        for (const item of items) {
            if (item.skip) {
                outcomes.push({ key: item.key, label: item.label, result: "skipped", reason: item.skip });
                if (item.skip === "framed") report.kept++;
                continue;
            }
            const decoded = await Promise.all(item.layers.map(asset => decodeLayer(assets, asset)));
            const bitmaps = decoded.filter((bitmap): bitmap is ImageBitmap => bitmap !== null);
            try {
                if (bitmaps.length === 0) {
                    outcomes.push({ key: item.key, label: item.label, result: "unreadable" });
                } else {
                    const crop = await options.detect(bitmaps);
                    if (crop) {
                        frames.set(item.key, { selection: item.selection, crop });
                        outcomes.push({ key: item.key, label: item.label, result: "framed", crop });
                        report.framed++;
                    } else {
                        outcomes.push({ key: item.key, label: item.label, result: "noHead" });
                        report.noHead++;
                    }
                }
            } finally {
                bitmaps.forEach(bitmap => bitmap.close());
            }
            done++;
            options.onProgress?.(done, total);
            await yieldToWindow();
        }
        if (frames.size > 0) {
            options.beforeCommit?.();
            // The live record now, not the one the plan was read from.
            const live = cast.getCharacter(character.profile.getId());
            // Looking at the pictures takes seconds. A framing the author placed meanwhile is theirs,
            // and one found on a picture that was replaced or taken back since is of nothing.
            const drawn = live ? captureAvatarLooks(live) : new Map<string, readonly string[]>();
            for (const item of items) {
                if (frames.has(item.key) && !sameLayers(drawn.get(item.key), item.layers)) {
                    frames.delete(item.key);
                    outcomes.splice(outcomes.findIndex(outcome => outcome.key === item.key), 1);
                    report.framed--;
                    continue;
                }
                if (live && frames.has(item.key) && !sameFraming(item.framing, framingOf(live, item.key, item.selection))) {
                    frames.delete(item.key);
                    outcomes[outcomes.findIndex(outcome => outcome.key === item.key)] = { key: item.key, label: item.label, result: "skipped", reason: "framed" };
                    report.framed--;
                    report.kept++;
                }
            }
            if (live && frames.size > 0) {
                cast.commitCharacterRecord(applyAutoFrames(live, frames), {
                    key: "characters.history.autoFrameAvatars",
                    params: { name: live.profile.getName() },
                }, options.followsArtEdit ? before => {
                    const earlier = captureAvatarLooks(before);
                    return [...frames.keys()].every(key => !sameLayers(earlier.get(key), drawn.get(key)));
                } : undefined);
            }
        }
        report.characters.push({ characterId: character.profile.getId(), name: character.profile.getName(), outcomes });
    }
    return report;
}

// ── One run at a time, with the console's progress bar ──────────────────────────────────────────

export const AVATAR_CONSOLE_CHANNEL = "avatars";
/** `source` stamped on the run's console lines. */
export const AVATAR_CONSOLE_SOURCE = "Avatars";
const CONSOLE_PANEL_ID = "narraleaf-studio:console";
/** How long a finished run's full bar stays before it clears, as the build and test bars do. */
const DONE_LINGER_MS = 1500;

type RunState = { running: boolean };
let runState: RunState = { running: false };
const runListeners = new Set<() => void>();
let lingerTimer: ReturnType<typeof setTimeout> | null = null;
const registeredConsoles = new WeakSet<ConsoleService>();

function setRunState(next: RunState): void {
    runState = next;
    runListeners.forEach(listener => listener());
}

export function getAutoFrameRunState(): RunState {
    return runState;
}

export function subscribeAutoFrameRunState(listener: () => void): () => void {
    runListeners.add(listener);
    return () => {
        runListeners.delete(listener);
    };
}

function tryConsole(ctx: WorkspaceContext): ConsoleService | null {
    try {
        const consoleService = ctx.services.get<ConsoleService>(Services.Console);
        if (!registeredConsoles.has(consoleService)) {
            registeredConsoles.add(consoleService);
            // Kept for the session once used: its lines are the run's receipt.
            consoleService.registerChannel({
                id: AVATAR_CONSOLE_CHANNEL,
                label: translate("characters.autoFrame.consoleChannel"),
                description: translate("characters.autoFrame.consoleChannelDescription"),
            });
        }
        return consoleService;
    } catch {
        return null;
    }
}

export class AutoFrameBusyError extends Error {
    constructor() {
        super("Dialog avatars are already being auto-framed.");
    }
}

/**
 * {@link autoFrameAvatars} as a run the author can watch: the console's `avatars` channel carries a
 * determinate bar (differentials looked at over differentials to look at) and the summary, with the
 * build and test bars' ending - full and lingering when done, full in the warning colour when it
 * failed. `reveal` brings the console up on that channel; the agent tool leaves the layout alone.
 */
export async function runAutoFrame(
    ctx: WorkspaceContext,
    options: AutoFrameOptions & { reveal?: boolean },
): Promise<AutoFrameReport> {
    if (runState.running) {
        throw new AutoFrameBusyError();
    }
    setRunState({ running: true });
    const consoleService = tryConsole(ctx);
    if (lingerTimer) {
        clearTimeout(lingerTimer);
        lingerTimer = null;
    }
    if (consoleService) {
        consoleService.setProgress(AVATAR_CONSOLE_CHANNEL, null);
        consoleService.setProgress(AVATAR_CONSOLE_CHANNEL, { value: 0, indeterminate: true, error: false });
        consoleService.append(AVATAR_CONSOLE_CHANNEL, {
            level: "info",
            source: AVATAR_CONSOLE_SOURCE,
            message: translate("characters.autoFrame.started"),
        });
        if (options.reveal) {
            try {
                ctx.services.get<UIService>(Services.UI).panels.show(CONSOLE_PANEL_ID);
            } catch {
                // No panel service in this context; the bar is still set for when the console opens.
            }
            consoleService.requestFocus(AVATAR_CONSOLE_CHANNEL);
        }
    }
    let failed = false;
    try {
        const report = await autoFrameAvatars(ctx, {
            ...options,
            onProgress: (done, total) => {
                // The fraction is real from the first picture on; before it the detector is loading.
                if (done > 0 && total > 0) {
                    consoleService?.setProgress(AVATAR_CONSOLE_CHANNEL, { value: done / total, indeterminate: false });
                }
                options.onProgress?.(done, total);
            },
        });
        if (consoleService) {
            for (const character of report.characters) {
                const missing = character.outcomes.filter(outcome => outcome.result === "noHead" || outcome.result === "unreadable");
                if (missing.length > 0) {
                    consoleService.append(AVATAR_CONSOLE_CHANNEL, {
                        level: "warning",
                        source: AVATAR_CONSOLE_SOURCE,
                        message: translate("characters.autoFrame.noHeadLine", {
                            name: character.name,
                            looks: missing.map(outcome => outcome.label).join(", "),
                        }),
                    });
                }
            }
            const nothing = report.framed + report.noHead + report.kept === 0;
            consoleService.append(AVATAR_CONSOLE_CHANNEL, {
                level: nothing ? "info" : report.noHead > 0 ? "warning" : "success",
                source: AVATAR_CONSOLE_SOURCE,
                message: nothing
                    ? translate("characters.autoFrame.nothingToDo")
                    : translate("characters.autoFrame.summary", { framed: report.framed, noHead: report.noHead, kept: report.kept }),
            });
        }
        return report;
    } catch (error) {
        failed = true;
        consoleService?.append(AVATAR_CONSOLE_CHANNEL, {
            level: "error",
            source: AVATAR_CONSOLE_SOURCE,
            message: translate("characters.autoFrame.failed", { message: error instanceof Error ? error.message : String(error) }),
        });
        throw error;
    } finally {
        if (consoleService) {
            consoleService.setProgress(AVATAR_CONSOLE_CHANNEL, { value: 1, indeterminate: false, error: failed });
            lingerTimer = setTimeout(() => {
                lingerTimer = null;
                consoleService.setProgress(AVATAR_CONSOLE_CHANNEL, null);
            }, DONE_LINGER_MS);
        }
        setRunState({ running: false });
    }
}

// ── After an art edit, by itself ───────────────────────────────────────────────────────────────

/** Each differential's draw list before an art edit, by avatar key: what the edit is compared with. */
export type AvatarLooks = ReadonlyMap<string, readonly string[]>;

export function captureAvatarLooks(character: Character): AvatarLooks {
    return new Map(planAutoFrame(character, true).map(item => [item.key, item.layers]));
}

function sameLayers(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
    return a?.join("|") === b?.join("|");
}

function sameCrop(a: PortraitCrop, b: PortraitCrop): boolean {
    return Math.abs(a.x - b.x) < 1e-6 && Math.abs(a.y - b.y) < 1e-6 && Math.abs(a.w - b.w) < 1e-6 && Math.abs(a.h - b.h) < 1e-6;
}

/**
 * The differentials whose avatar should be framed by the detector now that an art edit changed what
 * they draw: those with no framing of their own, and those whose framing is exactly what the detector
 * found on the previous art (so Studio placed it, and it belongs to pictures that are gone). A
 * framing the author placed or moved in the framing box does not match the detector's and is kept, as
 * is a drawn avatar override.
 */
export async function avatarKeysAfterArtChange(
    ctx: WorkspaceContext,
    character: Character,
    before: AvatarLooks,
    detect: HeadFrameDetector,
): Promise<string[]> {
    const assets = ctx.services.get<AssetsService>(Services.Assets);
    const keys: string[] = [];
    for (const item of planAutoFrame(character, true)) {
        const previous = before.get(item.key);
        if (item.skip || (previous && sameLayers(previous, item.layers))) {
            continue;
        }
        const own = item.framing;
        if (!own) {
            keys.push(item.key);
            continue;
        }
        if (!previous || previous.length === 0) {
            continue;
        }
        const decoded = await Promise.all(previous.map(asset => decodeLayer(assets, asset)));
        const bitmaps = decoded.filter((bitmap): bitmap is ImageBitmap => bitmap !== null);
        try {
            const found = bitmaps.length > 0 ? await detect(bitmaps).catch(() => null) : null;
            if (found && sameCrop(found, own)) {
                keys.push(item.key);
            }
        } finally {
            bitmaps.forEach(bitmap => bitmap.close());
        }
    }
    return keys;
}

/** Resolves once no run is going, so an edit made during one is framed after it rather than dropped. */
function whenIdle(): Promise<void> {
    if (!runState.running) return Promise.resolve();
    return new Promise(resolve => {
        const stop = subscribeAutoFrameRunState(() => {
            if (!runState.running) {
                stop();
                resolve();
            }
        });
    });
}

/**
 * Frame the dialog avatars an art edit affected (`avatarKeysAfterArtChange`), so the author does not
 * have to press Auto-frame: run by the character editor right after a picture is added or replaced,
 * which is the author's own action. Part of that edit's step of undo; the console bar shows it
 * without opening the console. Resolves with the report, or null when there was nothing to frame.
 */
export async function autoFrameAfterArtChange(
    ctx: WorkspaceContext,
    character: Character,
    before: AvatarLooks,
    detect: HeadFrameDetector,
): Promise<AutoFrameReport | null> {
    const keys = await avatarKeysAfterArtChange(ctx, character, before, detect);
    if (keys.length === 0) {
        return null;
    }
    for (;;) {
        await whenIdle();
        try {
            return await runAutoFrame(ctx, { characterIds: [character.profile.getId()], keys, overwrite: true, detect, followsArtEdit: true });
        } catch (error) {
            // Another run started between the wait and this one; wait for it too.
            if (!(error instanceof AutoFrameBusyError)) throw error;
        }
    }
}
