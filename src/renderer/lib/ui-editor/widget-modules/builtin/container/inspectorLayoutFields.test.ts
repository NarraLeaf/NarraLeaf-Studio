import { describe, expect, it } from "vitest";
import {
    AlignHorizontalJustifyStart,
    AlignHorizontalSpaceBetween,
    AlignVerticalJustifyStart,
    AlignVerticalSpaceBetween,
} from "lucide-react";
import type { ReactElement } from "react";
import type { InspectorContext } from "@/lib/ui-editor/widget-modules/types";
import { buildContainerLayoutLeadingFields } from "./inspectorLayoutFields";

type Field = { id: string; options: Array<{ id: string; icon: ReactElement }> };

function icons(stackDirection: "horizontal" | "vertical", fieldId: string): Record<string, unknown> {
    const element = { id: "stack", type: "nl.container", childrenIds: [], layout: {}, props: { layoutKind: "stack", stackDirection } };
    const [section] = buildContainerLayoutLeadingFields({ element, documentService: {} } as unknown as InspectorContext) as Array<{ fields: Field[] }>;
    const field = section.fields.find(candidate => candidate.id === fieldId);
    return Object.fromEntries((field?.options ?? []).map(option => [option.id, option.icon.type]));
}

describe("a stack's alignment icons", () => {
    it("draw the main axis the way the stack runs, and the cross axis across it", () => {
        expect(icons("vertical", "container.stackJustifyContent")).toMatchObject({
            start: AlignVerticalJustifyStart,
            "space-between": AlignVerticalSpaceBetween,
        });
        expect(icons("vertical", "container.stackAlignItems")).toMatchObject({ start: AlignHorizontalJustifyStart });
        expect(icons("horizontal", "container.stackJustifyContent")).toMatchObject({
            start: AlignHorizontalJustifyStart,
            "space-between": AlignHorizontalSpaceBetween,
        });
        expect(icons("horizontal", "container.stackAlignItems")).toMatchObject({ start: AlignVerticalJustifyStart });
    });
});
