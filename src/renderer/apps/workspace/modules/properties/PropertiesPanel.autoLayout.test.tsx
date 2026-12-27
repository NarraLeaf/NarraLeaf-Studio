// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    UI_DOCUMENT_SCHEMA_VERSION,
    type UIDocument,
    type UIElement,
} from "@shared/types/ui-editor/document";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { recordLiveDocumentService } from "@/lib/plugins/pluginWidgetHostData";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import { UIEditorStateService } from "@/lib/workspace/services/ui-editor/UIEditorStateService";
import type { CustomFieldDefinition, PropertyEditorSchema } from "./framework/types";
import { createLayoutInspectorSchema } from "./PropertiesPanel";

const autoLayout = vi.hoisted(() => ({
    canAutoLayoutSelection: vi.fn(),
    uiEditorAutoLayoutSelection: vi.fn(),
}));

vi.mock("@/lib/ui-editor/commands/uiEditorAutoLayout", () => autoLayout);

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) =>
            params ? `${key}(${Object.values(params).join(",")})` : key,
        has: () => false,
        tn: (key: string, count: number) => `${key}(${count})`,
        locale: "en",
    }),
}));

afterEach(cleanup);

beforeEach(() => {
    autoLayout.canAutoLayoutSelection.mockReset().mockReturnValue(true);
    autoLayout.uiEditorAutoLayoutSelection.mockReset().mockReturnValue(true);
});

function element(id: string, x: number): UIElement {
    return {
        id,
        type: "nl.text",
        name: id,
        parentId: "root",
        childrenIds: [],
        layout: { x, y: 0, width: 100, height: 32, opacity: 1, visible: true },
    };
}

function makeDocument(): UIDocument {
    const first = element("first", 10);
    const second = element("second", 130);
    return {
        schemaVersion: UI_DOCUMENT_SCHEMA_VERSION,
        id: "doc",
        name: "Doc",
        surfaces: [
            {
                id: "surface",
                name: "Surface",
                host: "app",
                kind: "appSurface",
                designSize: { width: 800, height: 600 },
                rootElementId: "root",
            },
        ],
        elements: {
            root: {
                id: "root",
                type: "nl.root",
                name: "Root",
                parentId: null,
                childrenIds: [first.id, second.id],
                layout: { x: 0, y: 0, width: 800, height: 600, opacity: 1, visible: true },
            },
            [first.id]: first,
            [second.id]: second,
        },
    };
}

function translate(key: string): string {
    return key;
}

function addAutoLayoutField(
    schema: PropertyEditorSchema<UIInspectorData>,
): CustomFieldDefinition<UIInspectorData> | undefined {
    return schema.fields?.find(field => field.id === "layout.addAutoLayout") as
        | CustomFieldDefinition<UIInspectorData>
        | undefined;
}

describe("multi-selection auto layout action", () => {
    it("appears only when more than one element is selected", () => {
        const document = makeDocument();
        const documentService = { getDocument: () => document } as unknown as UIDocumentService;
        const elements = [document.elements.first, document.elements.second] as UIElement[];

        const multi = addAutoLayoutField(
            createLayoutInspectorSchema(elements, documentService, translate, "surface"),
        );
        expect(multi).toBeDefined();
        expect(multi?.order).toBe(-0.5);

        const single = addAutoLayoutField(
            createLayoutInspectorSchema([elements[0]], documentService, translate, "surface"),
        );
        expect(single).toBeUndefined();
    });

    it("renders disabled when auto layout is unavailable or the inspector is read-only", () => {
        const document = makeDocument();
        const documentService = { getDocument: () => document } as unknown as UIDocumentService;
        const data: UIInspectorData = {
            element: document.elements.first,
            elements: [document.elements.first, document.elements.second],
            documentService,
            surfaceId: "surface",
        };
        const Field = addAutoLayoutField(
            createLayoutInspectorSchema(data.elements, documentService, translate, "surface"),
        )!.component;

        autoLayout.canAutoLayoutSelection.mockReturnValue(false);
        const view = render(<Field data={data} onChange={() => undefined} />);
        const button = screen.getByRole("button", { name: "uiEditor.contextMenu.addAutoLayout" });
        expect(button).toHaveProperty("disabled", true);

        autoLayout.canAutoLayoutSelection.mockReturnValue(true);
        view.rerender(<Field data={data} onChange={() => undefined} readOnly />);
        expect(button).toHaveProperty("disabled", true);
    });

    it("runs the shared action through the live document service for a plugin widget", () => {
        const document = makeDocument();
        const liveService = { getDocument: () => document } as unknown as UIDocumentService;
        const pluginFacade = {} as UIDocumentService;
        recordLiveDocumentService(pluginFacade, liveService);
        const data: UIInspectorData = {
            element: document.elements.first,
            elements: [document.elements.first, document.elements.second],
            documentService: pluginFacade,
            surfaceId: "surface",
        };
        const Field = addAutoLayoutField(
            createLayoutInspectorSchema(data.elements, liveService, translate, "surface"),
        )!.component;
        render(<Field data={data} onChange={() => undefined} />);

        fireEvent.click(screen.getByRole("button", { name: "uiEditor.contextMenu.addAutoLayout" }));

        expect(autoLayout.canAutoLayoutSelection).toHaveBeenCalledWith(
            document,
            "surface",
            {
                editor: "ui",
                surfaceId: "surface",
                elementIds: ["first", "second"],
                primaryId: "first",
            },
        );
        expect(autoLayout.uiEditorAutoLayoutSelection).toHaveBeenCalledWith(
            liveService,
            expect.any(UIEditorStateService),
            "surface",
            {
                editor: "ui",
                surfaceId: "surface",
                elementIds: ["first", "second"],
                primaryId: "first",
            },
        );
    });
});
