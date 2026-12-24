import { useCallback, useRef, useState } from "react";
import {
    ArrowLeftRight,
    Check,
    ChevronDown,
    Columns2,
    LayoutTemplate,
    MoveHorizontal,
    MoveVertical,
    Repeat,
    Rows2,
    ScrollText,
    SquareDashed,
} from "lucide-react";
import type { CustomFieldProps } from "@/apps/workspace/modules/properties/framework/types";
import { ContextMenu, SectionTitle, Switch } from "@/lib/components/elements";
import { IconButtonSegGroup } from "@/apps/workspace/modules/properties/framework/fields/IconButtonSegGroup";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { useTranslation } from "@/lib/i18n";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { cn } from "@/lib/utils/cn";
import {
    clampContainerStackSpacingPx,
    CONTAINER_STACK_SPACING_ABS_MAX_PX,
    type ContainerStackAlignItems,
    type ContainerStackJustifyContent,
} from "@shared/types/ui-editor/container";
import { ContainerStackPaddingEditor } from "./ContainerStackPaddingEditor";
import { getContainerProps } from "./helpers";
import { switchContainerLayoutKind } from "./layoutMode";

type D = UIInspectorData;
type AlignValue = "start" | "center" | "end";

const ALIGN_VALUES: readonly AlignValue[] = ["start", "center", "end"];

const compactIconButtonClass =
    "nl-focus-ring grid h-9 w-9 shrink-0 cursor-default place-items-center rounded-md border border-edge bg-transparent text-fg-muted transition hover:bg-fill-subtle disabled:cursor-not-allowed disabled:opacity-50";

function GapEditor({
    justify,
    gap,
    resetKey,
    onPatch,
}: {
    justify: ContainerStackJustifyContent;
    gap: number;
    resetKey: string;
    onPatch: (partial: { stackGap?: number; stackJustifyContent?: ContainerStackJustifyContent }) => void;
}) {
    const { t } = useTranslation();
    const triggerRef = useRef<HTMLButtonElement | null>(null);
    const [menu, setMenu] = useState<{
        left: number;
        top: number;
        anchor: { left: number; right: number; top: number; bottom: number; width: number; height: number };
    } | null>(null);

    const openMenu = useCallback(() => {
        const trigger = triggerRef.current;
        if (!trigger) {
            return;
        }
        const rect = trigger.getBoundingClientRect();
        setMenu({
            left: Math.max(8, rect.right - 192),
            top: rect.bottom + 4,
            anchor: {
                left: rect.left,
                right: rect.right,
                top: rect.top,
                bottom: rect.bottom,
                width: rect.width,
                height: rect.height,
            },
        });
    }, []);

    const packedModes: readonly ContainerStackJustifyContent[] = ["start", "center", "end"];
    const spacedModes: readonly ContainerStackJustifyContent[] = ["space-between", "space-around"];
    const labelFor = (value: ContainerStackJustifyContent) => {
        switch (value) {
            case "center":
                return t("widgets.container.center");
            case "end":
                return t("widgets.container.end");
            case "space-between":
                return t("widgets.container.spaceBetween");
            case "space-around":
                return t("widgets.container.spaceAround");
            default:
                return t("widgets.container.start");
        }
    };

    return (
        <>
            <div className="flex min-w-0 w-full items-stretch overflow-hidden rounded-md border border-edge bg-surface-raised focus-within:border-primary/70 focus-within:ring-1 focus-within:ring-primary/30">
                <NumericDraftEnhancedInput
                    committedDisplay={String(gap)}
                    draftResetKey={resetKey}
                    onFiniteNumber={value => onPatch({ stackGap: clampContainerStackSpacingPx(value) })}
                    inputMode="numeric"
                    type="number"
                    min={-CONTAINER_STACK_SPACING_ABS_MAX_PX}
                    max={CONTAINER_STACK_SPACING_ABS_MAX_PX}
                    unit="px"
                    leftIcon={<ArrowLeftRight className="w-4 h-4 text-fg-muted" />}
                    className="min-w-0 flex-1 rounded-none border-0 bg-transparent shadow-none focus-within:ring-0"
                    selectAllOnFocus
                    popoverWhenNarrow={false}
                    aria-label={t("widgets.container.gapHint")}
                />
                <button
                    ref={triggerRef}
                    type="button"
                    onClick={openMenu}
                    aria-label={t("widgets.container.distribution")}
                    aria-haspopup="menu"
                    aria-expanded={menu !== null}
                    data-tip={labelFor(justify)}
                    className="grid w-7 shrink-0 cursor-default place-items-center border-l border-edge bg-transparent text-fg-muted transition hover:bg-fill hover:text-fg disabled:cursor-not-allowed disabled:opacity-50"
                >
                    <ChevronDown className="h-3.5 w-3.5" />
                </button>
            </div>
            {menu ? (
                <ContextMenu
                    visible
                    iconsEnabled
                    position={{ x: menu.left, y: menu.top }}
                    anchorRect={menu.anchor}
                    onClose={() => setMenu(null)}
                    items={[
                        ...packedModes.map(mode => ({
                            id: `gap-${mode}`,
                            label: labelFor(mode),
                            icon: justify === mode ? <Check className="h-3.5 w-3.5 text-primary" /> : undefined,
                            onClick: () => {
                                onPatch({ stackJustifyContent: mode });
                                setMenu(null);
                            },
                        })),
                        { separator: true as const, id: "gap-separator" },
                        ...spacedModes.map(mode => ({
                            id: `gap-${mode}`,
                            label: labelFor(mode),
                            icon: justify === mode ? <Check className="h-3.5 w-3.5 text-primary" /> : undefined,
                            onClick: () => {
                                onPatch({ stackJustifyContent: mode });
                                setMenu(null);
                            },
                        })),
                    ]}
                />
            ) : null}
        </>
    );
}

function AlignmentGrid({
    horizontal,
    justify,
    alignItems,
    onChange,
}: {
    horizontal: boolean;
    justify: ContainerStackJustifyContent;
    alignItems: ContainerStackAlignItems;
    onChange: (justify: AlignValue, alignItems: AlignValue) => void;
}) {
    const { t } = useTranslation();
    const advancedJustify = justify === "space-between" || justify === "space-around";
    const labels: Record<AlignValue, string> = {
        start: t("widgets.container.start"),
        center: t("widgets.container.center"),
        end: t("widgets.container.end"),
    };

    return (
        <div className="grid h-[96px] w-[96px] grid-cols-3 grid-rows-3 rounded-lg border border-edge bg-fill-subtle p-1.5">
            {ALIGN_VALUES.map((rowValue, row) =>
                ALIGN_VALUES.map((colValue, col) => {
                    const mainValue = horizontal ? colValue : rowValue;
                    const crossValue = horizontal ? rowValue : colValue;
                    const active = !advancedJustify && justify === mainValue && alignItems === crossValue;
                    return (
                        <button
                            key={`${row}-${col}`}
                            type="button"
                            data-align-row={row}
                            data-align-col={col}
                            aria-label={`${t("widgets.container.alignment")}: ${labels[rowValue]} / ${labels[colValue]}`}
                            aria-pressed={active}
                            onClick={() => onChange(mainValue, crossValue)}
                            className="nl-focus-ring grid cursor-default place-items-center rounded-md transition hover:bg-fill"
                        >
                            <span
                                className={cn(
                                    "block rounded-full transition-all",
                                    active ? "h-1 w-4 bg-primary" : "h-1 w-1 bg-fg-subtle/70",
                                )}
                            />
                        </button>
                    );
                }),
            )}
        </div>
    );
}

/**
 * Figma-style auto layout section for `nl.container`.
 *
 * The stored document still uses the existing `layoutKind`/`stack*` vocabulary, so every older
 * stack or scroll document opens unchanged and keeps its negative gap / padding support.
 */
export function ContainerAutoLayoutPanel({ data, disabled = false, readOnly = false }: CustomFieldProps<D>) {
    const { t } = useTranslation();
    const { documentService } = data;
    const document = documentService.getDocument();
    const liveElement = document.elements[data.element.id] ?? data.element;
    const current = getContainerProps(liveElement);
    const enabled = current.layoutKind !== "free";
    const locked = disabled || readOnly;

    const patch = useCallback(
        (partial: Record<string, unknown>) => {
            documentService.updateElementProps(liveElement.id, partial);
        },
        [documentService, liveElement.id],
    );

    const applyAutoLayoutOn = useCallback(() => {
        switchContainerLayoutKind(
            documentService,
            liveElement,
            current.layoutKind === "scroll" ? "scroll" : "stack",
            data.surfaceId,
        );
    }, [current.layoutKind, data.surfaceId, documentService, liveElement]);

    const applyAutoLayoutOff = useCallback(() => {
        switchContainerLayoutKind(documentService, liveElement, "free", data.surfaceId);
    }, [data.surfaceId, documentService, liveElement]);

    const toggleAutoLayout = useCallback(() => {
        if (enabled) {
            applyAutoLayoutOff();
        } else {
            applyAutoLayoutOn();
        }
    }, [applyAutoLayoutOff, applyAutoLayoutOn, enabled]);

    const flowValue =
        current.layoutKind === "free"
            ? "free"
            : current.layoutKind === "scroll"
              ? "scroll"
              : current.stackDirection;

    const horizontal = current.stackDirection === "horizontal";

    return (
        <fieldset disabled={locked} style={{ display: "contents" }}>
            <section className="border-t border-edge-subtle pt-4 first:border-t-0 first:pt-0">
                <SectionTitle
                    actions={
                        <button
                            type="button"
                            aria-pressed={enabled}
                            aria-label={
                                enabled
                                    ? t("widgets.container.disableAutoLayout")
                                    : t("widgets.container.enableAutoLayout")
                            }
                            data-tip={
                                enabled
                                    ? t("widgets.container.disableAutoLayout")
                                    : t("widgets.container.enableAutoLayout")
                            }
                            onClick={toggleAutoLayout}
                            className={cn(
                                "nl-focus-ring grid h-8 w-8 cursor-default place-items-center rounded-md border transition disabled:cursor-not-allowed disabled:opacity-50",
                                enabled
                                    ? "border-primary/30 bg-primary/10 text-primary"
                                    : "border-edge bg-transparent text-fg-muted hover:bg-fill",
                            )}
                        >
                            <LayoutTemplate className="h-4 w-4" />
                        </button>
                    }
                >
                    {t("widgets.container.autoLayout")}
                </SectionTitle>

                {enabled ? (
                    <div className="mt-3 space-y-3">
                        <div>
                            <span className="text-2xs text-fg-muted">{t("widgets.container.flow")}</span>
                            <div className="mt-1 flex items-center gap-2">
                                <IconButtonSegGroup
                                    className="min-w-0 flex-1"
                                    mode="single"
                                    density="compact"
                                    showLabels={false}
                                    value={flowValue}
                                    onChange={value => {
                                        if (typeof value !== "string") {
                                            return;
                                        }
                                        if (value === "free") {
                                            applyAutoLayoutOff();
                                            return;
                                        }
                                        if (value === "vertical" || value === "horizontal") {
                                            patch({
                                                layoutKind: current.layoutKind === "scroll" ? "scroll" : "stack",
                                                stackDirection: value,
                                            });
                                            return;
                                        }
                                        if (value === "scroll") {
                                            switchContainerLayoutKind(
                                                documentService,
                                                liveElement,
                                                "scroll",
                                                data.surfaceId,
                                            );
                                        }
                                    }}
                                    options={[
                                        {
                                            id: "free",
                                            icon: <SquareDashed className="h-4 w-4" />,
                                            label: t("widgets.container.flowFree"),
                                        },
                                        {
                                            id: "vertical",
                                            icon: <Rows2 className="h-4 w-4" />,
                                            label: t("widgets.vertical"),
                                        },
                                        {
                                            id: "horizontal",
                                            icon: <Columns2 className="h-4 w-4" />,
                                            label: t("widgets.horizontal"),
                                        },
                                        {
                                            id: "scroll",
                                            icon: <ScrollText className="h-4 w-4" />,
                                            label: t("widgets.container.modeScroll"),
                                        },
                                    ]}
                                />
                                <button
                                    type="button"
                                    aria-pressed={current.stackWrap}
                                    aria-label={t("widgets.wrap")}
                                    data-tip={t("widgets.wrap")}
                                    onClick={() => patch({ stackWrap: !current.stackWrap })}
                                    className={cn(
                                        compactIconButtonClass,
                                        current.stackWrap && "border-edge-strong bg-fill text-fg",
                                    )}
                                >
                                    <Repeat className="h-4 w-4" />
                                </button>
                            </div>
                        </div>

                        {current.layoutKind === "scroll" ? (
                            <div className="flex items-center gap-2">
                                <span className="shrink-0 text-2xs text-fg-muted">
                                    {t("widgets.container.scrollAxis")}
                                </span>
                                <IconButtonSegGroup
                                    className="min-w-0 flex-1"
                                    mode="single"
                                    density="compact"
                                    showLabels={false}
                                    value={current.scrollAxis}
                                    onChange={value => {
                                        if (value === "x" || value === "y") {
                                            patch({ scrollAxis: value });
                                        }
                                    }}
                                    options={[
                                        {
                                            id: "y",
                                            icon: <MoveVertical className="h-4 w-4" />,
                                            label: t("widgets.vertical"),
                                        },
                                        {
                                            id: "x",
                                            icon: <MoveHorizontal className="h-4 w-4" />,
                                            label: t("widgets.horizontal"),
                                        },
                                    ]}
                                />
                            </div>
                        ) : null}

                        <div className="flex items-start gap-2">
                            <div className="shrink-0">
                                <span className="text-2xs text-fg-muted">{t("widgets.container.alignment")}</span>
                                <div className="mt-1">
                                    <AlignmentGrid
                                        horizontal={horizontal}
                                        justify={current.stackJustifyContent}
                                        alignItems={current.stackAlignItems}
                                        onChange={(justify, alignItems) =>
                                            patch({
                                                stackJustifyContent: justify,
                                                stackAlignItems: alignItems,
                                            })
                                        }
                                    />
                                </div>
                            </div>
                            <div className="min-w-0 flex-1">
                                <span className="text-2xs text-fg-muted">{t("widgets.gap")}</span>
                                <div className="mt-1">
                                    <GapEditor
                                        justify={current.stackJustifyContent}
                                        gap={current.stackGap}
                                        resetKey={liveElement.id}
                                        onPatch={patch}
                                    />
                                </div>
                            </div>
                        </div>

                        <ContainerStackPaddingEditor
                            current={current}
                            draftResetKey={liveElement.id}
                            onSaving={() => {}}
                            onPatch={patch}
                            readOnly={locked}
                        />
                    </div>
                ) : null}

                <div className="mt-3 flex items-center gap-2">
                    <Switch
                        size="sm"
                        checked={current.clipContent}
                        onCheckedChange={checked => patch({ clipContent: checked })}
                        aria-label={t("widgets.container.clipContent")}
                    />
                    <span className="text-xs text-fg">{t("widgets.container.clipContent")}</span>
                </div>
            </section>
        </fieldset>
    );
}
