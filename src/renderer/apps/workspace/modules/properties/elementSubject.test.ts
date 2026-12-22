import { Circle } from "lucide-react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { UIElement } from "@shared/types/ui-editor/document";
import { widgetModuleRegistry } from "@/lib/ui-editor/widget-modules/registryInstance";
import { translate, translateN } from "@/lib/i18n";
import { describeElementSubject } from "./elementSubject";

function element(name: string | undefined, type: string, extra?: Record<string, unknown>): UIElement {
    return {
        id: name ?? "unnamed", type, parentId: "root", childrenIds: [], layout: { x: 0, y: 0, width: 1, height: 1 },
        ...(name === undefined ? {} : { name }),
        ...(extra ? { extra } : {}),
    } as UIElement;
}

const MODULES = [["test.button", "Button"], ["test.text", "Text"]] as const;

beforeEach(() => {
    for (const [type, displayName] of MODULES) {
        widgetModuleRegistry.register({ type, displayName, icon: Circle, createDefaultElement: () => ({}), render: () => null });
    }
});

afterEach(() => {
    MODULES.forEach(([type]) => widgetModuleRegistry.unregister(type));
});

describe("what the properties panel says is selected", () => {
    it("names one element and its kind", () => {
        expect(describeElementSubject([element("Start", "test.button")], translate, translateN)).toEqual({ title: "Start", kind: "Button" });
        expect(describeElementSubject([element(undefined, "test.button")], translate, translateN)).toEqual({ title: "Button", kind: "Button" });
    });

    it("counts several, and names their kind only when they share it", () => {
        const start = element("Start", "test.button");
        expect(describeElementSubject([start, element("Quit", "test.button")], translate, translateN)).toEqual({ title: "2 elements", kind: "Button" });
        expect(describeElementSubject([start, element("Title", "test.text")], translate, translateN)).toEqual({ title: "2 elements", kind: undefined });
    });

    it("says nothing when nothing is selected", () => {
        expect(describeElementSubject([], translate, translateN)).toBeNull();
    });
});
