import { useCallback, useEffect, useRef, useState } from "react";
import { Trash2 } from "lucide-react";
import { useTranslation } from "@/lib/i18n";
import { getInterface } from "@/lib/app/bridge";
import { Button, Input, Switch } from "@/lib/components/elements";
import { cn } from "@/lib/utils/cn";
import { DOWNLOAD_REWRITES_KEY, type DownloadRewriteRule } from "@shared/types/downloadSource";
import { normalizeRewriteRules } from "@shared/utils/downloadSource";
import { useGlobalSettingDraft } from "@/lib/settings/useGlobalSettingDraft";
import { SettingSaveFailure } from "@/lib/settings/SettingSaveFailure";

/** What a Test button last found out about one row. */
type ProbeState =
    | { phase: "idle" }
    | { phase: "running" }
    | { phase: "done"; reachable: boolean; status?: number; error?: string };

/**
 * The address-rewrite half of the Network settings: an ordered list of prefix substitutions
 * applied to downloads Studio did not choose the address of.
 *
 * A panel rather than a settings row because a list is not a value the generic control layer can
 * edit, and it owns its own storage exactly as the keybindings panel does.
 *
 * No preset mirrors are shipped. A third-party proxy Studio blessed would eventually stop
 * answering, and a dead entry that came with the product reads as the product being broken - so
 * the author supplies the address and the Test button is what tells them it works.
 */
/**
 * One address of a rule, written when the author is done with it - Return or leaving the box - not
 * on every key. Each write rewrote the rule list and took effect at once, so a half-typed prefix
 * briefly rerouted downloads. Escape puts back what was there.
 */
function RuleAddressField({ value, placeholder, onCommit }: { value: string; placeholder: string; onCommit: (value: string) => void }) {
    const [draft, setDraft] = useState(value);
    const skipCommit = useRef(false);
    useEffect(() => setDraft(value), [value]);
    return (
        <Input
            size="sm"
            className="h-7 min-w-0 flex-1"
            value={draft}
            placeholder={placeholder}
            onChange={event => setDraft(event.target.value)}
            onBlur={() => {
                if (skipCommit.current) {
                    skipCommit.current = false;
                    return;
                }
                if (draft !== value) onCommit(draft);
            }}
            onKeyDown={event => {
                if (event.key === "Enter") {
                    event.currentTarget.blur();
                } else if (event.key === "Escape") {
                    event.stopPropagation();
                    skipCommit.current = true;
                    setDraft(value);
                    event.currentTarget.blur();
                }
            }}
        />
    );
}

export function DownloadSourcesPanel() {
    const { t } = useTranslation();
    const { value: rules, failed, retry, update: persist } = useGlobalSettingDraft(DOWNLOAD_REWRITES_KEY, normalizeRewriteRules);
    const [probes, setProbes] = useState<Record<number, ProbeState>>({});

    const updateRule = useCallback(
        (index: number, patch: Partial<DownloadRewriteRule>) => {
            void persist(rules.map((rule, position) => (position === index ? { ...rule, ...patch } : rule)));
        },
        [persist, rules],
    );

    const removeRule = useCallback(
        (index: number) => {
            setProbes({});
            void persist(rules.filter((_, position) => position !== index));
        },
        [persist, rules],
    );

    const addRule = useCallback(() => {
        void persist([...rules, { from: "", to: "", enabled: true }]);
    }, [persist, rules]);

    const probe = useCallback(async (index: number, url: string) => {
        setProbes(prev => ({ ...prev, [index]: { phase: "running" } }));
        const result = await getInterface().app.probeDownloadSource(url).catch(() => null);
        setProbes(prev => ({
            ...prev,
            [index]: result?.success
                ? { phase: "done", ...result.data }
                : { phase: "done", reachable: false, error: result?.error ?? t("settings.network.probeFailed") },
        }));
    }, [t]);

    return (
        <div className="flex flex-col gap-2">
            {failed && <SettingSaveFailure retry={retry} />}
            {/* The hint reads as a row's description and the add button sits where a row keeps its
                control; under the list it was the one button in the pane that stood at the left. */}
            <div className="flex items-center justify-between gap-4">
                <p className="min-w-0 text-xs text-fg-subtle">{t("settings.network.rewrites.hint")}</p>
                <Button size="sm" variant="secondary" className="h-7 shrink-0" onClick={addRule}>
                    {t("settings.network.rewrites.add")}
                </Button>
            </div>

            {rules.length === 0 ? (
                <p className="text-xs text-fg-subtle">{t("settings.network.rewrites.empty")}</p>
            ) : (
                <div className="flex flex-col gap-1">
                    {rules.map((rule, index) => {
                        const probeState = probes[index] ?? { phase: "idle" };
                        return (
                            <div key={index} className="flex items-center gap-2">
                                <Switch
                                    size="sm"
                                    checked={rule.enabled}
                                    onCheckedChange={enabled => updateRule(index, { enabled })}
                                    aria-label={t("settings.network.rewrites.enabled")}
                                />
                                <RuleAddressField
                                    value={rule.from}
                                    placeholder={t("settings.network.rewrites.fromPlaceholder")}
                                    onCommit={value => updateRule(index, { from: value })}
                                />
                                <span className="shrink-0 text-xs text-fg-subtle">{"→"}</span>
                                <RuleAddressField
                                    value={rule.to}
                                    placeholder={t("settings.network.rewrites.toPlaceholder")}
                                    onCommit={value => updateRule(index, { to: value })}
                                />
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 shrink-0"
                                    disabled={!rule.to.trim() || probeState.phase === "running"}
                                    onClick={() => void probe(index, rule.to.trim())}
                                >
                                    {t("settings.network.test")}
                                </Button>
                                <Button
                                    size="sm"
                                    variant="ghost"
                                    className="h-7 w-7 shrink-0 px-0"
                                    aria-label={t("settings.network.rewrites.remove")}
                                    onClick={() => removeRule(index)}
                                >
                                    <Trash2 className="h-3.5 w-3.5" />
                                </Button>
                            </div>
                        );
                    })}
                </div>
            )}

            <ProbeSummary probes={probes} />
        </div>
    );
}

/**
 * The last probe result, as one line under the list rather than a badge per row.
 *
 * One line because a result is transient - it answers a question the author asked a second ago,
 * and a row of permanent status chips would imply Studio is monitoring the mirrors, which it is
 * not.
 */
function ProbeSummary({ probes }: { probes: Record<number, ProbeState> }) {
    const { t } = useTranslation();
    const entries = Object.entries(probes);
    const latest = entries.length > 0 ? entries[entries.length - 1]?.[1] : undefined;
    if (!latest || latest.phase === "idle") {
        return null;
    }
    if (latest.phase === "running") {
        return <span className="text-xs text-fg-subtle">{t("settings.network.probing")}</span>;
    }
    return (
        <span className={cn("min-w-0 truncate text-xs", latest.reachable ? "text-success" : "text-danger")}>
            {latest.reachable
                ? t("settings.network.probeAnswered", { status: String(latest.status ?? "") })
                : t("settings.network.probeNoAnswer", { error: latest.error ?? "" })}
        </span>
    );
}
