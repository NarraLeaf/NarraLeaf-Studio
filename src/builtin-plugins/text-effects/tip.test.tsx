// @vitest-environment jsdom
/**
 * Clickable glossary tips: focus and click semantics, portal content, and dismissal.
 */

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { RuntimeInlineTextEffectRenderProps } from "narraleaf-studio/runtime";
import { TipText } from "./tip";

function props(overrides: Partial<RuntimeInlineTextEffectRenderProps> = {}): RuntimeInlineTextEffectRenderProps {
    return {
        children: "以太",
        text: "以太",
        fullText: "以太",
        revealed: true,
        done: true,
        style: {},
        hasRuby: false,
        params: { title: "以太浓度", body: "空气中可观测的以太量。" },
        ...overrides,
    };
}

afterEach(cleanup);

describe("TipText", () => {
    it("does not take focus or present a button before the word has been revealed", () => {
        render(<TipText {...props({ revealed: false, done: false })} />);
        expect(screen.queryByRole("button")).toBeNull();
    });

    it("opens a portal dialog on click and on the keyboard", () => {
        const parentClick = vi.fn();
        render(<div onClick={parentClick}><TipText {...props()} /></div>);
        const term = screen.getByRole("button", { name: "以太" });
        fireEvent.click(term);
        expect(screen.getByRole("dialog", { name: "以太浓度" }).textContent).toContain("空气中可观测的以太量。");
        expect(parentClick).not.toHaveBeenCalled();
        fireEvent.keyDown(document, { key: "Escape" });
        expect(screen.queryByRole("dialog")).toBeNull();

        fireEvent.keyDown(term, { key: "Enter" });
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("keeps clicks inside the popup away from the dialogue surface and closes on outside press", () => {
        const parentClick = vi.fn();
        render(<div onClick={parentClick}><TipText {...props()} /></div>);
        fireEvent.click(screen.getByRole("button", { name: "以太" }));
        const dialog = screen.getByRole("dialog");
        fireEvent.click(dialog);
        expect(parentClick).not.toHaveBeenCalled();
        fireEvent.mouseDown(document.body);
        expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("stays inert without any glossary copy", () => {
        const { container } = render(<TipText {...props({ params: {} })} />);
        expect(screen.queryByRole("button")).toBeNull();
        expect(container.querySelector(".nlfx-tip")).toBeNull();
    });
});
