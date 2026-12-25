// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LivePreviewFrame, PREVIEW_UNMOUNT_GRACE_MS } from "./LivePreviewFrame";

class MockResizeObserver {
    static instances: MockResizeObserver[] = [];
    private readonly callback: ResizeObserverCallback;

    constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
        MockResizeObserver.instances.push(this);
    }

    observe(): void {}

    unobserve(): void {}

    disconnect(): void {}

    trigger(width: number): void {
        this.callback(
            [{ contentRect: { width } } as ResizeObserverEntry],
            this as unknown as ResizeObserver,
        );
    }
}

class MockIntersectionObserver {
    static instances: MockIntersectionObserver[] = [];
    readonly options?: IntersectionObserverInit;
    private readonly callback: IntersectionObserverCallback;
    private targets: Element[] = [];

    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        this.callback = callback;
        this.options = options;
        MockIntersectionObserver.instances.push(this);
    }

    observe(target: Element): void {
        this.targets.push(target);
    }

    unobserve(target: Element): void {
        this.targets = this.targets.filter(item => item !== target);
    }

    disconnect(): void {
        this.targets = [];
    }

    takeRecords(): IntersectionObserverEntry[] {
        return [];
    }

    trigger(isIntersecting: boolean): void {
        this.callback(
            this.targets.map(target => ({ isIntersecting, target }) as IntersectionObserverEntry),
            this as unknown as IntersectionObserver,
        );
    }
}

let measuredWidth = 320;

beforeEach(() => {
    measuredWidth = 320;
    MockResizeObserver.instances = [];
    MockIntersectionObserver.instances = [];
    vi.useFakeTimers();
    vi.stubGlobal("ResizeObserver", MockResizeObserver as unknown as typeof ResizeObserver);
    vi.stubGlobal("IntersectionObserver", MockIntersectionObserver as unknown as typeof IntersectionObserver);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => measuredWidth);
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function renderPreview(renderContent = vi.fn(() => <div data-testid="preview-tree">preview</div>)) {
    const view = render(
        <LivePreviewFrame
            previewId="page-1"
            contentRevision={1}
            render={renderContent}
            designWidth={320}
            designHeight={180}
            frameHeight={120}
            className="preview-frame"
        />,
    );
    return { ...view, renderContent };
}

describe("LivePreviewFrame visibility lifecycle", () => {
    it("mounts the preview only after the frame approaches the viewport", () => {
        const { container, renderContent } = renderPreview();
        const observer = MockIntersectionObserver.instances[0]!;

        expect(renderContent).not.toHaveBeenCalled();
        expect(screen.queryByTestId("preview-tree")).toBeNull();
        expect(observer.options?.rootMargin).toBe("200px");

        act(() => observer.trigger(true));

        expect(renderContent).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("preview-tree")).not.toBeNull();
        const frame = container.firstElementChild as HTMLElement;
        expect(frame.getAttribute("aria-hidden")).toBe("true");
        expect(frame.style.height).toBe("120px");
    });

    it("keeps a short scroll-away cached, unmounts past the grace period, and rebuilds on return", () => {
        const { renderContent } = renderPreview();
        const observer = MockIntersectionObserver.instances[0]!;

        act(() => observer.trigger(true));
        expect(renderContent).toHaveBeenCalledTimes(1);

        act(() => observer.trigger(false));
        act(() => {
            vi.advanceTimersByTime(PREVIEW_UNMOUNT_GRACE_MS - 1);
        });
        expect(renderContent).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("preview-tree")).not.toBeNull();

        act(() => observer.trigger(true));
        expect(renderContent).toHaveBeenCalledTimes(1);

        act(() => observer.trigger(false));
        act(() => {
            vi.advanceTimersByTime(PREVIEW_UNMOUNT_GRACE_MS);
        });
        expect(screen.queryByTestId("preview-tree")).toBeNull();
        expect(renderContent).toHaveBeenCalledTimes(1);

        act(() => observer.trigger(true));
        expect(renderContent).toHaveBeenCalledTimes(2);
        expect(screen.getByTestId("preview-tree")).not.toBeNull();
    });

    it("keeps the cached preview while a hidden panel has zero width", () => {
        const { renderContent } = renderPreview();
        const observer = MockIntersectionObserver.instances[0]!;
        const resizeObserver = MockResizeObserver.instances[0]!;

        act(() => observer.trigger(true));
        expect(renderContent).toHaveBeenCalledTimes(1);

        measuredWidth = 0;
        act(() => {
            resizeObserver.trigger(0);
            observer.trigger(false);
        });
        act(() => {
            vi.advanceTimersByTime(PREVIEW_UNMOUNT_GRACE_MS * 3);
        });

        expect(renderContent).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("preview-tree")).not.toBeNull();
    });

    it("keeps the cached tree when a parent rerender leaves identity and revision unchanged", () => {
        const firstRender = vi.fn(() => <div data-testid="first-tree">first</div>);
        const { rerender } = render(
            <LivePreviewFrame
                previewId="page-1"
                contentRevision={1}
                render={firstRender}
                designWidth={320}
                designHeight={180}
                frameHeight={120}
                className="preview-frame"
            />,
        );
        const observer = MockIntersectionObserver.instances[0]!;
        act(() => observer.trigger(true));
        expect(firstRender).toHaveBeenCalledTimes(1);

        const secondRender = vi.fn(() => <div data-testid="second-tree">second</div>);
        rerender(
            <LivePreviewFrame
                previewId="page-1"
                contentRevision={1}
                render={secondRender}
                designWidth={320}
                designHeight={180}
                frameHeight={120}
                className="preview-frame"
            />,
        );
        expect(secondRender).not.toHaveBeenCalled();
        expect(screen.getByTestId("first-tree")).not.toBeNull();

        rerender(
            <LivePreviewFrame
                previewId="page-1"
                contentRevision={2}
                render={secondRender}
                designWidth={320}
                designHeight={180}
                frameHeight={120}
                className="preview-frame"
            />,
        );
        expect(secondRender).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId("second-tree")).not.toBeNull();
    });
});
