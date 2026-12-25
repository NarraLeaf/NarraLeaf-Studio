// @vitest-environment jsdom
import { cleanup, fireEvent, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { STORY_INLINE_IMAGE_WORD_TEXT } from "@shared/utils/storyInlineImage";
import { INLINE_IMAGE_RENDERER_ID, InlineImageWord } from "./inlineImageWord";

type WordProps = Parameters<typeof InlineImageWord>[0];

function props(overrides: Partial<WordProps> = {}): WordProps {
    return {
        children: STORY_INLINE_IMAGE_WORD_TEXT,
        text: STORY_INLINE_IMAGE_WORD_TEXT,
        fullText: STORY_INLINE_IMAGE_WORD_TEXT,
        revealed: true,
        done: true,
        style: {},
        config: {},
        data: { src: "https://assets/star.png", assetId: "img-star", alt: "star", heightEm: 1.75 },
        ...overrides,
    };
}

afterEach(cleanup);

describe("InlineImageWord", () => {
    it("stays invisible until its character is revealed", () => {
        const view = render(<InlineImageWord {...props({ revealed: false })} />);
        expect(view.container.innerHTML).toBe("");
    });

    it("draws the resolved image at its clamped height and never intercepts clicks", () => {
        const view = render(<InlineImageWord {...props({ data: { src: "https://assets/star.png", assetId: "img-star", alt: "star", heightEm: 99 } })} />);
        const img = view.container.querySelector("img")!;
        expect(img.src).toBe("https://assets/star.png");
        expect(img.alt).toBe("star");
        expect(img.style.height).toBe("4em");
        expect(img.style.pointerEvents).toBe("none");
        expect(img.getAttribute("draggable")).toBe("false");
        expect(img.dataset.inlineImageAssetId).toBe("img-star");
    });

    it("falls back to an accessible placeholder when the image fails to load", () => {
        const view = render(<InlineImageWord {...props()} />);
        fireEvent.error(view.container.querySelector("img")!);
        const fallback = view.container.querySelector(".nl-story-inline-image-fallback")!;
        expect(fallback.getAttribute("role")).toBe("img");
        expect(fallback.getAttribute("aria-label")).toBe("star");
        expect(view.container.querySelector("img")).toBeNull();
    });

    it("retries when a different source arrives after a failure", () => {
        const view = render(<InlineImageWord {...props()} />);
        fireEvent.error(view.container.querySelector("img")!);
        expect(view.container.querySelector(".nl-story-inline-image-fallback")).toBeTruthy();
        view.rerender(<InlineImageWord {...props({ data: { src: "https://assets/star-v2.png", assetId: "img-star", alt: "star" } })} />);
        expect(view.container.querySelector("img")?.src).toBe("https://assets/star-v2.png");
    });

    it("renders a placeholder for payloads without a usable source", () => {
        const view = render(<InlineImageWord {...props({ data: { assetId: "img-star" } })} />);
        expect(view.container.querySelector(".nl-story-inline-image-fallback")).toBeTruthy();
        expect(view.container.querySelector("img")).toBeNull();
    });

    it("registers its renderer under the id the compiler emits", () => {
        expect(INLINE_IMAGE_RENDERER_ID).toBe("narraleaf.studio.inline-image");
    });
});
