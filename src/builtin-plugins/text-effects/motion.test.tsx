// @vitest-environment jsdom
/**
 * Wave, pulse and dynamic-size text, as the engine renders them.
 */

import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import type { RuntimeInlineTextEffectRenderProps } from "narraleaf-studio/runtime";
import { DynamicSizeText, PULSE_PARAMS, PulseText, SIZE_PARAMS, WAVE_PARAMS, WaveText } from "./motion";

function props(overrides: Partial<RuntimeInlineTextEffectRenderProps> = {}): RuntimeInlineTextEffectRenderProps {
    return {
        children: "星光",
        text: "星光",
        fullText: "星光",
        revealed: true,
        done: true,
        style: {},
        hasRuby: false,
        params: {},
        ...overrides,
    };
}

afterEach(cleanup);

describe("WaveText", () => {
    it("splits revealed characters with staggered animation phases", () => {
        const initial = props({ text: "星", fullText: "星光", revealed: false, done: false });
        const view = render(<WaveText {...initial} />);
        expect(view.container.querySelectorAll(".nlfx-wave")).toHaveLength(1);
        expect(view.container.textContent).toBe("星");
        expect(view.container.querySelector(".nlfx-wave")?.getAttribute("style")).toContain("--nlfx-p:");

        // The character revealed after the run first drew is the one that fades in; the one already
        // there arrives settled, the same rule shake follows.
        view.rerender(<WaveText {...props({ text: "星光", fullText: "星光", revealed: true, done: false })} />);
        const characters = view.container.querySelectorAll(".nlfx-wave");
        expect(characters).toHaveLength(2);
        expect(characters[0].className).not.toContain("nlfx-enter");
        expect(characters[1].className).toContain("nlfx-enter");
        expect(view.container.textContent).toBe("星光");
        expect(document.getElementById("narraleaf-text-effects-motion")).toBeTruthy();
    });

    it("clamps intensity and speed to what the slider can offer", () => {
        const html = renderToStaticMarkup(<WaveText {...props({ params: { intensity: 99, speed: 99 } })} />);
        expect(html).toContain(`--nlfx-wave-a:${(WAVE_PARAMS.intensity.max * 0.04).toFixed(3)}em`);
        expect(html).toContain(`--nlfx-d:${(1.8 / WAVE_PARAMS.speed.max).toFixed(3)}s`);
    });

    it("keeps a word with ruby or vertical writing as one laid-out piece", () => {
        const ruby = renderToStaticMarkup(<WaveText {...props({ hasRuby: true, children: <ruby>星<rt>ほし</rt></ruby> })} />);
        expect(ruby.match(/class="nlfx-wave"/g)).toHaveLength(1);
        expect(ruby).toContain("<rt>ほし</rt>");
        const vertical = renderToStaticMarkup(<WaveText {...props({ style: { writingMode: "vertical-rl" } })} />);
        expect(vertical.match(/class="nlfx-wave"/g)).toHaveLength(1);
    });
});

describe("PulseText", () => {
    it("scales each character independently and clamps parameters", () => {
        const html = renderToStaticMarkup(<PulseText {...props({ params: { intensity: -10, speed: 0.1 } })} />);
        expect(html.match(/class="nlfx-pulse[^"]*"/g)).toHaveLength(2);
        expect(html).toContain(`--nlfx-pulse-s:${(1 + PULSE_PARAMS.intensity.min * 0.015).toFixed(3)}`);
        expect(html).toContain(`--nlfx-d:${(1.3 / PULSE_PARAMS.speed.min).toFixed(3)}s`);
    });
});

describe("DynamicSizeText", () => {
    it("animates the engine's laid-out children without changing their text", () => {
        const html = renderToStaticMarkup(<DynamicSizeText {...props({ children: <em>星光</em>, params: { amount: 100, speed: 2 } })} />);
        expect(html).toContain(`--nlfx-size-s:${(1 + SIZE_PARAMS.amount.max * 0.02).toFixed(3)}em`);
        expect(html).toContain(`--nlfx-d:${(2.2 / 2).toFixed(3)}s`);
        expect(html).toContain("<em>星光</em>");
    });
});
