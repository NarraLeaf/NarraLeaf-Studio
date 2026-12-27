// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import React, { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FLOATING_OWN_KEYS_ATTRIBUTE, FLOATING_TAB_END_ATTRIBUTE, focusFirstInLayer, openFloatingLayerCount, useFloatingLayer, type FloatingFocusScope } from "./floatingLayer";
import { HostWindowProvider } from "./hostWindow";

/**
 * The contract every floating layer keeps (see `useFloatingLayer`): focus moves in on open, Escape
 * closes the topmost layer and nothing under it - including a React ancestor the layer was portalled
 * out of - focus comes back on close, and focus leaving a popover closes it.
 */

afterEach(cleanup);

function Popover(props: {
    scope?: FloatingFocusScope;
    onClose?: () => void;
    initiallyOpen?: boolean;
    children?: React.ReactNode;
    portal?: boolean;
    closeOnOutsideWheel?: boolean;
}) {
    const [open, setOpen] = useState(props.initiallyOpen ?? false);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const close = () => {
        props.onClose?.();
        setOpen(false);
    };
    useFloatingLayer({
        open,
        onClose: close,
        panelRef,
        ownerRefs: [triggerRef],
        scope: props.scope,
        itemSelector: "[data-item]",
        closeOnOutsideWheel: props.closeOnOutsideWheel,
    });
    const panel = open ? (
        <div ref={panelRef} data-testid="panel">
            {props.children ?? (
                <>
                    <button data-item="" data-testid="a">A</button>
                    <button data-item="" data-testid="b" aria-selected="true">B</button>
                    <button data-item="" data-testid="c" onClick={close}>C</button>
                </>
            )}
        </div>
    ) : null;
    return (
        <>
            <button ref={triggerRef} data-testid="trigger" onClick={() => setOpen(value => !value)}>open</button>
            <button data-testid="after">after</button>
            {panel && (props.portal === false ? panel : createPortal(panel, document.body))}
        </>
    );
}

function press(key: string, init: KeyboardEventInit = {}) {
    const target = document.activeElement ?? document.body;
    fireEvent.keyDown(target, { key, ...init });
}

function openFromTrigger(view: ReturnType<typeof render>) {
    const trigger = view.getByTestId("trigger");
    trigger.focus();
    fireEvent.click(trigger);
}

describe("a popover", () => {
    it("moves focus onto the current item when it opens", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        expect(document.activeElement).toBe(view.getByTestId("b"));
    });

    it("prefers a search field over the items", () => {
        const view = render(
            <Popover>
                <input data-testid="search" />
                <button data-item="">A</button>
            </Popover>,
        );
        openFromTrigger(view);
        expect(document.activeElement).toBe(view.getByTestId("search"));
    });

    it("walks its items with the arrows, and from the search field into the list and back", () => {
        const view = render(
            <Popover>
                <input data-testid="search" />
                <button data-item="" data-testid="a">A</button>
                <button data-item="" data-testid="b">B</button>
            </Popover>,
        );
        openFromTrigger(view);
        press("ArrowDown");
        expect(document.activeElement).toBe(view.getByTestId("a"));
        press("ArrowDown");
        expect(document.activeElement).toBe(view.getByTestId("b"));
        press("ArrowDown");
        expect(document.activeElement).toBe(view.getByTestId("a"));
        press("ArrowUp");
        expect(document.activeElement).toBe(view.getByTestId("search"));
        press("End");
        expect(document.activeElement).toBe(view.getByTestId("search"));
    });

    it("closes on Escape and gives focus back to the trigger", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        press("Escape");
        expect(view.queryByTestId("panel")).toBeNull();
        expect(document.activeElement).toBe(view.getByTestId("trigger"));
    });

    it("gives focus back to the trigger after a pick unmounts the focused item", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        const c = view.getByTestId("c");
        c.focus();
        fireEvent.pointerDown(c);
        fireEvent.click(c);
        expect(view.queryByTestId("panel")).toBeNull();
        expect(document.activeElement).toBe(view.getByTestId("trigger"));
    });

    it("keeps Escape from a React ancestor it was portalled out of", () => {
        const ancestor = vi.fn();
        const view = render(
            <div onKeyDown={event => event.key === "Escape" && ancestor()}>
                <Popover />
            </div>,
        );
        openFromTrigger(view);
        press("Escape");
        expect(view.queryByTestId("panel")).toBeNull();
        expect(ancestor).not.toHaveBeenCalled();
    });

    it("lets a control that owns its keys answer Escape first", () => {
        const own = vi.fn((event: React.KeyboardEvent) => {
            if (event.key === "Escape") event.stopPropagation();
        });
        const view = render(
            <Popover>
                <input data-testid="rename" {...{ [FLOATING_OWN_KEYS_ATTRIBUTE]: "" }} onKeyDown={own} />
            </Popover>,
        );
        openFromTrigger(view);
        press("Escape");
        expect(own).toHaveBeenCalledTimes(1);
        expect(view.queryByTestId("panel")).not.toBeNull();
    });

    it("closes when focus moves somewhere else, and does not pull it back", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        const after = view.getByTestId("after");
        fireEvent.pointerDown(after);
        act(() => after.focus());
        expect(view.queryByTestId("panel")).toBeNull();
        expect(document.activeElement).toBe(after);
    });

    it("stays open when focus goes back to its own trigger", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        act(() => view.getByTestId("trigger").focus());
        expect(view.queryByTestId("panel")).not.toBeNull();
    });

    it("hands Tab on to the control after its trigger, not to the end of the document", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        view.getByTestId("c").focus();
        press("Tab");
        expect(view.queryByTestId("panel")).toBeNull();
        expect(document.activeElement).toBe(view.getByTestId("after"));
    });

    it("leaves the stack when it closes", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        expect(openFloatingLayerCount(document)).toBe(1);
        press("Escape");
        expect(openFloatingLayerCount(document)).toBe(0);
    });
});

describe("a popover that closes on the wheel", () => {
    it("closes when the wheel turns outside it, and not inside it", () => {
        const onClose = vi.fn();
        const view = render(<Popover closeOnOutsideWheel onClose={onClose} />);
        openFromTrigger(view);

        fireEvent.wheel(view.getByTestId("a"), { deltaY: 40 });
        expect(view.queryByTestId("panel")).not.toBeNull();

        fireEvent.wheel(view.getByTestId("after"), { deltaY: 40 });
        expect(onClose).toHaveBeenCalledOnce();
        expect(view.queryByTestId("panel")).toBeNull();
    });

    it("stays open under the wheel unless it asks", () => {
        const view = render(<Popover />);
        openFromTrigger(view);

        fireEvent.wheel(view.getByTestId("after"), { deltaY: 40 });
        expect(view.queryByTestId("panel")).not.toBeNull();
    });
});

describe("stacked layers", () => {
    it("Escape closes only the topmost", () => {
        const outerClose = vi.fn();
        const view = render(
            <Popover scope="trap" initiallyOpen onClose={outerClose}>
                <Popover />
            </Popover>,
        );
        const triggers = view.getAllByTestId("trigger");
        const inner = triggers[1];
        inner.focus();
        fireEvent.click(inner);
        expect(view.getAllByTestId("panel")).toHaveLength(2);

        press("Escape");
        expect(view.getAllByTestId("panel")).toHaveLength(1);
        expect(outerClose).not.toHaveBeenCalled();
        expect(document.activeElement).toBe(inner);

        press("Escape");
        expect(outerClose).toHaveBeenCalledTimes(1);
    });
});

describe("a dialog", () => {
    it("keeps Tab inside itself", () => {
        const view = render(
            <Popover scope="trap">
                <button data-testid="first">first</button>
                <button data-testid="last">last</button>
            </Popover>,
        );
        openFromTrigger(view);
        // A dialog starts on its own box, not on a button Enter would press.
        expect(document.activeElement).toBe(view.getByTestId("panel"));
        view.getByTestId("last").focus();
        press("Tab");
        expect(document.activeElement).toBe(view.getByTestId("first"));
        press("Tab", { shiftKey: true });
        expect(document.activeElement).toBe(view.getByTestId("last"));
    });

    it("does not close when focus is moved behind it", () => {
        const view = render(<Popover scope="trap" />);
        openFromTrigger(view);
        act(() => view.getByTestId("after").focus());
        expect(view.queryByTestId("panel")).not.toBeNull();
    });
});

describe("a list in a popover", () => {
    it("is one Tab stop: Tab from any item leaves the popover", () => {
        const view = render(<Popover />);
        openFromTrigger(view);
        expect(document.activeElement).toBe(view.getByTestId("b"));
        press("Tab");
        expect(view.queryByTestId("panel")).toBeNull();
        expect(document.activeElement).toBe(view.getByTestId("after"));
    });
});

describe("a popover whose focus stayed on its trigger", () => {
    it("still takes Escape ahead of the panel the trigger sits in", () => {
        const inspector = vi.fn();
        const view = render(
            <div onKeyDown={event => event.key === "Escape" && inspector()}>
                <Popover />
            </div>,
        );
        openFromTrigger(view);
        const trigger = view.getByTestId("trigger");
        trigger.focus();
        fireEvent.keyDown(trigger, { key: "Escape" });
        expect(view.queryByTestId("panel")).toBeNull();
        expect(inspector).not.toHaveBeenCalled();
    });
});

describe("a layer in another window", () => {
    function DetachedLayer({ ownKeys, onCancel }: { ownKeys?: boolean; onCancel: () => void }) {
        const [open, setOpen] = useState(false);
        const panelRef = useRef<HTMLDivElement | null>(null);
        useFloatingLayer({ open, onClose: () => setOpen(false), panelRef, scope: "trap" });
        return (
            <>
                <button type="button" onClick={() => setOpen(true)}>open detached layer</button>
                {open ? (
                    <div ref={panelRef}>
                        <input
                            aria-label="detached draft"
                            {...(ownKeys ? { [FLOATING_OWN_KEYS_ATTRIBUTE]: "" } : {})}
                            onKeyDown={event => {
                                if (event.key === "Escape" && ownKeys) {
                                    event.stopPropagation();
                                    onCancel();
                                    setOpen(false);
                                }
                            }}
                        />
                    </div>
                ) : null}
            </>
        );
    }

    it.each([false, true])("returns focus and lets the input handle its own Escape: %s", ownKeys => {
        const frame = document.createElement("iframe");
        document.body.appendChild(frame);
        const hostWindow = frame.contentWindow!;
        const doc = hostWindow.document;
        const onCancel = vi.fn();
        const view = render(createPortal(
            <HostWindowProvider window={hostWindow} windowKey="detached">
                <DetachedLayer ownKeys={ownKeys} onCancel={onCancel} />
            </HostWindowProvider>,
            doc.body,
        ));
        const trigger = doc.querySelector("button")!;
        trigger.focus();
        fireEvent.click(trigger);
        const input = doc.querySelector("input")!;
        expect(doc.activeElement).toBe(input);

        fireEvent.keyDown(input, { key: "Escape" });

        expect(doc.querySelector("input")).toBeNull();
        expect(onCancel).toHaveBeenCalledTimes(ownKeys ? 1 : 0);
        expect(doc.activeElement).toBe(trigger);
        view.unmount();
        frame.remove();
    });
});

describe("a dialog that ends in a frame", () => {
    function open() {
        const view = render(
            <Popover scope="trap" initiallyOpen>
                <button data-testid="close">close</button>
                <iframe data-testid="frame" title="contents" />
                <span data-testid="end" tabIndex={0} {...{ [FLOATING_TAB_END_ATTRIBUTE]: "" }} onFocus={event => focusFirstInLayer(event.currentTarget)} />
            </Popover>,
        );
        return { close: view.getByTestId("close"), frame: view.getByTestId("frame"), end: view.getByTestId("end") };
    }

    it("lets Tab go on into the frame, and comes to it backwards from the top", () => {
        const { close, frame } = open();
        close.focus();
        // Left to the browser, which goes from here to what is in the frame.
        const forwards = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true });
        close.dispatchEvent(forwards);
        expect(forwards.defaultPrevented).toBe(false);
        press("Tab", { shiftKey: true });
        expect(document.activeElement).toBe(frame);
    });

    it("goes round to the top when Tab leaves the frame, where no key is heard", () => {
        const { close, end } = open();
        end.focus();
        expect(document.activeElement).toBe(close);
    });
});
