import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
    Image,
    Music,
    Video,
    FileJson,
    Type,
    Boxes,
    File,
    Check,
    X,
    RefreshCw,
    AlertCircle,
    ChevronRight,
    FolderOpen,
} from "lucide-react";
import { useFloatingLayer, useHostDocument, useHostWindow } from "@/lib/components/layout";
import {
    ANCHORED_PANEL_MARGIN,
    placeAnchoredPanel,
    type AnchoredPanelPlacement,
    type AnchoredPanelSide,
} from "@/lib/components/layout/anchoredPanelPlacement";
import { getInterface } from "@/lib/app/bridge";
import { collectImportFailures } from "@/lib/workspace/assets/importFailure";
import { Asset } from "@/lib/workspace/services/assets/types";
import {
    AssetExtensions,
    AssetType,
    categoryOfAssetType,
    isBundleAssetType,
} from "@/lib/workspace/services/assets/assetTypes";
import { AssetsService } from "@/lib/workspace/services/core/AssetsService";
import { PanelStateService } from "@/lib/workspace/services/core/PanelStateService";
import { UIService } from "@/lib/workspace/services/core/UIService";
import { Services } from "@/lib/workspace/services/services";
import { useWorkspace } from "../../../context";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { useTranslation } from "@/lib/i18n";
import { SearchBox } from "./SearchBox";
import { FilterSystem, type ActiveFilter } from "./FilterSystem";
import { ImportQueueStrip } from "./ImportQueueStrip";
import { ModelImportWizard, type ModelImportSelection } from "./ModelImportWizard";
import type { ModelFamily } from "@shared/utils/modelImportScan";
import { useAssetData } from "../state/useAssetData";
import { useAssetFilters } from "../state/useAssetFilters";
import { useAssetSetNaming } from "../state/useAssetSetNaming";
import { useImportQueue } from "../state/useImportQueue";
import { readAssetTag, readAssetTags } from "@shared/types/assetSetLabels";

const ASSET_TYPE_ICONS = {
    [AssetType.Image]: Image,
    [AssetType.Audio]: Music,
    [AssetType.Video]: Video,
    [AssetType.JSON]: FileJson,
    [AssetType.Font]: Type,
    [AssetType.Model]: Boxes,
    [AssetType.Other]: File,
};

const ASSET_SELECTOR_STATE_ID = "narraleaf-studio:asset-selector";
/** The folders and assets of the list, which the arrow keys walk. */
const ASSET_SELECTOR_ROW_SELECTOR = "[data-asset-selector-row]";
const ROW_ATTRIBUTE = { "data-asset-selector-row": "" } as const;
const WINDOW_TITLEBAR_HEIGHT = 40;

interface AssetSelectorState {
    expandedGroupIdsByType?: Partial<Record<AssetType, string[]>>;
}

function sanitizeStringIds(ids: string[] | undefined): string[] {
    if (!Array.isArray(ids)) {
        return [];
    }
    return ids.filter(id => typeof id === "string" && id.length > 0);
}

/**
 * Caller-defined section (e.g. built-in presets) shown as a collapsible group in the asset list.
 * Workspace filter chips do not apply; only the search box filters `assets` (same rules as project assets).
 */
export interface AssetSelectorVirtualGroup {
    id: string;
    title: string;
    assets: Asset[];
    defaultExpanded?: boolean;
}

export interface AssetSelectorProps {
    visible: boolean;
    assetType: AssetType;
    multiple?: boolean;
    selectedIds?: string[];
    anchorRef?: React.RefObject<HTMLElement | null>;
    title?: string;
    className?: string;
    /** Extra collapsible sections controlled by the caller (built-in entries, presets, etc.) */
    virtualGroups?: AssetSelectorVirtualGroup[];
    /** Where virtual groups appear relative to the workspace tree. Default: before. */
    virtualGroupsPlacement?: "before" | "after";
    /**
     * Optional preview URL for assets that are not served by AssetsService (e.g. built-in thumbnails).
     * Return null/undefined to fall back to the default fetch path.
     */
    resolveAssetPreviewUrl?: (asset: Asset) => Promise<string | null | undefined>;
    /**
     * For a model picker: the kind of model the caller draws, which the import wizard opens on. Left
     * out, the wizard asks.
     */
    modelFamily?: ModelFamily;
    onClose: () => void;
    onConfirm: (assets: Asset[]) => void;
}

export function AssetSelector({
    visible,
    assetType,
    multiple = false,
    selectedIds = [],
    anchorRef,
    title,
    className = "",
    virtualGroups,
    virtualGroupsPlacement = "before",
    resolveAssetPreviewUrl,
    modelFamily,
    onClose,
    onConfirm,
}: AssetSelectorProps) {
    const { t, tn, formatList } = useTranslation();
    const { context, isInitialized } = useWorkspace();
    // The picker asks about the freeze itself rather than trusting whoever opened it: it renders in
    // a portal on the window's body, so every `fieldset disabled` clamp an inspector puts around its
    // trigger stops at the panel's edge and never reaches the controls inside.
    const freeze = useFreezeGuard();
    const { assets, groups, loading, hasLoaded, loadFailed, loadAssets } = useAssetData({ context, isInitialized });
    // The selector keeps its own search (it matches against virtual groups the library does not
    // know about) and asks nothing about bytes or usage, so the measured half of the pass stays off.
    const [activeFilters, setActiveFilters] = useState<ActiveFilter[]>([]);
    // A member of an asset set carries the set's bookkeeping among its tags. The line under a file's
    // name and the Tags filter both print tags the way the library does. See `readAssetTag`.
    const assetSetNaming = useAssetSetNaming({ context, isInitialized });
    const readTag = useCallback((tag: string) => readAssetTag(tag, assetSetNaming), [assetSetNaming]);
    const { filterConfigs, handleFilterOpen, filteredAssets, filteredGroups } = useAssetFilters({
        assets,
        groups,
        activeFilters,
        query: "",
        bytesByAssetId: null,
        referencedAssetIds: null,
        readTag,
    });
    const assetsService = useMemo(() => {
        if (!context) return null;
        return context.services.get<AssetsService>(Services.Assets);
    }, [context]);

    /** The picker's own import strip: the asset panel's, fed by the imports started from here. */
    const { importQueue, importState, dismissImportFailures } = useImportQueue();
    // A failure list belongs to the import that produced it. Opening the picker again is a new visit
    // and starts without the last one's.
    useEffect(() => {
        if (visible) {
            dismissImportFailures();
        }
    }, [visible, dismissImportFailures]);

    const [searchQuery, setSearchQuery] = useState("");
    const [selection, setSelection] = useState<Set<string>>(new Set(selectedIds));
    const [anchorStyle, setAnchorStyle] = useState<{ top: number; left: number; width: number } & Partial<AnchoredPanelPlacement>>({ top: 0, left: 0, width: 420 });
    /** The side of its trigger the picker opened on, kept until it closes (see `anchoredPanelPlacement`). */
    const anchoredSideRef = useRef<AnchoredPanelSide | undefined>(undefined);
    const panelRef = useRef<HTMLDivElement | null>(null);
    const previewTimerRef = useRef<number | null>(null);
    const previewTargetRef = useRef<HTMLElement | null>(null);
    const previewCacheRef = useRef<Record<string, string>>({});
    const [previewState, setPreviewState] = useState<{
        asset: Asset<AssetType.Image>;
        url: string;
        position: { top: number; left: number };
    } | null>(null);

    // The window this picker is drawn in - the renderer's own, or a detached editor's. Its portal,
    // its placement and its keys all belong to that window.
    const hostDocument = useHostDocument();
    const hostWindow = useHostWindow();

    /**
     * Whether the model import wizard is up in the picker's place. A model is imported through the
     * wizard here as everywhere else - its scan is what catches a folder one level too high and an
     * export short a texture - and the picker steps aside while it is open: the wizard is a dialog,
     * and the picker a layer on the window's body that would draw over it.
     */
    const [modelWizardOpen, setModelWizardOpen] = useState(false);
    useEffect(() => {
        if (!visible) {
            setModelWizardOpen(false);
        }
    }, [visible]);

    // A dialog that positions against its trigger rather than centring, so it is not a `Modal`, but
    // it dims the window like one and keeps a `Modal`'s keyboard behaviour: focus goes to the search
    // field when it opens, Tab cannot walk out to the page behind the dim, Escape closes the picker
    // and nothing it was opened from, the arrows walk the folders and assets (ArrowDown from the
    // search field enters the list), and closing gives focus back to the control that opened it.
    // While the model import wizard is up the layer stands down, and the wizard's own keys rule.
    //
    // Escape used to reach the search field first, which cleared the query and let the key go on to
    // close the picker. The layer hears it before the field now, so the query is cleared here to keep
    // what an Escape leaves behind the same: the next visit starts from the whole list.
    useFloatingLayer({
        open: visible && !modelWizardOpen,
        onClose: () => {
            setSearchQuery("");
            onClose();
        },
        panelRef,
        ownerRefs: anchorRef ? [anchorRef] : undefined,
        scope: "trap",
        itemSelector: ASSET_SELECTOR_ROW_SELECTOR,
    });

    /**
     * Seed the selection from the caller's ids when the dialog opens, or when
     * those ids actually change.
     *
     * Keyed by value rather than by array identity. `selectedIds` defaults to a
     * fresh `[]` and callers routinely pass an inline literal, so an
     * identity-keyed effect re-ran on *every* render - including the one caused
     * by ticking a checkbox, which wiped the selection again immediately. That
     * made multi-select impossible to use: `multiple` was only ever exercised by
     * the Gallery plugin, and its "pick several images at once" silently
     * selected nothing. Single-select callers never noticed because that path
     * confirms on click and never reads `selection`.
     */
    const selectedIdsKey = selectedIds.join();
    useEffect(() => {
        setSelection(new Set(selectedIds));
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value; see above
    }, [selectedIdsKey, visible]);

    /**
     * Bring a seeded selection into view.
     *
     * A caller that opens the picker already pointing at something (the take a line is bound to, or
     * the clip whose name matches the line) has answered the question the list is asking - but in a
     * library of a few hundred audio files the answer is somewhere below the fold, so it read as
     * "nothing is selected". Runs after the rows exist, hence the dependency on the loaded flag.
     */
    useEffect(() => {
        const first = selectedIds[0];
        if (!visible || !first || !hasLoaded) {
            return;
        }
        const frame = requestAnimationFrame(() => {
            panelRef.current
                ?.querySelector(`[data-asset-id="${CSS.escape(first)}"]`)
                ?.scrollIntoView({ block: "nearest" });
        });
        return () => cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by value, like the effect above
    }, [selectedIdsKey, visible, hasLoaded]);

    /**
     * A row a single-select import brought in, scrolled to and focused once the list has it. The tick
     * stays on the caller's answer, so this is how the author finds what they imported - one click,
     * or Enter, from choosing it.
     */
    const [revealAssetId, setRevealAssetId] = useState<string | null>(null);
    useEffect(() => {
        if (!visible || !revealAssetId) {
            return;
        }
        const row = [...(panelRef.current?.querySelectorAll<HTMLElement>("[data-asset-id]") ?? [])]
            .find(candidate => candidate.dataset.assetId === revealAssetId);
        if (!row) {
            return;
        }
        row.scrollIntoView({ block: "nearest" });
        row.focus();
        setRevealAssetId(null);
    }, [assets, revealAssetId, visible]);

    // The selector still picks exactly one `AssetType`, but the browser's lists are keyed by the
    // sidebar section that type is filed under, so each one is narrowed back down here. The folder
    // tree is the section's — `shouldRenderGroup` below already drops any folder holding nothing of
    // this type, so a voice picker under "Media" never shows a folder of nothing but video.
    const assetCategory = useMemo(() => categoryOfAssetType(assetType), [assetType]);
    const typeAssets = useMemo(
        () => (assets[assetCategory] ?? []).filter(asset => asset.type === assetType),
        [assets, assetCategory, assetType],
    );
    const filteredTypeAssets = useMemo(
        () => (filteredAssets[assetCategory] ?? []).filter(asset => asset.type === assetType),
        [filteredAssets, assetCategory, assetType],
    );
    const filteredTypeGroups = useMemo(() => filteredGroups[assetCategory] ?? [], [filteredGroups, assetCategory]);
    const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());
    const [expandedVirtualGroups, setExpandedVirtualGroups] = useState<Set<string>>(new Set());
    const [stateReady, setStateReady] = useState(false);
    const selectorWasVisibleRef = useRef(false);

    useLayoutEffect(() => {
        if (!context) return;
        setStateReady(false);
        const panelStateService = context.services.get<PanelStateService>(Services.PanelState);
        const saved = panelStateService.getPanelState<AssetSelectorState>(ASSET_SELECTOR_STATE_ID);
        setExpandedGroups(new Set(sanitizeStringIds(saved?.expandedGroupIdsByType?.[assetType])));
        setStateReady(true);
    }, [assetType, context]);

    useEffect(() => {
        if (!context || !stateReady) return;
        const panelStateService = context.services.get<PanelStateService>(Services.PanelState);
        const current = panelStateService.getPanelState<AssetSelectorState>(ASSET_SELECTOR_STATE_ID);
        panelStateService.setPanelState<AssetSelectorState>(ASSET_SELECTOR_STATE_ID, {
            expandedGroupIdsByType: {
                ...(current?.expandedGroupIdsByType ?? {}),
                [assetType]: Array.from(expandedGroups),
            },
        });
    }, [assetType, context, expandedGroups, stateReady]);

    useEffect(() => {
        if (!hasLoaded) return;
        const knownGroupIds = new Set((groups[assetCategory] ?? []).map(group => group.id));
        setExpandedGroups(prev => {
            const next = new Set(Array.from(prev).filter(id => knownGroupIds.has(id)));
            return next.size === prev.size ? prev : next;
        });
    }, [assetType, groups, hasLoaded]);

    useEffect(() => {
        if (!visible) {
            selectorWasVisibleRef.current = false;
            return;
        }
        if (!selectorWasVisibleRef.current) {
            selectorWasVisibleRef.current = true;
            if (virtualGroups?.length) {
                setExpandedVirtualGroups(
                    new Set(virtualGroups.filter((g) => g.defaultExpanded !== false).map((g) => g.id)),
                );
            } else {
                setExpandedVirtualGroups(new Set());
            }
        }
    }, [visible, virtualGroups]);

    const matchesAssetSearch = useCallback((asset: Asset, q: string) => {
        if (!q) return true;
        const lower = q.toLowerCase();
        if (asset.name.toLowerCase().includes(lower)) return true;
        if (asset.description?.toLowerCase().includes(lower)) return true;
        if (asset.tags?.some((tag) => tag.toLowerCase().includes(lower))) return true;
        return false;
    }, []);

    const displayedAssets = useMemo(() => {
        const q = searchQuery.trim();
        if (!q) return filteredTypeAssets;
        return filteredTypeAssets.filter((asset) => matchesAssetSearch(asset, q));
    }, [filteredTypeAssets, searchQuery, matchesAssetSearch]);

    const filteredVirtualGroups = useMemo(() => {
        if (!virtualGroups?.length) return [];
        const q = searchQuery.trim();
        return virtualGroups.map((group) => ({
            ...group,
            assets: q ? group.assets.filter((a) => matchesAssetSearch(a, q)) : group.assets,
        }));
    }, [virtualGroups, searchQuery, matchesAssetSearch]);

    const virtualAssetsFlat = useMemo(
        () => (virtualGroups ?? []).flatMap((group) => group.assets),
        [virtualGroups],
    );

    const virtualAssetCount = useMemo(() => virtualGroups?.reduce((n, g) => n + g.assets.length, 0) ?? 0, [virtualGroups]);

    useEffect(() => {
        if (!visible) {
            anchoredSideRef.current = undefined;
        }
    }, [visible]);

    useLayoutEffect(() => {
        if (!visible) return;

        const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
        const viewportMargin = ANCHORED_PANEL_MARGIN;
        const viewportTop = WINDOW_TITLEBAR_HEIGHT + viewportMargin;
        const maxPanelHeight = 560; // matches max-h

        const updatePosition = () => {
            const viewportWidth = hostWindow.innerWidth;
            const viewportHeight = hostWindow.innerHeight;

            if (anchorRef?.current) {
                const placement = placeAnchoredPanel({
                    anchor: anchorRef.current.getBoundingClientRect(),
                    viewport: { width: viewportWidth, height: viewportHeight, top: viewportTop },
                    minWidth: 320,
                    maxWidth: 480,
                    maxHeight: maxPanelHeight,
                    side: anchoredSideRef.current,
                });
                anchoredSideRef.current = placement.side;
                setAnchorStyle(placement);
            } else {
                const width = 420;
                const left = clamp((viewportWidth - width) / 2, viewportMargin, viewportWidth - viewportMargin - width);
                const top = clamp(96, viewportTop, Math.max(viewportTop, viewportHeight - viewportMargin - maxPanelHeight));
                setAnchorStyle({ top, left, width });
            }
        };

        updatePosition();
        const handleReposition = () => updatePosition();
        hostWindow.addEventListener("resize", handleReposition);
        hostWindow.addEventListener("scroll", handleReposition, { passive: true });

        let resizeObserver: ResizeObserver | undefined;
        if (panelRef.current && "ResizeObserver" in window) {
            resizeObserver = new ResizeObserver(() => updatePosition());
            resizeObserver.observe(panelRef.current);
        }

        return () => {
            hostWindow.removeEventListener("resize", handleReposition);
            hostWindow.removeEventListener("scroll", handleReposition);
            resizeObserver?.disconnect();
        };
    }, [anchorRef, hostWindow, visible, displayedAssets.length]);

    const assetsByGroup = useMemo(() => {
        const map = new Map<string | null | undefined, Asset[]>();
        displayedAssets.forEach((asset) => {
            const key = asset.groupId ?? null;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(asset);
        });
        return map;
    }, [displayedAssets]);

    const groupsByParent = useMemo(() => {
        const map = new Map<string | null | undefined, typeof filteredTypeGroups>();
        filteredTypeGroups.forEach((group) => {
            const key = group.parentGroupId ?? null;
            if (!map.has(key)) map.set(key, []);
            map.get(key)!.push(group);
        });
        return map;
    }, [filteredTypeGroups]);

    const shouldRenderGroup = useMemo(() => {
        const assetSet = new Set(displayedAssets.map((a) => a.id));
        const childrenMap = groupsByParent;
        const hasVisible = (groupId: string): boolean => {
            const directAssets = assetsByGroup.get(groupId)?.some((a) => assetSet.has(a.id)) ?? false;
            const childGroups = childrenMap.get(groupId) ?? [];
            if (directAssets) return true;
            return childGroups.some((child) => hasVisible(child.id));
        };
        return hasVisible;
    }, [assetsByGroup, groupsByParent, displayedAssets]);

    const selectedAssets = useMemo(() => {
        const map = new Map<string, Asset>();
        typeAssets.forEach((asset) => map.set(asset.id, asset));
        virtualAssetsFlat.forEach((asset) => map.set(asset.id, asset));
        return Array.from(selection)
            .map((id) => map.get(id))
            .filter((asset): asset is Asset => Boolean(asset));
    }, [selection, typeAssets, virtualAssetsFlat]);

    const clearPreviewTimer = useCallback(() => {
        if (previewTimerRef.current) {
            window.clearTimeout(previewTimerRef.current);
            previewTimerRef.current = null;
        }
    }, []);

    const hidePreview = useCallback(() => {
        clearPreviewTimer();
        previewTargetRef.current = null;
        setPreviewState(null);
    }, [clearPreviewTimer]);

    const ensurePreviewUrl = useCallback(
        async (asset: Asset<AssetType.Image>) => {
            const cached = previewCacheRef.current[asset.id];
            if (cached) return cached;
            if (resolveAssetPreviewUrl) {
                const resolved = await resolveAssetPreviewUrl(asset);
                if (resolved) {
                    previewCacheRef.current[asset.id] = resolved;
                    return resolved;
                }
            }
            if (!assetsService) return null;
            const result = await assetsService.fetch(asset);
            if (!result.success) return null;
            const blob = new Blob([new Uint8Array(result.data.data)]);
            const url = URL.createObjectURL(blob);
            previewCacheRef.current[asset.id] = url;
            return url;
        },
        [assetsService, resolveAssetPreviewUrl],
    );

    const computePreviewPosition = useCallback((target: HTMLElement) => {
        const rect = target.getBoundingClientRect();
        const margin = 8;
        const gap = 12;
        const previewWidth = 240;
        const previewHeight = 240;
        const viewportWidth = hostWindow.innerWidth;
        const viewportHeight = hostWindow.innerHeight;

        let left = rect.right + gap;
        if (left + previewWidth > viewportWidth - margin) {
            left = rect.left - previewWidth - gap;
            if (left < margin) {
                left = viewportWidth - margin - previewWidth;
            }
        }

        let top = rect.top + rect.height / 2 - previewHeight / 2;
        const maxTop = viewportHeight - margin - previewHeight;
        if (top < margin) top = margin;
        if (top > maxTop) top = maxTop;

        return { top, left };
    }, [hostWindow]);

    const openPreview = useCallback(
        async (asset: Asset<AssetType.Image>, target: HTMLElement) => {
            previewTargetRef.current = target;
            const url = await ensurePreviewUrl(asset);
            if (!url) return;
            if (previewTargetRef.current !== target) return;
            const position = computePreviewPosition(target);
            setPreviewState({ asset, url, position });
        },
        [computePreviewPosition, ensurePreviewUrl],
    );

    const handlePreviewEnter = useCallback(
        (asset: Asset, target: HTMLElement) => {
            if (asset.type !== AssetType.Image) return;
            clearPreviewTimer();
            previewTargetRef.current = target;
            setPreviewState((prev) => (prev?.asset.id === asset.id ? prev : null));
            previewTimerRef.current = window.setTimeout(() => {
                void openPreview(asset as Asset<AssetType.Image>, target);
            }, 550);
        },
        [clearPreviewTimer, openPreview],
    );

    useEffect(() => {
        if (!visible) {
            hidePreview();
        }
    }, [visible, hidePreview]);

    useEffect(() => {
        return () => {
            hidePreview();
            Object.values(previewCacheRef.current).forEach((url) => {
                if (url.startsWith("blob:")) URL.revokeObjectURL(url);
            });
        };
    }, [hidePreview]);

    const toggleGroup = (groupId: string) => {
        setExpandedGroups((prev) => {
            const next = new Set(prev);
            if (next.has(groupId)) {
                next.delete(groupId);
            } else {
                next.add(groupId);
            }
            return next;
        });
    };

    const renderGroup = (groupId: string | null | undefined, level: number) => {
        const groups = groupsByParent.get(groupId) ?? [];
        const assets = assetsByGroup.get(groupId) ?? [];

        const visibleGroups = groups.filter((g) => shouldRenderGroup(g.id));
        const paddingLeft = 20 + level * 12;

        return (
            <div key={groupId ?? "root"}>
                {visibleGroups.map((group) => {
                    const isExpanded = expandedGroups.has(group.id);
                    return (
                        <div key={group.id} className="mb-1">
                            <button
                                {...ROW_ATTRIBUTE}
                                data-asset-group-id={group.id}
                                onClick={() => toggleGroup(group.id)}
                                className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-fill-subtle transition-colors text-left"
                                style={{ paddingLeft: `${paddingLeft + 8}px` }}
                            >
                                <ChevronRight
                                    className={`w-3 h-3 text-fg-muted transition-transform ${isExpanded ? "rotate-90" : ""}`}
                                />
                                <span className="text-sm flex-1 truncate text-fg">{group.name}</span>
                            </button>
                            {isExpanded && (
                                <div className="space-y-1">{renderGroup(group.id, level + 1)}</div>
                            )}
                        </div>
                    );
                })}

                {groupId !== null && assets.length > 0 && (
                    <div className="space-y-1">
                        {assets.map((asset) => renderAssetRow(asset, level))}
                    </div>
                )}

                {groupId === null && assets.length > 0 && (
                    <div className="space-y-1">
                        {assets.map((asset) => renderAssetRow(asset, level))}
                    </div>
                )}
            </div>
        );
    };

    const toggleVirtualGroup = (groupId: string) => {
        setExpandedVirtualGroups((prev) => {
            const next = new Set(prev);
            if (next.has(groupId)) next.delete(groupId);
            else next.add(groupId);
            return next;
        });
    };

    /**
     * `subtitle` replaces the tag line. A caller's own row (a built-in font stack, the project's
     * default) is not a file anybody tagged, so it prints the description its caller wrote instead -
     * a blank line when there is none - rather than "No tags" or the bookkeeping ids it carries.
     */
    const renderAssetRow = (asset: Asset, level: number, subtitle?: string) => {
        const isSelected = selection.has(asset.id);
        const ItemIcon = ASSET_TYPE_ICONS[asset.type] ?? File;
        const tagLabels = readAssetTags(asset.tags ?? [], assetSetNaming).map(entry => entry.label);
        const secondLine = subtitle !== undefined
            ? subtitle || " "
            : tagLabels.length ? formatList(tagLabels, { style: "narrow" }) : t("assets.noTags");
        return (
            <button
                key={asset.id}
                data-asset-id={asset.id}
                {...ROW_ATTRIBUTE}
                onClick={() => handleItemClick(asset)}
                onMouseEnter={(e) => handlePreviewEnter(asset, e.currentTarget)}
                onMouseLeave={hidePreview}
                className={`w-full text-left rounded-md px-3 py-2 flex items-center gap-2 transition-colors hover:bg-fill-subtle ${
                    isSelected ? "bg-primary/20 border border-primary/60" : "border border-transparent"
                }`}
                style={{ paddingLeft: `${20 + level * 12}px` }}
            >
                <ItemIcon className="w-4 h-4 text-fg-muted" />
                <div className="flex-1 min-w-0">
                    <div className="text-sm truncate">{asset.name}</div>
                    <div className="text-2xs text-fg-subtle truncate">
                        {secondLine}
                    </div>
                </div>
                {isSelected && <Check className="w-4 h-4 text-primary flex-shrink-0" />}
            </button>
        );
    };

    const renderVirtualGroupsBlock = () => {
        if (!filteredVirtualGroups.length) return null;
        const rootHeaderPad = 20 + 8;
        return (
            <div className="space-y-1">
                {filteredVirtualGroups.map((group) => {
                    if (group.assets.length === 0) return null;
                    const isExpanded = expandedVirtualGroups.has(group.id);
                    return (
                        <div key={group.id} className="mb-1">
                            <button
                                type="button"
                                {...ROW_ATTRIBUTE}
                                onClick={() => toggleVirtualGroup(group.id)}
                                className="w-full flex items-center gap-2 px-3 py-2 rounded-md hover:bg-fill-subtle transition-colors text-left"
                                style={{ paddingLeft: `${rootHeaderPad}px` }}
                            >
                                <ChevronRight
                                    className={`w-3 h-3 text-fg-muted transition-transform flex-shrink-0 ${isExpanded ? "rotate-90" : ""}`}
                                />
                                <span className="text-sm flex-1 truncate text-fg">{group.title}</span>
                            </button>
                            {isExpanded && (
                                <div className="space-y-1">
                                    {group.assets.map((asset) => renderAssetRow(asset, 1, asset.description ?? ""))}
                                </div>
                            )}
                        </div>
                    );
                })}
            </div>
        );
    };

    const hasVisibleVirtualAssets = filteredVirtualGroups.some((g) => g.assets.length > 0);

    const handleItemClick = (asset: Asset) => {
        if (multiple) {
            setSelection((prev) => {
                const next = new Set(prev);
                if (next.has(asset.id)) {
                    next.delete(asset.id);
                } else {
                    next.add(asset.id);
                }
                return next;
            });
        } else {
            onConfirm([asset]);
            onClose();
        }
    };

    const handleConfirm = () => {
        onConfirm(selectedAssets);
        onClose();
    };

    /**
     * Copy picked files into the library, reporting through the same strip the asset panel uses:
     * progress while it runs, then each file that did not make it, by name and why, with a retry.
     *
     * This used to report nothing at all. A file that was refused left the picker exactly as it was,
     * and the only record of why was a line in the console - an import gesture that simply vanished.
     */
    const runPickerImport = useCallback(async (paths: string[], entryByPath?: Readonly<Record<string, string>>) => {
        if (!assetsService || paths.length === 0) return;
        importQueue.start({ category: assetCategory, total: paths.length });
        // Whether the strip has the per-file verdicts, so a throw after them cannot blame every file.
        let reported = false;
        try {
            const result = await assetsService.importFromPaths(assetType, paths, {
                onProgress: progress => importQueue.progress(progress),
            });
            if (!result.success) {
                // The run fell over as a whole; its sentence is the importer's, for the log.
                console.warn("[assets] the picker's import failed", result.error);
                importQueue.finish(paths.map(path => ({ path })));
                reported = true;
                return;
            }
            // A model's entry, read off its manifest by the wizard, is written as the asset panel
            // writes it, while the result still lines up with the folder it came from. A model whose
            // entry could not be recorded draws nothing, so it is listed as a failure of that folder.
            const entryFailures: string[] = [];
            if (entryByPath) {
                for (const [index, entry] of result.data.entries()) {
                    const modelEntry = entryByPath[paths[index]];
                    if (!entry.success || !entry.data || !modelEntry) {
                        continue;
                    }
                    const recorded = await assetsService.patchAssetExtras(entry.data as Asset, { modelEntry });
                    if (!recorded.success) {
                        console.warn(`[assets] could not record the entry of ${entry.data.name}`, recorded.error);
                        entryFailures.push(paths[index]);
                    }
                }
            }
            importQueue.finish([
                ...collectImportFailures(paths, result.data, t)
                    .map(failure => ({ path: failure.path, ...(failure.reason ? { error: failure.reason } : {}) })),
                ...entryFailures.map(path => ({ path })),
            ]);
            reported = true;

            await loadAssets();
            const newAssetIds = result.data.flatMap((entry, index) => (
                entry.success && !entryFailures.includes(paths[index]) ? [entry.data.id] : []
            ));
            if (newAssetIds.length === 0) {
                return;
            }
            if (multiple) {
                // Ticked as well as imported: the author opened this picker to choose, and the files
                // they just brought in are part of the answer until they untick them.
                setSelection(prev => {
                    const next = new Set(prev);
                    newAssetIds.forEach(id => next.add(id));
                    return next;
                });
                return;
            }
            // One answer at a time. The tick stays on what the caller has, which a click on a row
            // replaces, and the import is brought into view to be clicked. Ticking it as well put
            // two ticks on a list that can only mean one: a character using Hiyori showed the
            // Hiyori-1 just imported ticked beside it, while it went on using Hiyori.
            setRevealAssetId(newAssetIds[0]);
        } catch (error) {
            console.error("[assets] the picker's import threw", error);
            if (!reported) {
                importQueue.finish(paths.map(path => ({ path })));
            }
        }
    }, [assetsService, assetCategory, assetType, importQueue, loadAssets, multiple, t]);

    /** The entries of the last folders the wizard handed over, so a retry of one still records it. */
    const modelEntriesRef = useRef<Readonly<Record<string, string>> | undefined>(undefined);
    const completeModelImport = useCallback((selection: ModelImportSelection[]) => {
        setModelWizardOpen(false);
        // Asked again rather than trusted from the click that opened the wizard: the wizard is a
        // conversation, and a freeze can arm while it is on screen.
        if (freeze.frozen || selection.length === 0) return;
        modelEntriesRef.current = Object.fromEntries(selection.map(entry => [entry.rootPath, entry.entry]));
        void runPickerImport(selection.map(entry => entry.rootPath), modelEntriesRef.current);
    }, [freeze.frozen, runPickerImport]);

    const handleImportAssets = useCallback(async () => {
        if (!assetsService) return;
        // Refused here and not only on the button, because the button is not the last thing that
        // happens before bytes move: the file dialog opens next and then every file the author picked
        // is copied into the library. A refusal that arrives after the copy is a frozen project that
        // has already written; and this picker is a portal on the window's body, so a freeze that arms
        // while it is open reaches nothing that would have closed it.
        if (freeze.frozen) return;

        if (assetType === AssetType.Model) {
            setModelWizardOpen(true);
            return;
        }

        // A bundle is authored as a folder, so it is picked as one. Going through `selectFile` with an
        // extension filter is exactly what would import a model as eighteen loose assets.
        const selection = isBundleAssetType(assetType)
            ? await getInterface().fs.selectDirectory(true)
            : await getInterface().fs.selectFile(AssetExtensions[assetType], true);
        if (!selection.success || !selection.data.ok) {
            console.warn("[assets] the picker's file dialog failed", selection);
            context?.services.get<UIService>(Services.UI).showNotification(t("workspace.shell.fileDialogFailed"), "error");
            return;
        }
        await runPickerImport(selection.data.data);
    }, [assetsService, assetType, context, freeze.frozen, runPickerImport, t]);

    const retryPickerImport = useCallback(() => {
        void runPickerImport(
            importState.failures.map(failure => failure.path),
            assetType === AssetType.Model ? modelEntriesRef.current : undefined,
        );
    }, [assetType, importState.failures, runPickerImport]);

    const modelWizard = assetType === AssetType.Model ? (
        <ModelImportWizard
            visible={visible && modelWizardOpen}
            family={modelFamily}
            tickLoneModel
            onClose={() => setModelWizardOpen(false)}
            onImport={completeModelImport}
        />
    ) : null;

    if (!visible) {
        return null;
    }

    const Icon = ASSET_TYPE_ICONS[assetType];
    const headerLabel = title ?? t("assets.selector.selectType", { type: t(`assets.types.${assetType}`) });

    const panel = (
        <div
            className="nl-window-content-layer z-50 bg-black/40"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                    onClose();
                }
            }}
        >
            <div
                ref={panelRef}
                data-tour="asset-selector"
                role="dialog"
                style={anchorRef?.current
                    ? {
                        position: "fixed",
                        top: anchorStyle.top,
                        left: anchorStyle.left,
                        width: anchorStyle.width,
                        maxHeight: anchorStyle.maxHeight,
                        height: anchorStyle.height,
                    }
                    : { width: anchorStyle.width }}
                className={`${anchorRef?.current ? "" : "mt-12 mx-auto"} bg-surface-overlay border border-edge-strong rounded-lg shadow-2xl text-fg max-h-[560px] flex flex-col ${className}`}
                onMouseDown={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-4 py-3 border-b border-edge">
                    <div className="flex items-center gap-2">
                        <Icon className="w-4 h-4 text-primary" />
                        <div className="flex flex-col">
                            <span className="text-sm font-semibold">{headerLabel}</span>
                            <span className="text-xs text-fg-muted">
                                {virtualAssetCount > 0 ? tn("assets.itemCount", typeAssets.length + virtualAssetCount) : tn("assets.itemCount", typeAssets.length)}
                            </span>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {/* Import from disk copies files into the project's asset library, which is
                            a write; picking an existing asset is not, so only this one goes off.
                            On a frozen project it ran the file dialog and the import to completion
                            and the library came back unchanged. */}
                        <button
                            onClick={handleImportAssets}
                            className="p-1 rounded-md hover:bg-fill disabled:opacity-50"
                            aria-label={t("assets.selector.importFromDisk")}
                            {...freeze.writes(loading, t("assets.selector.importFromDisk"))}
                        >
                            <FolderOpen className="w-4 h-4" />
                        </button>
                        <button
                            onClick={onClose}
                            className="p-1 rounded-md hover:bg-fill"
                            data-tip={t("common.close")} aria-label={t("common.close")}
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                <div className="p-4 space-y-3 border-b border-edge">
                    <SearchBox value={searchQuery} onChange={setSearchQuery} placeholder={t("assets.searchPlaceholder")} />
                    <FilterSystem
                        filters={filterConfigs}
                        activeFilters={activeFilters}
                        onFiltersChange={setActiveFilters}
                        onFilterOpen={handleFilterOpen}
                    />
                </div>

                <ImportQueueStrip state={importState} onRetry={retryPickerImport} onDismiss={dismissImportFailures} />

                {loading && !hasLoaded ? (
                    <div className="flex items-center justify-center py-8 text-fg-muted gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t("assets.loading")}</span>
                    </div>
                ) : loadFailed ? (
                    <div className="flex items-start gap-2 px-4 py-6 text-danger">
                        <AlertCircle className="w-4 h-4 mt-0.5" />
                        <div className="text-sm">{t("assets.loadError")}</div>
                    </div>
                ) : displayedAssets.length === 0 && !hasVisibleVirtualAssets ? (
                    <div className="px-4 py-8 text-center text-sm text-fg-subtle">
                        {t("assets.selector.noAssets")}
                    </div>
                ) : (
                    <div className="flex-1 overflow-y-auto px-2 py-3 space-y-2">
                        {virtualGroupsPlacement === "before" && renderVirtualGroupsBlock()}

                        {/* Root groups */}
                        {groupsByParent.get(null)?.length ? renderGroup(null, 0) : null}

                        {/* Root-level assets when there are no top-level folders */}
                        {!groupsByParent.get(null)?.length && (assetsByGroup.get(null)?.length ?? 0) > 0 && (
                            <div className="space-y-1">{renderGroup(null, 0)}</div>
                        )}

                        {/* Orphan assets: grouped by id but no folder rows in filtered groups */}
                        {groupsByParent.size === 0 &&
                            (assetsByGroup.get(null)?.length ?? 0) === 0 &&
                            displayedAssets.length > 0 && (
                                <div className="space-y-1">
                                    {displayedAssets.map((asset) => renderAssetRow(asset, 0))}
                                </div>
                            )}

                        {virtualGroupsPlacement === "after" && renderVirtualGroupsBlock()}
                    </div>
                )}

                {multiple && (
                    <div className="px-4 py-3 border-t border-edge flex items-center justify-between bg-fill-subtle">
                        <div className="text-xs text-fg-muted">
                            {t("assets.selector.selectedCount", { count: selection.size })}
                            {selection.size > 0 && (
                                <button
                                    onClick={() => setSelection(new Set())}
                                    className="ml-2 text-danger hover:text-danger/80"
                                >
                                    {t("common.clear")}
                                </button>
                            )}
                        </div>
                        <div className="flex gap-2">
                            <button
                                onClick={onClose}
                                className="px-3 py-1.5 text-sm rounded-md bg-fill-subtle hover:bg-fill text-fg"
                            >
                                {t("common.cancel")}
                            </button>
                            <button
                                onClick={handleConfirm}
                                disabled={selection.size === 0}
                                className="px-3 py-1.5 text-sm rounded-md bg-primary text-on-primary hover:bg-primary/90 disabled:opacity-60"
                            >
                                {t("assets.selector.choose")}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );

    return createPortal(
        <>
            {modelWizardOpen ? null : panel}
            {modelWizard}
            {previewState && (
                <div
                    style={{
                        position: "fixed",
                        top: previewState.position.top,
                        left: previewState.position.left,
                        width: 240,
                        height: 240,
                    }}
                    className="z-50 pointer-events-none border border-edge-strong rounded-lg shadow-2xl bg-black/70 overflow-hidden backdrop-blur"
                >
                    <img src={previewState.url} alt={previewState.asset.name} className="w-full h-full object-contain bg-black/60" />
                </div>
            )}
        </>,
        hostDocument.body,
    );
}
