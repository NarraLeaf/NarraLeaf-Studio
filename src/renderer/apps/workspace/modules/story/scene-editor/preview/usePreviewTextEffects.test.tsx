// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { getWordRenderer } from "narraleaf-react";
import { afterEach, describe, expect, it } from "vitest";
import { inlineTextEffectRegistry } from "@/lib/plugins/inlineTextEffectRegistry";
import { usePreviewTextEffects } from "./usePreviewTextEffects";

const SHAKE = "narraleaf.text-effects.shake";

afterEach(cleanup);

describe("usePreviewTextEffects", () => {
    it("draws the bundled effect while its plugin offers it, and not once the plugin is gone", () => {
        renderHook(() => usePreviewTextEffects());
        expect(getWordRenderer(SHAKE)).toBeFalsy();

        let dispose = () => {};
        act(() => {
            dispose = inlineTextEffectRegistry.register({ id: SHAKE, label: "Shake", params: [], ownerPluginId: "narraleaf.text-effects" });
        });
        expect(getWordRenderer(SHAKE)).toBeTruthy();

        act(() => dispose());
        expect(getWordRenderer(SHAKE)).toBeFalsy();
    });
});
