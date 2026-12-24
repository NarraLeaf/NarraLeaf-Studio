/**
 * Wave, pulse and dynamic-size text: CSS-only effects for the built-in text-effects plugin.
 *
 * These effects animate the characters, not the dialogue engine. Each word is still ordinary text
 * in the backlog, the read-text record and the voice pipeline; the effect only changes what the
 * revealed characters look like. A reduced-motion preference leaves the text still.
 *
 * Comments in English per project convention.
 */

import { useRef } from "react";
import type { CSSProperties, ReactElement } from "react";
import type { RuntimeInlineTextEffectRenderProps } from "narraleaf-studio/runtime";
import { effectPhase, numberParam, phaseStyle, settledCharacterCount, useInjectedStyle, wholeWordEffect } from "./effectUtils";

export const WAVE_EFFECT_ID = "narraleaf.text-effects.wave";
export const PULSE_EFFECT_ID = "narraleaf.text-effects.pulse";
export const SIZE_EFFECT_ID = "narraleaf.text-effects.size";

export const WAVE_PARAMS = {
    intensity: { min: 1, max: 10, step: 1, default: 3 },
    speed: { min: 0.25, max: 4, step: 0.25, default: 1 },
} as const;

export const PULSE_PARAMS = {
    intensity: { min: 1, max: 10, step: 1, default: 3 },
    speed: { min: 0.25, max: 4, step: 0.25, default: 1 },
} as const;

export const SIZE_PARAMS = {
    amount: { min: 1, max: 10, step: 1, default: 3 },
    speed: { min: 0.25, max: 4, step: 0.25, default: 1 },
} as const;

const STYLE_ELEMENT_ID = "narraleaf-text-effects-motion";

const STYLE_SHEET = `
@keyframes nlfx-motion-enter {
    from { opacity: 0; }
    to { opacity: 1; }
}
@keyframes nlfx-wave {
    0%, 100% { transform: translateY(0); }
    50% { transform: translateY(calc(var(--nlfx-wave-a) * -1)); }
}
@keyframes nlfx-pulse {
    0%, 100% { transform: scale(1); }
    50% { transform: scale(var(--nlfx-pulse-s)); }
}
@keyframes nlfx-size {
    0%, 100% { font-size: 1em; }
    50% { font-size: var(--nlfx-size-s); }
}
.nlfx-wave, .nlfx-pulse, .nlfx-size {
    display: inline-block;
    white-space: pre;
}
.nlfx-wave {
    animation: nlfx-wave var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
}
.nlfx-pulse {
    animation: nlfx-pulse var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
    transform-origin: center;
}
.nlfx-size {
    animation: nlfx-size var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
}
.nlfx-wave.nlfx-enter {
    animation: nlfx-motion-enter 0.18s ease-out, nlfx-wave var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
}
.nlfx-pulse.nlfx-enter {
    animation: nlfx-motion-enter 0.18s ease-out, nlfx-pulse var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
}
.nlfx-size.nlfx-enter {
    animation: nlfx-motion-enter 0.18s ease-out, nlfx-size var(--nlfx-d) ease-in-out var(--nlfx-p) infinite;
}
@media (prefers-reduced-motion: reduce) {
    .nlfx-wave, .nlfx-wave.nlfx-enter,
    .nlfx-pulse, .nlfx-pulse.nlfx-enter,
    .nlfx-size, .nlfx-size.nlfx-enter {
        animation: none;
    }
}
`;

function SplitEffect(props: {
    source: RuntimeInlineTextEffectRenderProps;
    className: "nlfx-wave" | "nlfx-pulse";
    duration: number;
    vars: Record<string, string>;
}): ReactElement {
    const rootRef = useRef<HTMLSpanElement | null>(null);
    useInjectedStyle(rootRef, STYLE_ELEMENT_ID, STYLE_SHEET);
    const settled = settledCharacterCount(props.source);
    if (wholeWordEffect(props.source)) {
        return (
            <span ref={rootRef} className={props.className} style={{ ...props.vars, "--nlfx-p": "0s" } as CSSProperties}>
                {props.source.children}
            </span>
        );
    }
    return (
        <span ref={rootRef} style={props.vars as CSSProperties}>
            {Array.from(props.source.text).map((character, index) => (
                <span
                    key={index}
                    className={index >= (settled ?? 0) ? `${props.className} nlfx-enter` : props.className}
                    style={phaseStyle(effectPhase(index), props.duration)}
                >
                    {character}
                </span>
            ))}
        </span>
    );
}

export function WaveText(props: RuntimeInlineTextEffectRenderProps): ReactElement {
    const intensity = numberParam(props.params.intensity, WAVE_PARAMS.intensity);
    const speed = numberParam(props.params.speed, WAVE_PARAMS.speed);
    const duration = 1.8 / speed;
    return (
        <SplitEffect
            source={props}
            className="nlfx-wave"
            duration={duration}
            vars={{ "--nlfx-wave-a": `${(intensity * 0.04).toFixed(3)}em`, "--nlfx-d": `${duration.toFixed(3)}s` }}
        />
    );
}

export function PulseText(props: RuntimeInlineTextEffectRenderProps): ReactElement {
    const intensity = numberParam(props.params.intensity, PULSE_PARAMS.intensity);
    const speed = numberParam(props.params.speed, PULSE_PARAMS.speed);
    const duration = 1.3 / speed;
    return (
        <SplitEffect
            source={props}
            className="nlfx-pulse"
            duration={duration}
            vars={{ "--nlfx-pulse-s": (1 + intensity * 0.015).toFixed(3), "--nlfx-d": `${duration.toFixed(3)}s` }}
        />
    );
}

export function DynamicSizeText(props: RuntimeInlineTextEffectRenderProps): ReactElement {
    const rootRef = useRef<HTMLSpanElement | null>(null);
    useInjectedStyle(rootRef, STYLE_ELEMENT_ID, STYLE_SHEET);
    const amount = numberParam(props.params.amount, SIZE_PARAMS.amount);
    const speed = numberParam(props.params.speed, SIZE_PARAMS.speed);
    const duration = 2.2 / speed;
    const vars = {
        "--nlfx-size-s": `${(1 + amount * 0.02).toFixed(3)}em`,
        "--nlfx-d": `${duration.toFixed(3)}s`,
        "--nlfx-p": "0s",
    } as CSSProperties;
    return (
        <span ref={rootRef} className="nlfx-size" style={vars}>
            {props.children}
        </span>
    );
}
