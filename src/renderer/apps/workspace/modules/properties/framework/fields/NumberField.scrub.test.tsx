// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { NumberFieldDefinition } from "../types";
import { NumberField } from "./NumberField";

/**
 * Dragging a number field's label sideways changes the value, as the icon of an icon input does:
 * previewed in the box while the pointer moves, written once on release, inside the field's limits.
 */

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, has: () => false, tn: (key: string) => key, locale: "en" }),
}));

afterEach(cleanup);

function field(overrides: Partial<NumberFieldDefinition<{ value: number }>> = {}) {
    const setValue = vi.fn();
    const definition: NumberFieldDefinition<{ value: number }> = {
        id: "size",
        type: "number",
        label: "Size",
        min: 0,
        max: 20,
        step: 1,
        getValue: data => data.value,
        setValue,
        ...overrides,
    } as NumberFieldDefinition<{ value: number }>;
    return { definition, setValue };
}

function drag(label: HTMLElement, dx: number) {
    fireEvent.pointerDown(label, { button: 0, clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 100 + dx, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 100 + dx, pointerId: 1 });
}

describe("NumberField label scrub", () => {
    it("writes the dragged value once, on release", async () => {
        const { definition, setValue } = field();
        render(<NumberField field={definition} data={{ value: 5 }} onSaving={() => undefined} />);
        await act(async () => drag(screen.getByText("Size"), 6));
        expect(setValue).toHaveBeenCalledTimes(1);
        expect(setValue.mock.calls[0]![1]).toBe(8);
    });

    it("keeps the value inside the field's limits", async () => {
        const { definition, setValue } = field();
        render(<NumberField field={definition} data={{ value: 18 }} onSaving={() => undefined} />);
        await act(async () => drag(screen.getByText("Size"), 40));
        expect(setValue.mock.calls[0]![1]).toBe(20);
    });

    it("does not scrub a read-only field", async () => {
        const { definition, setValue } = field({ readOnly: true });
        render(<NumberField field={definition} data={{ value: 5 }} onSaving={() => undefined} />);
        await act(async () => drag(screen.getByText("Size"), 10));
        expect(setValue).not.toHaveBeenCalled();
    });
});
