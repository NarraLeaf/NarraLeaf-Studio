import type { StoryDocument } from "@shared/types/story";
import type { Translator } from "@shared/i18n";
import type { StoryRowLookups } from "@/lib/story/storyRowProjection";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import type { StoryCustomCommandService } from "@/lib/workspace/services/story/StoryCustomCommandService";
import type { StoryService } from "@/lib/workspace/services/story/StoryService";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { narralangLookups } from "../narralang/narralangLookups";
import { storyBlueprintNameLookup } from "../scene-editor/useStoryBlueprintNames";
import { describePluginActionRow } from "../scene-editor/useStoryPluginActionCommands";

/**
 * Every name a row can print, for a sentence written into a file that leaves the project.
 *
 * On screen a row missing one of these is a click away from its inspector. On paper it is all the
 * reader gets, so an exporter that leaves a table out prints a row nobody can make sense of. Read
 * once per export: an export is a one-shot command over the project as it stands.
 */
export function storyFileRowLookups(
    services: WorkspaceContext["services"],
    document: StoryDocument,
    t: Translator["t"],
): StoryRowLookups {
    const inputActions = services.get<UIDocumentService>(Services.UIDocument).getDocument().actions ?? {};
    const pluginActions = new Map(services.get<StoryService>(Services.Story).listPluginActions().map(action => [action.id, action]));
    const customCommands = services.get<StoryCustomCommandService>(Services.StoryCustomCommands);
    return {
        ...narralangLookups(services, document),
        inputActionName: actionId => Object.values(inputActions).find(action => action.id === actionId)?.name ?? null,
        blueprintName: storyBlueprintNameLookup(services, t),
        pluginActionLabel: (_pluginId, actionId, params) => {
            const action = pluginActions.get(actionId);
            return action ? describePluginActionRow(action, params) : null;
        },
        customCommandName: commandId => customCommands.getCommand(commandId)?.name ?? null,
    };
}
