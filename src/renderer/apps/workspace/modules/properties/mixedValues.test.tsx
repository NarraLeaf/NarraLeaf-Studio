// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { UIDocument, UIElement } from "@shared/types/ui-editor/document";
import type { AppearanceModel } from "@shared/types/ui-editor/appearance";
import { MixedValueScope } from "@/lib/components/elements/mixedValue";
import { Switch } from "@/lib/components/elements/Switch";
import { Select } from "@/lib/components/elements/Select";
import type { UIDocumentService } from "@/lib/workspace/services/ui-editor/UIDocumentService";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { createLabelSourceField } from "@/lib/ui-editor/widget-modules/shared/text/LabelSourceField";
import { TEXT_INPUT_PLACEHOLDER_LABEL } from "@/lib/ui-editor/widget-modules/builtin/textInput/helpers";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { AppearanceSelectionProvider, counterpartVariant, useReadMixedRows } from "@/lib/ui-editor/widget-modules/shared/appearance/appearanceSelection";
import type { FieldDefinition } from "./framework/types";
import { FieldRenderer } from "./framework/fields/FieldRenderer";
import { SelectionTouchProvider } from "./framework/selectionValue";
import { createMultiElementDocumentService } from "./multiElementDocumentService";
import { createSelectionTouch } from "./selectionWrite";

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, has: () => false, tn: (key: string) => key, locale: "en" }),
}));
vi.mock("../../hooks/useWorkspaceFrozen", () => ({ useWorkspaceFrozen: () => false, useWorkspaceFreeze: () => null }));
vi.mock("@/lib/ui-editor/hooks/useUIDocumentRevision", () => ({ useUIDocumentRevision: () => 0 }));
vi.mock("@/lib/ui-editor/widget-modules/shared/text/TextWritersList", () => ({
    TextWritersList: () => null,
    useElementTextWriters: () => [],
}));
vi.mock("@/lib/ui-editor/widget-modules/shared/blueprint/BlueprintValueField", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useBlueprintValueBinding: (_config: unknown, data: UIInspectorData) => ({
        live: data.documentService.getDocument().elements[data.element.id],
    }),
}));

const MIXED = "properties.layout.mixed";

afterEach(cleanup);

function select(...props: Record<string, unknown>[]) {
    const elements = props.map((own, index): UIElement => ({
        id: `e${index}`, type: "nl.button", parentId: null, childrenIds: [],
        layout: { x: 0, y: 0, width: 10, height: 10 }, props: own,
    }));
    const document = { elements: Object.fromEntries(elements.map(element => [element.id, element])) } as unknown as UIDocument;
    const base = {
        getDocument: () => document,
        updateElementProps: (id: string, patch: Record<string, unknown>) => {
            document.elements[id] = { ...document.elements[id], props: { ...document.elements[id].props, ...patch } };
        },
        runSurfaceHistoryTransaction: (_surface: string, action: () => void) => action(),
    } as unknown as UIDocumentService;
    const touch = createSelectionTouch();
    const service = createMultiElementDocumentService(base, elements.map(element => element.id), "e0", "page", touch);
    const data = (): UIInspectorData => ({
        element: document.elements.e0, elements: elements.map(({ id }) => document.elements[id]), documentService: service,
    });
    const held = (key: string) => elements.map(({ id }) => document.elements[id].props![key]);
    return { data, held, touch };
}

function field(type: string, key: string, rest: Record<string, unknown> = {}) {
    return {
        id: key, type, label: key,
        getValue: (data: UIInspectorData) => data.element.props![key],
        setValue: (data: UIInspectorData, value: unknown) => data.documentService.updateElementProps("e0", { [key]: value }),
        ...rest,
    } as unknown as FieldDefinition<UIInspectorData>;
}

function show(selection: ReturnType<typeof select>, definition: FieldDefinition<UIInspectorData>) {
    const view = () => (
        <SelectionTouchProvider value={selection.touch}>
            <FieldRenderer field={definition} data={selection.data()} onSaving={() => {}} />
        </SelectionTouchProvider>
    );
    const { rerender } = render(view());
    return () => rerender(view());
}

describe("a field of several elements that differ", () => {
    it("shows no element's value, and gives the one chosen to them all", () => {
        const selection = select({ size: 20 }, { size: 30 });
        const again = show(selection, field("number", "size"));
        const box = document.querySelector("input")!;
        expect(box.value).toBe("");
        expect(box.placeholder).toBe(MIXED);

        fireEvent.focus(box);
        fireEvent.change(box, { target: { value: "20" } });
        fireEvent.blur(box);
        expect(selection.held("size")).toEqual([20, 20]);
        again();
        expect(document.querySelector("input")!.value).toBe("20");
    });

    it("writes nothing when the box is only visited", () => {
        const selection = select({ size: 20 }, { size: 30 });
        show(selection, field("number", "size"));
        const box = document.querySelector("input")!;
        fireEvent.focus(box);
        fireEvent.blur(box);
        expect(selection.held("size")).toEqual([20, 30]);
    });

    it("shows the value they share", () => {
        show(select({ size: 20 }, { size: 20 }), field("number", "size"));
        expect(document.querySelector("input")!.value).toBe("20");
    });

    it("turns a toggle on for them all", () => {
        const selection = select({ on: true }, { on: false });
        show(selection, field("toggle", "on"));
        const toggle = screen.getByRole("switch");
        expect(screen.getByText(MIXED)).toBeTruthy();
        expect(toggle.getAttribute("aria-checked")).toBe("false");
        fireEvent.click(toggle);
        expect(selection.held("on")).toEqual([true, true]);
    });

    it("tells the items of one row apart", () => {
        const selection = select({ a: 1, b: 5 }, { a: 1, b: 6 });
        const item = (key: string) => ({
            id: key,
            read: (data: UIInspectorData) => data.element.props![key],
            render: ({ data }: { data: UIInspectorData }) => (
                <NumericDraftEnhancedInput
                    aria-label={key}
                    popoverThreshold={0}
                    committedDisplay={String(data.element.props![key])}
                    onFiniteNumber={value => data.documentService.updateElementProps("e0", { [key]: value })}
                />
            ),
        });
        show(selection, { id: "row", type: "inlineRow", label: "Row", items: [item("a"), item("b")] } as unknown as FieldDefinition<UIInspectorData>);
        expect(screen.getByLabelText<HTMLInputElement>("a").value).toBe("1");
        expect(screen.getByLabelText<HTMLInputElement>("b").value).toBe("");
        expect(screen.getByLabelText<HTMLInputElement>("b").placeholder).toBe(MIXED);
    });
});

describe("words of several elements that differ", () => {
    const Placeholder = createLabelSourceField({
        site: { widgetType: "nl.textInput", textProp: "placeholder", keyProp: "placeholderKey" } as never,
        label: TEXT_INPUT_PLACEHOLDER_LABEL,
        singleLine: true,
    });

    it("start from an empty box that keeps the caret while its words go to them all", () => {
        vi.useFakeTimers();
        try {
            const selection = select({ placeholder: "Name" }, { placeholder: "Place", placeholderKey: "ui.place" });
            const again = show(selection, field("custom", "placeholder", { component: Placeholder }));
            const box = document.querySelector("input")!;
            expect([box.value, box.placeholder]).toEqual(["", MIXED]);

            fireEvent.focus(box);
            fireEvent.change(box, { target: { value: "Na" } });
            vi.runAllTimers();
            again();
            expect(document.querySelector("input")).toBe(box);
            fireEvent.change(box, { target: { value: "Name" } });
            fireEvent.blur(box);
            again();
            expect(selection.held("placeholder")).toEqual(["Name", "Name"]);
            expect(selection.held("placeholderKey")).toEqual([undefined, undefined]);
        } finally {
            vi.useRealTimers();
        }
    });
});

describe("rows of an appearance that differ", () => {
    const group = (key: string, value: string, hover?: string) => ({
        key,
        rows: [{ conditions: null, value }, ...(hover ? [{ conditions: { hovered: true }, value: hover }] : [])],
    });
    const model = (id: string, color: string, hover?: string) => ({
        defaultVariantId: id,
        variants: [{ id, name: id, propertyGroups: [group("color", color, hover), group("cursor", "pointer")] }],
    }) as unknown as AppearanceModel;

    function Probe() {
        const mixed = useReadMixedRows();
        return <>{[mixed("color", "default"), mixed("color", "hovered"), mixed("cursor", "default")].map(value => (value ? "mixed" : "same")).join()}</>;
    }

    it.each([
        ["#1", "#1", "#9", "#8", "same,mixed,same"],
        ["#1", "#2", "#9", "#9", "mixed,same,same"],
    ])("are told apart by state, between default states of any name (%#)", (a, b, hoverA, hoverB, expected) => {
        const shown = model("x", a, hoverA).variants[0];
        const others = [counterpartVariant(model("y", b, hoverB), "x", true)];
        const { container } = render(
            <AppearanceSelectionProvider value={{ touch: createSelectionTouch(), shown, others }}><Probe /></AppearanceSelectionProvider>,
        );
        expect(container.textContent).toBe(expected);
    });
});

describe("controls outside a selection", () => {
    it("say so only where the scope does", () => {
        const options = [{ value: "a", label: "Alpha" }];
        render(
            <>
                <Select value="a" options={options} onChange={() => {}} />
                <Switch checked onCheckedChange={() => {}} />
                <MixedValueScope value={{ touch: () => {} }}><Select value="a" options={options} onChange={() => {}} /></MixedValueScope>
            </>,
        );
        expect(screen.getAllByText("Alpha")).toHaveLength(1);
        expect(screen.getAllByText(MIXED)).toHaveLength(1);
        expect(screen.getByRole("switch").getAttribute("aria-checked")).toBe("true");
    });
});
