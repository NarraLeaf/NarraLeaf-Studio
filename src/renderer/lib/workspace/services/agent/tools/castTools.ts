/**
 * Characters, global variables and audio tracks.
 *
 * A character's name colour is the profile's main colour (`CharacterProfile.color`): it is what Dev
 * Mode's timeline and the `Get Speaker Color` node read for the speaker, and the skeleton's dialogue
 * box paints the name tag with it. Poses exist only on preset characters - a layered character's
 * looks are axes and layers, written by `layeredTools.ts`, and a puppet's (Live2D, Spine, an author's
 * own runtime) are named by its model and set up in Studio; `characters_list` describes all three.
 *
 * Every write here is one step of undo: the character is shaped on a detached copy of its record and
 * landed whole through `CharacterService.commitCharacterRecord`, because the setters the editor uses
 * record no history and a call that set a name, a colour and five poses would otherwise be six saves
 * and nothing to take back.
 *
 * How big a sprite is drawn and where its feet land is the character's `entranceTransform` - the
 * transform every entrance row falls back to, channel by channel, and the "Entrance" section of
 * Studio's character panel. `spriteStage.ts` states the runtime's rule; this file exposes the field,
 * gives a character that has none the framed default the first time it gets art, and reports the
 * box a sprite lands in so an agent need not take a screenshot to learn it.
 *
 * Comments in English per project convention.
 */

import { behaviourLinesOf, readBehaviourLines, type CharacterBehaviourLines } from "./characterBehaviourText";
import type { StoryLiteralValue, StoryTransformProps } from "@shared/types/story";
import type { StoryVariableValueType } from "@shared/types/story/document";
import type { VariableRegistryEntry, VariableRegistryScope } from "@shared/types/variables/registry";
import { AssetType } from "../../assets/assetTypes";
import { Services, type WorkspaceContext } from "../../services";
import type { CharacterService } from "../../core/CharacterService";
import { Character } from "../../character/Character";
import { isPuppetAppearance, type StoredCharacter } from "../../character/types";
import type { TranslationKey } from "@shared/i18n";
import type { VariableRegistryService } from "../../variables/VariableRegistryService";
import type { AudioTrackService } from "../../audio/AudioTrackService";
import type { AssetsService } from "../../core/AssetsService";
import { VARIABLE_PANEL_HISTORY_SCOPE_ID, type LocalBlueprintService } from "../../ui-editor/LocalBlueprintService";
import {
    answerJson,
    readOptionalString,
    readOptionalStringArray,
    readString,
    refuse,
    type AgentToolHandler,
} from "../agentCall";
import { assetsService, resolveAsset } from "../agentLookups";
import { assertAgentMayStillWrite } from "../agentCommitGate";
import { awaitLanded } from "../awaitLanded";
import { blueprintReferencesTo, formatReferrers, storyReferencesTo, storyUsesNotFitting, uiReferencesTo } from "../agentReferences";
import { opaqueImageWarning } from "../imageAlpha";
import { drawnBoxAtCenter, framedEntrance, sharedCastScale, standingEntrance, type EntranceMatch, type PixelSize, type SpriteMeasure } from "../spriteStage";
import { captureDefaultLook, castEntranceMatches, defaultSpriteSize, measureCharacterSprite, readImageFacts, stageSize, type ImageFacts } from "../spriteFacts";
import { describeLayered } from "../layeredSpec";
import { storyRowsChoosingLook } from "../characterLooks";
import { applyAvatarRequest, asksForAvatars, carryPresetAvatars, describeAvatars, presetAvatarsByPoseName, readAvatarArgs, type AvatarRequest } from "../characterAvatars";
import { liveBlueprintDocument, loadAllStories, uiDocumentService } from "./textFormat";

/**
 * One character as the cast tools report it.
 *
 * The appearance is spelled per kind: a preset's `poses`; a layered character's `layered` block -
 * axes, the layer stack bottom to top and what each layer draws per tag, in exactly the words
 * `character_layered_set` takes, so it can be edited and sent back; a puppet's model and runtime,
 * read-only, because a Live2D or Spine model is set up in Studio (the runtime is the author's own
 * licensed copy, which Studio may neither ship nor fetch).
 */
export function describeCharacter(
    character: Character,
    assets: AssetsService,
    stage: PixelSize,
    sprite: PixelSize | null,
    cast?: Pick<CharacterService, "getGroup">,
    behaviourLines?: CharacterBehaviourLines | null,
) {
    const profile = character.profile;
    const groupId = profile.getGroupId();
    const appearance = profile.appearance;
    const images = assets.getAssets()[AssetType.Image] ?? {};
    const entranceTransform = profile.getEntranceTransform();
    const stored = appearance.toJSON();
    const kind = appearance.getKind();
    const looks: Record<string, unknown> = {};
    if (stored.kind === "preset") {
        const defaultPoseId = appearance.getDefaultPoseId();
        looks.poses = appearance.getPoses().map(pose => ({
            name: pose.name,
            assetId: pose.assetId ?? null,
            assetName: pose.assetId ? images[pose.assetId]?.name ?? null : null,
        }));
        looks.defaultPose = defaultPoseId ? appearance.getPose(defaultPoseId)?.name ?? null : null;
    } else if (stored.kind === "layered") {
        looks.layered = describeLayered(stored, assetId => images[assetId]?.name ?? null);
    } else if (isPuppetAppearance(stored)) {
        const model = stored.assetId ? Object.values(assets.getAssets()).map(map => map?.[stored.assetId!]).find(Boolean) : undefined;
        looks.puppet = {
            runtime: stored.kind,
            backend: stored.backend || null,
            model: model ? model.name : stored.assetId,
            entry: stored.entry,
            size: stored.size,
            defaultState: stored.defaultState ?? null,
            note: "Drawn by a runtime the author installs in Studio (Live2D / Spine / their own); set up in Studio's character editor. "
                + "Story rows can still drive it: /char (expression), /motion, /skin, /param with the model's own names.",
        };
    }
    return {
        id: profile.getId(),
        name: profile.getName(),
        nicknames: [...profile.getNicknames()],
        nameColor: profile.getColor() ?? null,
        // The cast group the Characters panel files it under; null = ungrouped.
        group: groupId ? cast?.getGroup(groupId)?.name ?? null : null,
        groupId: groupId ?? null,
        kind,
        ...looks,
        ...describeAvatars(appearance, profile.getDefaultAvatarAssetId(), assetId => images[assetId]?.name ?? null),
        entranceTransform: entranceTransform ?? null,
        // Command lines the character runs on its own when it starts or stops speaking, in the words
        // `character_upsert`'s `behaviours` takes back. Null when it has none.
        behaviours: behaviourLines ?? null,
        // The default look's own pixels (a layered character's canvas), and the box it lands in on a
        // `pos=center` row - the numbers an agent needs to judge size and baseline without a
        // playtest screenshot.
        spriteSize: sprite,
        drawnAtCenter: sprite ? drawnBoxAtCenter(sprite, entranceTransform, stage) : null,
    };
}

/** A character by id or exact name; `null` when there is none, a refusal when the name is ambiguous. */
export function findCharacter(cast: CharacterService, ref: string): Character | null {
    const byId = cast.getCharacter(ref);
    if (byId) {
        return byId;
    }
    const named = cast.listCharacter().filter(item => item.profile.getName() === ref);
    if (named.length > 1) {
        throw refuse("invalid_args", `${named.length} characters are called "${ref}".`, "Name the character by id (characters_list).");
    }
    return named[0] ?? null;
}

/** The undo label for a whole-record write: "create character X" or "edit character X". */
export function characterStepLabel(created: boolean, name: string) {
    return {
        key: (created ? "characters.history.createCharacter" : "characters.history.editCharacter") as TranslationKey,
        params: { name },
    };
}

/**
 * The rows a cold switch between appearance kinds leaves choosing a look that no longer exists, and
 * the refusal when the agent has not confirmed it.
 *
 * Studio has no conversion between the kinds (user ruling 2026-07-26): a stack cannot be inferred
 * from finished sprites, and flattening a stack is a render. Switching discards the appearance, so
 * the agent has to have read what that costs before it happens.
 */
export async function coldSwitchCheck(
    ctx: WorkspaceContext,
    character: Character,
    to: "preset" | "layered",
    confirmed: boolean,
): Promise<string[]> {
    const from = character.profile.appearance.getKind();
    if (from === to) {
        return [];
    }
    const { stories } = await loadAllStories(ctx);
    const rows = storyRowsChoosingLook(stories, character.profile.getId());
    const stored = character.profile.appearance.toJSON();
    const what = stored.kind === "preset"
        ? `its ${stored.poses.length} pose(s)`
        : stored.kind === "layered"
            ? `its ${stored.axes.length} axis/axes and ${stored.layers.length} layer(s)`
            : `its ${from} model setup`;
    const name = character.profile.getName();
    const summary = `"${name}" is a ${from} character; making it ${to} discards ${what} - a cold switch, nothing is converted.`
        + (rows.length > 0
            ? ` ${rows.length} story row(s) choose one of its looks and will fall back to the default look:\n${formatReferrers(rows)}`
            : " No story row chooses one of its looks.");
    if (!confirmed) {
        throw refuse(
            "unavailable",
            summary,
            "If that is what the author wants, call again with `confirmSwitch: true`; then rewrite those rows (story_show / story_apply) to name the new looks.",
        );
    }
    return [summary];
}

/**
 * In a team project, wait until the server's effect of this call's edit to character `id` has come
 * back, so what the answer describes is the character now in the cast. At once everywhere else.
 */
export function characterLanded(cast: CharacterService, id: string): Promise<boolean> {
    return awaitLanded(() => !cast.isCharacterInFlight(id), listener => cast.subscribe(listener));
}

/** Land a shaped record as one step of undo, labelled for what it did. False when nothing changed. */
export function commitRecord(cast: CharacterService, record: StoredCharacter, created: boolean): boolean {
    return cast.commitCharacterRecord(record, characterStepLabel(created, record.profile.name));
}

export const charactersList: AgentToolHandler = async (_args, { ctx }) => {
    const cast = ctx.services.get<CharacterService>(Services.Character);
    const assets = assetsService(ctx);
    const stage = stageSize(ctx);
    const characters = [];
    for (const character of cast.listCharacter()) {
        characters.push(describeCharacter(character, assets, stage, await defaultSpriteSize(ctx, character), cast, behaviourLinesOf(ctx, character.profile.getBehaviours())));
    }
    // In the Characters panel's order; every character names its group by `group` / `groupId`.
    const groups = cast.listGroups().map(group => ({
        id: group.id,
        name: group.name,
        members: cast.listCharactersByGroup(group.id).length,
    }));
    return answerJson({ stage, groups, characters });
};

/**
 * The cast group `ref` names: by id, then by exact name (trimmed). `create` when no group has that
 * name, so "file her under NPC" works on a project that has no NPC group yet. A name two groups share
 * is refused rather than resolved to the first, as everywhere else an agent names something.
 */
export function resolveCharacterGroup(
    cast: Pick<CharacterService, "listGroups" | "getGroup">,
    ref: string,
): { kind: "existing"; id: string; name: string } | { kind: "create"; name: string } {
    const byId = cast.getGroup(ref);
    if (byId) {
        return { kind: "existing", id: byId.id, name: byId.name };
    }
    const name = ref.trim();
    if (!name) {
        throw refuse("invalid_args", "`group` must name a group (its name or id), or be null to take the character out of its group.");
    }
    const named = cast.listGroups().filter(group => group.name.trim() === name);
    if (named.length > 1) {
        throw refuse("invalid_args", `${named.length} character groups are called "${name}".`, "Name the group by id (characters_list lists `groups`).");
    }
    return named[0] ? { kind: "existing", id: named[0].id, name: named[0].name } : { kind: "create", name };
}

type PoseInput = { name: string; asset: string };

function readPoses(raw: unknown): PoseInput[] | undefined {
    if (raw === undefined || raw === null) {
        return undefined;
    }
    if (!Array.isArray(raw)) {
        throw refuse("invalid_args", "`poses` must be an array of { name, asset }.");
    }
    return raw.map((item, index) => {
        const pose = item as Partial<PoseInput> | null;
        if (!pose || typeof pose.name !== "string" || !pose.name.trim() || typeof pose.asset !== "string" || !pose.asset.trim()) {
            throw refuse("invalid_args", `poses[${index}] needs a \`name\` and an \`asset\`.`);
        }
        return { name: pose.name.trim(), asset: pose.asset.trim() };
    });
}

/**
 * What `entranceTransform` asks for: leave it, clear it, fit it to the art (`framed`: the visual-novel
 * framing a new character gets; `standing`: the whole figure on the bottom edge), or state it.
 */
export type EntranceInput = { kind: "keep" } | { kind: "clear" } | { kind: "framed" } | { kind: "standing" } | { kind: "set"; props: StoryTransformProps };

const ENTRANCE_KEYS = ["zoom", "scaleX", "scaleY", "position"] as const;
const POSITION_KEYS = ["xalign", "yalign", "xoffset", "yoffset"] as const;

export function readEntrance(args: Record<string, unknown>): EntranceInput {
    if (!("entranceTransform" in args) || args.entranceTransform === undefined) {
        return { kind: "keep" };
    }
    const raw = args.entranceTransform;
    if (raw === null) {
        return { kind: "clear" };
    }
    if (raw === "standing" || raw === "framed") {
        return { kind: raw };
    }
    if (typeof raw !== "object" || Array.isArray(raw)) {
        throw refuse("invalid_args", "`entranceTransform` must be \"framed\", \"standing\", null, or { zoom, scaleX, scaleY, position }.");
    }
    const record = raw as Record<string, unknown>;
    const props: StoryTransformProps = {};
    for (const key of Object.keys(record)) {
        if (!(ENTRANCE_KEYS as readonly string[]).includes(key)) {
            throw refuse("invalid_args", `entranceTransform.${key}: not a channel this tool sets (expected ${ENTRANCE_KEYS.join(", ")}).`);
        }
    }
    for (const key of ["zoom", "scaleX", "scaleY"] as const) {
        const value = record[key];
        if (value === undefined) {
            continue;
        }
        if (typeof value !== "number" || !Number.isFinite(value) || (key === "zoom" && value <= 0)) {
            throw refuse("invalid_args", `entranceTransform.${key} must be a ${key === "zoom" ? "positive " : ""}number.`);
        }
        props[key] = value;
    }
    if (record.position !== undefined) {
        const position = record.position as Record<string, unknown> | null;
        if (!position || typeof position !== "object" || Array.isArray(position)) {
            throw refuse("invalid_args", "entranceTransform.position must be { xalign, yalign, xoffset, yoffset }.");
        }
        const next: NonNullable<StoryTransformProps["position"]> = {};
        for (const [key, value] of Object.entries(position)) {
            if (!(POSITION_KEYS as readonly string[]).includes(key) || typeof value !== "number" || !Number.isFinite(value)) {
                throw refuse("invalid_args", `entranceTransform.position.${key}: expected a number under one of ${POSITION_KEYS.join(", ")}.`);
            }
            next[key as (typeof POSITION_KEYS)[number]] = value;
        }
        props.position = next;
    }
    return { kind: "set", props };
}

/**
 * What the framing is computed from besides the picture's size: where the figure sits in it, and a
 * cast member whose art is the same size, whose scale and baseline a newly fitted character shares.
 */
export type EntranceFit = { measure?: SpriteMeasure | null; match?: EntranceMatch | null };

/** What a call did to a character's art: gave her the first she has, replaced what she had, or neither. */
export type ArtChange = "first" | "replaced" | "none";

/** The {@link ArtChange} of a call that writes art to `character`, null for one being created. */
export function artChangeOn(character: Character | null | undefined, writesArt: boolean): ArtChange {
    if (!writesArt) {
        return "none";
    }
    const look = character ? captureDefaultLook(character) : { layers: [] };
    // A puppet has no layers to list and is still art she had.
    return look === null || look.layers.length > 0 ? "replaced" : "first";
}

/** Whether `applyEntrance` will fit the defaults to the art, and so needs an {@link EntranceFit}. */
export function entranceNeedsFit(profile: Character["profile"], entrance: EntranceInput, art: ArtChange): boolean {
    return entrance.kind === "framed" || (art === "first" && entrance.kind === "keep" && profile.getEntranceTransform() === undefined);
}

/** Measure the draft's figure and find a same-sized cast member, for `applyEntrance`. */
export async function readEntranceFit(ctx: WorkspaceContext, draft: Character, sprite: PixelSize | null, entrance: EntranceInput): Promise<EntranceFit> {
    // An explicit "framed" frames her on her own figure; only the automatic first fit follows the cast.
    const [match] = entrance.kind === "framed" ? [] : await castEntranceMatches(ctx, draft, sprite);
    return { match: match ?? null, measure: match ? null : await measureCharacterSprite(ctx, draft) };
}

/**
 * Set a character's entrance defaults on `profile` as `entrance` asks, given the default look's
 * pixel size. Returns a sentence for the answer when a default was chosen without being asked for.
 *
 * A character that gets art and has none is fitted: the stage's neutral would centre it vertically,
 * which no visual novel wants, and an agent cannot see the stage to notice. She shares the scale and
 * baseline of a cast member whose art is the same size (`fitting.match`), or is framed on her
 * measured figure. A character that already has defaults keeps them - they are an author's decision -
 * and so does one that had art and none: her rows were placed without any. When her art was just
 * replaced a warning says what she was left with, since it was chosen for other pixels (the
 * skeleton's demo cast is tuned for its demo sprite).
 */
export function applyEntrance(
    profile: Character["profile"],
    entrance: EntranceInput,
    sprite: PixelSize | null,
    stage: PixelSize,
    art: ArtChange,
    warnings: string[],
    fitting: EntranceFit = {},
): string {
    if (entrance.kind === "set") {
        profile.setEntranceTransform(entrance.props);
        return "";
    }
    if (entrance.kind === "clear") {
        profile.setEntranceTransform(undefined);
        return "";
    }
    const fit = entrance.kind === "framed" || entrance.kind === "standing";
    if (fit || (art === "first" && profile.getEntranceTransform() === undefined)) {
        if (!sprite) {
            if (fit) {
                throw refuse("unavailable", `"${profile.getName()}" has no readable picture to fit.`, "Give it art first, or state `entranceTransform` as numbers.");
            }
            return "";
        }
        if (!fit && fitting.match) {
            profile.setEntranceTransform(sharedCastScale(fitting.match.props));
            return ` Entrance scale and baseline shared with "${fitting.match.name}", whose art is the same size, so their heights compare as drawn.`;
        }
        profile.setEntranceTransform(entrance.kind === "standing"
            ? standingEntrance(sprite, stage)
            : framedEntrance(sprite, stage, fitting.measure ?? undefined));
        return fit ? "" : " Entrance set to the framed default, measured on the figure (head under the top edge; a full-length figure shows its top 80%).";
    }
    if (art !== "none" && profile.getEntranceTransform() === undefined) {
        warnings.push(
            `"${profile.getName()}" had art and no entrance defaults, and still has none, so the rows already in the story keep their placement. `
            + "Check drawnAtCenter below; pass `entranceTransform: \"framed\"` (or \"standing\") to fit them to the new art - every row that states no zoom or yoffset moves with it.",
        );
    } else if (art !== "none") {
        warnings.push(
            `"${profile.getName()}" keeps its entrance defaults ${JSON.stringify(profile.getEntranceTransform())}, chosen for its previous art. `
            + "Check drawnAtCenter below; pass `entranceTransform: \"framed\"` (or \"standing\") to refit them to the new art, or state them.",
        );
    }
    return "";
}

export const characterUpsert: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const id = readOptionalString(args, "id");
    const name = readOptionalString(args, "name");
    const nicknames = readOptionalStringArray(args, "nicknames");
    const nameColor = readOptionalString(args, "nameColor");
    const poses = readPoses(args.poses);
    const defaultPose = readOptionalString(args, "defaultPose");
    const entrance = readEntrance(args);
    const confirmSwitch = args.confirmSwitch === true;
    const avatarArgs = readAvatarArgs(args);
    if (args.behaviours !== undefined && args.behaviours !== null && (typeof args.behaviours !== "object" || Array.isArray(args.behaviours))) {
        throw refuse("invalid_args", "`behaviours` must be { startSpeaking?: string[], stopSpeaking?: string[] } or null.");
    }
    if (args.group !== undefined && args.group !== null && typeof args.group !== "string") {
        throw refuse("invalid_args", "`group` must be a group's name or id, or null to take the character out of its group.");
    }
    const groupArg = args.group as string | null | undefined;
    if (!id && !name) {
        throw refuse("invalid_args", "Give the character's `id` (to update one) or `name`.");
    }
    if (nameColor && typeof CSS !== "undefined" && !CSS.supports("color", nameColor)) {
        throw refuse("invalid_args", `"${nameColor}" is not a CSS colour.`);
    }
    // Every pose's image is resolved before anything is written, so a typo writes nothing.
    const poseAssets = (poses ?? []).map(pose => ({ name: pose.name, assetId: resolveAsset(ctx, pose.asset, AssetType.Image).id }));
    if (defaultPose && poses && !poses.some(pose => pose.name === defaultPose)) {
        throw refuse("invalid_args", `\`defaultPose\` "${defaultPose}" is not one of the poses given.`);
    }
    // Avatar pictures likewise, so a misspelt asset leaves the character untouched.
    const avatarRequest: AvatarRequest = {
        ...(avatarArgs.avatarAxes !== undefined ? { avatarAxes: avatarArgs.avatarAxes } : {}),
        ...(avatarArgs.defaultAvatar !== undefined
            ? { defaultAvatar: avatarArgs.defaultAvatar === null ? null : resolveAsset(ctx, avatarArgs.defaultAvatar, AssetType.Image).id }
            : {}),
        ...(avatarArgs.avatars
            ? {
                avatars: Object.fromEntries(Object.entries(avatarArgs.avatars).map(([key, ref]) =>
                    [key, ref === null ? null : resolveAsset(ctx, ref, AssetType.Image).id])),
            }
            : {}),
    };

    const cast = ctx.services.get<CharacterService>(Services.Character);
    const groupTarget = typeof groupArg === "string" ? resolveCharacterGroup(cast, groupArg) : groupArg;
    let character: Character | null = id ? cast.getCharacter(id) ?? null : null;
    if (id && !character) {
        throw refuse("not_found", `No character with id ${id}.`, "Call characters_list for the ids.");
    }
    if (!character && name) {
        character = findCharacter(cast, name);
    }
    follow.describeCall(request.callId, name ?? character?.profile.getName() ?? "");
    const kind = character?.profile.appearance.getKind() ?? "preset";
    const warnings: string[] = [];
    if (character && kind !== "preset") {
        if (poses) {
            // Poses on a layered or puppet character is a request to make it a preset one - the cold
            // switch, which discards its looks and so has to be confirmed after seeing the cost.
            warnings.push(...await coldSwitchCheck(ctx, character, "preset", confirmSwitch));
        } else if (defaultPose) {
            throw refuse("unavailable", `"${character.profile.getName()}" is a ${kind} character, which has no poses.`, kind === "layered" ? "Its looks are axes and tags: character_layered_set." : undefined);
        } else if ((entrance.kind === "standing" || entrance.kind === "framed") && kind !== "layered") {
            throw refuse("unavailable", `"${character.profile.getName()}" is a ${kind} character, which has no single picture to fit; state \`entranceTransform\` as numbers instead.`);
        }
    }

    // Read before writing, so an opaque picture is reported with the write rather than discovered on
    // the stage. A pose that will not read is not refused - the pose list is the author's to keep.
    const poseFacts = new Map<string, ImageFacts | null>();
    for (const pose of poseAssets) {
        if (!poseFacts.has(pose.assetId)) {
            poseFacts.set(pose.assetId, await readImageFacts(ctx, pose.assetId));
        }
    }
    for (const facts of poseFacts.values()) {
        if (facts && facts.header.alpha === false) {
            warnings.push(opaqueImageWarning(facts.name, facts.header));
        }
    }

    // Shaped on a detached copy and landed whole, so the call is one step of undo.
    const created = !character;
    const draft = character ? Character.fromJSON(character.toJSON()) : cast.draftCharacter(name!, "preset");
    const profile = draft.profile;
    if (!created && name && name !== profile.getName()) {
        profile.setName(name);
    }
    if (nameColor !== undefined && nameColor !== profile.getColor()) {
        profile.setColor(nameColor);
    }
    if (nicknames) {
        for (const existing of [...profile.getNicknames()]) {
            if (!nicknames.includes(existing)) {
                profile.removeNickname(existing);
            }
        }
        for (const nickname of nicknames.map(item => item.trim()).filter(Boolean)) {
            if (!profile.hasNickname(nickname)) {
                profile.addNickname(nickname);
            }
        }
    }
    const appearance = profile.appearance;
    if (poses && appearance.getKind() !== "preset") {
        appearance.setKind("preset");
    }
    if (poses) {
        const avatarsByPose = presetAvatarsByPoseName(appearance);
        for (const pose of [...appearance.getPoses()]) {
            appearance.removePose(pose.id);
        }
        for (const pose of poseAssets) {
            const made = appearance.createPose(pose.name);
            if (made) {
                appearance.setPoseAsset(made.id, pose.assetId);
            }
        }
        carryPresetAvatars(appearance, avatarsByPose);
    }
    if (defaultPose) {
        const pose = appearance.getPoses().find(item => item.name === defaultPose);
        if (!pose) {
            throw refuse("not_found", `"${profile.getName()}" has no pose "${defaultPose}".`);
        }
        appearance.setDefaultPoseId(pose.id);
    }
    if (asksForAvatars(avatarArgs)) {
        applyAvatarRequest(appearance, assetId => profile.setDefaultAvatarAssetId(assetId), profile.getName(), avatarRequest);
    }
    // Read against the live cast, so a line may name this character by the name the call just gave it
    // only once it is saved; lines name characters by their current names.
    const behaviours = readBehaviourLines(ctx, args.behaviours, profile.getBehaviours());
    if (behaviours !== undefined) {
        profile.setBehaviours(behaviours ?? undefined);
    }

    const stage = stageSize(ctx);
    const defaultAssetId = appearance.getKind() === "preset" ? appearance.resolvePoseAssetId(undefined) : null;
    const defaultSprite = defaultAssetId
        ? (poseFacts.get(defaultAssetId) ?? await readImageFacts(ctx, defaultAssetId))?.size ?? null
        : await defaultSpriteSize(ctx, draft);
    const art = artChangeOn(character, Boolean(poses && poses.length > 0));
    const fitting = entranceNeedsFit(profile, entrance, art) ? await readEntranceFit(ctx, draft, defaultSprite, entrance) : {};
    const entranceNote = applyEntrance(profile, entrance, defaultSprite, stage, art, warnings, fitting);

    // Reading the stories and measuring the poses took a while; the author may have paused meanwhile.
    assertAgentMayStillWrite({ ctx, request, follow });
    // A group the call names but the project lacks is made now, after every check has passed, so a
    // refused call leaves no empty group behind. Making a group is not a step of undo - it is not in
    // the Characters panel either - so undoing the call puts the character back and leaves the group.
    let groupNote = "";
    if (groupTarget === null) {
        profile.setGroupId(undefined);
    } else if (groupTarget?.kind === "existing") {
        profile.setGroupId(groupTarget.id);
    } else if (groupTarget?.kind === "create") {
        profile.setGroupId(cast.createGroup(groupTarget.name).id);
        groupNote = ` Created the character group "${groupTarget.name}" (undo leaves the group, empty).`;
    }
    const changed = commitRecord(cast, draft.toJSON() as StoredCharacter, created);
    await characterLanded(cast, profile.getId());
    const current = cast.getCharacter(profile.getId()) ?? draft;
    return answerJson(
        {
            created,
            character: describeCharacter(current, assetsService(ctx), stage, defaultSprite, cast, behaviourLinesOf(ctx, current.profile.getBehaviours())),
            ...(groupTarget?.kind === "create" ? { createdGroup: groupTarget.name } : {}),
            ...(warnings.length > 0 ? { warnings } : {}),
        },
        `${created ? "Created" : changed ? "Updated" : "Nothing to change on"} character "${current.profile.getName()}".${entranceNote}${groupNote}`
            + `${changed ? " One step of undo in Studio." : ""}${warnings.length > 0 ? ` ${warnings.length} warning(s).` : ""}`,
    );
};

/**
 * Delete a character, refusing while anything still names it.
 *
 * Studio's own deletion keeps the lines a deleted character spoke, as lines under a bare name - the
 * right thing for an author who knows what they are removing. An agent clearing out demo content
 * should not silently turn a cast member's lines into nameless ones, and a stage row or a blueprint
 * naming the character has no such fallback at all. So the refusal lists every place first; the
 * deletion is Studio's own, one step of undo on the project's stack.
 */
export const characterDelete: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const ref = readString(args, "character");
    const cast = ctx.services.get<CharacterService>(Services.Character);
    let character = cast.getCharacter(ref);
    if (!character) {
        const named = cast.listCharacter().filter(item => item.profile.getName() === ref);
        if (named.length > 1) {
            throw refuse("invalid_args", `${named.length} characters are called "${ref}".`, "Name the character by id (characters_list).");
        }
        character = named[0];
    }
    if (!character) {
        throw refuse("not_found", `No character "${ref}".`, "Call characters_list for the names and ids.");
    }
    const id = character.profile.getId();
    const name = character.profile.getName();
    follow.describeCall(request.callId, name);
    const { stories } = await loadAllStories(ctx);
    const referrers = [
        ...storyReferencesTo(stories, id),
        ...blueprintReferencesTo(liveBlueprintDocument(ctx), id),
        ...uiReferencesTo(uiDocumentService(ctx).getDocument(), id),
    ];
    if (referrers.length > 0) {
        throw refuse(
            "unavailable",
            `"${name}" is still named in ${referrers.length} place(s):\n${formatReferrers(referrers)}`,
            "Rewrite or delete those rows first (story_apply, or scene_delete for a whole scene), then delete the character.",
        );
    }
    assertAgentMayStillWrite({ ctx, request, follow }, "Nothing was deleted.");
    if (!(await cast.deleteCharacter(id))) {
        throw refuse("unavailable", `"${name}" could not be deleted.`);
    }
    return answerJson({ deleted: { id, name } }, `Deleted character "${name}". One step of undo in Studio.`);
};

function describeVariable(entry: VariableRegistryEntry) {
    return {
        id: entry.id,
        name: entry.name,
        scope: entry.scope,
        valueType: entry.valueType,
        defaultValue: entry.defaultValue ?? null,
        description: entry.description ?? null,
    };
}

export const variablesList: AgentToolHandler = async (_args, { ctx }) => {
    const registry = ctx.services.get<VariableRegistryService>(Services.VariableRegistry);
    return answerJson({ variables: registry.listEntries().map(describeVariable) });
};

const VALUE_TYPES = ["number", "boolean", "string"] as const;
type AgentValueType = (typeof VALUE_TYPES)[number];

function checkDefault(valueType: string, value: unknown): StoryLiteralValue | undefined {
    if (value === undefined) {
        return undefined;
    }
    const ok =
        (valueType === "number" && typeof value === "number" && Number.isFinite(value))
        || (valueType === "boolean" && typeof value === "boolean")
        || (valueType === "string" && typeof value === "string");
    if (!ok) {
        throw refuse("invalid_args", `\`defaultValue\` must be a ${valueType}.`);
    }
    return value as StoryLiteralValue;
}

/** A variable by name or id - the same lookup every variable tool uses. */
function findVariable(registry: VariableRegistryService, ref: string): VariableRegistryEntry {
    const byId = registry.getEntry(ref);
    if (byId) {
        return byId;
    }
    const named = registry.listEntries().filter(entry => entry.name === ref);
    if (named.length > 1) {
        throw refuse("invalid_args", `${named.length} variables are called "${ref}".`, "Name the variable by id (variables_list).");
    }
    if (named.length === 0) {
        throw refuse("not_found", `No variable "${ref}".`, "Call variables_list for the names and ids.");
    }
    return named[0];
}

/**
 * In a team project, wait until the server's effect of this call's edit to `id` has come back, so the
 * entry the answer describes is the one now in the registry. At once everywhere else.
 */
function variableLanded(registry: VariableRegistryService, id: string): Promise<boolean> {
    return awaitLanded(() => !registry.isEntryInFlight(id), listener => registry.onRegistryChanged(listener));
}

/**
 * Registry edits ride the blueprint history channel, under the same scope the Variables panel uses,
 * so one call is one step of undo there - a rename, a retype and a description together included.
 */
function inVariableHistory<T>(ctx: WorkspaceContext, action: () => T): T {
    return ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint).runBlueprintHistoryTransaction(VARIABLE_PANEL_HISTORY_SCOPE_ID, action);
}

/**
 * Create a variable, or update one: by `id` (which is how one is renamed - story rows and nodes
 * hold the id, so they follow), else by exact `name`. `name` and `valueType` are required only to
 * create; the schema cannot say "required unless `id`", so the check is here.
 */
export const variableUpsert: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const id = readOptionalString(args, "id");
    const name = readOptionalString(args, "name");
    const valueType = readOptionalString(args, "valueType");
    if (valueType !== undefined && !VALUE_TYPES.includes(valueType as AgentValueType)) {
        throw refuse("invalid_args", `\`valueType\` must be one of ${VALUE_TYPES.join(", ")}.`);
    }
    const scopeArg = readOptionalString(args, "scope") as VariableRegistryScope | undefined;
    if (scopeArg !== undefined && scopeArg !== "saved" && scopeArg !== "persistent") {
        throw refuse("invalid_args", "`scope` must be saved or persistent.");
    }
    // Raw rather than through `readOptionalString`, which reads "" as absent: "" is how a
    // description is cleared.
    const rawDescription = args.description;
    if (rawDescription !== undefined && rawDescription !== null && typeof rawDescription !== "string") {
        throw refuse("invalid_args", "`description` must be a string.");
    }
    const description = typeof rawDescription === "string" ? rawDescription.trim() : undefined;
    if (!id && !name) {
        throw refuse("invalid_args", "Give the variable's `id` (to update or rename one) or its `name`.");
    }

    const registry = ctx.services.get<VariableRegistryService>(Services.VariableRegistry);
    let entry: VariableRegistryEntry | undefined;
    if (id) {
        entry = registry.getEntry(id);
        if (!entry) {
            throw refuse("not_found", `No variable with id ${id}.`, "Call variables_list for the ids.");
        }
    } else {
        const existing = registry.listEntries().filter(item => item.name === name);
        if (existing.length > 1) {
            throw refuse("invalid_args", `${existing.length} variables are called "${name}".`, "Name the variable by id (variables_list).");
        }
        entry = existing[0];
    }
    follow.describeCall(request.callId, name ?? entry?.name ?? "");

    if (!entry) {
        if (!valueType) {
            throw refuse("invalid_args", "`valueType` is required to create a variable.", "To update or rename an existing one, give its `id`.");
        }
        const scope = scopeArg ?? "saved";
        const defaultValue = checkDefault(valueType, args.defaultValue);
        const made = inVariableHistory(ctx, () => registry.createEntry(scope, { name: name!, valueType, defaultValue, description }));
        await variableLanded(registry, made.id);
        const stored = registry.getEntry(made.id) ?? made;
        return answerJson({ created: true, variable: describeVariable(stored) }, `Created ${scope} variable "${stored.name}". One step of undo in Studio.`);
    }

    // A copy, not the registry's own record: the registry mutates that record in place, so after the
    // update below it already holds the new type and name, and every "did the type change" question
    // asked of it answers no. That is how a retype went by without the warning this tool promises.
    const target = { ...entry };
    if (scopeArg && target.scope !== scopeArg) {
        throw refuse("unavailable", `"${target.name}" is a ${target.scope} variable.`, "A variable cannot move between saved and persistent; create a new one and delete this one (variable_delete).");
    }
    if (name && name !== target.name) {
        const clash = registry.listEntries().find(item => item.id !== target.id && item.name === name);
        if (clash) {
            throw refuse("invalid_args", `Another ${clash.scope} variable is already called "${name}".`);
        }
    }
    const nextType = (valueType ?? target.valueType) as StoryVariableValueType;
    const defaultValue = checkDefault(nextType, args.defaultValue);
    inVariableHistory(ctx, () => {
        if (name && name !== target.name) {
            registry.renameEntry(target.id, name);
        }
        if (valueType && valueType !== target.valueType) {
            // Retype and default together, as the panel does: they hold each other up.
            registry.setEntryValueType(target.id, valueType as AgentValueType, defaultValue);
        } else if (defaultValue !== undefined) {
            registry.setEntryDefault(target.id, defaultValue);
        }
        if (description !== undefined && description !== (target.description ?? "")) {
            registry.setEntryDescription(target.id, description || undefined);
        }
    });
    await variableLanded(registry, target.id);
    const updated = registry.getEntry(target.id) ?? target;
    // A retype rewrites the variable and nothing that uses it: a `/set` still writing the old type,
    // or a branch still testing it as one, is left as it was and goes wrong at play time. Said here,
    // with each row, rather than left for the agent to find in a playtest.
    const warnings: string[] = [];
    if (valueType && valueType !== target.valueType) {
        const { stories } = await loadAllStories(ctx);
        const misfits = storyUsesNotFitting(stories, target.id, valueType as StoryVariableValueType);
        if (misfits.length > 0) {
            warnings.push(
                `${misfits.length} story row(s) still use "${updated.name}" as a ${target.valueType}, which a ${valueType} `
                    + `no longer fits; rewrite them with story_apply:\n${formatReferrers(misfits)}`,
            );
        }
        const elsewhere = [
            ...blueprintReferencesTo(liveBlueprintDocument(ctx), target.id),
            ...uiReferencesTo(uiDocumentService(ctx).getDocument(), target.id),
        ];
        if (elsewhere.length > 0) {
            warnings.push(
                `"${updated.name}" is also used by ${elsewhere.length} blueprint(s) or element(s), whose values were not checked `
                    + `against the new type - look at them (blueprint_show):\n${formatReferrers(elsewhere)}`,
            );
        }
    }
    return answerJson(
        { created: false, variable: describeVariable(updated), ...(warnings.length > 0 ? { warnings } : {}) },
        `Updated variable "${updated.name}". One step of undo in Studio.${warnings.length > 0 ? `\n${warnings.join("\n")}` : ""}`,
    );
};

/**
 * Delete a global variable, refusing while anything still uses it.
 *
 * Studio's own deletion clears every `Get`/`Set` node that named the variable and leaves them empty,
 * which an author deleting by hand can see; story rows reading it have no such sweep and would fail
 * at play time. An agent clearing out the skeleton's demo variables should do neither silently, so
 * the refusal lists every row, blueprint and element first. The deletion itself is Studio's own,
 * one step of undo on the Variables panel's history.
 */
export const variableDelete: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const ref = readString(args, "variable");
    const registry = ctx.services.get<VariableRegistryService>(Services.VariableRegistry);
    const entry = findVariable(registry, ref);
    follow.describeCall(request.callId, entry.name);
    const { stories } = await loadAllStories(ctx);
    const referrers = [
        ...storyReferencesTo(stories, entry.id),
        ...blueprintReferencesTo(liveBlueprintDocument(ctx), entry.id),
        ...uiReferencesTo(uiDocumentService(ctx).getDocument(), entry.id),
    ];
    if (referrers.length > 0) {
        throw refuse(
            "unavailable",
            `"${entry.name}" is still used in ${referrers.length} place(s):\n${formatReferrers(referrers)}`,
            "Rewrite those rows (story_apply) or blueprints (blueprint_apply) first, then delete the variable. To keep it under a new name, use variable_upsert with its id.",
        );
    }
    assertAgentMayStillWrite({ ctx, request, follow }, "Nothing was deleted.");
    const blueprints = ctx.services.get<LocalBlueprintService>(Services.LocalBlueprint);
    const deleted = entry.scope === "persistent"
        ? blueprints.deletePersistentVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, entry.id)
        : blueprints.deleteSavedRegistryVariable(VARIABLE_PANEL_HISTORY_SCOPE_ID, entry.id);
    if (!deleted) {
        throw refuse("unavailable", `"${entry.name}" cannot be deleted right now: the live session this project is in cannot carry the deletion.`);
    }
    return answerJson(
        { deleted: describeVariable(entry), variables: registry.listEntries().map(describeVariable) },
        `Deleted ${entry.scope} variable "${entry.name}". One step of undo in Studio.`,
    );
};

export const audioTracksList: AgentToolHandler = async (_args, { ctx }) => {
    const tracks = ctx.services.get<AudioTrackService>(Services.AudioTracks).listTracks();
    return answerJson({
        tracks: tracks.map(track => ({
            id: track.id,
            name: track.name,
            parentId: track.parentId,
            volume: track.volume,
            loop: track.loop,
            builtin: track.builtin === true,
        })),
    });
};
