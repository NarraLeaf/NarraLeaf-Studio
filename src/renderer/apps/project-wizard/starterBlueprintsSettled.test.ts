/**
 * The shipped starter template already holds every blueprint opening it would make.
 *
 * A widget that takes a blueprint of its own is given one the first time the project is opened
 * (`UIBlueprintLifecycleCoordinator`): empty, named after the element, with an id worked out from
 * whose it is - so every machine makes the same record. That is a write to `uigraphs.json` all the
 * same. The template once shipped without the records for ninety of its widgets, and named one
 * component blueprint otherwise than its element, so every project made from it began with
 * ninety-one writes to its blueprints that nobody asked for - the kind of write a project under
 * version control shows as a change, and a team project sends to its server.
 *
 * The template can simply be written the way opening leaves it, which is what
 * `starterTemplateSettled.test.ts` holds the interface document to. This holds the blueprint
 * document to the same, in every language the template is written in, through the services that do
 * the work in Studio.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { UIDocument } from "@shared/types/ui-editor/document";
import type { UIGraphDocument } from "@shared/types/ui-editor/graph";
import { HistoryService } from "@/lib/workspace/services/history/HistoryService";
import { Services } from "@/lib/workspace/services/services";
import { LocalBlueprintService } from "@/lib/workspace/services/ui-editor/LocalBlueprintService";
import { UIBlueprintLifecycleCoordinator } from "@/lib/workspace/services/ui-editor/UIBlueprintLifecycleCoordinator";

const ROOT = path.join(process.cwd(), "resources/templates/skeleton");
const TREES = ["content", "content.zh", "content.ja"];

function read<T>(tree: string, file: string): T {
    return JSON.parse(fs.readFileSync(path.join(ROOT, tree, "editor/ui", file), "utf-8")) as T;
}

/** Run what opening the project runs over its blueprints, and answer how many times it wrote. */
function open(tree: string): { writes: number; graphs: UIGraphDocument } {
    const document = read<UIDocument>(tree, "uidoc.json");
    const graphs = read<UIGraphDocument>(tree, "uigraphs.json");
    let writes = 0;
    const history = new HistoryService();
    const blueprints = new LocalBlueprintService();
    const coordinator = new UIBlueprintLifecycleCoordinator();
    const context = {
        project: {},
        services: {
            get(service: Services) {
                switch (service) {
                    case Services.History:
                        return history;
                    case Services.LocalBlueprint:
                        return blueprints;
                    case Services.UIDocument:
                        return { getDocument: () => document, setAfterMutateHook: () => undefined };
                    case Services.UIGraph:
                        return {
                            getDocument: () => graphs,
                            applyGraphMutation(mutate: (held: UIGraphDocument) => void) {
                                writes += 1;
                                mutate(graphs);
                            },
                        };
                    case Services.Uuid:
                        // Asked for by every helper and used by none of these: a blueprint made
                        // on opening takes its id from its owner, or two machines would make two.
                        return { generate: () => { throw new Error("Opening the template asked for a random id"); } };
                    default:
                        throw new Error(`Opening the template asked for a service this test does not stand in for: ${String(service)}`);
                }
            },
        },
        commandLineRun: false,
    };
    history.setContext(context as never);
    blueprints.setContext(context as never);
    coordinator.setContext(context as never);
    coordinator.syncFromUidoc();
    return { writes, graphs };
}

describe.each(TREES)("the skeleton's blueprints in %s", tree => {
    it("are all there: opening the project makes none and renames none", () => {
        const shipped = JSON.stringify(read<UIGraphDocument>(tree, "uigraphs.json"));
        const opened = open(tree);
        expect(opened.writes).toBe(0);
        expect(JSON.stringify(opened.graphs)).toBe(shipped);
    });

    it("include one for a widget that takes a blueprint and has nothing wired yet", () => {
        // Non-vacuous: the records this test is about are the empty ones, which nothing else in the
        // template refers to and so nothing else would miss.
        const { blueprintDocument } = read<UIGraphDocument>(tree, "uigraphs.json");
        const empty = Object.values(blueprintDocument.blueprints).filter(blueprint =>
            (blueprint.owner.kind === "widgetMain" || blueprint.owner.kind === "componentWidgetMain")
            && Object.keys(blueprint.graphs.events).length === 0
            && Object.keys(blueprint.graphs.functions).length === 0);
        expect(empty.length).toBeGreaterThan(0);
    });
});
