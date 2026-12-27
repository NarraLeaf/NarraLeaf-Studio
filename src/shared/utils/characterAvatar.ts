import type { CharacterAppearanceSummary, CharacterAvatarSummaryEntry, DevModeCharacterSummary } from "@shared/types/devMode";
import type { StoryAssetVariants } from "@shared/types/story";
import { resolveTagSelection } from "@shared/utils/characterVariant";

/**
 * The dialog avatar of the character who is currently speaking, keyed by which differential that
 * character is currently wearing.
 *
 * A layered character has no single image (`Image.getSrcURL` returns null for one), so an avatar
 * cannot be "the current sprite, cropped" — it is baked ahead of time, one PNG per differential,
 * and addressed here by a key. The preset case is the degenerate one: the key is the pose id.
 *
 * Everything in this module is pure and shared, because three very different callers need the same
 * answers: the baker (which keys exist), the story compiler (which asset a live tag set resolves
 * to), and the packager (which derived files to ship).
 */

/** Separator between the tag ids of a layered key. Tag ids are `[a-z0-9]` counters, so it is safe. */
const AVATAR_KEY_SEPARATOR = "+";

export const CHARACTER_AVATAR_ASSET_ID_PREFIX = "character-avatar:" as const;

/** Relative path (POSIX) of the baked PNG for one avatar key, inside the project. */
export function characterAvatarBakePath(characterId: string, key: string): string {
    return `resources/characters/avatars/${characterId}/${key}.png`;
}

/**
 * The synthetic asset id a baked avatar is addressed by.
 *
 * Baked avatars are deliberately *not* project-library assets: one character can bake dozens, and
 * dropping those into the author's asset browser would bury the images they actually chose. They
 * ride a parsed id instead, the way Dev Mode save previews do, and every host resolves that id
 * through its own arm.
 */
export function characterAvatarAssetId(characterId: string, key: string): string {
    return `${CHARACTER_AVATAR_ASSET_ID_PREFIX}${encodeURIComponent(characterId)}:${encodeURIComponent(key)}`;
}

/**
 * Whether one half of an avatar id is a name, which is all either half ever is.
 *
 * Each becomes one segment of a path inside the project (`characterAvatarBakePath`), and an id
 * arrives from wherever a game names an asset - a Dev Mode preview resolves the ids its page asks
 * for. A half that is a path of its own would turn "this character's avatar" into "that file",
 * so one is not an avatar id at all.
 */
function isAvatarIdPart(value: string): boolean {
    return value !== "." && value !== ".." && !/[\\/\0]/.test(value);
}

export function parseCharacterAvatarAssetId(assetId: string): { characterId: string; key: string } | null {
    if (!assetId.startsWith(CHARACTER_AVATAR_ASSET_ID_PREFIX)) {
        return null;
    }
    const rest = assetId.slice(CHARACTER_AVATAR_ASSET_ID_PREFIX.length);
    const separator = rest.indexOf(":");
    if (separator <= 0) {
        return null;
    }
    try {
        const characterId = decodeURIComponent(rest.slice(0, separator));
        const key = decodeURIComponent(rest.slice(separator + 1));
        return characterId && key && isAvatarIdPart(characterId) && isAvatarIdPart(key) ? { characterId, key } : null;
    } catch {
        return null;
    }
}

/** The axes a layered character's avatar varies with. Absent/empty declaration means every axis. */
export function characterAvatarAxisIds(appearance: CharacterAppearanceSummary | undefined): string[] {
    if (appearance?.kind !== "layered") {
        return [];
    }
    const declared = (appearance.avatarAxisIds ?? []).filter(axisId =>
        appearance.axes.some(axis => axis.id === axisId));
    return declared.length > 0 ? declared : appearance.axes.map(axis => axis.id);
}

/**
 * What the avatar of a look is drawn from: the look's tags on the avatar axes, every other axis left
 * to its default - which is what the bake draws ({@link characterAvatarTargets} enumerates exactly
 * those selections). Handing the editor's avatar box the whole look drew the outfit an avatar does
 * not vary with, so the box showed a picture the game never would.
 */
export function characterAvatarSelection(
    appearance: CharacterAppearanceSummary | undefined,
    tags: Readonly<Record<string, string>>,
): { tags: Record<string, string> } {
    const axisIds = new Set(characterAvatarAxisIds(appearance));
    return { tags: Object.fromEntries(Object.entries(tags).filter(([axisId]) => axisIds.has(axisId))) };
}

/**
 * The avatar key of one differential.
 *
 * Tag ids are **sorted** into the key. The insertion order of a tag map is an accident of which row
 * was written first, and two rows striking the same pose have to hit the same bake — the same
 * reason `spriteCompositeKey` sorts.
 *
 * Null when the character has no differential to key on (a preset with no poses, a layered
 * character whose avatar axes contribute no tags).
 */
export function characterAvatarKey(
    appearance: CharacterAppearanceSummary | undefined,
    selection: { poseId?: string | null; tags?: Record<string, string> | null },
): string | null {
    if (appearance?.kind === "preset") {
        const poseId = selection.poseId ?? appearance.defaultPoseId ?? appearance.poses[0]?.id;
        return poseId && appearance.poses.some(pose => pose.id === poseId) ? poseId : null;
    }
    if (appearance?.kind !== "layered") {
        return null;
    }
    const resolved = resolveTagSelection(appearance, selection.tags ?? undefined);
    const axisIds = new Set(characterAvatarAxisIds(appearance));
    const tagIds = Object.entries(resolved)
        .filter(([axisId]) => axisIds.has(axisId))
        .map(([, tagId]) => tagId)
        .sort();
    return tagIds.length > 0 ? tagIds.join(AVATAR_KEY_SEPARATOR) : null;
}

/**
 * The avatar key for the tag set the *engine* reports as currently displayed.
 *
 * The engine hands back a flat `string[]` of every active tag, across every group. Only the tags on
 * the avatar axes belong in the key, and a tag the appearance no longer knows is dropped rather
 * than guessed at — a stale tag would otherwise mint a key that nothing was ever baked for.
 */
export function characterAvatarKeyFromTags(
    appearance: CharacterAppearanceSummary | undefined,
    tags: readonly string[] | null | undefined,
): string | null {
    if (appearance?.kind !== "layered" || !tags?.length) {
        return null;
    }
    const axisIds = new Set(characterAvatarAxisIds(appearance));
    const active = new Set(tags);
    const selection: Record<string, string> = {};
    for (const axis of appearance.axes) {
        if (!axisIds.has(axis.id)) {
            continue;
        }
        const tag = axis.tags.find(candidate => active.has(candidate.id));
        if (tag) {
            selection[axis.id] = tag.id;
        }
    }
    return characterAvatarKey(appearance, { tags: selection });
}

/**
 * What the author calls the look an avatar key stands for: its pose, or its tags. Null when no part
 * of the key is known any more - the entry of a pose since deleted, say - because the ids it is made
 * of are not something to show anybody.
 */
export function characterAvatarKeyLabel(
    appearance: {
        poses: readonly { id: string; name: string }[];
        axes: readonly { tags: readonly { id: string; name: string }[] }[];
    },
    key: string,
): string | null {
    const pose = appearance.poses.find(candidate => candidate.id === key);
    if (pose) {
        return pose.name;
    }
    const names = new Map(appearance.axes.flatMap(axis => axis.tags.map(tag => [tag.id, tag.name] as const)));
    return key.split(AVATAR_KEY_SEPARATOR)
        .flatMap(tagId => names.get(tagId) ?? [])
        .join(` ${AVATAR_KEY_SEPARATOR} `) || null;
}

/** One differential the baker has to render: its key, and the selection that draws it. */
export type CharacterAvatarTarget = {
    key: string;
    selection: { poseId?: string; tags?: Record<string, string> };
};

/**
 * Every differential a character can wear an avatar for.
 *
 * Returns the *selection* alongside the key rather than the key alone, because the baker has to ask
 * the appearance what to draw and a key cannot be parsed back into one reliably — a tag id could
 * contain the separator, and for a layered character the key is sorted while the selection is keyed
 * by axis.
 */
export function characterAvatarTargets(appearance: CharacterAppearanceSummary | undefined): CharacterAvatarTarget[] {
    if (appearance?.kind === "preset") {
        return appearance.poses.map(pose => ({ key: pose.id, selection: { poseId: pose.id } }));
    }
    if (appearance?.kind !== "layered") {
        return [];
    }
    const axisIds = new Set(characterAvatarAxisIds(appearance));
    const axes = appearance.axes.filter(axis => axisIds.has(axis.id) && axis.tags.length > 0);
    // Cartesian product of the avatar axes' tags. The key is sorted per combination, not here, so
    // an enumerated combination produces the byte-identical key a live tag set does.
    let selections: Record<string, string>[] = [{}];
    for (const axis of axes) {
        selections = selections.flatMap(prefix => axis.tags.map(tag => ({ ...prefix, [axis.id]: tag.id })));
    }
    return selections
        .filter(selection => Object.keys(selection).length > 0)
        .map(selection => ({
            key: Object.values(selection).sort().join(AVATAR_KEY_SEPARATOR),
            selection: { tags: selection },
        }));
}

/** Every avatar key a character can wear — what the baker enumerates. */
export function characterAvatarKeys(appearance: CharacterAppearanceSummary | undefined): string[] {
    return characterAvatarTargets(appearance).map(target => target.key);
}

function avatarEntry(
    appearance: CharacterAppearanceSummary | undefined,
    key: string | null,
): CharacterAvatarSummaryEntry | undefined {
    if (!key || !appearance || !("avatars" in appearance)) {
        return undefined;
    }
    return appearance.avatars?.[key];
}

/** An avatar asset plus the language members of the set that supplied it, when applicable. */
export type CharacterAvatarAssetReference = {
    assetId: string;
    assetVariants?: StoryAssetVariants;
};

function avatarReference(
    assetId: string | null | undefined,
    assetVariants?: StoryAssetVariants,
): CharacterAvatarAssetReference | null {
    const id = assetId?.trim();
    return id
        ? { assetId: id, ...(assetVariants ? { assetVariants } : {}) }
        : null;
}

/**
 * Resolve one differential while retaining the asset-set answers attached to that differential.
 * The id-only helper below remains the public answer for callers that cannot carry a carrier.
 */
export function resolveCharacterAvatarReference(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
    key: string | null,
): CharacterAvatarAssetReference | null {
    if (!character) {
        return null;
    }
    const entry = avatarEntry(character.appearance, key);
    const override = avatarReference(entry?.overrideAssetId, entry?.assetVariants);
    if (override) {
        return override;
    }
    if (entry?.baked && key) {
        return avatarReference(characterAvatarAssetId(character.id, key), entry.assetVariants);
    }
    return avatarReference(character.defaultAvatarAssetId, character.assetVariants);
}

/**
 * The asset id to show for one differential: the author's override first, then the bake, then the
 * character's default, then nothing.
 *
 * "Then nothing" is a real answer. Falling back to the character's *sprite* would put a full-body
 * image in a 96px box, and for a layered character there is no sprite to fall back to at all.
 */
export function resolveCharacterAvatarAssetId(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
    key: string | null,
): string | null {
    return resolveCharacterAvatarReference(character, key)?.assetId ?? null;
}

/** The default differential with any asset-set carrier it owns. */
export function resolveDefaultCharacterAvatarReference(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
): CharacterAvatarAssetReference | null {
    return resolveCharacterAvatarReference(character, characterAvatarKey(character?.appearance, {}));
}

/**
 * The picture that stands for a character where no differential is in play.
 *
 * Asked wherever a character is named rather than staged - `Get Character`, a backlog line, any row
 * that says who spoke. Those places have a character and nothing else: the live portrait that decides
 * which differential is on screen belongs to the stage, and a line already read is not on the stage
 * any more.
 *
 * The character's *default* differential, not their profile field alone. `defaultAvatarAssetId` is
 * documented as what shows when no differential resolves one, and a character whose default pose has
 * a baked avatar does resolve one - answering with the profile field there would leave the picture
 * blank for every character who only ever had baked avatars, which is most of them. One function so
 * that every such surface gives the same answer; a second one would be a second face for the same
 * character depending on which panel asked.
 */
export function resolveDefaultCharacterAvatarAssetId(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
): string | null {
    return resolveDefaultCharacterAvatarReference(character)?.assetId ?? null;
}

/** The off-stage avatar reference, retaining the profile or default-look asset-set carrier. */
export function resolveOffStageCharacterAvatarReference(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
): CharacterAvatarAssetReference | null {
    if (!character) {
        return null;
    }
    return avatarReference(character.defaultAvatarAssetId, character.assetVariants)
        ?? resolveDefaultCharacterAvatarReference(character);
}

/**
 * The avatar a character's line shows while she has no portrait on stage: the profile's default
 * avatar, or when it has none, her default look's ({@link resolveDefaultCharacterAvatarAssetId}).
 *
 * What the game's dialogue box shows off stage (`storyCompiler`'s `offStage`), and so what the story
 * editor's row pictures for such a line: one answer for the two, or the row names a face the game
 * does not show.
 */
export function resolveOffStageCharacterAvatarAssetId(
    character: Pick<DevModeCharacterSummary, "id" | "appearance" | "defaultAvatarAssetId" | "assetVariants"> | undefined,
): string | null {
    return resolveOffStageCharacterAvatarReference(character)?.assetId ?? null;
}
