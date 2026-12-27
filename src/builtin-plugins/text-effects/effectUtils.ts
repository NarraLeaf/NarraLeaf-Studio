/**
 * Shared helpers for the built-in inline text effects. Kept here so the effects agree on how they
 * clamp author parameters, inject their keyframes, and decide when a word has to stay whole.
 *
 * Comments in English per project convention.
 */

import { useLayoutEffect, useRef } from "react";
import type { CSSProperties, RefObject } from "react";
import type { RuntimeInlineTextEffectRenderProps } from "narraleaf-studio/runtime";

export type NumberParamRange = { min: number; max: number; default: number };

export function numberParam(value: unknown, range: NumberParamRange): number {
    const numeric = typeof value === "number" && Number.isFinite(value) ? value : range.default;
    return Math.min(range.max, Math.max(range.min, numeric));
}

export function textParam(value: unknown): string {
    return typeof value === "string" ? value : "";
}

export function useInjectedStyle(ref: RefObject<HTMLElement | null>, id: string, css: string): void {
    useLayoutEffect(() => {
        const doc = ref.current?.ownerDocument;
        if (!doc || doc.getElementById(id)) {
            return;
        }
        const style = doc.createElement("style");
        style.id = id;
        style.textContent = css;
        doc.head.appendChild(style);
    }, [id, css, ref]);
}

/**
 * How many characters were already there when the run first drew. Characters restored from a save
 * or skipped to the end arrive settled; only the ones typed afterwards fade in.
 */
export function settledCharacterCount(props: RuntimeInlineTextEffectRenderProps): number | null {
    const countRef = useRef<number | null>(null);
    if (countRef.current === null) {
        countRef.current = props.done || props.revealed
            ? Array.from(props.fullText).length
            : Array.from(props.text).length;
    }
    return countRef.current;
}

/**
 * Whether the effect must draw the engine's laid-out fragment as one piece. Ruby readings and
 * vertical writing cannot be split into bare characters without losing their layout.
 */
export function wholeWordEffect(props: RuntimeInlineTextEffectRenderProps): boolean {
    const writingMode = String(props.style.writingMode ?? "");
    return props.hasRuby || writingMode.startsWith("vertical");
}

/** Spread starts by the golden ratio, so neighbouring characters never move in lockstep. */
export function effectPhase(index: number): number {
    return (index * 0.618034) % 1;
}

export function phaseStyle(phase: number, duration: number): CSSProperties {
    return { "--nlfx-p": `${(-phase * duration).toFixed(3)}s` } as CSSProperties;
}
