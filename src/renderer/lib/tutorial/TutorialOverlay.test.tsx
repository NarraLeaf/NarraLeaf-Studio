// @vitest-environment jsdom
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { windowRootProps } from "@/lib/components/layout";
import { TutorialOverlay } from "./TutorialOverlay";

afterEach(cleanup);

function rect(left: number, top: number, width: number, height: number): DOMRect {
    return {
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
    } as DOMRect;
}

describe("TutorialOverlay", () => {
    it("spotlights a visible target and wires the explanation controls", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 800 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 500 });
        const targetRef = vi.fn<(node: HTMLButtonElement | null) => void>();
        const onNext = vi.fn();
        const onExit = vi.fn();

        render(
            <>
                <div {...windowRootProps}>
                    <button
                        ref={node => {
                            targetRef(node);
                            if (node) node.getBoundingClientRect = () => rect(100, 80, 240, 40);
                        }}
                        type="button"
                    >
                        target
                    </button>
                </div>
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={2}
                    title="Step title"
                    description="Step description"
                    targetSelector="button"
                    onNext={onNext}
                    onExit={onExit}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        const overlay = document.querySelector<HTMLElement>("[data-tutorial-overlay]")!;
        expect(overlay.className).toContain("z-[19900]");
        expect(document.querySelector("[data-tutorial-progress]")?.textContent).toContain("1");
        expect(document.querySelector("[data-tutorial-progress]")?.textContent).toContain("2");

        fireEvent.click(document.querySelector("[data-tutorial-card] button[aria-label='Exit tutorial']")!);
        expect(onExit).toHaveBeenCalledTimes(1);

        const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
        expect(card.hasAttribute("data-tutorial-chapter")).toBe(false);
        fireEvent.click(within(card).getByRole("button", { name: "Next" }));
        expect(onNext).toHaveBeenCalledTimes(1);

        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(onExit).toHaveBeenCalledTimes(2);
    });

    it("keeps content blocked while a titlebar target stays spotlighted and window controls pass through", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
        const TitleBarTarget = () => {
            const titlebarRef = (node: HTMLDivElement | null) => {
                if (node) node.getBoundingClientRect = () => rect(0, 0, 900, 40);
            };
            const targetRef = (node: HTMLButtonElement | null) => {
                if (node) node.getBoundingClientRect = () => rect(420, 4, 180, 32);
            };
            return (
                <div ref={titlebarRef} className="nl-titlebar">
                    <button ref={targetRef} type="button" data-titlebar-search-box>target</button>
                </div>
            );
        };

        render(
            <>
                <div {...windowRootProps}><TitleBarTarget /></div>
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={1}
                    title="Titlebar step"
                    description="Titlebar description"
                    targetSelector="[data-titlebar-search-box]"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        const overlay = document.querySelector<HTMLElement>("[data-tutorial-overlay]")!;
        expect(overlay.className).toContain("z-[20001]");
        expect(document.querySelector<HTMLElement>('[data-tutorial-scrim="content"]')?.style.pointerEvents).toBe("auto");
        expect(document.querySelector<HTMLElement>('[data-tutorial-scrim="titlebar-left"]')?.style.pointerEvents).toBe("none");
    });

    it("stacks the chapter title above the step progress", async () => {
        render(
            <>
                <div {...windowRootProps} />
                <TutorialOverlay
                    open
                    currentStep={1}
                    totalSteps={4}
                    chapterLabel="Part 1: Creating a project"
                    title="Project info"
                    description="Fill in the project details"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-card]")).not.toBeNull());
        const header = document.querySelector<HTMLElement>("[data-tutorial-header]")!;
        expect(header.className).toContain("flex-col");
        expect(header.textContent).toContain("Part 1: Creating a project");
        expect(header.querySelector("[data-tutorial-progress]")?.textContent).toContain("2");
        expect(header.querySelector("[data-tutorial-progress]")?.textContent).toContain("4");
    });

    it("blocks the content behind a fallback card when the target is missing", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });

        render(
            <>
                <div {...windowRootProps} />
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={1}
                    title="Missing target"
                    description="No selector matched"
                    targetSelector=".missing"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-card]")).not.toBeNull());
        expect(document.querySelector<HTMLElement>('[data-tutorial-scrim="content"]')?.style.pointerEvents).toBe("auto");
        expect(document.querySelector("[data-tutorial-spotlight]")).toBeNull();
        expect(document.querySelector<HTMLElement>("[data-tutorial-card]")?.style.maxHeight).toContain("100vh");
    });

    it("passes pointer input through every content scrim for interactive steps while keeping Escape and busy exit semantics", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
        const onExit = vi.fn();

        render(
            <>
                <div {...windowRootProps}>
                    <button
                        ref={node => {
                            if (node) node.getBoundingClientRect = () => rect(100, 80, 240, 40);
                        }}
                        type="button"
                    >
                        target
                    </button>
                </div>
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={2}
                    title="Interactive step"
                    description="Use the controls behind the overlay"
                    targetSelector="button"
                    interactive
                    busy
                    onNext={vi.fn()}
                    onExit={onExit}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        const scrims = Array.from(document.querySelectorAll<HTMLElement>("[data-tutorial-scrim]"));
        expect(scrims.length).toBeGreaterThan(0);
        for (const scrim of scrims) {
            expect(scrim.style.pointerEvents).toBe("none");
        }
        const exit = within(document.querySelector<HTMLElement>("[data-tutorial-card]")!)
            .getByRole("button", { name: "Exit tutorial" }) as HTMLButtonElement;
        expect(exit.disabled).toBe(true);

        fireEvent.keyDown(document.body, { key: "Escape" });
        expect(onExit).toHaveBeenCalledTimes(1);
    });

    it("passes pointer input through every titlebar-target scrim for interactive steps", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });

        render(
            <>
                <div {...windowRootProps}>
                    <div
                        ref={node => {
                            if (node) node.getBoundingClientRect = () => rect(0, 0, 900, 40);
                        }}
                        className="nl-titlebar"
                    >
                        <button
                            ref={node => {
                                if (node) node.getBoundingClientRect = () => rect(420, 4, 180, 32);
                            }}
                            type="button"
                            data-titlebar-search-box
                        >
                            target
                        </button>
                    </div>
                </div>
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={1}
                    title="Interactive titlebar step"
                    description="Use the controls behind the overlay"
                    targetSelector="[data-titlebar-search-box]"
                    interactive
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        const overlay = document.querySelector<HTMLElement>("[data-tutorial-overlay]")!;
        expect(overlay.className).toContain("z-[20001]");
        const scrims = Array.from(document.querySelectorAll<HTMLElement>("[data-tutorial-scrim]"));
        expect(scrims.length).toBeGreaterThan(0);
        for (const scrim of scrims) {
            expect(scrim.style.pointerEvents).toBe("none");
        }
    });

    it("hides Next and Finish when showNext is false while keeping Back", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
        const onBack = vi.fn();
        const onNext = vi.fn();

        render(
            <>
                <div {...windowRootProps} />
                <TutorialOverlay
                    open
                    currentStep={1}
                    totalSteps={3}
                    title="Waiting for the author"
                    description="Complete the action to continue"
                    showNext={false}
                    onBack={onBack}
                    onNext={onNext}
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-card]")).not.toBeNull());
        const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
        expect(within(card).queryByRole("button", { name: "Next" })).toBeNull();
        expect(within(card).queryByRole("button", { name: "Finish" })).toBeNull();
        fireEvent.click(within(card).getByRole("button", { name: "Back" }));
        expect(onBack).toHaveBeenCalledTimes(1);
        expect(onNext).not.toHaveBeenCalled();
    });

    it("renders chapterLabel and exposes it on the card", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });

        render(
            <>
                <div {...windowRootProps} />
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={2}
                    title="Chapter step"
                    description="Chapter description"
                    chapterLabel="Create project"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-card]")).not.toBeNull());
        const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
        expect(card.getAttribute("data-tutorial-chapter")).toBe("Create project");
        expect(within(card).getByText("Create project")).toBeTruthy();
    });

    it("mounts the explanation card on the document body above body-portalled pickers", async () => {
        render(
            <>
                <div {...windowRootProps} />
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={1}
                    title="Popup step"
                    description="The card must stay above a picker"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-card]")).not.toBeNull());
        const overlay = document.querySelector<HTMLElement>("[data-tutorial-overlay]")!;
        const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
        expect(overlay.closest("[data-nl-window-root]")).not.toBeNull();
        expect(card.closest("[data-nl-window-root]")).toBeNull();
        expect(card.parentElement).toBe(document.body);
        expect(card.className).toContain("z-[20005]");
    });

    it("fades changed step content while keeping the card and spotlight mounted for smooth movement", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 600 });
        let targetRect = rect(100, 100, 200, 40);
        const renderOverlay = (step: number, chapter: string, title: string) => (
            <>
                <div {...windowRootProps}>
                    <button
                        ref={node => {
                            if (node) node.getBoundingClientRect = () => targetRect;
                        }}
                        type="button"
                    >
                        target
                    </button>
                </div>
                <TutorialOverlay
                    open
                    currentStep={step}
                    totalSteps={3}
                    chapterLabel={chapter}
                    title={title}
                    description={`${title} description`}
                    targetSelector="button"
                    onExit={vi.fn()}
                />
            </>
        );

        const view = render(renderOverlay(0, "Part 1", "First step"));
        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        const spotlight = document.querySelector<HTMLElement>("[data-tutorial-spotlight]")!;
        const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
        const content = document.querySelector<HTMLElement>("[data-tutorial-content]")!;
        const scrim = document.querySelector<HTMLElement>('[data-tutorial-scrim="left"]')!;

        expect(spotlight.className).toContain("transition-[left,top,width,height]");
        expect(card.className).toContain("transition-[left,top]");
        expect(scrim.className).toContain("transition-[left,top,width,height]");
        expect(content.className).toContain("animate-fade-in");
        expect(spotlight.style.left).toBe("94px");

        targetRect = rect(300, 220, 120, 60);
        view.rerender(renderOverlay(1, "Part 1", "Second step"));
        await waitFor(() => {
            expect(document.querySelector<HTMLElement>("[data-tutorial-spotlight]")?.style.left).toBe("294px");
        });

        expect(document.querySelector("[data-tutorial-spotlight]")).toBe(spotlight);
        expect(document.querySelector("[data-tutorial-card]")).toBe(card);
        const nextContent = document.querySelector<HTMLElement>("[data-tutorial-content]")!;
        expect(nextContent).not.toBe(content);
        expect(nextContent.className).toContain("animate-fade-in");

        view.rerender(renderOverlay(0, "Part 2", "New chapter"));
        await waitFor(() => {
            expect(document.querySelector("[data-tutorial-card]")?.getAttribute("data-tutorial-chapter")).toBe("Part 2");
        });
        expect(document.querySelector("[data-tutorial-content]")).not.toBe(nextContent);
    });

    it("places the card beside placementSelector when the spotlight target sits inside a popup", async () => {
        Object.defineProperty(window, "innerWidth", { configurable: true, value: 900 });
        Object.defineProperty(window, "innerHeight", { configurable: true, value: 700 });

        render(
            <>
                <div {...windowRootProps}>
                    <button
                        ref={node => {
                            if (node) node.getBoundingClientRect = () => rect(100, 100, 50, 20);
                        }}
                        type="button"
                    >
                        target
                    </button>
                    <div
                        ref={node => {
                            if (node) node.getBoundingClientRect = () => rect(100, 100, 300, 500);
                        }}
                        data-placement-anchor=""
                    />
                </div>
                <TutorialOverlay
                    open
                    currentStep={0}
                    totalSteps={1}
                    title="Popup step"
                    description="Keep the card outside the popup"
                    targetSelector="button"
                    placementSelector="[data-placement-anchor]"
                    onExit={vi.fn()}
                />
            </>,
        );

        await waitFor(() => expect(document.querySelector("[data-tutorial-spotlight]")).not.toBeNull());
        await waitFor(() => {
            const card = document.querySelector<HTMLElement>("[data-tutorial-card]")!;
            expect(card.style.left).toBe("420px");
            expect(card.style.top).toBe("258px");
        });
    });
});
