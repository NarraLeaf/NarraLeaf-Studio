/**
 * Clean up project: take away what has piled up in it and nothing uses.
 *
 * In the Run menu beside Test because it is the same kind of thing: it acts on the project rather
 * than launching it, and the author reaches for it before a build, not while writing.
 *
 * The rows are counted before anything is ticked, so the dialog says what each task would touch and
 * a task with nothing to do is greyed rather than offered. The cache starts ticked, because it is
 * rebuilt as it is needed. Everything below the rule deletes the author's own content, so it waits to
 * be asked for.
 *
 * Comments in English per project convention.
 */

import { useEffect, useState } from "react";
import { Button, Checkbox } from "@/lib/components/elements";
import { translate, useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n";
import { formatBytes } from "@shared/utils/formatBytes";
import { cn } from "@/lib/utils/cn";
import type { Workspace } from "@/lib/workspace/workspace";
import { Services, type WorkspaceContext } from "@/lib/workspace/services/services";
import type { UIService } from "@/lib/workspace/services/core/UIService";
import {
    runProjectCleanup,
    scanProjectCleanup,
    type ProjectCleanupOutcome,
    type ProjectCleanupScan,
    type ProjectCleanupTask,
    type UnusedAsset,
} from "@/lib/workspace/services/cleanup/projectCleanup";

/** The cache, above the rule; then the rows that delete what the author made. */
const REWRITE: readonly ProjectCleanupTask[] = ["unusedAssets", "danglingNodes", "orphanComments", "orphanTranslations"];
/** Rows about something whose story row is gone, which only a project whose stories all open can say. */
const NEEDS_EVERY_STORY: ReadonlySet<ProjectCleanupTask> = new Set(["orphanComments", "orphanTranslations"]);
const TICKED_BY_DEFAULT: ReadonlySet<ProjectCleanupTask> = new Set(["projectCache"]);

const LABEL_KEYS: Record<ProjectCleanupTask, TranslationKey> = {
    projectCache: "actions.cleanup.task.projectCache",
    unusedAssets: "actions.cleanup.task.unusedAssets",
    danglingNodes: "actions.cleanup.task.danglingNodes",
    orphanComments: "actions.cleanup.task.orphanComments",
    orphanTranslations: "actions.cleanup.task.orphanTranslations",
};

/** How much each task would touch, in the unit the author counts it in. Zero means nothing to do. */
function amountOf(scan: ProjectCleanupScan, task: ProjectCleanupTask): number {
    switch (task) {
        case "projectCache":
            return scan.projectCache.bytes;
        case "unusedAssets":
            return scan.unusedAssets.assets.length;
        case "danglingNodes":
            return scan.danglingNodes.nodes;
        case "orphanComments":
            return scan.orphanComments.threads;
        case "orphanTranslations":
            return scan.orphanTranslations.units;
    }
}

function ProjectCleanupContent({
    context,
    onCancel,
    onRun,
}: {
    context: WorkspaceContext;
    onCancel: () => void;
    onRun: (tasks: Set<ProjectCleanupTask>, chosenAssets: Set<string>) => void;
}) {
    const { t, tn } = useTranslation();
    const [scan, setScan] = useState<ProjectCleanupScan | null>(null);
    const [failed, setFailed] = useState<string | null>(null);
    const [ticked, setTicked] = useState<Set<ProjectCleanupTask>>(new Set());
    /** Which unused assets go. The ones in doubt wait to be ticked one by one. */
    const [chosenAssets, setChosenAssets] = useState<Set<string>>(new Set());

    useEffect(() => {
        let disposed = false;
        scanProjectCleanup(context).then(result => {
            if (disposed) return;
            setScan(result);
            setChosenAssets(new Set(result.unusedAssets.assets.filter(asset => !asset.inDoubt).map(asset => asset.id)));
            setTicked(new Set([...TICKED_BY_DEFAULT].filter(task => amountOf(result, task) > 0)));
        }).catch(error => {
            if (!disposed) setFailed(error instanceof Error ? error.message : String(error));
        });
        return () => {
            disposed = true;
        };
    }, [context]);

    const unreadableStory = (task: ProjectCleanupTask): string | undefined =>
        NEEDS_EVERY_STORY.has(task) ? scan?.unreadableStories[0] : undefined;

    /** A task the author cannot run right now: nothing to do, the cache is in use, or a story will not open. */
    const blocked = (task: ProjectCleanupTask): boolean =>
        !scan || unreadableStory(task) !== undefined || amountOf(scan, task) === 0 || (task === "projectCache" && scan.projectCache.busy);

    const runnable = new Set([...ticked].filter(task => !blocked(task) && (task !== "unusedAssets" || chosenAssets.size > 0)));

    const amountText = (task: ProjectCleanupTask): string => {
        if (!scan) return "";
        if (task === "projectCache" && scan.projectCache.busy) return t("actions.cleanup.cacheBusy");
        const story = unreadableStory(task);
        if (story !== undefined) return t("actions.cleanup.storyUnreadable", { story });
        const amount = amountOf(scan, task);
        if (amount === 0) {
            return t(task === "unusedAssets" && scan.unusedAssets.withheld ? "actions.cleanup.assetsUnverified" : "actions.cleanup.nothing");
        }
        switch (task) {
            case "projectCache":
                return formatBytes(amount);
            case "unusedAssets":
                return tn("actions.cleanup.amount.assets", amount);
            case "danglingNodes":
                return tn("actions.cleanup.amount.nodes", amount);
            case "orphanComments":
                return tn("actions.cleanup.amount.comments", amount);
            case "orphanTranslations":
                return tn("actions.cleanup.amount.translations", amount);
        }
    };

    const toggle = (task: ProjectCleanupTask, on: boolean) => {
        setTicked(current => {
            const next = new Set(current);
            if (on) next.add(task);
            else next.delete(task);
            return next;
        });
    };

    const assetRow = (asset: UnusedAsset) => (
        <Checkbox
            key={asset.id}
            checked={chosenAssets.has(asset.id)}
            onCheckedChange={on => setChosenAssets(current => {
                const next = new Set(current);
                if (on) next.add(asset.id);
                else next.delete(asset.id);
                return next;
            })}
            className="min-h-7 rounded-md px-1 hover:bg-fill"
            data-cleanup-asset={asset.id}
        >
            <span className="min-w-0 flex-1 truncate text-2xs text-fg-muted">{asset.name}</span>
        </Checkbox>
    );

    const row = (task: ProjectCleanupTask) => (
        <div key={task} className="flex flex-col">
            <Checkbox
                checked={ticked.has(task) && !blocked(task)}
                disabled={blocked(task)}
                onCheckedChange={on => toggle(task, on)}
                className="min-h-8 rounded-md px-2 hover:bg-fill"
                data-cleanup-task={task}
            >
                <span className={cn("min-w-0 flex-1 truncate", blocked(task) ? "text-fg-subtle" : "text-fg")}>
                    {t(LABEL_KEYS[task])}
                </span>
                <span className="shrink-0 text-2xs text-fg-subtle">{amountText(task)}</span>
            </Checkbox>
            {/* Which ones, before they go: a count alone asks the author to delete files unseen. */}
            {task === "unusedAssets" && scan && ticked.has(task) && !blocked(task) ? (
                <div className="mb-1 ml-8 mr-2 max-h-56 overflow-y-auto rounded-md border border-edge bg-fill-subtle px-1 py-1">
                    {scan.unusedAssets.assets.filter(asset => !asset.inDoubt).map(assetRow)}
                    {scan.unusedAssets.assets.some(asset => asset.inDoubt) ? (
                        <p className="px-1 pb-0.5 pt-1.5 text-2xs leading-4 text-warning">{t("actions.cleanup.assetsInDoubt")}</p>
                    ) : null}
                    {scan.unusedAssets.assets.filter(asset => asset.inDoubt).map(assetRow)}
                    {scan.unusedAssets.withheld ? (
                        <p className="px-1 py-1 text-2xs text-fg-subtle">{t("actions.cleanup.assetsUnverified")}</p>
                    ) : null}
                </div>
            ) : null}
            {/* The one task nothing can take back, said where it is ticked. */}
            {task === "orphanTranslations" && ticked.has(task) && !blocked(task) ? (
                <span className="pl-8 pr-2 text-2xs text-warning">{t("actions.cleanup.noUndo")}</span>
            ) : null}
        </div>
    );

    return (
        // Negative margins undo DialogContainer's content padding so the footer meets the dialog
        // edges, as the patch and test dialogs end.
        <div className="-mx-6 -my-4 flex min-w-0 flex-col">
            <div className="flex flex-col gap-0.5 px-4 py-3">
                {failed ? (
                    <span className="px-2 py-4 text-xs text-danger">{t("actions.cleanup.scanFailed", { message: failed })}</span>
                ) : !scan ? (
                    <span className="px-2 py-4 text-xs text-fg-subtle">{t("actions.cleanup.scanning")}</span>
                ) : (
                    <>
                        {row("projectCache")}
                        <div className="mx-2 my-1 h-px bg-edge" />
                        {REWRITE.map(row)}
                    </>
                )}
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-edge bg-surface-overlay px-6 py-3">
                <Button variant="secondary" onClick={onCancel}>
                    {t("common.cancel")}
                </Button>
                <Button
                    variant="primary"
                    disabled={runnable.size === 0}
                    onClick={() => onRun(runnable, chosenAssets)}
                >
                    {t("actions.cleanup.run")}
                </Button>
            </div>
        </div>
    );
}

/** The run's result in one sentence: each task that touched something, in the dialog's order. */
function summarize(outcome: ProjectCleanupOutcome): string {
    const parts: string[] = [];
    const counted = (task: ProjectCleanupTask, key: TranslationKey) => {
        const count = outcome[task];
        if (count) parts.push(translate(key, { count }));
    };
    if (outcome.projectCache) parts.push(translate("actions.cleanup.done.projectCache", { size: formatBytes(outcome.projectCache) }));
    counted("unusedAssets", "actions.cleanup.done.unusedAssets");
    counted("danglingNodes", "actions.cleanup.done.danglingNodes");
    counted("orphanComments", "actions.cleanup.done.orphanComments");
    counted("orphanTranslations", "actions.cleanup.done.orphanTranslations");
    return parts.join(translate("actions.cleanup.done.separator"));
}

export function openProjectCleanupDialog(workspace: Workspace): void {
    const context = workspace.getContext();
    const uiService = context.services.get<UIService>(Services.UI);
    const dialogId = uiService.dialogs.show({
        title: translate("actions.cleanup.title"),
        width: 440,
        closable: true,
        helpTopic: "projectCleanup",
        content: (
            <ProjectCleanupContent
                context={context}
                onCancel={() => uiService.dialogs.close(dialogId)}
                onRun={(tasks, chosenAssets) => {
                    uiService.dialogs.close(dialogId);
                    void runProjectCleanup(context, tasks, chosenAssets)
                        .then(outcome => {
                            const summary = summarize(outcome);
                            uiService.showNotification(
                                summary ? translate("actions.cleanup.done.title", { summary }) : translate("actions.cleanup.done.nothing"),
                                "success",
                            );
                        })
                        .catch(error => {
                            uiService.showNotification(
                                translate("actions.cleanup.failed", { message: error instanceof Error ? error.message : String(error) }),
                                "error",
                            );
                        });
                }}
            />
        ),
    });
}
