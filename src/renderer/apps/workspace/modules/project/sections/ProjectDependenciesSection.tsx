import { useCallback, useEffect, useMemo, useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/lib/components/elements";
import { useTranslation } from "@/lib/i18n";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { PROJECT_SETTINGS_FREEZE_SCOPE } from "../projectSettingsFreeze";
import { useWorkspace } from "../../../context";
import { Services } from "@/lib/workspace/services/services";
import { ProjectDependencyService } from "@/lib/workspace/services/core/ProjectDependencyService";
import { rescanProjectDependencies } from "@/lib/plugins/rescanDependencies";
import type { PluralKey, Translator } from "@shared/i18n";
import type {
    DependencyKind,
    DependencyResolutionEntry,
    ProjectDependencyResolution,
} from "@shared/types/pluginDependencies";
import { describeDependencyBanner, describeDependencyState } from "@/lib/workspace/project/dependencyStatusDisplay";
import { dependencyDisplayName } from "@shared/utils/pluginDisplayText";
import { SettingsGroup } from "../components/SettingsGroup";
import type { ProjectSectionProps } from "./types";

const USAGE_KEYS: Record<DependencyKind, PluralKey> = {
    blueprintNode: "project.dependencies.usage.blueprintNode",
    widget: "project.dependencies.usage.widget",
    storage: "project.dependencies.usage.storage",
    storyAction: "project.dependencies.usage.storyAction",
    inlineTextEffect: "project.dependencies.usage.inlineTextEffect",
};

/**
 * Read-only view of the plugins this project depends on, with each plugin's
 * compatibility status against what is installed. Plugins flagged incompatible
 * are disabled for the project; this panel explains why. "Rescan" re-derives the
 * table from current usage and persists it - and is the one place, with the build
 * dialog's, where a plugin held back for its version is released.
 */
export function ProjectDependenciesSection({ uiService }: ProjectSectionProps) {
    const { t } = useTranslation();
    // The on-open resolve is a preview and writes no manifest, so the table stays live while frozen;
    // Rescan is the one that persists.
    const freeze = useFreezeGuard(PROJECT_SETTINGS_FREEZE_SCOPE);
    const { context } = useWorkspace();
    const service = useMemo(
        () => context?.services.get<ProjectDependencyService>(Services.ProjectDependency) ?? null,
        [context],
    );

    const [resolution, setResolution] = useState<ProjectDependencyResolution | null>(
        () => service?.getResolution() ?? null,
    );
    const [busy, setBusy] = useState(false);

    // Show a live preview on open (no manifest write), and keep in sync with
    // resolution changes triggered elsewhere (e.g. a rescan-on-export).
    useEffect(() => {
        if (!service) {
            return;
        }
        let active = true;
        let changed = false;
        setBusy(true);
        const off = service.onResolutionChanged(() => {
            changed = true;
            if (active) setResolution(service.getResolution());
        });
        service.previewResolve()
            .then(next => { if (active && !changed) setResolution(next); })
            .catch(() => { if (active && !changed) setResolution(service.getResolution()); })
            .finally(() => { if (active) setBusy(false); });
        return () => { active = false; off(); };
    }, [service]);

    // The author's Rescan, which alone releases a plugin held back for its version.
    const rescan = useCallback(async () => {
        if (!service || !context || busy) {
            return;
        }
        setBusy(true);
        try {
            setResolution(await rescanProjectDependencies(context));
        } catch (error) {
            uiService?.showNotification(error instanceof Error ? error.message : String(error), "error");
        } finally {
            setBusy(false);
        }
    }, [service, context, busy, uiService]);

    const entries = resolution?.entries ?? [];

    return (
        <SettingsGroup
            // No `?` beside the Rescan button: the row already carries a control, and a second
            // glyph next to it is the row of identical question marks the popover exists to avoid.
            // `F1` over the part still answers.
            helpTopic="plugins"
            title={t("project.group.dependencies")}
            trailing={(
                <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void rescan()}
                    {...freeze.writes(busy)}
                    className="gap-1.5 px-1.5"
                >
                    <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                    {t("project.dependencies.rescan")}
                </Button>
            )}
        >
            <DependencyBannerStrip entries={entries} />

            {entries.length === 0 ? (
                <div className="rounded-md border border-edge bg-fill-subtle p-4 text-center text-2xs text-fg-subtle">
                    {busy ? t("project.dependencies.scanning") : t("project.dependencies.empty")}
                </div>
            ) : (
                <div className="grid gap-2">
                    {entries.map(entry => (
                        <DependencyRow key={entry.dependency.id} entry={entry} />
                    ))}
                </div>
            )}
        </SettingsGroup>
    );
}

/** One sentence per state the rows are in, each naming where it is put right - see `describeDependencyBanner`. */
function DependencyBannerStrip({ entries }: { entries: readonly DependencyResolutionEntry[] }) {
    const { tn } = useTranslation();
    const banner = describeDependencyBanner(entries);
    if (!banner) {
        return null;
    }
    return (
        <div
            className={`grid gap-1 rounded-md border p-2.5 text-2xs leading-relaxed ${
                banner.tone === "danger"
                    ? "border-danger/30 bg-danger/10 text-danger"
                    : "border-warning/30 bg-warning/10 text-warning"
            }`}
            data-dependency-table-banner={banner.tone}
        >
            {banner.lines.map(line => (
                <p key={line.key}>{tn(line.key, line.count, { count: line.count })}</p>
            ))}
        </div>
    );
}

function DependencyRow({ entry }: { entry: DependencyResolutionEntry }) {
    const { t, tn, formatList, locale } = useTranslation();
    const { dependency, installedVersion } = entry;
    const usage = summarizeUsage(dependency.usedBy, { tn, formatList });
    const state = describeDependencyState(entry);

    // What is installed is stated only when something is, as on the Plugins panel's dependency
    // screen: the state word beside the name already says a plugin is missing, and "Installed not
    // installed" read as two facts that contradict each other.
    const meta = [
        t("project.dependencies.meta.requires", { version: dependency.authoredVersion }),
        installedVersion ? t("project.dependencies.meta.installed", { version: installedVersion }) : null,
        dependency.builtIn ? t("project.dependencies.meta.builtIn") : null,
        usage,
        !dependency.hard ? t("project.dependencies.meta.dataOnly") : null,
    ].filter(Boolean).join("  ·  ");

    return (
        <section className="rounded-md border border-edge bg-fill-subtle p-3">
            <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate text-sm font-medium text-fg">
                    {dependencyDisplayName(entry, locale)}
                </span>
                {state ? (
                    <span className={`shrink-0 text-2xs font-medium ${state.className}`}>
                        {t(state.labelKey)}
                    </span>
                ) : null}
            </div>

            {dependency.publisher?.trim() ? (
                <div className="mt-0.5 truncate text-2xs text-fg-subtle">{dependency.publisher}</div>
            ) : null}
            <div className="mt-1 text-2xs text-fg-subtle">{meta}</div>
        </section>
    );
}

/** What the plugin is used for, joined the way the interface's language writes a list (4 个节点、1 个存储). */
function summarizeUsage(
    usedBy: Partial<Record<DependencyKind, string[]>>,
    { tn, formatList }: Pick<Translator, "tn" | "formatList">,
): string | null {
    const parts: string[] = [];
    for (const kind of Object.keys(usedBy) as DependencyKind[]) {
        const count = usedBy[kind]?.length ?? 0;
        if (count > 0) {
            parts.push(tn(USAGE_KEYS[kind], count));
        }
    }
    return parts.length > 0 ? formatList(parts, { style: "narrow" }) : null;
}
