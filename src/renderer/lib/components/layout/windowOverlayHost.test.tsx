// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import React, { useEffect, useRef } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Modal } from "../elements/Modal";
import { ContextMenu } from "../elements/ContextMenu";
import { FloatingPortalTarget } from "./floatingPortalTarget";
import { mountLayerOver, resetWindowOverlayHostForTests, windowRootProps } from "./windowOverlayHost";

afterEach(() => {
    cleanup();
    resetWindowOverlayHostForTests();
});

/**
 * A dialog is opened from wherever its caller sits, and callers sit inside panels. `z-50` is only a
 * rank within the nearest stacking context, so a panel with a z-index of its own used to seal the
 * dialog under that panel's rank — and the shell chrome that outranks panel content, the dock seams
 * at 15, then painted across the dialog. The fix is where the layer is MOUNTED, so that is what
 * these assert: never under the caller, always under the window root (so the title bar still wins).
 */
describe("window overlay host", () => {
    it("mounts a dialog outside the panel that opened it", () => {
        const { getByText } = render(
            <div {...windowRootProps}>
                <div data-testid="panel" className="z-10">
                    <Modal isOpen onClose={() => undefined} title="Install">
                        <p>terms</p>
                    </Modal>
                </div>
            </div>,
        );

        const panel = document.querySelector("[data-testid=\"panel\"]")!;
        expect(panel.contains(getByText("terms"))).toBe(false);
    });

    it("mounts it inside the window root, where the title bar still outranks it", () => {
        render(
            <div {...windowRootProps} data-testid="root">
                <div className="z-10">
                    <Modal isOpen onClose={() => undefined} title="Install">
                        <p>terms</p>
                    </Modal>
                </div>
            </div>,
        );

        const root = document.querySelector("[data-testid=\"root\"]")!;
        const layer = document.querySelector(".nl-window-content-layer")!;
        expect(root.contains(layer)).toBe(true);
        expect(layer.closest("[data-nl-window-overlay-host]")).not.toBeNull();
    });

    it("shares one host across dialogs rather than adding one per dialog", () => {
        render(
            <div {...windowRootProps}>
                <Modal isOpen onClose={() => undefined} title="One">
                    <p>one</p>
                </Modal>
                <Modal isOpen onClose={() => undefined} title="Two">
                    <p>two</p>
                </Modal>
            </div>,
        );

        expect(document.querySelectorAll("[data-nl-window-overlay-host]")).toHaveLength(1);
    });

    /**
     * The regression that made this a hook rather than a deferred lookup: a dialog opened in the
     * same render pass as the shell around it still has to be able to take focus on mount. The paste
     * wizard does exactly that, and `focus()` on a node that is not in the document does nothing —
     * which would leave Escape reaching the row underneath and committing it.
     */
    it("has the dialog in the document by the time its mount effects run", () => {
        let focusedOnMount: Element | null = null;

        function FocusOnMount() {
            const ref = useRef<HTMLButtonElement | null>(null);
            useEffect(() => {
                ref.current?.focus();
                focusedOnMount = document.activeElement;
            }, []);
            return <button ref={ref} type="button">inside</button>;
        }

        render(
            <div {...windowRootProps}>
                <Modal isOpen onClose={() => undefined} title="Install">
                    <FocusOnMount />
                </Modal>
            </div>,
        );

        expect((focusedOnMount as HTMLElement | null)?.textContent).toBe("inside");
    });

    it("falls back to the document body when the shell carries no marker", () => {
        const { getByText } = render(
            <div data-testid="unmarked">
                <Modal isOpen onClose={() => undefined} title="Install">
                    <p>terms</p>
                </Modal>
            </div>,
        );

        const unmarked = document.querySelector("[data-testid=\"unmarked\"]")!;
        expect(unmarked.contains(getByText("terms"))).toBe(false);
        expect(document.querySelector("[data-nl-window-overlay-host]")!.parentElement).toBe(document.body);
    });
});

/**
 * What Studio draws over its window for somebody else - a plugin's menu, list or tooltip - is not
 * owed the body, which outranks the title bar and every dialog. It gets a layer of its own, and
 * what these assert is again where that layer is MOUNTED and at what rank.
 */
describe("the layer for what floats over the window on somebody else's behalf", () => {
    it("sits under the window root, ranked above the content and below a dialog", () => {
        const { getByTestId } = render(
            <div {...windowRootProps} data-testid="root">
                <div data-testid="panel" className="z-10" />
            </div>,
        );
        const layer = document.createElement("div");
        mountLayerOver(getByTestId("panel"), layer);
        expect(layer.parentElement).toBe(getByTestId("root"));
        expect(layer.style.position).toBe("fixed");
        // No size: it is a rank for what is inside it, not a box over the window.
        expect(layer.style.width).toBe("0px");
        expect(layer.style.height).toBe("0px");
        expect(Number(layer.style.zIndex)).toBeGreaterThan(15);
        expect(Number(layer.style.zIndex)).toBeLessThan(50);
    });

    it("sits straight after the dialog its origin is in, however many dialogs are open", () => {
        const { getByText } = render(
            <div {...windowRootProps}>
                <Modal isOpen onClose={() => undefined} title="First">
                    <p>first</p>
                </Modal>
                <Modal isOpen onClose={() => undefined} title="Second">
                    <p>second</p>
                </Modal>
            </div>,
        );
        const first = getByText("first").closest(".nl-window-content-layer")!;
        const second = getByText("second").closest(".nl-window-content-layer")!;
        const layer = document.createElement("div");
        mountLayerOver(getByText("first"), layer);
        // Over the dialog it belongs to and under the one opened after it.
        expect(layer.previousElementSibling).toBe(first);
        expect(layer.nextElementSibling).toBe(second);
        expect(layer.style.zIndex).toBe("50");
        // Asked again, it stays where it is.
        mountLayerOver(getByText("first"), layer);
        expect(layer.previousElementSibling).toBe(first);
    });

    it("is where a menu lands when it is told to, and the body is where it lands otherwise", () => {
        const target = document.createElement("div");
        document.body.appendChild(target);
        const menu = (label: string) => (
            <ContextMenu items={[{ id: "a", label, onClick: () => undefined }]} position={{ x: 1, y: 1 }} onClose={() => undefined} />
        );
        const told = render(<FloatingPortalTarget.Provider value={target}>{menu("Guest")}</FloatingPortalTarget.Provider>);
        expect(target.querySelector("[data-context-menu='true']")?.textContent).toContain("Guest");
        told.unmount();
        render(menu("Own"));
        expect(document.querySelector("body > [data-context-menu='true']")?.textContent).toContain("Own");
        target.remove();
    });
});
