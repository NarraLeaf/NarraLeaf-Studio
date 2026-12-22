import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, ChevronRight, Loader2, Plus, RefreshCw, Trash2 } from "lucide-react";
import { ui } from "narraleaf-studio/plugin";
import { SIDECHAT_REASONING_LABEL_KEYS, type SidechatMessageKey, type SidechatTranslator } from "./messages";
import {
    DEFAULT_CONTEXT_LENGTH,
    DEFAULT_MAX_OUTPUT_TOKENS,
    DEFAULT_REASONING_LEVEL,
    SIDECHAT_REASONING_LEVELS,
    createModelConfig,
    isPlainHttpOffMachineAddress,
    type SidechatError,
    type SidechatModelConfig,
    type SidechatModelListing,
    type SidechatProtocol,
} from "./providers";
import {
    createProviderId,
    providerSecretName,
    toSidechatError,
    type SidechatHeaderConfig,
    type SidechatProviderConfig,
    type SidechatSession,
    type SidechatSettings,
    type SidechatSnapshot,
} from "./session";

/**
 * The provider and model settings, shaped like a model switcher: a list of providers on the left,
 * the selected provider's connection and models on the right, and a model picker that reads the
 * provider's own catalogue. Nothing here holds an API key value; the host seals it and this dialog
 * only shows whether one is stored.
 *
 * Comments in English per project convention.
 */

const ERROR_KEYS: Record<SidechatError["kind"], SidechatMessageKey> = {
    auth: "errorAuth",
    not_found: "errorNotFound",
    rate_limit: "errorRateLimit",
    network: "errorNetwork",
    no_tools: "errorNoTools",
    context_length: "errorContextLength",
    generic: "errorGeneric",
    host: "errorHost",
    storage: "errorStorage",
    unreadable: "errorUnreadable",
    aborted: "errorStopped",
};

let draftKey = 0;
function nextDraftKey(): string {
    draftKey += 1;
    return `draft-${draftKey}`;
}

type DraftModel = SidechatModelConfig & { key: string };
type DraftHeader = SidechatHeaderConfig & { key: string };
type DraftProvider = Omit<SidechatProviderConfig, "models" | "headers"> & {
    models: DraftModel[];
    headers: DraftHeader[];
};
type DraftSettings = Omit<SidechatSettings, "providers"> & { providers: DraftProvider[] };

function toDraft(settings: SidechatSettings): DraftSettings {
    return {
        ...settings,
        providers: settings.providers.map(provider => ({
            ...provider,
            headers: provider.headers.map(header => ({ ...header, key: nextDraftKey() })),
            models: provider.models.map(model => ({ ...model, key: nextDraftKey() })),
        })),
    };
}

function fromDraft(draft: DraftSettings): SidechatSettings {
    const providers: SidechatProviderConfig[] = draft.providers.map(provider => ({
        id: provider.id,
        name: provider.name.trim(),
        protocol: provider.protocol,
        baseUrl: provider.baseUrl.trim(),
        secretName: provider.secretName,
        headers: provider.headers
            .filter(header => header.name.trim() !== "")
            .map(header => ({ name: header.name.trim(), value: header.value })),
        models: provider.models
            .filter(model => model.id.trim() !== "")
            .map(model => ({
                id: model.id.trim(),
                name: model.name.trim() || model.id.trim(),
                reasoningLevels: [...model.reasoningLevels],
                reasoningLevel: model.reasoningLevel,
                supportsImage: model.supportsImage,
                contextLength: model.contextLength,
                maxOutputTokens: model.maxOutputTokens,
            })),
    }));
    const activeProvider = providers.find(provider => provider.id === draft.activeProviderId) ?? providers[0];
    const activeModel = activeProvider?.models.find(model => model.id === draft.activeModelId) ?? activeProvider?.models[0];
    return {
        version: 2,
        providers,
        activeProviderId: activeProvider?.id ?? "",
        activeModelId: activeModel?.id ?? "",
    };
}

function newModelDraft(overrides: Partial<SidechatModelConfig> = {}): DraftModel {
    const id = overrides.id?.trim() ?? "";
    const config = createModelConfig(id, overrides.name ?? id, {
        reasoningLevels: overrides.reasoningLevels,
        reasoningLevel: overrides.reasoningLevel,
        supportsImage: overrides.supportsImage,
        contextLength: overrides.contextLength,
        maxOutputTokens: overrides.maxOutputTokens,
    });
    return { ...config, key: nextDraftKey() };
}

function modelFromListing(listing: SidechatModelListing, protocol: SidechatProtocol): DraftModel {
    // An Anthropic-compatible list may say nothing of what a model takes, while Claude models accept
    // images and thinking. Unknown OpenAI-compatible models stay conservative
    // so a text-only endpoint is never sent screenshots until the author turns image input on.
    const anthropic = protocol === "anthropic";
    const supportsThinking = listing.supportsThinking ?? anthropic;
    const config = createModelConfig(listing.id, listing.displayName || listing.id, {
        reasoningLevels: supportsThinking ? [...SIDECHAT_REASONING_LEVELS] : [],
        supportsImage: listing.supportsImage ?? anthropic,
        contextLength: listing.contextLength ?? DEFAULT_CONTEXT_LENGTH,
        maxOutputTokens: listing.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
        reasoningLevel: DEFAULT_REASONING_LEVEL,
    });
    return { ...config, key: nextDraftKey() };
}

function compactTokens(value: number): string {
    if (value >= 1_048_576) {
        return `${Number((value / 1_048_576).toFixed(1))}M`;
    }
    if (value >= 1024) {
        return `${Math.round(value / 1024)}K`;
    }
    return String(value);
}

function modelMetadata(model: SidechatModelListing, tr: SidechatTranslator): string {
    const parts: string[] = [];
    if (model.contextLength) {
        parts.push(compactTokens(model.contextLength));
    }
    if (model.supportsThinking === true) {
        parts.push(tr.t("modelMetaThinking"));
    }
    if (model.supportsImage === true) {
        parts.push(tr.t("modelMetaImage"));
    }
    return parts.join(" · ");
}

function ModelPickerDialog({
    session,
    provider,
    tr,
    onClose,
    onApply,
}: {
    session: SidechatSession;
    provider: DraftProvider;
    tr: SidechatTranslator;
    onClose: () => void;
    onApply: (selected: SidechatModelListing[], fetched: SidechatModelListing[]) => void;
}) {
    const existingIds = useMemo(
        () => new Set(provider.models.map(model => model.id.trim()).filter(id => id !== "")),
        [provider.models],
    );
    const [models, setModels] = useState<SidechatModelListing[]>([]);
    const [selected, setSelected] = useState<Set<string>>(() => new Set(existingIds));
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<SidechatError | null>(null);
    const [query, setQuery] = useState("");
    const [onlySelected, setOnlySelected] = useState(false);

    const load = async () => {
        setLoading(true);
        setError(null);
        try {
            const fetched = await session.fetchModels(provider);
            setModels(fetched);
            const available = new Set(fetched.map(model => model.id));
            setSelected(previous => new Set([...previous].filter(id => available.has(id))));
        } catch (caught) {
            setError(toSidechatError(caught));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void load();
        // A picker is reopened with a new provider; the provider id is what decides which catalogue.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [provider.id]);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return models.filter(model => {
            if (onlySelected && !selected.has(model.id)) {
                return false;
            }
            if (needle === "") {
                return true;
            }
            return model.id.toLowerCase().includes(needle) || (model.displayName ?? "").toLowerCase().includes(needle);
        });
    }, [models, onlySelected, query, selected]);

    const selectedFetched = models.filter(model => selected.has(model.id)).length;

    const toggle = (id: string) => {
        setSelected(previous => {
            const next = new Set(previous);
            if (next.has(id)) {
                next.delete(id);
            } else {
                next.add(id);
            }
            return next;
        });
    };

    const selectAll = () => {
        setSelected(previous => {
            const next = new Set(previous);
            for (const model of filtered) {
                next.add(model.id);
            }
            return next;
        });
    };

    const clearAll = () => {
        setSelected(previous => {
            const next = new Set(previous);
            for (const model of filtered) {
                next.delete(model.id);
            }
            return next;
        });
    };

    const apply = () => {
        onApply(models.filter(model => selected.has(model.id)), models);
        onClose();
    };

    const emptyMessage = error
        ? tr.t(ERROR_KEYS[error.kind])
        : models.length === 0
            ? tr.t("noModelsFound")
            : tr.t("noMatchingModels");

    return (
        <ui.Modal
            isOpen
            onClose={onClose}
            title={tr.t("selectModels")}
            size="lg"
            footer={(
                <>
                    <ui.Button variant="secondary" size="md" onClick={onClose}>{tr.t("cancel")}</ui.Button>
                    <ui.Button variant="primary" size="md" disabled={loading || models.length === 0} onClick={apply}>
                        {tr.t("apply")}
                    </ui.Button>
                </>
            )}
        >
            <div className="flex flex-col gap-3">
                <div className="flex items-start justify-between gap-3">
                    <p className="text-xs leading-5 text-fg-muted">{tr.t("selectModelsHint")}</p>
                    <ui.IconButton
                        size="sm"
                        aria-label={tr.t("refreshModels")}
                        data-tip={tr.t("refreshModels")}
                        disabled={loading}
                        onClick={() => void load()}
                    >
                        <RefreshCw className={"h-3.5 w-3.5 " + (loading ? "animate-spin" : "")} />
                    </ui.IconButton>
                </div>
                <div className="flex min-w-0 items-center gap-1.5">
                    <div className="min-w-0 flex-1">
                        <ui.SearchInput
                            fullWidth
                            size="md"
                            value={query}
                            placeholder={tr.t("searchModels")}
                            aria-label={tr.t("searchModels")}
                            onChange={event => setQuery(event.target.value)}
                        />
                    </div>
                    <ui.Button className="shrink-0 whitespace-nowrap" variant="ghost" size="sm" disabled={filtered.length === 0} onClick={selectAll}>
                        {tr.t("selectAll")}
                    </ui.Button>
                    <ui.Button className="shrink-0 whitespace-nowrap" variant="ghost" size="sm" disabled={filtered.length === 0} onClick={clearAll}>
                        {tr.t("clearAll")}
                    </ui.Button>
                </div>
                <div className="flex items-center justify-between gap-3 text-xs text-fg-muted">
                    <span>{tr.t("selectedCount", { selected: selectedFetched, total: models.length })}</span>
                    <label className="flex cursor-default items-center gap-2">
                        <input
                            type="checkbox"
                            checked={onlySelected}
                            onChange={event => setOnlySelected(event.target.checked)}
                        />
                        <span>{tr.t("onlySelected")}</span>
                    </label>
                </div>
                {error && models.length > 0 ? (
                    <div className="rounded-md border border-danger/25 bg-danger/10 px-2 py-1.5 text-xs text-fg" role="status">
                        {tr.t(ERROR_KEYS[error.kind])}
                    </div>
                ) : null}
                <div className="max-h-80 overflow-y-auto rounded-md border border-edge">
                    {loading && models.length === 0 ? (
                        <div className="flex items-center justify-center gap-2 px-4 py-10 text-xs text-fg-subtle">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            {tr.t("loadingModels")}
                        </div>
                    ) : filtered.length === 0 ? (
                        <div className="px-4 py-10 text-center text-xs text-fg-subtle">{emptyMessage}</div>
                    ) : filtered.map(model => {
                        const metadata = modelMetadata(model, tr);
                        return (
                            <label
                                key={model.id}
                                className="flex cursor-default items-center gap-3 border-b border-edge px-3 py-2.5 last:border-b-0 hover:bg-fill-subtle"
                                data-tip={model.displayName ? `${model.id} · ${model.displayName}` : model.id}
                            >
                                <input
                                    type="checkbox"
                                    checked={selected.has(model.id)}
                                    onChange={() => toggle(model.id)}
                                    aria-label={model.id}
                                />
                                <span className="min-w-0 flex-1 truncate text-sm text-fg">{model.id}</span>
                                {metadata ? <span className="shrink-0 text-xs text-fg-subtle">{metadata}</span> : null}
                                <span className="w-24 shrink-0 truncate text-right text-xs text-fg-subtle">
                                    {provider.name.trim() || tr.t("unnamedProvider")}
                                </span>
                            </label>
                        );
                    })}
                </div>
            </div>
        </ui.Modal>
    );
}

function HeadersEditor({
    headers,
    tr,
    onChange,
}: {
    headers: DraftHeader[];
    tr: SidechatTranslator;
    onChange: (headers: DraftHeader[]) => void;
}) {
    const update = (key: string, patch: Partial<DraftHeader>) => {
        onChange(headers.map(header => header.key === key ? { ...header, ...patch } : header));
    };
    return (
        <div className="min-w-0 rounded-md border border-edge p-3">
            <div className="flex items-center justify-between gap-2">
                <div>
                    <div className="text-xs text-fg-muted">{tr.t("customHeaders")}</div>
                    <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("customHeadersHint")}</div>
                </div>
                <ui.Button
                    variant="secondary"
                    size="sm"
                    onClick={() => onChange([...headers, { key: nextDraftKey(), name: "", value: "" }])}
                >
                    <Plus className="h-3 w-3" aria-hidden />
                    <span>{tr.t("addHeader")}</span>
                </ui.Button>
            </div>
            <div className="mt-3 flex min-w-0 flex-col gap-2">
                {headers.length === 0 ? (
                    <div className="text-xs text-fg-subtle">{tr.t("noCustomHeaders")}</div>
                ) : headers.map(header => (
                    <div key={header.key} className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] items-center gap-2">
                        <ui.Input
                            size="sm"
                            value={header.name}
                            placeholder={tr.t("headerName")}
                            aria-label={tr.t("headerName")}
                            onChange={event => update(header.key, { name: event.target.value })}
                        />
                        <ui.Input
                            size="sm"
                            value={header.value}
                            placeholder={tr.t("headerValue")}
                            aria-label={tr.t("headerValue")}
                            onChange={event => update(header.key, { value: event.target.value })}
                        />
                        <ui.IconButton
                            size="sm"
                            aria-label={tr.t("removeHeader")}
                            data-tip={tr.t("removeHeader")}
                            onClick={() => onChange(headers.filter(candidate => candidate.key !== header.key))}
                        >
                            <Trash2 className="h-3.5 w-3.5" />
                        </ui.IconButton>
                    </div>
                ))}
            </div>
        </div>
    );
}

function ModelCard({
    model,
    tr,
    onChange,
    onRemove,
}: {
    model: DraftModel;
    tr: SidechatTranslator;
    onChange: (patch: Partial<DraftModel>) => void;
    onRemove: () => void;
}) {
    const [open, setOpen] = useState(model.id.trim() === "");
    const toggleReasoningLevel = (level: typeof SIDECHAT_REASONING_LEVELS[number]) => {
        const selected = model.reasoningLevels.includes(level);
        const reasoningLevels = selected
            ? model.reasoningLevels.filter(entry => entry !== level)
            : SIDECHAT_REASONING_LEVELS.filter(entry => entry === level || model.reasoningLevels.includes(entry));
        const reasoningLevel = reasoningLevels.includes(model.reasoningLevel)
            ? model.reasoningLevel
            : reasoningLevels[0] ?? model.reasoningLevel;
        onChange({ reasoningLevels, reasoningLevel });
    };
    return (
        <div className="min-w-0 rounded-md border border-edge bg-fill-subtle/40 p-2" data-sidechat-model={model.id || "new"}>
            <div className="grid min-w-0 grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_28px] items-center gap-2">
                <ui.IconButton
                    size="sm"
                    aria-label={tr.t("modelSettings")}
                    aria-expanded={open}
                    onClick={() => setOpen(value => !value)}
                >
                    <ChevronRight className={"h-3.5 w-3.5 transition-transform " + (open ? "rotate-90" : "")} />
                </ui.IconButton>
                <ui.Input
                    size="sm"
                    value={model.id}
                    placeholder={tr.t("modelId")}
                    aria-label={tr.t("modelId")}
                    onChange={event => onChange({ id: event.target.value })}
                />
                <ui.Input
                    size="sm"
                    value={model.name}
                    placeholder={tr.t("modelDisplayName")}
                    aria-label={tr.t("modelDisplayName")}
                    onChange={event => onChange({ name: event.target.value })}
                />
                <ui.IconButton size="sm" aria-label={tr.t("deleteModel")} data-tip={tr.t("deleteModel")} onClick={onRemove}>
                    <Trash2 className="h-3.5 w-3.5" />
                </ui.IconButton>
            </div>
            {open ? (
                <div className="ml-3 mt-2 flex min-w-0 flex-col gap-3 pb-1 pl-3">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <div className="flex items-center gap-2">
                            <ui.Switch
                                checked={model.supportsImage}
                                onCheckedChange={supportsImage => onChange({ supportsImage })}
                                aria-label={tr.t("supportsImage")}
                            />
                            <span className="text-xs text-fg">{tr.t("supportsImage")}</span>
                        </div>
                    </div>
                    <div className="grid min-w-0 grid-cols-2 gap-3">
                        <div className="min-w-0">
                            <div className="text-xs text-fg-muted">{tr.t("contextLength")}</div>
                            <ui.Input
                                className="mt-1"
                                size="sm"
                                type="number"
                                min={1}
                                step={1}
                                value={model.contextLength > 0 ? model.contextLength : ""}
                                aria-label={tr.t("contextLength")}
                                onChange={event => {
                                    const value = event.target.valueAsNumber;
                                    onChange({ contextLength: Number.isFinite(value) && value > 0 ? Math.round(value) : 0 });
                                }}
                            />
                        </div>
                        <div className="min-w-0">
                            <div className="text-xs text-fg-muted">{tr.t("maxOutputTokens")}</div>
                            <ui.Input
                                className="mt-1"
                                size="sm"
                                type="number"
                                min={1}
                                step={1}
                                value={model.maxOutputTokens > 0 ? model.maxOutputTokens : ""}
                                aria-label={tr.t("maxOutputTokens")}
                                onChange={event => {
                                    const value = event.target.valueAsNumber;
                                    onChange({ maxOutputTokens: Number.isFinite(value) && value > 0 ? Math.round(value) : 0 });
                                }}
                            />
                        </div>
                    </div>
                    <div className="text-2xs leading-4 text-fg-subtle">{tr.t("tokensHint")}</div>
                    <div>
                        <div className="text-xs text-fg-muted">{tr.t("reasoningLevel")}</div>
                        <div className="mt-1 grid grid-cols-4 gap-1.5" role="group" aria-label={tr.t("reasoningLevel")}>
                            {SIDECHAT_REASONING_LEVELS.map(level => {
                                const checked = model.reasoningLevels.includes(level);
                                return (
                                    <button
                                        key={level}
                                        type="button"
                                        role="checkbox"
                                        aria-checked={checked}
                                        data-sidechat-reasoning-enabled={level}
                                        onClick={() => toggleReasoningLevel(level)}
                                        className={"flex min-h-8 min-w-0 items-center gap-1.5 rounded-md border px-2 py-1.5 text-left text-xs transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-primary " + (checked ? "border-primary/50 bg-primary/10 text-fg" : "border-edge-strong bg-surface text-fg-muted hover:bg-fill")}
                                    >
                                        <span className={"grid h-3.5 w-3.5 shrink-0 place-items-center rounded-sm border " + (checked ? "border-primary bg-primary text-on-primary" : "border-edge-strong")} aria-hidden>
                                            {checked ? <Check className="h-2.5 w-2.5" /> : null}
                                        </span>
                                        <span className="min-w-0 truncate">{tr.t(SIDECHAT_REASONING_LABEL_KEYS[level])}</span>
                                    </button>
                                );
                            })}
                        </div>
                        {model.reasoningLevels.length === 0 ? (
                            <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("reasoningDisabledHint")}</div>
                        ) : null}
                    </div>
                </div>
            ) : null}
        </div>
    );
}

function ProviderEditor({
    provider,
    credential,
    credentialBusy,
    tr,
    onChange,
    onModelsChange,
    onEnterCredential,
    onRemoveCredential,
    onFetchModels,
    onAddModel,
    onDeleteProvider,
}: {
    provider: DraftProvider;
    credential: "set" | "unset";
    credentialBusy: boolean;
    tr: SidechatTranslator;
    onChange: (patch: Partial<DraftProvider>) => void;
    onModelsChange: (models: DraftModel[]) => void;
    onEnterCredential: () => void;
    onRemoveCredential: () => void;
    onFetchModels: () => void;
    onAddModel: () => void;
    onDeleteProvider: () => void;
}) {
    // A secret name is stable per provider, so the key can be stored before the provider is
    // saved. Fetching models does need an address to send the request to.
    const canFetchModels = provider.baseUrl.trim() !== "";
    const modelCount = provider.models.filter(model => model.id.trim() !== "").length;

    const updateModel = (key: string, patch: Partial<DraftModel>) => {
        onModelsChange(provider.models.map(model => model.key === key ? { ...model, ...patch } : model));
    };

    return (
        <div className="flex min-w-0 flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 text-xs font-medium text-fg">
                    {provider.name.trim() || tr.t("unnamedProvider")}
                </div>
                <ui.Button variant="ghost" size="sm" onClick={onDeleteProvider}>
                    <Trash2 className="h-3.5 w-3.5" aria-hidden />
                    <span>{tr.t("deleteProvider")}</span>
                </ui.Button>
            </div>
            <div>
                <div className="text-xs text-fg-muted">{tr.t("providerName")}</div>
                <ui.Input
                    className="mt-1"
                    size="md"
                    fullWidth
                    value={provider.name}
                    placeholder={tr.t("providerNamePlaceholder")}
                    aria-label={tr.t("providerName")}
                    onChange={event => onChange({ name: event.target.value })}
                />
            </div>
            <div>
                <div className="text-xs text-fg-muted">{tr.t("protocol")}</div>
                <ui.Select
                    className="mt-1"
                    fullWidth
                    size="md"
                    ariaLabel={tr.t("protocol")}
                    value={provider.protocol}
                    options={[
                        { value: "openai", label: tr.t("protocolOpenai") },
                        { value: "anthropic", label: tr.t("protocolAnthropic") },
                    ]}
                    onChange={value => onChange({ protocol: value === "anthropic" ? "anthropic" : "openai" })}
                />
                <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("protocolHint")}</div>
            </div>
            <div>
                <div className="text-xs text-fg-muted">{tr.t("credentialLabel")}</div>
                <div className="mt-1 flex min-w-0 items-center gap-1.5">
                    <div className="min-w-0 flex-1 truncate rounded-md border border-edge-strong bg-fill-subtle px-3 py-2 text-sm text-fg-muted">
                        {credential === "set" ? tr.t("credentialSet") : tr.t("credentialUnset")}
                    </div>
                    {credential === "set" ? (
                        <ui.Button
                            variant="secondary"
                            size="sm"
                            disabled={credentialBusy}
                            onClick={onRemoveCredential}
                        >
                            {tr.t("credentialRemove")}
                        </ui.Button>
                    ) : null}
                    <ui.Button
                        variant="secondary"
                        size="sm"
                        disabled={credentialBusy}
                        onClick={onEnterCredential}
                    >
                        {credential === "set" ? tr.t("credentialReplace") : tr.t("credentialEnter")}
                    </ui.Button>
                </div>
                <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("credentialHint")}</div>
            </div>
            <div>
                <div className="text-xs text-fg-muted">{tr.t("baseUrl")}</div>
                <ui.Input
                    className="mt-1"
                    size="md"
                    fullWidth
                    value={provider.baseUrl}
                    placeholder="https://api.example.com/v1"
                    aria-label={tr.t("baseUrl")}
                    onChange={event => onChange({ baseUrl: event.target.value })}
                />
                <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("baseUrlHint")}</div>
            </div>
            <HeadersEditor
                headers={provider.headers}
                tr={tr}
                onChange={headers => onChange({ headers })}
            />
            <div className="min-w-0 pt-3">
                <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                        <div className="text-xs text-fg-muted">{tr.t("models")}</div>
                        <div className="text-2xs leading-4 text-fg-subtle">
                            {tr.t("modelCount", { count: modelCount })}
                        </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                        <ui.Button variant="secondary" size="sm" disabled={!canFetchModels} onClick={onFetchModels}>
                            <RefreshCw className="h-3 w-3" aria-hidden />
                            <span>{tr.t("fetchModels")}</span>
                        </ui.Button>
                        <ui.Button variant="secondary" size="sm" onClick={onAddModel}>
                            <Plus className="h-3 w-3" aria-hidden />
                            <span>{tr.t("addModel")}</span>
                        </ui.Button>
                    </div>
                </div>
                {!canFetchModels ? (
                    <div className="mt-1 text-2xs leading-4 text-fg-subtle">{tr.t("providerAddressRequired")}</div>
                ) : null}
                {provider.models.length === 0 ? (
                    <div className="mt-3 rounded-md border border-dashed border-edge px-3 py-5 text-center text-xs text-fg-subtle">
                        {tr.t("noModels")}
                    </div>
                ) : (
                    <>
                        <div className="mt-3 grid grid-cols-[24px_minmax(0,1fr)_minmax(0,1fr)_28px] gap-2 px-2 text-2xs text-fg-subtle">
                            <span />
                            <span>{tr.t("modelId")}</span>
                            <span>{tr.t("modelDisplayName")}</span>
                            <span />
                        </div>
                        <div className="mt-1 flex min-w-0 flex-col gap-2">
                            {provider.models.map(model => (
                                <ModelCard
                                    key={model.key}
                                    model={model}
                                    tr={tr}
                                    onChange={patch => updateModel(model.key, patch)}
                                    onRemove={() => onModelsChange(provider.models.filter(candidate => candidate.key !== model.key))}
                                />
                            ))}
                        </div>
                    </>
                )}
            </div>
        </div>
    );
}

export function SettingsDialog({
    session,
    snapshot,
    tr,
    onClose,
}: {
    session: SidechatSession;
    snapshot: SidechatSnapshot;
    tr: SidechatTranslator;
    onClose: () => void;
}) {
    const [draft, setDraft] = useState<DraftSettings>(() => toDraft(snapshot.settings));
    const [selectedProviderId, setSelectedProviderId] = useState<string | null>(() =>
        snapshot.settings.activeProviderId || snapshot.settings.providers[0]?.id || null,
    );
    const [saving, setSaving] = useState(false);
    const [saveState, setSaveState] = useState<"idle" | "saved" | "failed">("idle");
    const [credentialBusy, setCredentialBusy] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pendingDelete, setPendingDelete] = useState<DraftProvider | null>(null);
    const [httpWarningOpen, setHttpWarningOpen] = useState(false);
    const freeze = ui.useFreezeGuard();

    const selected = draft.providers.find(provider => provider.id === selectedProviderId) ?? draft.providers[0];
    const credential = selected && snapshot.storedSecrets.includes(selected.secretName) ? "set" : "unset";

    const updateProvider = (providerId: string, patch: Partial<DraftProvider>) => {
        setDraft(previous => ({
            ...previous,
            providers: previous.providers.map(provider => provider.id === providerId ? { ...provider, ...patch } : provider),
        }));
        setSaveState("idle");
    };

    const updateModels = (providerId: string, models: DraftModel[]) => {
        setDraft(previous => {
            const providers = previous.providers.map(provider => provider.id === providerId
                ? { ...provider, models }
                : provider);
            let activeModelId = previous.activeModelId;
            if (previous.activeProviderId === providerId) {
                const previousModels = previous.providers.find(provider => provider.id === providerId)?.models ?? [];
                const previousActive = previousModels.find(model => model.id.trim() !== "" && model.id === activeModelId);
                const edited = previousActive ? models.find(model => model.key === previousActive.key) : undefined;
                const editedId = edited?.id.trim() ?? "";
                if (editedId !== "") {
                    // Editing the active model's id keeps it active instead of jumping to the first row.
                    activeModelId = editedId;
                } else if (!models.some(model => model.id.trim() !== "" && model.id === activeModelId)) {
                    activeModelId = models.find(model => model.id.trim() !== "")?.id.trim() ?? "";
                }
            }
            return { ...previous, providers, activeModelId };
        });
        setSaveState("idle");
    };

    const addProvider = () => {
        const id = createProviderId();
        const provider: DraftProvider = {
            id,
            name: tr.t("newProviderDefault", { count: draft.providers.length + 1 }),
            protocol: "openai",
            baseUrl: "",
            secretName: providerSecretName(id),
            headers: [],
            models: [],
        };
        setDraft(previous => ({
            ...previous,
            providers: [...previous.providers, provider],
            activeProviderId: previous.activeProviderId || id,
        }));
        setSelectedProviderId(id);
        setSaveState("idle");
    };

    const confirmDeleteProvider = () => {
        const target = pendingDelete;
        if (!target) {
            return;
        }
        const remaining = draft.providers.filter(provider => provider.id !== target.id);
        const saved = snapshot.settings.providers.some(provider => provider.secretName === target.secretName);
        const stillInDraft = remaining.some(provider => provider.secretName === target.secretName);
        if (!saved && !stillInDraft && snapshot.storedSecrets.includes(target.secretName)) {
            // A provider that was never saved has no record left to forget its key when saving;
            // drop the draft's key now so it cannot linger unreferenced in the vault.
            void session.removeCredential(target.secretName);
        }
        setDraft(previous => {
            const providers = previous.providers.filter(provider => provider.id !== target.id);
            let activeProviderId = previous.activeProviderId;
            let activeModelId = previous.activeModelId;
            if (activeProviderId === target.id) {
                const next = providers[0];
                activeProviderId = next?.id ?? "";
                activeModelId = next?.models.find(model => model.id.trim() !== "")?.id ?? "";
            }
            return { ...previous, providers, activeProviderId, activeModelId };
        });
        if (selectedProviderId === target.id) {
            setSelectedProviderId(remaining[0]?.id ?? null);
        }
        setPendingDelete(null);
        setSaveState("idle");
    };

    const closeWithoutSaving = () => {
        if (saving || credentialBusy) {
            return;
        }
        const saved = new Set(snapshot.settings.providers.map(provider => provider.secretName));
        const checked = new Set<string>();
        for (const provider of draft.providers) {
            if (checked.has(provider.secretName) || saved.has(provider.secretName)) {
                continue;
            }
            checked.add(provider.secretName);
            if (snapshot.storedSecrets.includes(provider.secretName)) {
                // Closing discards an unsaved provider, so its already-entered key must go too.
                void session.removeCredential(provider.secretName);
            }
        }
        onClose();
    };

    const persist = async () => {
        setSaving(true);
        setSaveState("idle");
        const done = await session.saveSettings(fromDraft(draft));
        setSaving(false);
        if (!done) {
            setSaveState("failed");
            return;
        }
        const latest = session.getSnapshot();
        setDraft(toDraft(latest.settings));
        setSelectedProviderId(previous => latest.settings.providers.some(provider => provider.id === previous)
            ? previous
            : latest.settings.activeProviderId || latest.settings.providers[0]?.id || null);
        setSaveState("saved");
    };
    const save = freeze.run(async () => {
        // Plain http to another machine sends the conversation and the credential in the clear.
        // The warning belongs to the moment the author settles a provider, not to every request.
        if (draft.providers.some(provider => isPlainHttpOffMachineAddress(provider.baseUrl))) {
            setHttpWarningOpen(true);
            return;
        }
        await persist();
    });
    const confirmHttpWarning = freeze.run(async () => {
        setHttpWarningOpen(false);
        await persist();
    });

    const enterCredential = async () => {
        if (!selected) {
            return;
        }
        setCredentialBusy(true);
        await session.enterCredential(
            selected.secretName,
            tr.t("credentialForProvider", { provider: selected.name.trim() || tr.t("unnamedProvider") }),
        );
        setCredentialBusy(false);
    };

    const removeCredential = async () => {
        if (!selected) {
            return;
        }
        setCredentialBusy(true);
        await session.removeCredential(selected.secretName);
        setCredentialBusy(false);
    };

    const addModel = () => {
        if (!selected) {
            return;
        }
        updateModels(selected.id, [...selected.models, newModelDraft()]);
    };

    const applyModels = (selectedModels: SidechatModelListing[], fetched: SidechatModelListing[]) => {
        if (!selected) {
            return;
        }
        const fetchedIds = new Set(fetched.map(model => model.id));
        const existingById = new Map(selected.models
            .filter(model => model.id.trim() !== "")
            .map(model => [model.id.trim(), model]));
        const keptManual = selected.models.filter(model => model.id.trim() !== "" && !fetchedIds.has(model.id.trim()));
        const chosen = selectedModels.map(model => existingById.get(model.id) ?? modelFromListing(model, selected.protocol));
        updateModels(selected.id, [...keptManual, ...chosen]);
    };

    const protocolLabel = (protocol: SidechatProtocol) => protocol === "anthropic"
        ? tr.t("protocolAnthropic")
        : tr.t("protocolOpenai");

    if (httpWarningOpen) {
        return (
            <ui.Modal
                isOpen
                onClose={() => setHttpWarningOpen(false)}
                title={tr.t("httpWarningTitle")}
                size="sm"
                footer={
                    <>
                        <ui.Button variant="secondary" size="md" onClick={() => setHttpWarningOpen(false)}>{tr.t("cancel")}</ui.Button>
                        <ui.Button variant="primary" size="md" {...freeze.writes(saving)} onClick={confirmHttpWarning}>{tr.t("httpWarningConfirm")}</ui.Button>
                    </>
                }
            >
                <ui.ModalBody>
                    <div
                        className="flex items-start gap-2 rounded-md border border-warning/25 bg-warning/10 px-3 py-2 text-xs leading-5 text-fg"
                        role="alert"
                        data-sidechat-http-warning
                    >
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />
                        <span className="min-w-0 break-words">{tr.t("httpWarningMessage")}</span>
                    </div>
                </ui.ModalBody>
            </ui.Modal>
        );
    }

    return (
        <>
            <ui.Modal
                isOpen
                onClose={closeWithoutSaving}
                title={tr.t("settingsTitle")}
                size="xl"
                footer={(
                    <>
                        <span
                            className={"mr-auto text-xs " + (saveState === "failed" ? "text-danger" : "text-fg-subtle")}
                            role="status"
                        >
                            {saveState === "saved"
                                ? tr.t("saved")
                                : saveState === "failed" ? tr.t("saveFailed") : ""}
                        </span>
                        <ui.Button variant="secondary" size="md" disabled={saving || credentialBusy} onClick={closeWithoutSaving}>{tr.t("cancel")}</ui.Button>
                        <ui.Button variant="primary" size="md" {...freeze.writes(saving)} onClick={save}>
                            {tr.t("save")}
                        </ui.Button>
                    </>
                )}
            >
                <div className="flex h-[520px] max-h-[65vh] min-h-[360px] min-w-0 gap-4">
                    <aside className="flex w-52 shrink-0 flex-col border-r border-edge pr-3">
                        <div className="flex items-center justify-between gap-1.5">
                            <span className="text-xs font-medium text-fg-muted">{tr.t("providers")}</span>
                            <ui.Button variant="secondary" size="sm" onClick={addProvider} disabled={draft.providers.length >= 128}>
                                <Plus className="h-3 w-3" aria-hidden />
                                <span>{tr.t("addProvider")}</span>
                            </ui.Button>
                        </div>
                        <div className="mt-2 min-h-0 flex-1 space-y-1 overflow-y-auto">
                            {draft.providers.length === 0 ? (
                                <div className="rounded-md border border-dashed border-edge px-2 py-4 text-center text-xs text-fg-subtle">
                                    {tr.t("noProviders")}
                                </div>
                            ) : draft.providers.map(provider => {
                                const active = provider.id === draft.activeProviderId;
                                const selectedRow = provider.id === selected?.id;
                                return (
                                    <button
                                        key={provider.id}
                                        type="button"
                                        onClick={() => setSelectedProviderId(provider.id)}
                                        className={"flex w-full min-w-0 flex-col gap-0.5 rounded-md border px-2 py-1.5 text-left " + (selectedRow
                                            ? "border-primary/40 bg-primary/10"
                                            : "border-transparent hover:bg-fill")}
                                    >
                                        <span className="flex min-w-0 items-center gap-1">
                                            <span className="min-w-0 flex-1 truncate text-xs text-fg">
                                                {provider.name.trim() || tr.t("unnamedProvider")}
                                            </span>
                                            {active ? (
                                                <span className="shrink-0 rounded bg-primary/15 px-1 text-2xs text-primary">
                                                    {tr.t("currentProvider")}
                                                </span>
                                            ) : null}
                                        </span>
                                        <span className="block truncate text-2xs leading-4 text-fg-subtle">
                                            {protocolLabel(provider.protocol)} · {tr.t("modelCount", {
                                                count: provider.models.filter(model => model.id.trim() !== "").length,
                                            })}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                        <div className="mt-2 border-t border-edge pt-2 text-2xs leading-4 text-fg-subtle">
                            {tr.t("storageNote")}
                        </div>
                    </aside>
                    <section className="min-w-0 flex-1 overflow-y-auto pr-1">
                        {selected ? (
                            <ProviderEditor
                                provider={selected}
                                credential={credential}
                                credentialBusy={credentialBusy}
                                tr={tr}
                                onChange={patch => updateProvider(selected.id, patch)}
                                onModelsChange={models => updateModels(selected.id, models)}
                                onEnterCredential={() => void enterCredential()}
                                onRemoveCredential={() => void removeCredential()}
                                onFetchModels={() => {
                                    if (selected.baseUrl.trim() !== "") {
                                        setPickerOpen(true);
                                    }
                                }}
                                onAddModel={addModel}
                                onDeleteProvider={() => setPendingDelete(selected)}
                            />
                        ) : (
                            <div className="flex h-full flex-col items-center justify-center gap-3 text-center">
                                <div className="text-sm text-fg">{tr.t("notConfiguredTitle")}</div>
                                <ui.Button variant="primary" size="sm" onClick={addProvider}>
                                    <Plus className="h-3 w-3" aria-hidden />
                                    <span>{tr.t("addProvider")}</span>
                                </ui.Button>
                            </div>
                        )}
                    </section>
                </div>
            </ui.Modal>

            {pickerOpen && selected ? (
                <ModelPickerDialog
                    session={session}
                    provider={selected}
                    tr={tr}
                    onClose={() => setPickerOpen(false)}
                    onApply={applyModels}
                />
            ) : null}

            <ui.ConfirmModal
                isOpen={pendingDelete !== null}
                onClose={() => setPendingDelete(null)}
                onConfirm={confirmDeleteProvider}
                title={tr.t("deleteProviderTitle")}
                message={tr.t("deleteProviderMessage")}
                confirmText={tr.t("deleteProvider")}
                cancelText={tr.t("cancel")}
            />
        </>
    );
}
