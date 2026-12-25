import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Image as ImageIcon, Trash2 } from "lucide-react";
import type { StoryInlineImage } from "@shared/types/story";
import {
    clampInlineImageHeight,
    cleanStoryInlineImage,
    STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM,
    STORY_INLINE_IMAGE_MAX_HEIGHT_EM,
    STORY_INLINE_IMAGE_MIN_HEIGHT_EM,
} from "@shared/utils/storyInlineImage";
import { Input } from "@/lib/components/elements/Input";
import { useTranslation } from "@/lib/i18n";
import { useFloatingLayer, useHostDocument } from "@/lib/components/layout";
import { useAssetObjectUrl } from "@/lib/workspace/hooks/useAssetObjectUrl";
import { keepStoryKeysInPopover } from "./PausePopover";
import { popoverTopFor } from "./popoverPlacement";

/**
 * The inline image editor: replace the asset, set alternative text and height, or remove the token.
 * Drafts are committed when a field blurs, when the popover closes, or before a button changes the
 * image, so an edit typed while leaving the panel is never thrown away.
 */
export function ImagePopover(props: {
    anchor: { top: number; left: number; bottom: number };
    value: StoryInlineImage;
    onChange: (value: StoryInlineImage) => void;
    onPickImage: () => void;
    onRemove: () => void;
    onClose: () => void;
}) {
    const { t } = useTranslation();
    const doc = useHostDocument();
    const panelRef = useRef<HTMLDivElement | null>(null);
    const initial = cleanStoryInlineImage(props.value) ?? props.value;
    const [alt, setAlt] = useState(initial.alt ?? "");
    const [height, setHeight] = useState(String(initial.heightEm ?? STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM));
    const draftRef = useRef({ alt, height });
    draftRef.current = { alt, height };
    const lastCommittedRef = useRef(JSON.stringify(initial));
    const removedRef = useRef(false);
    const valueRef = useRef(props.value);
    valueRef.current = props.value;
    const onChangeRef = useRef(props.onChange);
    onChangeRef.current = props.onChange;
    const { url } = useAssetObjectUrl(props.value.assetId);

    const commitDraft = () => {
        if (removedRef.current) {
            return;
        }
        const parsed = clampInlineImageHeight(draftRef.current.height);
        const next = cleanStoryInlineImage({
            assetId: valueRef.current.assetId,
            alt: draftRef.current.alt,
            heightEm: parsed ?? STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM,
        });
        if (!next) {
            return;
        }
        const key = JSON.stringify(next);
        if (key !== lastCommittedRef.current) {
            lastCommittedRef.current = key;
            onChangeRef.current(next);
        }
    };

    const close = () => {
        commitDraft();
        props.onClose();
    };

    useFloatingLayer({ open: true, onClose: close, panelRef, scope: "trap" });

    // Light dismiss: let the pointer fall through to whatever was pressed, carrying the draft out.
    useEffect(() => {
        const onDown = (event: MouseEvent) => {
            if (panelRef.current?.contains(event.target as Node)) {
                return;
            }
            close();
        };
        doc.addEventListener("mousedown", onDown, true);
        return () => doc.removeEventListener("mousedown", onDown, true);
        // close reads refs and the stable props object shape; rebinding on every render would churn the listener.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [doc]);

    // A replacement remounts this panel from the parent; this fallback still commits an untouched draft
    // when the row itself is committed or unmounted.
    useEffect(() => () => commitDraft(), []);

    const commitHeight = () => {
        const parsed = clampInlineImageHeight(height);
        if (parsed === undefined) {
            const fallback = cleanStoryInlineImage(valueRef.current)?.heightEm ?? STORY_INLINE_IMAGE_DEFAULT_HEIGHT_EM;
            setHeight(String(fallback));
            draftRef.current = { ...draftRef.current, height: String(fallback) };
            return;
        }
        setHeight(String(parsed));
        draftRef.current = { ...draftRef.current, height: String(parsed) };
        commitDraft();
    };

    const onFieldKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
        event.stopPropagation();
        if (event.key === "Enter") {
            event.preventDefault();
            close();
        }
    };

    const view = doc.defaultView ?? window;
    const top = popoverTopFor(props.anchor, 360, view.innerHeight);
    const left = Math.min(props.anchor.left, view.innerWidth - 288);

    return createPortal(
        <div
            ref={panelRef}
            className="fixed z-[70] w-72 rounded-lg border border-edge bg-surface-raised p-2 shadow-2xl"
            style={{ top, left: Math.max(8, left) }}
            onMouseDown={event => event.stopPropagation()}
            onKeyDown={keepStoryKeysInPopover}
        >
            <div className="mb-1.5 text-2xs text-fg-muted">{t("story.richText.imageTitle")}</div>
            <div className="mb-2 flex h-20 items-center justify-center overflow-hidden rounded-md border border-edge bg-fill-subtle">
                {url ? (
                    <img src={url} alt={alt} draggable={false} className="max-h-full max-w-full object-contain" />
                ) : (
                    <span className="flex items-center gap-1.5 text-2xs text-fg-subtle">
                        <ImageIcon className="h-4 w-4" />
                        {t("story.richText.imageFallback")}
                    </span>
                )}
            </div>
            <div className="space-y-2">
                <label className="flex flex-col gap-1">
                    <span className="text-2xs text-fg-muted">{t("story.richText.imageAlt")}</span>
                    <Input
                        size="sm"
                        fullWidth
                        value={alt}
                        placeholder={t("story.richText.imageAltPlaceholder")}
                        maxLength={160}
                        onChange={event => {
                            setAlt(event.target.value);
                            draftRef.current = { ...draftRef.current, alt: event.target.value };
                        }}
                        onBlur={commitDraft}
                        onKeyDown={onFieldKeyDown}
                    />
                </label>
                <label className="flex items-center gap-2">
                    <span className="flex-1 text-2xs text-fg-muted">{t("story.richText.imageHeight")}</span>
                    <div className="w-24">
                        <Input
                            size="sm"
                            type="number"
                            min={STORY_INLINE_IMAGE_MIN_HEIGHT_EM}
                            max={STORY_INLINE_IMAGE_MAX_HEIGHT_EM}
                            step={0.05}
                            value={height}
                            suffix={t("story.richText.imageHeightUnit")}
                            onChange={event => {
                                setHeight(event.target.value);
                                draftRef.current = { ...draftRef.current, height: event.target.value };
                            }}
                            onBlur={commitHeight}
                            onKeyDown={onFieldKeyDown}
                        />
                    </div>
                </label>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 border-t border-edge pt-2">
                <button
                    type="button"
                    className="rounded-md px-1.5 py-1 text-xs text-fg-muted transition-colors hover:bg-fill hover:text-fg"
                    onClick={() => {
                        commitDraft();
                        props.onPickImage();
                    }}
                >
                    {t("story.richText.imageReplace")}
                </button>
                <button
                    type="button"
                    className="flex items-center gap-1 rounded-md px-1.5 py-1 text-xs text-fg-muted transition-colors hover:bg-fill hover:text-danger"
                    onClick={() => {
                        removedRef.current = true;
                        props.onRemove();
                    }}
                >
                    <Trash2 className="h-3 w-3" />
                    {t("story.richText.imageRemove")}
                </button>
            </div>
        </div>,
        doc.body,
    );
}
