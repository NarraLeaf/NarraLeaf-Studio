import { describe, expect, it } from "vitest";
import { BLUEPRINT_DOCUMENT_SCHEMA_VERSION } from "@shared/types/blueprint/schema";
import {
    BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE,
    BLUEPRINT_NODE_TYPE_EVENT_HEAD_INIT,
    BLUEPRINT_NODE_TYPE_LITERAL_FLOAT,
    BLUEPRINT_NODE_TYPE_LITERAL_JSON,
    BLUEPRINT_NODE_TYPE_PERSISTENT_GET,
    BLUEPRINT_NODE_TYPE_PERSISTENT_SET,
    BLUEPRINT_NODE_TYPE_SAVED_GET,
    BLUEPRINT_NODE_TYPE_SAVED_SET,
} from "@shared/types/blueprint/graph";
import { UI_DOCUMENT_SCHEMA_VERSION, type UIDocument, type UIElement } from "@shared/types/ui-editor/document";
import type { Blueprint, BlueprintDocument } from "@shared/types/blueprint/document";
import { HistoryService } from "../history/HistoryService";
import { Services } from "../services";
import { LocalBlueprintService, VARIABLE_PANEL_HISTORY_SCOPE_ID } from "./LocalBlueprintService";

function graphBlueprint(id = "bp-main"): Blueprint {
    return {
        id,
        name: "Main",
        owner: { kind: "surfaceMain", surfaceId: "surface-a" },
        members: {
            variables: {},
            fields: {},
            functions: {},
        },
        graphs: {
            events: {
                mouseClick: {
                    id: "mouseClick",
                    name: "Mouse Click",
                    graph: {
                        nodes: {
                            nodeA: {
                                id: "nodeA",
                                type: "test.node",
                                params: {
                                    value: 1,
                                },
                            },
                        },
                        edges: [],
                    },
                },
            },
            functions: {},
        },
    };
}

function blueprintDocument(): BlueprintDocument {
    const bp = graphBlueprint();
    return {
        schemaVersion: BLUEPRINT_DOCUMENT_SCHEMA_VERSION,
        blueprints: {
            [bp.id]: bp,
        },
        ownerRecords: {
            "surfaceMain:surface-a": {
                blueprintId: bp.id,
            },
        },
    };
}

function rootElement(): UIElement {
    return {
        id: "root-a",
        type: "nl.root",
        name: "Root",
        parentId: null,
        childrenIds: ["button-a"],
        layout: { x: 0, y: 0, width: 1280, height: 720, visible: true, opacity: 1 },
    };
}

function buttonElement(): UIElement {
    return {
        id: "button-a",
        type: "nl.button",
        name: "Button",
        parentId: "root-a",
        childrenIds: [],
        layout: { x: 0, y: 0, width: 100, height: 40, visible: true, opacity: 1 },
    };
}

function uiDocument(): UIDocument {
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "ui-doc",
        name: "UI",
        surfaces: [
            {
                id: "surface-a",
                name: "Surface A",
                host: "app",
                kind: "appSurface",
                designSize: { width: 1280, height: 720 },
                rootElementId: "root-a",
            },
        ],
        elements: {
            "root-a": rootElement(),
            "button-a": buttonElement(),
        },
        meta: {},
    };
}

type MockRegistryScope = "saved" | "persistent";
type MockRegistryEntry = {
    id: string;
    name: string;
    scope: MockRegistryScope;
    valueType: string;
    defaultValue?: unknown;
    storageKey: string;
    description?: string;
};

function createHarness(options: { filesOnDisk?: string[] } = {}) {
    let graphDocument = { blueprintDocument: blueprintDocument() };
    const graphMutations = { count: 0 };
    let nextId = 0;
    // In-memory stand-in for VariableRegistryService: persistent-variable CRUD now lives there, and
    // its state is captured into blueprint history so persistent edits undo with the blueprint edit.
    const registry: { schemaVersion: number; entries: Record<string, MockRegistryEntry> } = { schemaVersion: 1, entries: {} };
    // Same idea for SaveSchemaService: the save-field popover lives on a blueprint node card, so its
    // document is captured into blueprint history and restored with the same undo.
    const saveSchema: { schemaVersion: number; fields: Record<string, unknown> } = { schemaVersion: 1, fields: {} };
    let saveSchemaRevision = 0;
    const saveSchemaService = {
        getSchema() {
            return saveSchema;
        },
        getRevision() {
            return saveSchemaRevision;
        },
        replaceSchema(next: { schemaVersion: number; fields: Record<string, unknown> }) {
            saveSchema.schemaVersion = next.schemaVersion;
            saveSchema.fields = next.fields;
            saveSchemaRevision += 1;
        },
    };
    let registryRevision = 0;
    const registryService = {
        getRegistry() {
            return registry;
        },
        getRevision() {
            return registryRevision;
        },
        replaceRegistry(next: { schemaVersion: number; entries: Record<string, MockRegistryEntry> }) {
            registry.schemaVersion = next.schemaVersion;
            registry.entries = next.entries;
            registryRevision += 1;
        },
        listEntries() {
            return Object.values(registry.entries).sort((a, b) => a.name.localeCompare(b.name));
        },
        listEntriesInScope(scope: MockRegistryScope) {
            return this.listEntries().filter(entry => entry.scope === scope);
        },
        createEntry(scope: MockRegistryScope, input?: { name?: string; valueType?: string; defaultValue?: unknown }) {
            const id = `${scope === "saved" ? "saved" : "persist"}-${++nextId}`;
            const entry: MockRegistryEntry = {
                id,
                storageKey: id,
                name: input?.name ?? `${scope}_${id}`,
                scope,
                valueType: input?.valueType ?? "json",
                defaultValue: input?.defaultValue,
            };
            registry.entries[id] = entry;
            registryRevision += 1;
            return entry;
        },
        renameEntry(id: string, name: string) {
            if (registry.entries[id]) {
                registry.entries[id].name = name;
                registryRevision += 1;
            }
        },
        setEntryValueType(id: string, valueType: string) {
            if (registry.entries[id]) {
                registry.entries[id].valueType = valueType;
                registryRevision += 1;
            }
        },
        setEntryDefault(id: string, defaultValue: unknown) {
            if (registry.entries[id]) {
                registry.entries[id].defaultValue = defaultValue;
                registryRevision += 1;
            }
        },
        // True outside a live session, which is what this harness stands for. The real service
        // answers false only where nothing can carry the node sweep a removal implies.
        canDeleteEntry() {
            return true;
        },
        /** Whether a live session owns this registry. Flipped by the one test that is about that. */
        shared: false,
        isShared() {
            return this.shared;
        },
        deleteEntry(id: string) {
            delete registry.entries[id];
            registryRevision += 1;
            return true;
        },
    };
    const uidoc = {
        document: uiDocument(),
        getDocument() {
            return this.document;
        },
        restoreDocumentFromHistory(document: UIDocument) {
            this.document = document;
        },
    };
    // Blueprint undo stacks live in HistoryService now; this service supplies the snapshots.
    const historyService = new HistoryService();
    const service = new LocalBlueprintService();
    // A project folder that holds `filesOnDisk` and remembers what was written into it.
    const filesOnDisk = new Set(options.filesOnDisk ?? []);
    const written = new Map<string, string>();
    const fileSystem = {
        async isFileExists(path: string) {
            return { ok: true, data: filesOnDisk.has(path) };
        },
        async writeFileNoFollowOrCreate(path: string, data: string) {
            written.set(path, data);
            filesOnDisk.add(path);
            return { ok: true, data: undefined };
        },
    };
    let graphRevision = 0;
    const reloadGraph = (document: BlueprintDocument) => {
        graphDocument = { blueprintDocument: document };
        graphRevision = 0;
    };
    const context = {
        project: { resolve: (segments: string[]) => ["/project", ...segments].join("/") } as any,
        services: {
            get(serviceId: Services) {
                if (serviceId === Services.FileSystem) {
                    return fileSystem;
                }
                if (serviceId === Services.History) {
                    return historyService;
                }
                if (serviceId === Services.UIGraph) {
                    return {
                        getDocument() {
                            return graphDocument;
                        },
                        getRevision() {
                            return graphRevision;
                        },
                        applyGraphMutation(mutator: (document: typeof graphDocument) => void) {
                            graphMutations.count += 1;
                            mutator(graphDocument);
                            graphRevision += 1;
                        },
                    };
                }
                if (serviceId === Services.UIDocument) {
                    return uidoc;
                }
                if (serviceId === Services.Uuid) {
                    return { generate: () => `generated-id-${++nextId}` };
                }
                if (serviceId === Services.VariableRegistry) {
                    return registryService;
                }
                if (serviceId === Services.SaveSchema) {
                    return saveSchemaService;
                }
                throw new Error(`Unexpected service ${serviceId}`);
            },
        } as any,
        commandLineRun: false,
    };
    historyService.setContext(context);
    service.setContext(context);
    return { service, historyService, get graphDocument() { return graphDocument; }, uidoc, registryService, saveSchemaService, graphMutations, reloadGraph, written };
}

describe("LocalBlueprintService persistent variables (M-VAR registry)", () => {
    it("delegates CRUD to the registry and undoes/redoes it through blueprint history", () => {
        const { service, registryService } = createHarness();

        const created = service.createPersistentVariable("bp-main", { name: "Gold", valueType: "number", defaultValue: 100 });
        expect(registryService.listEntries().map(e => e.name)).toEqual(["Gold"]);
        expect(service.canUndoBlueprint("bp-main")).toBe(true);

        // Undo removes the newly-created variable; redo brings it back.
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(registryService.listEntries()).toEqual([]);
        expect(service.redoBlueprint("bp-main")).toBe(true);
        expect(registryService.listEntries().map(e => e.name)).toEqual(["Gold"]);

        // Rename is on the same undo stack.
        service.renamePersistentVariable("bp-main", created.id, "Coins");
        expect(registryService.getRegistry().entries[created.id].name).toBe("Coins");
        service.undoBlueprint("bp-main");
        expect(registryService.getRegistry().entries[created.id].name).toBe("Gold");

        // Delete then undo restores the entry.
        service.deletePersistentVariable("bp-main", created.id);
        expect(registryService.listEntries()).toEqual([]);
        service.undoBlueprint("bp-main");
        expect(registryService.listEntries().map(e => e.name)).toEqual(["Gold"]);
    });

    it("takes back only its own variable edits, not ones made from another stack since", () => {
        const { service, registryService } = createHarness();
        const panel = VARIABLE_PANEL_HISTORY_SCOPE_ID;
        const gold = service.createPersistentVariable(panel, { name: "Gold", valueType: "int", defaultValue: 0 });
        service.setPersistentVariableDefault(panel, gold.id, 5);

        // Meanwhile a blueprint declares one of its own and renames the panel's.
        const trust = service.createSavedRegistryVariable("bp-main", { name: "Trust", valueType: "int" });
        service.renamePersistentVariable("bp-main", gold.id, "Coins");

        expect(service.undoBlueprint(panel)).toBe(true);
        expect(registryService.getRegistry().entries[gold.id]).toMatchObject({ name: "Coins", defaultValue: 0 });
        expect(registryService.getRegistry().entries[trust.id]).toBeDefined();
        expect(service.redoBlueprint(panel)).toBe(true);
        expect(registryService.getRegistry().entries[gold.id]).toMatchObject({ name: "Coins", defaultValue: 5 });

        // And the other way round: the blueprint's undo leaves the panel's newer value alone.
        service.setPersistentVariableDefault(panel, gold.id, 9);
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(registryService.getRegistry().entries[gold.id]).toMatchObject({ name: "Gold", defaultValue: 9 });
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(Object.keys(registryService.getRegistry().entries)).toEqual([gold.id]);
    });

    it("retypes through the registry, on the same undo stack", () => {
        const { service, registryService } = createHarness();

        const created = service.createPersistentVariable("bp-main", { name: "Gold", valueType: "number" });
        service.setPersistentVariableValueType("bp-main", created.id, "string");
        expect(registryService.getRegistry().entries[created.id].valueType).toBe("string");

        service.undoBlueprint("bp-main");
        expect(registryService.getRegistry().entries[created.id].valueType).toBe("number");
    });
});

describe("LocalBlueprintService saved variables (M-VAR registry)", () => {
    /**
     * The two scopes share one registry, so the listings are the only thing keeping them apart -
     * and the persistent listing feeds the blueprint member tree and the persistent node picker.
     */
    it("lists each scope separately", () => {
        const { service } = createHarness();

        const persistent = service.createPersistentVariable("bp-main", { name: "Gold" });
        const saved = service.createSavedRegistryVariable("bp-main", { name: "Route Flag" });

        expect(service.listPersistentVariables().map(e => e.id)).toEqual([persistent.id]);
        expect(service.listSavedVariables().map(e => e.id)).toEqual([saved.id]);
    });

    it("delegates saved CRUD to the registry and undoes it through blueprint history", () => {
        const { service, registryService } = createHarness();

        const created = service.createSavedRegistryVariable("bp-main", { name: "Route Flag", valueType: "boolean" });
        expect(registryService.getRegistry().entries[created.id]).toMatchObject({
            name: "Route Flag",
            scope: "saved",
            valueType: "boolean",
        });

        service.renameSavedRegistryVariable("bp-main", created.id, "Route");
        service.setSavedRegistryVariableDefault("bp-main", created.id, true);
        service.setSavedRegistryVariableValueType("bp-main", created.id, "string");
        expect(registryService.getRegistry().entries[created.id]).toMatchObject({
            name: "Route",
            defaultValue: true,
            valueType: "string",
        });

        service.undoBlueprint("bp-main");
        expect(registryService.getRegistry().entries[created.id].valueType).toBe("boolean");
    });

    /**
     * The saved twin of the persistent node-ref cleanup: `Get/Set Saved Var` address their variable
     * through `savedVariableId`, so a delete that left the param behind would leave a node that only
     * fails once the story runs it.
     */
    it("clears saved node refs on delete, and leaves other scopes' params alone", () => {
        const { service, graphDocument } = createHarness();

        const saved = service.createSavedRegistryVariable("bp-main", { name: "Route Flag" });
        const persistent = service.createPersistentVariable("bp-main", { name: "Gold" });

        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        bp.graphs.events.onClick = {
            id: "onClick",
            graph: {
                nodes: {
                    getSaved: {
                        id: "getSaved",
                        type: BLUEPRINT_NODE_TYPE_SAVED_GET,
                        params: { savedVariableId: saved.id },
                    },
                    setSaved: {
                        id: "setSaved",
                        type: BLUEPRINT_NODE_TYPE_SAVED_SET,
                        params: { savedVariableId: saved.id, [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "boolean" },
                    },
                    getPersistent: {
                        id: "getPersistent",
                        type: BLUEPRINT_NODE_TYPE_PERSISTENT_GET,
                        params: { persistentVariableId: persistent.id },
                    },
                },
                edges: [],
            },
        };

        service.deleteSavedRegistryVariable("bp-main", saved.id);

        const nodes = bp.graphs.events.onClick?.graph?.nodes;
        expect(nodes?.getSaved?.params?.savedVariableId).toBeUndefined();
        expect(nodes?.setSaved?.params?.savedVariableId).toBeUndefined();
        expect(nodes?.setSaved?.params?.[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]).toBeUndefined();
        // A different scope's node param is a different identity space; it must not be touched.
        expect(nodes?.getPersistent?.params?.persistentVariableId).toBe(persistent.id);
    });

    it("restores references in another blueprint when a saved-variable deletion is undone", () => {
        const { service, graphDocument, registryService } = createHarness();
        const saved = service.createSavedRegistryVariable("bp-main", { name: "Route" });
        const other = graphBlueprint("bp-other");
        other.owner = { kind: "surfaceMain", surfaceId: "other-page" };
        other.graphs.events.mouseClick.graph!.nodes = {
            get: { id: "get", type: BLUEPRINT_NODE_TYPE_SAVED_GET, params: { savedVariableId: saved.id } },
        };
        graphDocument.blueprintDocument.blueprints[other.id] = other;
        graphDocument.blueprintDocument.ownerRecords["surfaceMain:other-page"] = { blueprintId: other.id };

        service.deleteSavedRegistryVariable("bp-main", saved.id);
        expect(other.graphs.events.mouseClick.graph?.nodes?.get.params?.savedVariableId).toBeUndefined();
        other.graphs.events.mouseClick.graph!.nodes!.get = {
            ...other.graphs.events.mouseClick.graph!.nodes!.get,
            params: { ...other.graphs.events.mouseClick.graph!.nodes!.get.params, note: "edited after deletion" },
        };
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints[other.id].graphs.events.mouseClick.graph?.nodes?.get.params?.savedVariableId)
            .toBe(saved.id);
        expect(graphDocument.blueprintDocument.blueprints[other.id].graphs.events.mouseClick.graph?.nodes?.get.params?.note)
            .toBe("edited after deletion");
        expect(registryService.getRegistry().entries[saved.id]).toBeDefined();
        expect(service.redoBlueprint("bp-main")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints[other.id].graphs.events.mouseClick.graph?.nodes?.get.params?.savedVariableId)
            .toBeUndefined();
        expect(registryService.getRegistry().entries[saved.id]).toBeUndefined();
    });

    it("undoes a persistent deletion without replacing unrelated variable or node edits", () => {
        const { service, graphDocument, registryService } = createHarness();
        const deleted = service.createPersistentVariable("bp-main", { name: "Volume" });
        const retained = service.createPersistentVariable("bp-main", { name: "Other" });
        const other = graphBlueprint("bp-other");
        other.owner = { kind: "surfaceMain", surfaceId: "other-page" };
        other.graphs.events.mouseClick.graph!.nodes = {
            get: { id: "get", type: BLUEPRINT_NODE_TYPE_PERSISTENT_GET, params: {
                persistentVariableId: deleted.id,
                [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "number",
            } },
        };
        graphDocument.blueprintDocument.blueprints[other.id] = other;
        graphDocument.blueprintDocument.ownerRecords["surfaceMain:other-page"] = { blueprintId: other.id };
        service.deletePersistentVariable("bp-main", deleted.id);
        registryService.renameEntry(retained.id, "Changed elsewhere");
        other.graphs.events.mouseClick.graph!.nodes!.get = {
            ...other.graphs.events.mouseClick.graph!.nodes!.get,
            params: { note: "later" },
        };

        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(registryService.getRegistry().entries[retained.id].name).toBe("Changed elsewhere");
        expect(other.graphs.events.mouseClick.graph?.nodes?.get.params).toEqual({
            note: "later",
            persistentVariableId: deleted.id,
            [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "number",
        });
        expect(service.redoBlueprint("bp-main")).toBe(true);
        expect(other.graphs.events.mouseClick.graph?.nodes?.get.params).toEqual({ note: "later" });
        expect(registryService.getRegistry().entries[retained.id].name).toBe("Changed elsewhere");
    });
});

describe("LocalBlueprintService history", () => {
    it("registers blueprint history again after the workspace is reopened", () => {
        const { service, historyService } = createHarness();
        service.createBlueprintVariable("bp-main", { name: "First" });
        service.dispose({} as never);
        historyService.dispose({} as never);

        service.createBlueprintVariable("bp-main", { name: "Second" });
        expect(service.canUndoBlueprint("bp-main")).toBe(true);
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(Object.values(service.getBlueprintDocument().blueprints["bp-main"].members!.variables).map(variable => variable.name))
            .toEqual(["First"]);
    });
    it("seeds widget value blueprints with an init layer only", () => {
        const { service, graphDocument } = createHarness();

        const blueprintId = service.ensureWidgetValueBlueprint({
            surfaceId: "surface-a",
            elementId: "button-a",
            propPath: "text",
            valueType: "string",
            displayName: "Text value",
            literalValue: "Hello",
        });

        const bp = graphDocument.blueprintDocument.blueprints[blueprintId];
        expect(bp.owner).toEqual({
            kind: "widgetValue",
            surfaceId: "surface-a",
            elementId: "button-a",
            propPath: "text",
        });
        expect(Object.keys(bp.graphs.events)).toEqual(["init"]);
        const initGraph = bp.graphs.events.init?.graph;
        if (!initGraph) {
            throw new Error("Expected init graph");
        }
        const nodeTypes = Object.values(initGraph.nodes ?? {}).map(node => node.type);
        expect(nodeTypes).toContain(BLUEPRINT_NODE_TYPE_EVENT_HEAD_INIT);
        expect(nodeTypes).not.toContain("blueprint.event.head.flush");
    });

    it("seeds JSON widget value blueprints with a JSON literal", () => {
        const { service, graphDocument } = createHarness();

        const blueprintId = service.ensureWidgetValueBlueprint({
            surfaceId: "surface-a",
            elementId: "button-a",
            propPath: "params",
            valueType: "json",
            displayName: "Page props",
            literalValue: { title: "Hello" },
        });

        const bp = graphDocument.blueprintDocument.blueprints[blueprintId];
        expect(bp.meta?.valueType).toBe("json");
        const initGraph = bp.graphs.events.init?.graph;
        if (!initGraph) {
            throw new Error("Expected init graph");
        }
        const nodes = Object.values(initGraph.nodes ?? {});
        const literal = nodes.find(node => node.type === BLUEPRINT_NODE_TYPE_LITERAL_JSON);
        expect(literal?.params?.value).toEqual({ title: "Hello" });
    });

    it("seeds float widget value blueprints with a Float literal", () => {
        const { service, graphDocument } = createHarness();

        const blueprintId = service.ensureWidgetValueBlueprint({
            surfaceId: "surface-a",
            elementId: "button-a",
            propPath: "value",
            valueType: "float",
            displayName: "Slider value",
            literalValue: 42.5,
        });

        const bp = graphDocument.blueprintDocument.blueprints[blueprintId];
        expect(bp.meta?.valueType).toBe("float");
        const initGraph = bp.graphs.events.init?.graph;
        if (!initGraph) {
            throw new Error("Expected init graph");
        }
        const nodes = Object.values(initGraph.nodes ?? {});
        const literal = nodes.find(node => node.type === BLUEPRINT_NODE_TYPE_LITERAL_FLOAT);
        expect(literal?.params?.value).toBe(42.5);
    });

    it("undoes and redoes blueprint member edits", () => {
        const { service, graphDocument } = createHarness();

        const created = service.createBlueprintVariable("bp-main", { name: "health", valueType: "integer" });
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].members?.variables[created.id]?.name).toBe("health");
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].members?.variables[created.id]?.valueType).toBe("integer");

        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].members?.variables[created.id]).toBeUndefined();

        expect(service.redoBlueprint("bp-main")).toBe(true);
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].members?.variables[created.id]?.name).toBe("health");
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].members?.variables[created.id]?.valueType).toBe("integer");
    });

    it("creates persistent variables and clears persistent node refs on delete", () => {
        const { service, graphDocument, registryService } = createHarness();

        const created = service.createPersistentVariable("bp-main", {
            name: "volume",
            valueType: "number",
            defaultValue: 0.5,
        });
        // The variable now lives in the M-VAR registry, not the blueprint document.
        expect(registryService.getRegistry().entries[created.id]).toMatchObject({
            id: created.id,
            name: "volume",
            valueType: "number",
            defaultValue: 0.5,
            storageKey: created.id,
        });

        service.renamePersistentVariable("bp-main", created.id, "masterVolume");
        service.setPersistentVariableDefault("bp-main", created.id, 0.75);
        expect(registryService.getRegistry().entries[created.id]?.name).toBe("masterVolume");
        expect(registryService.getRegistry().entries[created.id]?.storageKey).toBe(created.id);
        expect(registryService.getRegistry().entries[created.id]?.defaultValue).toBe(0.75);

        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        bp.graphs.events.mouseClick = {
            id: "mouseClick",
            graph: {
                nodes: {
                    getPersistent: {
                        id: "getPersistent",
                        type: BLUEPRINT_NODE_TYPE_PERSISTENT_GET,
                        params: {
                            persistentVariableId: created.id,
                            [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "number",
                        },
                    },
                },
                edges: [],
            },
        };
        bp.graphs.functions.readVolume = {
            id: "readVolume",
            graph: {
                nodes: {
                    setPersistent: {
                        id: "setPersistent",
                        type: BLUEPRINT_NODE_TYPE_PERSISTENT_SET,
                        params: {
                            persistentVariableId: created.id,
                            [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "number",
                        },
                    },
                },
                edges: [],
            },
        };
        bp.graphs.macros = {
            rememberVolume: {
                id: "rememberVolume",
                graph: {
                    nodes: {
                        getPersistent: {
                            id: "getPersistent",
                            type: BLUEPRINT_NODE_TYPE_PERSISTENT_GET,
                            params: {
                                persistentVariableId: created.id,
                                [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "number",
                            },
                        },
                    },
                    edges: [],
                },
            },
        };

        service.deletePersistentVariable("bp-main", created.id);

        expect(registryService.getRegistry().entries[created.id]).toBeUndefined();
        const nodes = [
            bp.graphs.events.mouseClick?.graph?.nodes?.getPersistent,
            bp.graphs.functions.readVolume?.graph?.nodes?.setPersistent,
            bp.graphs.macros.rememberVolume?.graph?.nodes?.getPersistent,
        ];
        for (const node of nodes) {
            expect(node?.params?.persistentVariableId).toBeUndefined();
            expect(node?.params?.[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]).toBeUndefined();
        }
    });

    it("clears redo after a new edit following undo", () => {
        const { service } = createHarness();

        service.createBlueprintVariable("bp-main", { name: "health" });
        expect(service.undoBlueprint("bp-main")).toBe(true);

        service.createBlueprintVariable("bp-main", { name: "score" });

        expect(service.canRedoBlueprint("bp-main")).toBe(false);
    });

    it("undoes repeated node parameter edits one committed value at a time", () => {
        const { service, graphDocument } = createHarness();

        service.updateEventGraphIr("bp-main", "mouseClick", ir => {
            const node = ir.nodes?.nodeA;
            if (node) {
                node.params = { ...(node.params ?? {}), value: 2 };
            }
        });
        service.updateEventGraphIr("bp-main", "mouseClick", ir => {
            const node = ir.nodes?.nodeA;
            if (node) {
                node.params = { ...(node.params ?? {}), value: 3 };
            }
        });

        const readValue = () => {
            const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
            return bp.graphs.events.mouseClick?.graph?.nodes?.nodeA?.params?.value;
        };

        expect(readValue()).toBe(3);
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(readValue()).toBe(2);
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(readValue()).toBe(1);
    });

    it("restores graph connections when undoing an edge deletion", () => {
        const { service, graphDocument } = createHarness();

        service.updateEventGraphIr("bp-main", "mouseClick", ir => {
            ir.nodes = {
                ...(ir.nodes ?? {}),
                nodeB: {
                    id: "nodeB",
                    type: "test.next",
                    params: {},
                },
            };
            ir.edges = [
                { from: { nodeId: "nodeA", port: "next" }, to: { nodeId: "nodeB", port: "in" } },
            ];
        });
        service.updateEventGraphIr("bp-main", "mouseClick", ir => {
            ir.edges = [];
        });

        const readEdges = () => {
            const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
            return bp.graphs.events.mouseClick?.graph?.edges;
        };

        expect(readEdges()).toEqual([]);
        expect(service.undoBlueprint("bp-main")).toBe(true);
        expect(readEdges()).toEqual([
            { from: { nodeId: "nodeA", port: "next" }, to: { nodeId: "nodeB", port: "in" } },
        ]);
    });

    it("puts back a layer deleted inside a blueprint transaction", () => {
        const { service, graphDocument } = createHarness();

        service.runBlueprintHistoryTransaction("bp-main", () => {
            service.removeEventGraph("bp-main", "mouseClick");
        });

        expect(graphDocument.blueprintDocument.blueprints["bp-main"].graphs.events.mouseClick).toBeUndefined();

        expect(service.undoBlueprint("bp-main")).toBe(true);

        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        expect(bp.graphs.events.mouseClick?.name).toBe("Mouse Click");
    });
});

describe("LocalBlueprintService function graph order", () => {
    it("maintains the order and survives a canonical rewrite that re-keys the record", () => {
        const { service, graphDocument } = createHarness();
        service.ensureFunctionGraph("bp-main", "zzz", "Z");
        service.ensureFunctionGraph("bp-main", "aaa", "A");
        service.ensureFunctionGraph("bp-main", "mmm", "M");
        service.removeFunctionGraph("bp-main", "mmm");
        expect(service.listFunctionGraphIds("bp-main")).toEqual(["zzz", "aaa"]);

        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        const graphs = bp.graphs;
        graphs.functions = Object.fromEntries(
            Object.keys(graphs.functions).sort().map(id => [id, graphs.functions[id]!]),
        );
        expect(Object.keys(graphs.functions)).toEqual(["aaa", "zzz"]);

        expect(service.listFunctionGraphIds("bp-main")).toEqual(["zzz", "aaa"]);
    });
});

describe("LocalBlueprintService event layer order", () => {
    function readGraphs(graphDocument: { blueprintDocument: BlueprintDocument }) {
        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        return bp.graphs;
    }

    it("appends a new layer and drops a deleted one from the order", () => {
        const { service, graphDocument } = createHarness();

        service.ensureEventGraph("bp-main", "aaa", "A");
        service.ensureEventGraph("bp-main", "zzz", "Z");
        expect(service.listEventGraphIds("bp-main")).toEqual(["mouseClick", "aaa", "zzz"]);
        expect(readGraphs(graphDocument).eventIds).toEqual(["mouseClick", "aaa", "zzz"]);

        service.removeEventGraph("bp-main", "aaa");
        expect(service.listEventGraphIds("bp-main")).toEqual(["mouseClick", "zzz"]);
        expect(readGraphs(graphDocument).eventIds).toEqual(["mouseClick", "zzz"]);
    });

    it("keeps a layer's place when it is upserted again", () => {
        const { service } = createHarness();

        service.ensureEventGraph("bp-main", "aaa", "A");
        service.ensureEventGraph("bp-main", "zzz", "Z");
        service.ensureEventGraph("bp-main", "mouseClick", "Renamed");

        expect(service.listEventGraphIds("bp-main")).toEqual(["mouseClick", "aaa", "zzz"]);
    });

    it("survives a canonical rewrite that re-keys the record in sorted order", () => {
        const { service, graphDocument } = createHarness();
        service.ensureEventGraph("bp-main", "zzz", "Z");
        service.ensureEventGraph("bp-main", "aaa", "A");
        const authored = ["mouseClick", "zzz", "aaa"];

        // What a save/load round-trip through canonical JSON does to the record: same layers,
        // reinserted in sorted key order. The array is the only thing that still knows.
        const graphs = readGraphs(graphDocument);
        graphs.events = Object.fromEntries(
            Object.keys(graphs.events).sort().map(id => [id, graphs.events[id]!]),
        );
        expect(Object.keys(graphs.events)).toEqual(["aaa", "mouseClick", "zzz"]);

        expect(service.listEventGraphIds("bp-main")).toEqual(authored);
    });
});

describe("LocalBlueprintService ensure* helpers", () => {
    // These run once per surface and once per eligible widget after *every* uidoc mutation. Going
    // through applyBlueprintMutation when there is nothing to write bumps the graph revision, marks
    // uigraphs.json dirty, schedules a save and notifies every subscriber - dozens of times per drag.
    it("writes nothing when the owner record is already what was asked for", () => {
        const { service, graphMutations } = createHarness();

        service.ensureSurfaceMain("surface-a", "Main");
        const afterFirst = graphMutations.count;

        expect(service.ensureSurfaceMain("surface-a", "Main")).toBe("bp-main");
        expect(service.ensureSurfaceMain("surface-a")).toBe("bp-main");
        expect(graphMutations.count).toBe(afterFirst);
    });

    it("still writes when the display name actually changes", () => {
        const { service, graphDocument, graphMutations } = createHarness();

        service.ensureSurfaceMain("surface-a", "Main");
        const afterFirst = graphMutations.count;

        service.ensureSurfaceMain("surface-a", "Renamed");
        expect(graphMutations.count).toBeGreaterThan(afterFirst);
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].name).toBe("Renamed");
    });

    it("still writes the first time an owner is seen", () => {
        const { service, graphDocument, graphMutations } = createHarness();

        const before = graphMutations.count;
        const id = service.ensureWidgetMain("surface-a", "button-a", "Button", "nl.button");

        expect(graphMutations.count).toBeGreaterThan(before);
        expect(graphDocument.blueprintDocument.ownerRecords["widgetMain:surface-a:button-a"].blueprintId).toBe(id);

        const afterCreate = graphMutations.count;
        expect(service.ensureWidgetMain("surface-a", "button-a", "Button", "nl.button")).toBe(id);
        expect(graphMutations.count).toBe(afterCreate);
    });
});

describe("copying a story blueprint for a copied row", () => {
    it("adds the copy under a new id, owned by itself, with the source left as it was", () => {
        const { service, graphDocument } = createHarness();
        const sourceId = service.ensureStoryActionBlueprint();
        const source = graphDocument.blueprintDocument.blueprints[sourceId];
        source.name = "Open the gallery";

        const copyId = service.copyStoryActionBlueprint(source);

        expect(copyId).toBeTruthy();
        expect(copyId).not.toBe(sourceId);
        const copy = graphDocument.blueprintDocument.blueprints[copyId!];
        expect(copy.owner).toEqual({ kind: "storyAction", blueprintId: copyId });
        expect(copy.name).toBe("Open the gallery");
        expect(service.getStoryActionBlueprintId(copyId!)).toBe(copyId);
        // Two graphs, not one: editing the copy cannot reach the source.
        expect(copy.graphs).not.toBe(source.graphs);
        expect(service.getStoryActionBlueprintId(sourceId)).toBe(sourceId);
    });

    it("adds nothing for a blueprint the document would refuse", () => {
        const { service, graphDocument, graphMutations } = createHarness();
        const before = graphMutations.count;
        const broken = { id: "carried", name: "Broken", owner: { kind: "storyAction", blueprintId: "carried" }, graphs: null } as unknown as Blueprint;

        expect(service.copyStoryActionBlueprint(broken)).toBeNull();
        expect(graphMutations.count).toBe(before);
        expect(Object.keys(graphDocument.blueprintDocument.blueprints)).toEqual(["bp-main"]);
    });
});

describe("naming a story blueprint", () => {
    it("names it, puts back the name it was created with when cleared, and undoes a run of typing in one step", () => {
        const { service, graphDocument } = createHarness();
        const id = service.ensureStoryActionBlueprint();
        const nameOf = () => graphDocument.blueprintDocument.blueprints[id].name;

        service.setStoryBlueprintName(id, "D");
        service.setStoryBlueprintName(id, "Door");
        service.setStoryBlueprintName(id, "Door chime");
        expect(nameOf()).toBe("Door chime");

        expect(service.undoBlueprint(id)).toBe(true);
        expect(nameOf()).toBe("Story Action");

        service.setStoryBlueprintName(id, "Door chime");
        service.setStoryBlueprintName(id, "   ");
        expect(nameOf()).toBe("Story Action");
    });

    it("leaves every blueprint that is not a story's alone", () => {
        const { service, graphDocument } = createHarness();
        service.setStoryBlueprintName("bp-main", "Renamed");
        expect(graphDocument.blueprintDocument.blueprints["bp-main"].name).toBe("Main");
    });
});

describe("removing a registry variable inside a live session", () => {
    it("states the removal and leaves the node sweep to the effect", () => {
        // ⚠ The sweep is DERIVED: the effect says the variable is gone, and every machine works out
        // the same nodes from the same blueprints. Doing it here as well would be a second write for
        // work the effect already implies - and, on a host, a second message and a second undo step.
        const { service, registryService, graphDocument } = createHarness();
        const saved = service.createSavedRegistryVariable("bp-main", { name: "Flag", valueType: "boolean" });
        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        bp.graphs.events.onClick = {
            id: "onClick",
            graph: {
                nodes: {
                    getSaved: {
                        id: "getSaved",
                        type: BLUEPRINT_NODE_TYPE_SAVED_GET,
                        params: { savedVariableId: saved.id },
                    },
                },
                edges: [],
            },
        };
        registryService.shared = true;

        expect(service.deleteSavedRegistryVariable("bp-main", saved.id)).toBe(true);

        expect(registryService.listEntries()).toEqual([]);
        // Untouched here. The applier that takes the effect is what clears it, on this machine and
        // on every other, from one statement.
        expect(bp.graphs.events.onClick?.graph?.nodes?.getSaved?.params?.savedVariableId).toBe(saved.id);
    });

    it("sweeps both scopes when an effect arrives, whichever declared the variable", () => {
        // The applier runs after the entry has left the registry, so there is nothing left to ask
        // about its scope - and an id belongs to one entry, so clearing both is exact.
        const { service, graphDocument } = createHarness();
        const bp = graphDocument.blueprintDocument.blueprints["bp-main"];
        bp.graphs.events.onClick = {
            id: "onClick",
            graph: {
                nodes: {
                    getSaved: {
                        id: "getSaved",
                        type: BLUEPRINT_NODE_TYPE_SAVED_GET,
                        params: { savedVariableId: "v1", [BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]: "boolean" },
                    },
                    setPersistent: {
                        id: "setPersistent",
                        type: BLUEPRINT_NODE_TYPE_PERSISTENT_SET,
                        params: { persistentVariableId: "v2" },
                    },
                },
                edges: [],
            },
        };

        service.sweepVariableNodeRefs("v1");

        const nodes = bp.graphs.events.onClick?.graph?.nodes;
        expect(nodes?.getSaved?.params?.savedVariableId).toBeUndefined();
        expect(nodes?.getSaved?.params?.[BLUEPRINT_NODE_PARAM_VARIABLE_VALUE_TYPE]).toBeUndefined();
        // A variable the sweep was not about keeps its node.
        expect(nodes?.setPersistent?.params?.persistentVariableId).toBe("v2");
    });
});

describe("a new script's file", () => {
    const owner = { kind: "surfaceMain", surfaceId: "surface-a" } as const;
    const createStarterScriptFile = (service: LocalBlueprintService, name: string): Promise<string> =>
        (service as unknown as { createStarterScriptFile(o: typeof owner, n: string): Promise<string> })
            .createStarterScriptFile(owner, name);

    it("is named after its slot", async () => {
        const { service, written } = createHarness();
        await expect(createStarterScriptFile(service, "Surface A")).resolves.toBe("scripts/surface-a.ts");
        expect([...written.keys()]).toEqual(["/project/scripts/surface-a.ts"]);
    });

    it("counts past a file the author already has there, rather than writing over it", async () => {
        // Nothing in the document names `surface-a.ts`: a helper the other scripts import, or a
        // file left behind by a layer that was removed, is still the author's.
        const { service, written } = createHarness({ filesOnDisk: ["/project/scripts/surface-a.ts"] });
        await expect(createStarterScriptFile(service, "Surface A")).resolves.toBe("scripts/surface-a-2.ts");
        expect([...written.keys()]).toEqual(["/project/scripts/surface-a-2.ts"]);
    });

    it("types a component widget's starter for the widget it belongs to", async () => {
        const { service, uidoc, written } = createHarness();
        uidoc.document.components = [{
            id: "component-a",
            name: "Card",
            rootElementId: "component-button",
            elements: { "component-button": { ...buttonElement(), id: "component-button", parentId: null } },
        }];
        const create = (service as unknown as {
            createStarterScriptFile(owner: { kind: "componentWidgetMain"; componentId: string; elementId: string }, name: string): Promise<string>;
        }).createStarterScriptFile.bind(service);
        await create({ kind: "componentWidgetMain", componentId: "component-a", elementId: "component-button" }, "Card");
        expect(written.get("/project/scripts/card.ts")).toContain('ComponentWidgetCtx<"nl.button">');
    });
});

describe("LocalBlueprintService snapshot memory sharing", () => {
    it("reuses unchanged registry and save-schema snapshots until their revisions move", () => {
        const { service, registryService, saveSchemaService, reloadGraph } = createHarness();

        const first = service.captureBlueprintHistorySnapshot("bp-main");
        const second = service.captureBlueprintHistorySnapshot("bp-main");
        // Nothing moved between captures, so all four documents share their previous immutable copy.
        expect(second.blueprint).toBe(first.blueprint);
        expect(second.ownerRecord).toBe(first.ownerRecord);
        expect(second.registry).toBe(first.registry);
        expect(second.saveSchema).toBe(first.saveSchema);

        const created = service.createPersistentVariable("bp-main", { name: "shared", valueType: "number" });
        expect(registryService.getRevision()).toBeGreaterThan(0);
        saveSchemaService.replaceSchema({ schemaVersion: 1, fields: { hp: { id: "hp" } } });

        const third = service.captureBlueprintHistorySnapshot("bp-main");
        expect(third.blueprint).toBe(second.blueprint);
        expect(third.registry).not.toBe(second.registry);
        expect(third.registry.entries[created.id]?.name).toBe("shared");
        expect(second.registry.entries[created.id]).toBeUndefined();
        expect(third.saveSchema).not.toBe(second.saveSchema);
        expect(third.saveSchema.fields.hp).toBeDefined();
        expect(second.saveSchema.fields.hp).toBeUndefined();

        service.ensureSurfaceMain("surface-a", "Renamed");
        const fourth = service.captureBlueprintHistorySnapshot("bp-main");
        expect(fourth.blueprint).not.toBe(third.blueprint);
        expect(fourth.blueprint?.name).toBe("Renamed");
        expect(third.blueprint?.name).toBe("Main");

        const reloaded = blueprintDocument();
        reloaded.blueprints["bp-main"].name = "Reloaded";
        reloadGraph(reloaded);
        const fifth = service.captureBlueprintHistorySnapshot("bp-main");
        expect(fifth.blueprint).not.toBe(fourth.blueprint);
        expect(fifth.blueprint?.name).toBe("Reloaded");
    });
});
