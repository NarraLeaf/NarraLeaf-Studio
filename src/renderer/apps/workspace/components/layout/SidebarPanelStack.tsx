import React from "react";
import type { PanelDefinition } from "../../registry/types";
import { WorkspacePanelErrorBoundary } from "../WorkspacePanelErrorBoundary";
import { panelHelpTopic } from "../../modules/help/panelHelpTopics";
import { useKeepAlivePanelIds } from "./useKeepAlivePanelIds";
import { HostVisibility } from "@/lib/components/layout";

interface SidebarPanelStackProps {
    /** All panels registered for this sidebar position. */
    positionPanels: PanelDefinition[];
    /** The panel currently shown; all other kept-alive panels are hidden with display:none. */
    activePanelId: string;
}

/**
 * Renders the sidebar's panels as a keep-alive stack: the active panel and a small LRU of recently
 * opened panels stay mounted, and only the active one is visible. This preserves each panel's React
 * state and scroll position across rail switches without letting the stack grow without bound.
 *
 * Each panel gets its own scroll container so scroll offsets stay independent and survive the
 * display:none toggle — the parent must NOT be a scroll container (it lays these out at full height).
 */
export function SidebarPanelStack({ positionPanels, activePanelId }: SidebarPanelStackProps) {
    const mountedIds = useKeepAlivePanelIds(activePanelId, positionPanels);

    return (
        <>
            {positionPanels.map((panel) => {
                if (!mountedIds.has(panel.id)) {
                    return null;
                }
                const isActive = panel.id === activePanelId;
                const PanelComponent = panel.component;
                if (!PanelComponent) {
                    // A rail action: it occupies a rail slot but has no body to stack.
                    return null;
                }
                return (
                    <div
                        key={panel.id}
                        className="h-full w-full overflow-auto"
                        style={{ display: isActive ? undefined : "none" }}
                        aria-hidden={isActive ? undefined : true}
                        // What F1 answers with while the pointer or the caret is anywhere in this
                        // panel. Applied here so a panel opts in through the map rather than by
                        // knowing the help system exists (see panelHelpTopics.ts).
                        data-help-topic={panelHelpTopic(panel.id)}
                    >
                        <WorkspacePanelErrorBoundary regionLabel={panel.title} isolationKey={panel.id}>
                            {/* See `EditorGroup`: a hidden panel's portalled popups need telling. */}
                            <HostVisibility visible={isActive}>
                                <PanelComponent panelId={panel.id} payload={panel.payload} />
                            </HostVisibility>
                        </WorkspacePanelErrorBoundary>
                    </div>
                );
            })}
        </>
    );
}
