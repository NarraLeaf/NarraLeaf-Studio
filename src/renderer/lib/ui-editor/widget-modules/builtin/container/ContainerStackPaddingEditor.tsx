import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeftRight, ArrowUpDown, ChevronDown, ChevronUp } from "lucide-react";
import { NumericDraftEnhancedInput } from "@/lib/components/inputs/NumericDraftEnhancedInput";
import { InspectOnlyButton } from "@/lib/components/elements/InspectOnlyButton";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { controlButtonClass } from "@/lib/ui-editor/widget-modules/shared/chrome/constants";
import { useTranslation } from "@/lib/i18n";
import { useFloatingLayer, useHostDocument, useHostWindow } from "@/lib/components/layout";
import {
    clampContainerStackSpacingPx,
    CONTAINER_STACK_SPACING_ABS_MAX_PX,
    type ContainerWidgetProps,
} from "@shared/types/ui-editor/container";
import { INTERFACE_DOCUMENT_PATHS } from "@shared/documents/specs/uiEditorPaths";
import type { UIInspectorData } from "@/lib/ui-editor/widget-modules/types";
import { useReadMixed } from "@/apps/workspace/modules/properties/framework/selectionValue";
import { getContainerProps } from "./helpers";

export type ContainerStackPaddingEditorProps = {
    /** Passed by the inline layout fields so mixed selections can be read; the Figma panel calls without it. */
    data?: UIInspectorData;
    current: ContainerWidgetProps;
    draftResetKey: string;
    onSaving: (saving: boolean) => void;
    onPatch: (partial: Partial<ContainerWidgetProps>) => void;
    readOnly?: boolean;
};

type PaddingKey = "stackPaddingTop" | "stackPaddingRight" | "stackPaddingBottom" | "stackPaddingLeft";
const HORIZONTAL_PADDING_KEYS: readonly PaddingKey[] = ["stackPaddingLeft", "stackPaddingRight"];
const VERTICAL_PADDING_KEYS: readonly PaddingKey[] = ["stackPaddingTop", "stackPaddingBottom"];
/**
 * Auto layout padding: horizontal and vertical fields on one row, plus a popover for all four
 * edges. The compact pair matches Figma's layout panel while keeping the per-side values one click
 * away for the uneven cases.
 */
export function ContainerStackPaddingEditor({
    data,
    current,
    draftResetKey,
    onSaving,
    onPatch,
    readOnly = false,
}: ContainerStackPaddingEditorProps) {
    const { t } = useTranslation();
    const freeze = useFreezeGuard(INTERFACE_DOCUMENT_PATHS);
    const locked = freeze.frozen || readOnly;
    const readMixed = useReadMixed();
    const mixed = (keys: readonly PaddingKey[]) =>
        data ? readMixed(data, d => keys.map(key => getContainerProps(d.element)[key])) : null;
    const [sidesOpen, setSidesOpen] = useState(false);
    const [popoverPos, setPopoverPos] = useState({ left: 0, top: 0, width: 280 });
    const anchorRef = useRef<HTMLDivElement | null>(null);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const hostWindow = useHostWindow();
    const hostDocument = useHostDocument();

    useEffect(() => {
        setSidesOpen(false);
    }, [draftResetKey]);

    const withSaving = useCallback(
        (fn: () => void) => {
            onSaving(true);
            try {
                fn();
            } finally {
                onSaving(false);
            }
        },
        [onSaving],
    );

    const patchPadding = useCallback(
        (partial: Partial<ContainerWidgetProps>) => {
            withSaving(() => {
                onPatch(partial);
            });
        },
        [onPatch, withSaving],
    );

    const horizontalUniform = current.stackPaddingLeft === current.stackPaddingRight;
    const verticalUniform = current.stackPaddingTop === current.stackPaddingBottom;
    const horizontalDisplay = horizontalUniform ? String(current.stackPaddingLeft) : "";
    const verticalDisplay = verticalUniform ? String(current.stackPaddingTop) : "";

    const handleHorizontalNumber = useCallback(
        (value: number) => {
            const next = clampContainerStackSpacingPx(value);
            patchPadding({
                stackPaddingLeft: next,
                stackPaddingRight: next,
            });
        },
        [patchPadding],
    );

    const handleVerticalNumber = useCallback(
        (value: number) => {
            const next = clampContainerStackSpacingPx(value);
            patchPadding({
                stackPaddingTop: next,
                stackPaddingBottom: next,
            });
        },
        [patchPadding],
    );

    const handleSideNumber = useCallback(
        (key: "stackPaddingTop" | "stackPaddingRight" | "stackPaddingBottom" | "stackPaddingLeft", value: number) => {
            const next = clampContainerStackSpacingPx(value);
            patchPadding({ [key]: next });
        },
        [patchPadding],
    );

    const closeSides = useCallback(() => setSidesOpen(false), []);

    useFloatingLayer({
        open: sidesOpen,
        onClose: closeSides,
        panelRef,
        ownerRefs: [anchorRef],
    });

    const toggleSides = useCallback(() => {
        setSidesOpen(open => !open);
    }, []);

    useLayoutEffect(() => {
        if (!sidesOpen || !anchorRef.current) {
            return;
        }

        const updatePosition = () => {
            const anchor = anchorRef.current;
            if (!anchor) {
                return;
            }
            const rect = anchor.getBoundingClientRect();
            const panelHeight = panelRef.current?.getBoundingClientRect().height ?? 140;
            const viewportPadding = 8;
            const width = Math.min(Math.max(rect.width, 260), hostWindow.innerWidth - viewportPadding * 2);
            let left = rect.left;
            let top = rect.bottom + 6;

            if (left + width > hostWindow.innerWidth - viewportPadding) {
                left = hostWindow.innerWidth - width - viewportPadding;
            }
            if (left < viewportPadding) {
                left = viewportPadding;
            }
            if (top + panelHeight > hostWindow.innerHeight - viewportPadding) {
                top = rect.top - panelHeight - 6;
            }
            if (top < viewportPadding) {
                top = viewportPadding;
            }

            setPopoverPos({ left, top, width });
        };

        updatePosition();
        hostWindow.addEventListener("resize", updatePosition);
        hostWindow.addEventListener("scroll", updatePosition, true);
        return () => {
            hostWindow.removeEventListener("resize", updatePosition);
            hostWindow.removeEventListener("scroll", updatePosition, true);
        };
    }, [hostWindow, sidesOpen]);

    useEffect(() => {
        if (!sidesOpen) {
            return;
        }

        const handlePointerDown = (event: MouseEvent) => {
            const target = event.target as Node | null;
            if (!target) {
                return;
            }
            if (anchorRef.current?.contains(target) || panelRef.current?.contains(target)) {
                return;
            }
            closeSides();
        };

        const timer = hostWindow.setTimeout(() => {
            hostDocument.addEventListener("mousedown", handlePointerDown, true);
        }, 0);

        return () => {
            hostWindow.clearTimeout(timer);
            hostDocument.removeEventListener("mousedown", handlePointerDown, true);
        };
    }, [closeSides, hostDocument, hostWindow, sidesOpen]);

    const sideKeys = [
        { key: "stackPaddingTop" as const, label: t("widgets.sides.top") },
        { key: "stackPaddingRight" as const, label: t("widgets.sides.right") },
        { key: "stackPaddingBottom" as const, label: t("widgets.sides.bottom") },
        { key: "stackPaddingLeft" as const, label: t("widgets.sides.left") },
    ];

    const popover =
        sidesOpen && typeof document !== "undefined"
            ? createPortal(
                  <div
                      ref={panelRef}
                      role="dialog"
                      aria-label={t("widgets.container.paddingDialog")}
                      className="fixed z-[70] rounded-xl border border-edge bg-surface-raised p-3 shadow-2xl"
                      style={{
                          left: popoverPos.left,
                          top: popoverPos.top,
                          width: popoverPos.width,
                          maxWidth: "calc(100vw - 16px)",
                      }}
                      onMouseDown={event => event.stopPropagation()}
                  >
                      <p className="mb-2 text-2xs text-fg-muted">{t("widgets.perSidePx")}</p>
                      <fieldset
                          disabled={locked}
                          aria-readonly={locked || undefined}
                          data-tip={freeze.frozen ? freeze.reason : undefined}
                          style={{ display: "contents" }}
                      >
                          <div className="grid grid-cols-2 gap-2 min-w-0">
                              {sideKeys.map(({ key, label }) => (
                                  <div key={key} className="flex min-w-0 flex-col gap-1">
                                      <span className="text-2xs text-fg-muted">{label}</span>
                                      <NumericDraftEnhancedInput
                                          mixed={mixed([key])}
                                          committedDisplay={String(current[key])}
                                          draftResetKey={`${draftResetKey}-pad-${key}`}
                                          onFiniteNumber={value => handleSideNumber(key, value)}
                                          inputMode="numeric"
                                          type="number"
                                          min={-CONTAINER_STACK_SPACING_ABS_MAX_PX}
                                          max={CONTAINER_STACK_SPACING_ABS_MAX_PX}
                                          unit="px"
                                          aria-label={t("widgets.container.paddingSide", { side: label })}
                                          data-tip={t("widgets.container.paddingSide", { side: label })}
                                          className="w-full min-w-0"
                                          selectAllOnFocus
                                      />
                                  </div>
                              ))}
                          </div>
                      </fieldset>
                  </div>,
                  hostDocument.body,
              )
            : null;

    return (
        <>
            <div ref={anchorRef} className="flex min-w-0 w-full flex-col gap-1 self-start">
                <span className="text-2xs text-fg-muted">{t("widgets.container.padding")}</span>
                <div className="flex min-w-0 items-stretch gap-2">
                    <div className="min-w-0 flex-1">
                        <NumericDraftEnhancedInput
                            mixed={mixed(HORIZONTAL_PADDING_KEYS)}
                            committedDisplay={horizontalDisplay}
                            draftResetKey={`${draftResetKey}-pad-h`}
                            onFiniteNumber={handleHorizontalNumber}
                            inputMode="numeric"
                            type="number"
                            min={-CONTAINER_STACK_SPACING_ABS_MAX_PX}
                            max={CONTAINER_STACK_SPACING_ABS_MAX_PX}
                            placeholder={horizontalUniform ? undefined : "-"}
                            precision={0}
                            leftIcon={<ArrowLeftRight className="w-4 h-4 text-fg-muted" />}
                            aria-label={t("widgets.container.horizontalPadding")}
                            data-tip={t("widgets.container.horizontalPadding")}
                            className="w-full min-w-0"
                            selectAllOnFocus
                            popoverWhenNarrow={false}
                        />
                    </div>
                    <div className="min-w-0 flex-1">
                        <NumericDraftEnhancedInput
                            mixed={mixed(VERTICAL_PADDING_KEYS)}
                            committedDisplay={verticalDisplay}
                            draftResetKey={`${draftResetKey}-pad-v`}
                            onFiniteNumber={handleVerticalNumber}
                            inputMode="numeric"
                            type="number"
                            min={-CONTAINER_STACK_SPACING_ABS_MAX_PX}
                            max={CONTAINER_STACK_SPACING_ABS_MAX_PX}
                            placeholder={verticalUniform ? undefined : "-"}
                            precision={0}
                            leftIcon={<ArrowUpDown className="w-4 h-4 text-fg-muted" />}
                            aria-label={t("widgets.container.verticalPadding")}
                            data-tip={t("widgets.container.verticalPadding")}
                            className="w-full min-w-0"
                            selectAllOnFocus
                            popoverWhenNarrow={false}
                        />
                    </div>
                    <InspectOnlyButton
                        onClick={toggleSides}
                        aria-expanded={sidesOpen}
                        aria-label={sidesOpen ? t("widgets.container.perSidePaddingClose") : t("widgets.container.perSidePaddingEdit")}
                        className={`${controlButtonClass(sidesOpen)} cursor-default`}
                        data-tip={t("widgets.container.perSidePadding")}
                    >
                        {sidesOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    </InspectOnlyButton>
                </div>
            </div>
            {popover}
        </>
    );
}
