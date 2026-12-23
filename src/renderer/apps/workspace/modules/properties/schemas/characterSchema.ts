import { Character } from "@/lib/workspace/services/character/Character";
import {
    PropertyEditorSchema,
    FieldDefinition,
    SelectOption,
    createPropertyEditorSchema,
} from "../framework";
import type { Translator } from "@shared/i18n";
import { requestNamedRename } from "../../refactor/renameRequests";
import { CharacterAvatarField } from "../fields/CharacterAvatarField";
import { CharacterAliasesField } from "../fields/CharacterAliasesField";
import { CharacterColorField } from "../fields/CharacterColorField";
import { CharacterVoiceTrackField } from "../fields/CharacterVoiceTrackField";
import { CharacterEntranceField } from "../fields/CharacterEntranceField";
import { CharacterBehavioursField } from "../fields/CharacterBehavioursField";

/** Translator function, threaded into schema builders since they run outside React. */
type TranslateFn = Translator["t"];

/**
 * Context for character property editor
 */
export interface CharacterEditorContext {
    character: Character;
    thumbnailUrl: string | null;
    /** A preset character's poses; empty for a layered one, whose default is per axis. */
    poses: Array<{ id: string; name: string }>;
}

/**
 * Character property editor schema
 */
export const characterPropertySchema = (t: TranslateFn) =>
    createPropertyEditorSchema<CharacterEditorContext>({
    id: "character",
    title: t("characters.properties.editorTitle"),
    fields: [
        {
            id: "thumbnail",
            type: "thumbnail",
            label: t("characters.properties.thumbnail"),
            getThumbnailUrl: (ctx) => ctx.thumbnailUrl,
            getThumbnailId: (ctx) => ctx.character.profile.getProfile().thumbnail,
            setThumbnail: async (ctx, id) => {
                ctx.character.profile.setThumbnail(id);
            },
            aspectRatio: 1,
            order: 10,
        },
        {
            id: "name",
            type: "text",
            label: t("common.name"),
            placeholder: t("characters.properties.namePlaceholder"),
            getValue: (ctx) => ctx.character.profile.getProfile().name,
            setValue: async (ctx, value) => {
                const name = value.trim();
                const previous = ctx.character.profile.getName();
                if (!name || name === previous) {
                    ctx.character.profile.setName(value);
                    return;
                }
                // Lines that speak as the old name with no character behind them are offered with it.
                requestNamedRename(
                    { kind: "character", characterId: ctx.character.profile.getId() },
                    name,
                    () => ctx.character.profile.setName(value),
                );
            },
            order: 20,
        },
        {
            // Under the name, because an alias is another way of writing it: a story line spoken as
            // an alias binds to this character, and the name box still shows the name.
            id: "nicknames",
            type: "custom",
            label: t("characters.properties.aliases"),
            tip: t("characters.properties.aliasesTip"),
            component: CharacterAliasesField,
            order: 22,
        },
        {
            // Beside the name, not down with the appearance: the accent tints the *nametag*, so it
            // belongs to how the character is identified rather than to how it is drawn.
            id: "color",
            type: "custom",
            label: t("characters.properties.color"),
            component: CharacterColorField,
            order: 25,
        },
        {
            id: "description",
            type: "textarea",
            label: t("common.description"),
            placeholder: t("characters.properties.descriptionPlaceholder"),
            rows: 4,
            getValue: (ctx) => ctx.character.profile.getProfile().description,
            setValue: async (ctx, value) => {
                ctx.character.profile.setDescription(value);
            },
            order: 30,
        },
        {
            id: "tags",
            type: "tags",
            label: t("characters.properties.tags"),
            addPlaceholder: t("characters.properties.addTagPlaceholder"),
            getValue: (ctx) => ctx.character.profile.getProfile().tags || [],
            addTag: async (ctx, tag) => {
                ctx.character.profile.addTag(tag);
            },
            removeTag: async (ctx, tag) => {
                ctx.character.profile.removeTag(tag);
            },
            order: 40,
        },
        {
            id: "defaultPose",
            type: "select",
            label: t("characters.properties.defaultPose"),
            placeholder: t("characters.properties.selectDefaultPose"),
            // A layered character has no poses at all - what it starts in is one default tag per
            // axis, set beside the axes in the editor - so the row is absent rather than empty.
            hidden: (ctx) => ctx.character.profile.appearance.getKind() !== "preset",
            options: (ctx): SelectOption[] => [
                { value: "", label: t("characters.properties.followFirstPose") },
                ...ctx.poses.map((pose) => ({ value: pose.id, label: pose.name })),
            ],
            getValue: (ctx) => ctx.character.profile.appearance.getDefaultPoseId() ?? "",
            setValue: async (ctx, value) => {
                const next = value === "" ? null : String(value);
                ctx.character.profile.appearance.setDefaultPoseId(next);
            },
            order: 50,
        },
        {
            id: "defaultAvatar",
            type: "custom",
            label: t("characters.properties.defaultAvatar"),
            component: CharacterAvatarField,
            order: 60,
        },
        {
            // With identity (name, accent, avatar) rather than with the appearance: which bus the
            // player turns down to quieten this character is a fact about the character, not about
            // how it is drawn, and it survives a kind switch exactly as the accent does.
            id: "voiceTrack",
            type: "custom",
            label: t("characters.properties.voiceTrack"),
            component: CharacterVoiceTrackField,
            order: 70,
        },
        {
            // Last, and with the appearance rather than with identity: this is how the character is
            // DRAWN when she comes on - the one part of that answer the character did not hold, so
            // every entrance row restated it.
            id: "entranceTransform",
            type: "custom",
            label: t("characters.properties.entrance"),
            tip: t("characters.properties.entranceTip"),
            component: CharacterEntranceField,
            order: 80,
        },
        {
            // Under who the character is and above how she is drawn. It was the last thing in the panel,
            // under the avatar, the voice track and the entrance defaults, and authors did not find it.
            // A section of its own with the help `?`: what a behaviour is cannot be read off the
            // controls, and the empty state draws only the add row.
            id: "behaviours",
            type: "section",
            title: t("characters.properties.behaviours"),
            helpTopic: "characterBehaviours",
            order: 45,
            fields: [
                {
                    id: "behaviours.editor",
                    type: "custom",
                    component: CharacterBehavioursField,
                },
            ],
        },
    ],
    showSavingIndicator: false,
});

