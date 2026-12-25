/**
 * The built-in runtime renderer for an inline image or icon token in a story line.
 *
 * The compiler emits one custom `Word` per image, carrying a single object-replacement character as
 * its accessible/plain text. The engine reveals that one character atomically and never treats the
 * renderer as interactive, so a click on the picture still advances the dialogue.
 */

import { useState } from "react";
import type { ComponentType, CSSProperties, ReactElement, ReactNode } from "react";
import { registerWordRenderer } from "narraleaf-react";
import { clampInlineImageHeight, STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM } from "@shared/utils/storyInlineImage";

export const INLINE_IMAGE_RENDERER_ID = "narraleaf.studio.inline-image";

export type InlineImageRenderData = {
    src: string;
    assetId: string;
    alt?: string;
    heightEm?: number;
};

type EngineWordRenderProps = {
    children: ReactNode;
    text: string;
    fullText: string;
    revealed: boolean;
    done: boolean;
    style: Readonly<CSSProperties>;
    config: Readonly<{ ruby?: string }>;
    data: unknown;
};

function readData(value: unknown): InlineImageRenderData | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const record = value as { src?: unknown; assetId?: unknown; alt?: unknown; heightEm?: unknown };
    if (typeof record.src !== "string" || !record.src) {
        return null;
    }
    return {
        src: record.src,
        assetId: typeof record.assetId === "string" ? record.assetId : "",
        ...(typeof record.alt === "string" && record.alt ? { alt: record.alt } : {}),
        ...(typeof record.heightEm === "number" ? { heightEm: record.heightEm } : {}),
    };
}

function FallbackImage(props: { alt?: string }): ReactElement {
    return (
        <span
            className="nl-story-inline-image-fallback"
            role={props.alt ? "img" : undefined}
            aria-label={props.alt || undefined}
            aria-hidden={props.alt ? undefined : true}
            style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "1.15em",
                height: "1.15em",
                verticalAlign: "middle",
                border: "1px solid currentColor",
                borderRadius: "0.2em",
                opacity: 0.75,
            }}
        >
            <svg width="0.8em" height="0.8em" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <rect x="3" y="3" width="18" height="18" rx="2" />
                <circle cx="8.5" cy="8.5" r="1.5" />
                <path d="m21 15-5-5L5 21" />
            </svg>
        </span>
    );
}

export function InlineImageWord(props: EngineWordRenderProps): ReactElement | null {
    const [failedSrc, setFailedSrc] = useState<string | null>(null);
    if (!props.revealed || props.text.length === 0) {
        return null;
    }
    const data = readData(props.data);
    if (!data || failedSrc === data.src) {
        return <FallbackImage alt={data?.alt} />;
    }
    const heightEm = clampInlineImageHeight(data.heightEm) ?? STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM;
    return (
        <img
            src={data.src}
            alt={data.alt ?? ""}
            draggable={false}
            data-inline-image-asset-id={data.assetId || undefined}
            onError={() => setFailedSrc(data.src)}
            className="nl-story-inline-image"
            style={{
                display: "inline-block",
                height: `${heightEm}em`,
                width: "auto",
                maxWidth: "100%",
                verticalAlign: "middle",
                userSelect: "none",
                pointerEvents: "none",
            }}
        />
    );
}

const registerEngineWordRenderer = registerWordRenderer as unknown as (
    id: string,
    component: ComponentType<EngineWordRenderProps>,
    options?: { interactive?: boolean },
) => () => void;

// The compiler imports this module, so the renderer exists in Dev Mode, Preview and the shipped
// runtime alike. Keep the engine's interactive flag off: an inline image is part of the line and
// must let clicks advance it.
registerEngineWordRenderer(INLINE_IMAGE_RENDERER_ID, InlineImageWord, { interactive: false });
