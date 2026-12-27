/**
 * Project -> Settings: what the project is allowed to reach, who it says it came from, what it costs
 * to download, and how it sits on a phone.
 *
 * Four parts under four headings rather than one list of switches. The list was in no particular
 * order and mixed the two questions an author actually asks here: "can this game talk to the network
 * and is what it ships readable" and "how big is the download". Signing joined them because it
 * answers the same class of question - it changes what leaves the machine, not what the player meets,
 * which is what keeps all of this off the Game page.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Image as ImageIcon, Loader2, X } from "lucide-react";
import { Button, IconButton, Select, type SelectOption } from "@/lib/components/elements";
import { EnhancedInput } from "@/lib/components/inputs/EnhancedInput";
import { HelpTrigger } from "@/lib/help";
import { useTranslation } from "@/lib/i18n";
import type { TranslationKey } from "@shared/i18n/catalog";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { PROJECT_SETTINGS_FREEZE_SCOPE } from "../projectSettingsFreeze";
import {
    NETWORK_ACCESS_POLICIES,
    NETWORK_POLICY_ALLOWLIST,
    normalizeNetworkAccessPolicy,
    type NetworkPluginAllowlistEntry,
} from "@shared/types/networkAllowlist";
import { getInterface } from "@/lib/app/bridge";
import { SettingRow, SettingShell, SettingStack } from "./settingRows";
import { NetworkAllowlistField } from "./NetworkAllowlistField";
import { NumberField } from "./NumberField";
import { ProjectSigningSection } from "./ProjectSigningSection";
import { ProjectLetterboxSection } from "./ProjectLetterboxSection";
import { useConfigSlice } from "./useConfigSlice";
import { SettingsGroup } from "../components/SettingsGroup";
import {
    MOBILE_CROP_ANCHORS_X,
    MOBILE_CROP_ANCHORS_Y,
    MOBILE_ORIENTATIONS,
    MOBILE_VIEWPORT_FITS,
    normalizeCrashConfiguration,
    normalizeMobileConfiguration,
    normalizePreloadConfiguration,
    PRELOAD_BEHAVIORS,
    normalizeNetworkConfiguration,
    normalizeSecurityConfiguration,
    readAssetCompressionConfiguration,
    ASSET_COMPRESSION_MODES,
    ASSET_QUALITY_MAX,
    ASSET_QUALITY_MIN,
    AUDIO_BITRATE_KBPS_MAX,
    AUDIO_BITRATE_KBPS_MIN,
    AUDIO_SAMPLE_RATE_MAX,
    DIMENSION_CAP_MAX,
    VIDEO_CRF_MAX,
    VIDEO_CRF_MIN,
    advancedSeedForTrack,
    type MobileConfiguration,
    type MobileCropAnchorX,
    type MobileCropAnchorY,
    type MobileOrientation,
    type MobileViewportFit,
    type CrashConfiguration,
    type PreloadBehavior,
    type PreloadConfiguration,
    type NetworkConfiguration,
    type SecurityConfiguration,
    type AssetCompressionConfiguration,
    type AssetCompressionMode,
    type AssetCompressionTrack,
} from "@/lib/workspace/project/configuration";
import { GAME_CRASH_POLICIES } from "@shared/types/gameRuntime";
import {
    derivePlayerGameId,
    derivePlayerPublisher,
    PLAYER_TILE_KINDS,
    playerImageMediaType,
    readPlayerProjectSettings,
    type PlayerProjectSettings,
    type PlayerTileKind,
} from "@shared/player/playerPackage";
import type { ProjectSectionProps } from "./types";

/**
 * Every dropdown on this page is one size (`sm`, the panel size) and fills the box it is given, so
 * no two of them end at different places. A dropdown inside a row sits underneath its label at the
 * row's full width (`SettingStack`, as on the Game page): beside the label it would take the width
 * of whichever option is showing, and each row's control would start and end somewhere different.
 * The three compression modes sit on their part's heading row instead, in one fixed width shared by
 * all three and ending on the heading row's right edge: the hover-revealed help glyph goes before
 * them, since after them it left an empty slot that made the dropdown look as if it had stopped short.
 */
const HEADING_SELECT_CLASS = "w-28 shrink-0";

export function ProjectSettingsSection(props: ProjectSectionProps) {
    const { projectService, uiService, config, onConfigChange } = props;
    const { t } = useTranslation();
    // `SettingRow` reads the freeze itself; the dropdowns and number fields sit in bare `SettingStack`
    // and `SettingShell` frames, so they need their own.
    const freeze = useFreezeGuard(PROJECT_SETTINGS_FREEZE_SCOPE);
    // Every group reads the panel's config and lays the author's changes still on their way over it
    // (see `useConfigSlice`): nothing on this page greys out, or refuses a second change, because a
    // first one is being written.
    const app = config.app;
    const storedNetwork = useMemo(() => normalizeNetworkConfiguration(app?.network), [app?.network]);
    const storedSecurity = useMemo(() => normalizeSecurityConfiguration(app?.security), [app?.security]);
    const storedMobile = useMemo(() => normalizeMobileConfiguration(app?.mobile), [app?.mobile]);
    const storedCompression = useMemo(() => readAssetCompressionConfiguration(app), [app]);
    const storedCrash = useMemo(() => normalizeCrashConfiguration(app?.crash), [app?.crash]);
    const storedPreload = useMemo(() => normalizePreloadConfiguration(app?.preload), [app?.preload]);
    const storedPlayer = useMemo(() => readPlayerProjectSettings(app), [app]);

    const { value: network, commit: commitNetwork } = useConfigSlice<NetworkConfiguration>({
        stored: storedNetwork,
        write: patch => projectService.updateNetworkConfiguration(patch),
        onConfigChange,
        uiService,
        // The policy decides `allowHttp`, so a policy still on its way shows its consequence too.
        normalize: normalizeNetworkConfiguration,
    });
    const { value: security, commit: commitSecurity } = useConfigSlice<SecurityConfiguration>({
        stored: storedSecurity,
        write: patch => projectService.updateSecurityConfiguration(patch),
        onConfigChange,
        uiService,
    });
    const { value: mobile, commit: commitMobile } = useConfigSlice<MobileConfiguration>({
        stored: storedMobile,
        write: patch => projectService.updateMobileConfiguration(patch),
        onConfigChange,
        uiService,
    });
    const { value: assetCompression, commit: commitAssetCompression } = useConfigSlice<AssetCompressionConfiguration>({
        stored: storedCompression,
        write: patch => projectService.updateAssetCompressionConfiguration(patch),
        onConfigChange,
        uiService,
    });
    const { value: crash, commit: commitCrash } = useConfigSlice<CrashConfiguration>({
        stored: storedCrash,
        write: patch => projectService.updateCrashConfiguration(patch),
        onConfigChange,
        uiService,
    });
    const { value: preload, commit: commitPreload } = useConfigSlice<PreloadConfiguration>({
        stored: storedPreload,
        write: patch => projectService.updatePreloadConfiguration(patch),
        onConfigChange,
        uiService,
    });
    const { value: player, commit: commitPlayer } = useConfigSlice<PlayerProjectSettings>({
        stored: storedPlayer,
        write: patch => projectService.updatePlayerSettings(patch),
        onConfigChange,
        uiService,
    });
    // The publisher id is typed, not toggled, so it keeps a draft and writes on blur. A write still
    // in flight lands through `player`, but must not overwrite what is under the author's cursor.
    const [publisherDraft, setPublisherDraft] = useState(player.publisherId);
    const publisherFocused = useRef(false);
    const publisherAbandoning = useRef(false);
    useEffect(() => {
        if (!publisherFocused.current) {
            setPublisherDraft(player.publisherId);
        }
    }, [player.publisherId]);
    const commitPublisher = useCallback(() => {
        publisherFocused.current = false;
        if (publisherAbandoning.current) {
            publisherAbandoning.current = false;
            setPublisherDraft(player.publisherId);
            return;
        }
        if (publisherDraft.trim() === player.publisherId) {
            return;
        }
        void commitPlayer({ publisherId: publisherDraft.trim() });
    }, [commitPlayer, player.publisherId, publisherDraft]);
    // A project that was never set up for a Player package, nor built as one, has no use for the group.
    const usesPlayer = Boolean(player.publisherId || player.tiles || !player.allowQuickStart)
        || projectService.getBuildConfiguration()?.platforms.includes("player") === true;
    const playerGameIdPreview = derivePlayerGameId({
        publisherId: publisherDraft,
        identifier: config.identifier,
        author: typeof config.metadata?.author === "string" ? config.metadata.author : "",
        projectName: config.name,
    });
    // Tile previews are project files, not asset URLs: read the bytes and hold an object URL for as
    // long as this effect's render is the current one.
    const [tileBusy, setTileBusy] = useState<PlayerTileKind | null>(null);
    const [tilePreviews, setTilePreviews] = useState<Partial<Record<PlayerTileKind, string>>>({});
    useEffect(() => {
        let cancelled = false;
        const created: string[] = [];
        void (async () => {
            const next: Partial<Record<PlayerTileKind, string>> = {};
            for (const kind of PLAYER_TILE_KINDS) {
                const path = player.tiles?.[kind];
                if (!path) {
                    continue;
                }
                const bytes = await projectService.readProjectIconFile(path);
                if (!bytes) {
                    continue;
                }
                const buffer = new ArrayBuffer(bytes.byteLength);
                new Uint8Array(buffer).set(bytes);
                const url = URL.createObjectURL(new Blob([buffer], {
                    type: playerImageMediaType(path) ?? "image/png",
                }));
                created.push(url);
                next[kind] = url;
            }
            if (cancelled) {
                created.forEach(url => URL.revokeObjectURL(url));
                return;
            }
            setTilePreviews(next);
        })().catch(() => {
            created.forEach(url => URL.revokeObjectURL(url));
            if (!cancelled) {
                setTilePreviews({});
            }
        });
        return () => {
            cancelled = true;
            created.forEach(url => URL.revokeObjectURL(url));
        };
    }, [player.tiles?.wide, player.tiles?.large, projectService]);

    const importTile = useCallback(async (kind: PlayerTileKind) => {
        setTileBusy(kind);
        try {
            const next = await projectService.importPlayerTile(kind);
            if (next) {
                onConfigChange(next);
            }
        } catch (error) {
            uiService?.showNotification(
                error instanceof Error ? error.message : t("project.assets.failed"),
                "error",
            );
        } finally {
            setTileBusy(null);
        }
    }, [onConfigChange, projectService, t, uiService]);

    const removeTile = useCallback(async (kind: PlayerTileKind) => {
        setTileBusy(kind);
        try {
            onConfigChange(await projectService.removePlayerTile(kind));
        } catch (error) {
            uiService?.showNotification(
                error instanceof Error ? error.message : t("project.assets.failed"),
                "error",
            );
        } finally {
            setTileBusy(null);
        }
    }, [onConfigChange, projectService, t, uiService]);
    const [pluginNetwork, setPluginNetwork] = useState<readonly NetworkPluginAllowlistEntry[]>([]);

    /**
     * Move the project between the three positions.
     *
     * The allowlist entries are kept whichever position is chosen. An author who widens to any
     * host, or switches the network off while testing something, has not said the list was
     * wrong; losing it on the way past would make the narrow position a thing worth avoiding.
     */
    const setNetworkPolicy = useCallback((value: string | number) => {
        void commitNetwork({ policy: normalizeNetworkAccessPolicy(value) });
    }, [commitNetwork]);

    const commitAllowlist = useCallback((allowlist: string[]) => {
        void commitNetwork({ allowlist });
    }, [commitNetwork]);

    // What the installed plugins declare, read once: the panel shows them so the list answers
    // "where does my game connect" completely, and nothing here can change them.
    useEffect(() => {
        let cancelled = false;
        void getInterface().plugins.list().then(result => {
            if (cancelled || !result.success) {
                return;
            }
            setPluginNetwork(result.data.plugins
                .filter(plugin => (plugin.manifest.contributes?.network ?? []).length > 0)
                .map(plugin => ({
                    pluginId: plugin.manifest.id,
                    patterns: [...(plugin.manifest.contributes?.network ?? [])],
                })));
        });
        return () => {
            cancelled = true;
        };
    }, []);

    const setCrashPolicy = useCallback((next: string | number) => {
        void commitCrash(normalizeCrashConfiguration({ policy: next }));
    }, [commitCrash]);

    const setPreloadBehavior = useCallback((next: string | number) => {
        void commitPreload({ behavior: next as PreloadBehavior });
    }, [commitPreload]);

    /**
     * Move a track between the two modes.
     *
     * The advanced fields are written from what auto was already doing, so the first thing an
     * author sees after switching is the build they already had rather than whatever the defaults
     * happened to hold. Going back to auto writes nothing: the numbers are theirs now, and coming
     * back to advanced a second time must not silently replace them.
     */
    const commitCompressionMode = useCallback((
        track: AssetCompressionTrack,
        field: keyof AssetCompressionConfiguration,
        mode: AssetCompressionMode,
    ) => {
        const patch: Partial<AssetCompressionConfiguration> = mode === "advanced"
            ? { [field]: mode, ...advancedSeedForTrack(assetCompression, track) }
            : { [field]: mode };
        void commitAssetCompression(patch);
    }, [assetCompression, commitAssetCompression]);


    const compressionModeOptions: SelectOption[] = useMemo(
        () => ASSET_COMPRESSION_MODES.map(mode => ({
            value: mode,
            label: t(`project.compressionMode.${mode}`),
        })),
        [t],
    );

    const orientationOptions: SelectOption[] = useMemo(
        () => MOBILE_ORIENTATIONS.map(orientation => ({
            value: orientation,
            label: t(`project.settings.orientation.${orientation}`),
        })),
        [t],
    );

    const fitOptions: SelectOption[] = useMemo(
        () => MOBILE_VIEWPORT_FITS.map(value => ({
            value,
            label: t(`project.settings.stageFit.${value}`),
        })),
        [t],
    );

    const cropAnchorXOptions: SelectOption[] = useMemo(
        () => MOBILE_CROP_ANCHORS_X.map(value => ({
            value,
            label: t(`project.settings.cropAnchorX.${value}`),
        })),
        [t],
    );

    const preloadBehaviorOptions: SelectOption[] = useMemo(
        () => PRELOAD_BEHAVIORS.map(value => ({
            value,
            label: t(`project.settings.preloadBehavior.${value}` as TranslationKey),
            // Only the position an author is being steered away from carries one, which is what
            // makes it read as guidance rather than as a second column of labels.
            ...(value === "blocking"
                ? { secondaryLabel: t("project.settings.preloadBehaviorNote.blocking") }
                : {}),
        })),
        [t],
    );

    const crashPolicyOptions: SelectOption[] = useMemo(
        () => GAME_CRASH_POLICIES.map(value => ({
            value,
            label: t(`project.settings.crashPolicy.${value}`),
        })),
        [t],
    );

    const networkPolicyOptions: SelectOption[] = useMemo(
        () => NETWORK_ACCESS_POLICIES.map(value => ({
            value,
            label: t(`project.settings.networkPolicy.${value}` as TranslationKey),
        })),
        [t],
    );

    const cropAnchorYOptions: SelectOption[] = useMemo(
        () => MOBILE_CROP_ANCHORS_Y.map(value => ({
            value,
            label: t(`project.settings.cropAnchorY.${value}`),
        })),
        [t],
    );

    return (
        <div className="grid gap-3 [&>*]:min-w-0">
            <SettingsGroup
                title={t("project.group.security")}
                helpTopic="assetProtection"
                trailing={<HelpTrigger topic="assetProtection" />}
            >
                <SettingStack
                    title={t("project.settings.networkPolicyTitle")}
                    description={t(`project.settings.networkPolicyDetail.${network.policy}` as TranslationKey)}
                    hint={t("project.settings.networkPolicyWebHint")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <Select
                        size="sm"
                        fullWidth
                        portalMenu
                        className="min-w-0"
                        value={network.policy}
                        options={networkPolicyOptions}
                        disabled={freeze.writes().disabled}
                        ariaLabel={t("project.settings.networkPolicyTitle")}
                        onChange={setNetworkPolicy}
                    />
                </SettingStack>
                {/* The matching rules sit on the hint beside the title, where an author reads them
                    while typing a row; the fuller answer is the `networkAllowlist` topic on F1. */}
                {network.policy === NETWORK_POLICY_ALLOWLIST ? (
                    <SettingStack
                        title={t("project.settings.networkAllowlist.title")}
                        description={t("project.settings.networkAllowlist.description")}
                        hint={t("project.settings.networkAllowlist.matchHint")}
                        helpTopic="networkAllowlist"
                    >
                        <NetworkAllowlistField
                            entries={network.allowlist}
                            pluginEntries={pluginNetwork}
                            disabled={false}
                            onCommit={commitAllowlist}
                        />
                    </SettingStack>
                ) : null}
                <SettingRow
                    title={t("project.settings.encryptAssetsTitle")}
                    description={t("project.settings.encryptAssetsDescription")}
                    hint={t("project.settings.encryptAssetsWebHint")}
                    checked={security.encryptAssets}
                    onChange={value => void commitSecurity({ encryptAssets: value })}
                />
            </SettingsGroup>

            {/* Next to Security rather than after Optimization: both are about whether what ships can
                be trusted, and the two questions read as one block. It renders its own SettingsGroup,
                so it is a direct child of this grid - which is what the hairline between parts keys
                off (see SettingsGroup). */}
            <ProjectSigningSection {...props} />

            {/* One kind of decision, asked once per track, and the steps that cannot cost the
                author anything are not on this page at all: a build applies those to every target
                on its own. What is left is what only the author can answer, and it answers for
                every package the build produces rather than for a platform.

                A part per track rather than one part with nine rows in it. The material is what
                an author is deciding about, so it is what the headings name, and the mode belongs
                on the heading row because it decides what the rows underneath it are - auto is
                one scale that means the same thing everywhere, advanced is the parameters it maps
                to. The two are never shown at once: they are two ways of saying the same thing,
                and a panel showing both would be asking which one counts. See
                @shared/types/assetCompression.

                No line under any of the three headings explaining the dropdown. It would be the
                same sentence three times on one page, and what it would say is already on the two
                options and on every row they reveal.

                Written out three times rather than looped: the parts differ only in which fields
                they read, but a loop would have to build its own translation keys, and a key
                assembled at runtime is one the parity test cannot see. */}
            <SettingsGroup
                title={t("project.group.imageCompression")}
                helpTopic="assetCompression"
                trailing={<>
                    <HelpTrigger topic="assetCompression" />
                    <Select
                        options={compressionModeOptions}
                        value={assetCompression.imageMode}
                        disabled={freeze.writes(
                            !assetCompression.compressImages,
                        ).disabled}
                        onChange={value => commitCompressionMode(
                            "images",
                            "imageMode",
                            value as AssetCompressionMode,
                        )}
                        size="sm"
                        fullWidth
                        portalMenu
                        className={HEADING_SELECT_CLASS}
                        ariaLabel={t("project.settings.imageModeTitle")}
                    />
                </>}
            >
                <SettingRow
                    title={t("project.settings.compressImagesTitle")}
                    description={t("project.settings.compressImagesDescription")}
                    checked={assetCompression.compressImages}
                    onChange={value => void commitAssetCompression({ compressImages: value })}
                />
                {assetCompression.imageMode === "auto" ? (
                    <>
                <SettingShell
                    title={t("project.settings.imageQualityTitle")}
                    description={t("project.settings.imageQualityDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.imageQuality}
                        min={ASSET_QUALITY_MIN}
                        max={ASSET_QUALITY_MAX}
                        disabled={freeze.writes(!assetCompression.compressImages).disabled}
                        ariaLabel={t("project.settings.imageQualityTitle")}
                        onCommit={value => void commitAssetCompression({ imageQuality: value })}
                    />
                </SettingShell>
                    </>
                ) : (
                    <>
                <SettingShell
                    title={t("project.settings.imageWebpQualityTitle")}
                    description={t("project.settings.imageWebpQualityDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.imageWebpQuality}
                        min={ASSET_QUALITY_MIN}
                        max={ASSET_QUALITY_MAX}
                        disabled={freeze.writes(!assetCompression.compressImages).disabled}
                        ariaLabel={t("project.settings.imageWebpQualityTitle")}
                        onCommit={value => void commitAssetCompression({ imageWebpQuality: value })}
                    />
                </SettingShell>
                <SettingShell
                    title={t("project.settings.imageMaxDimensionTitle")}
                    description={t("project.settings.imageMaxDimensionDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.imageMaxDimension}
                        min={0}
                        max={DIMENSION_CAP_MAX}
                        disabled={freeze.writes(!assetCompression.compressImages).disabled}
                        ariaLabel={t("project.settings.imageMaxDimensionTitle")}
                        onCommit={value => void commitAssetCompression({ imageMaxDimension: value })}
                    />
                </SettingShell>
                    </>
                )}
            </SettingsGroup>
            <SettingsGroup
                title={t("project.group.audioCompression")}
                helpTopic="assetCompression"
                trailing={<>
                    <HelpTrigger topic="assetCompression" />
                    <Select
                        options={compressionModeOptions}
                        value={assetCompression.audioMode}
                        disabled={freeze.writes(
                            !assetCompression.compressAudio,
                        ).disabled}
                        onChange={value => commitCompressionMode(
                            "audio",
                            "audioMode",
                            value as AssetCompressionMode,
                        )}
                        size="sm"
                        fullWidth
                        portalMenu
                        className={HEADING_SELECT_CLASS}
                        ariaLabel={t("project.settings.audioModeTitle")}
                    />
                </>}
            >
                <SettingRow
                    title={t("project.settings.compressAudioTitle")}
                    description={t("project.settings.compressAudioDescription")}
                    checked={assetCompression.compressAudio}
                    onChange={value => void commitAssetCompression({ compressAudio: value })}
                />
                {assetCompression.audioMode === "auto" ? (
                    <>
                <SettingShell
                    title={t("project.settings.audioQualityTitle")}
                    description={t("project.settings.audioQualityDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.audioQuality}
                        min={ASSET_QUALITY_MIN}
                        max={ASSET_QUALITY_MAX}
                        disabled={freeze.writes(!assetCompression.compressAudio).disabled}
                        ariaLabel={t("project.settings.audioQualityTitle")}
                        onCommit={value => void commitAssetCompression({ audioQuality: value })}
                    />
                </SettingShell>
                    </>
                ) : (
                    <>
                <SettingShell
                    title={t("project.settings.audioBitrateKbpsTitle")}
                    description={t("project.settings.audioBitrateKbpsDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.audioBitrateKbps}
                        min={AUDIO_BITRATE_KBPS_MIN}
                        max={AUDIO_BITRATE_KBPS_MAX}
                        disabled={freeze.writes(!assetCompression.compressAudio).disabled}
                        ariaLabel={t("project.settings.audioBitrateKbpsTitle")}
                        onCommit={value => void commitAssetCompression({ audioBitrateKbps: value })}
                    />
                </SettingShell>
                <SettingShell
                    title={t("project.settings.audioSampleRateHzTitle")}
                    description={t("project.settings.audioSampleRateHzDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.audioSampleRateHz}
                        min={0}
                        max={AUDIO_SAMPLE_RATE_MAX}
                        disabled={freeze.writes(!assetCompression.compressAudio).disabled}
                        ariaLabel={t("project.settings.audioSampleRateHzTitle")}
                        onCommit={value => void commitAssetCompression({ audioSampleRateHz: value })}
                    />
                </SettingShell>
                    </>
                )}
            </SettingsGroup>
            <SettingsGroup
                title={t("project.group.videoCompression")}
                helpTopic="assetCompression"
                trailing={<>
                    <HelpTrigger topic="assetCompression" />
                    <Select
                        options={compressionModeOptions}
                        value={assetCompression.videoMode}
                        disabled={freeze.writes(
                            !assetCompression.compressVideo,
                        ).disabled}
                        onChange={value => commitCompressionMode(
                            "video",
                            "videoMode",
                            value as AssetCompressionMode,
                        )}
                        size="sm"
                        fullWidth
                        portalMenu
                        className={HEADING_SELECT_CLASS}
                        ariaLabel={t("project.settings.videoModeTitle")}
                    />
                </>}
            >
                <SettingRow
                    title={t("project.settings.compressVideoTitle")}
                    description={t("project.settings.compressVideoDescription")}
                    checked={assetCompression.compressVideo}
                    onChange={value => void commitAssetCompression({ compressVideo: value })}
                />
                {assetCompression.videoMode === "auto" ? (
                    <>
                <SettingShell
                    title={t("project.settings.videoQualityTitle")}
                    description={t("project.settings.videoQualityDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.videoQuality}
                        min={ASSET_QUALITY_MIN}
                        max={ASSET_QUALITY_MAX}
                        disabled={freeze.writes(!assetCompression.compressVideo).disabled}
                        ariaLabel={t("project.settings.videoQualityTitle")}
                        onCommit={value => void commitAssetCompression({ videoQuality: value })}
                    />
                </SettingShell>
                    </>
                ) : (
                    <>
                <SettingShell
                    title={t("project.settings.videoCrfTitle")}
                    description={t("project.settings.videoCrfDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.videoCrf}
                        min={VIDEO_CRF_MIN}
                        max={VIDEO_CRF_MAX}
                        disabled={freeze.writes(!assetCompression.compressVideo).disabled}
                        ariaLabel={t("project.settings.videoCrfTitle")}
                        onCommit={value => void commitAssetCompression({ videoCrf: value })}
                    />
                </SettingShell>
                <SettingShell
                    title={t("project.settings.videoMaxHeightTitle")}
                    description={t("project.settings.videoMaxHeightDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <NumberField
                        value={assetCompression.videoMaxHeight}
                        min={0}
                        max={DIMENSION_CAP_MAX}
                        disabled={freeze.writes(!assetCompression.compressVideo).disabled}
                        ariaLabel={t("project.settings.videoMaxHeightTitle")}
                        onCommit={value => void commitAssetCompression({ videoMaxHeight: value })}
                    />
                </SettingShell>
                    </>
                )}
            </SettingsGroup>

            {/* Beside Crashes rather than with the compression groups above: both are about what a
                player meets while the game is running, and neither changes what the package holds. */}
            <SettingsGroup title={t("project.group.loading")}>
                <SettingStack
                    title={t("project.settings.preloadBehaviorTitle")}
                    description={t(`project.settings.preloadBehaviorDetail.${preload.behavior}` as TranslationKey)}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <Select
                        size="sm"
                        fullWidth
                        portalMenu
                        className="min-w-0"
                        options={preloadBehaviorOptions}
                        value={preload.behavior}
                        disabled={freeze.writes().disabled}
                        onChange={setPreloadBehavior}
                        ariaLabel={t("project.settings.preloadBehaviorTitle")}
                    />
                </SettingStack>
            </SettingsGroup>

            {/* The one part of this page a player can end up looking at, so it gets a heading of
                its own rather than being filed under Security because a stack trace is sensitive.
                What is being chosen is who the build is for, not how much to hide. */}
            <SettingsGroup title={t("project.group.crash")}>
                <SettingStack
                    title={t("project.settings.crashPolicyTitle")}
                    description={t("project.settings.crashPolicyDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <Select
                        size="sm"
                        fullWidth
                        portalMenu
                        className="min-w-0"
                        options={crashPolicyOptions}
                        value={crash.policy}
                        disabled={freeze.writes().disabled}
                        onChange={setCrashPolicy}
                        ariaLabel={t("project.settings.crashPolicyTitle")}
                    />
                </SettingStack>
            </SettingsGroup>

            {/* Directly above Mobile, whose screen fit decides whether there are bars at all: a phone
                set to crop has none, and every other screen of another shape shows these. */}
            <ProjectLetterboxSection {...props} />

            {/* Neither security nor size, and a heading of its own rather than filed under whichever
                of the two it is closer to. The phone-only questions land here. */}
            <SettingsGroup title={t("project.group.mobile")}>
                <SettingStack
                    title={t("project.settings.orientationTitle")}
                    description={t("project.settings.orientationDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <Select
                        options={orientationOptions}
                        value={mobile.orientation}
                        disabled={freeze.writes().disabled}
                        onChange={value => void commitMobile({ orientation: value as MobileOrientation })}
                        size="sm"
                        fullWidth
                        portalMenu
                        className="min-w-0"
                        ariaLabel={t("project.settings.orientationTitle")}
                    />
                </SettingStack>
                <SettingStack
                    title={t("project.settings.stageFitTitle")}
                    description={t("project.settings.stageFitDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <Select
                        options={fitOptions}
                        value={mobile.fit}
                        disabled={freeze.writes().disabled}
                        onChange={value => void commitMobile({ fit: value as MobileViewportFit })}
                        size="sm"
                        fullWidth
                        portalMenu
                        className="min-w-0"
                        ariaLabel={t("project.settings.stageFitTitle")}
                    />
                </SettingStack>
                {/* Only under `cover`: with letterboxing nothing is cropped, so an anchor here would be
                    a control that cannot do anything — the failure mode this feature already had once.
                    Two rows rather than one because exactly one axis overflows and which one depends
                    on the handset: a phone in landscape crops vertically, a 4:3 tablet horizontally. */}
                {mobile.fit === "cover" ? (
                    <>
                        <SettingStack
                            title={t("project.settings.cropAnchorYTitle")}
                            description={t("project.settings.cropAnchorYDescription")}
                            tooltip={freeze.writes()["data-tip"]}
                        >
                            <Select
                                options={cropAnchorYOptions}
                                value={mobile.cropAnchorY}
                                disabled={freeze.writes().disabled}
                                onChange={value => void commitMobile({ cropAnchorY: value as MobileCropAnchorY })}
                                size="sm"
                                fullWidth
                                portalMenu
                                className="min-w-0"
                                ariaLabel={t("project.settings.cropAnchorYTitle")}
                            />
                        </SettingStack>
                        <SettingStack
                            title={t("project.settings.cropAnchorXTitle")}
                            description={t("project.settings.cropAnchorXDescription")}
                            tooltip={freeze.writes()["data-tip"]}
                        >
                            <Select
                                options={cropAnchorXOptions}
                                value={mobile.cropAnchorX}
                                disabled={freeze.writes().disabled}
                                onChange={value => void commitMobile({ cropAnchorX: value as MobileCropAnchorX })}
                                size="sm"
                                fullWidth
                                portalMenu
                                className="min-w-0"
                                ariaLabel={t("project.settings.cropAnchorXTitle")}
                            />
                        </SettingStack>
                    </>
                ) : null}
            </SettingsGroup>

            {/* What a NarraLeaf Player export is called on a player's machine. Separate from the
                phone group: this is the export identity, and a desktop-only project still has one. */}
            <SettingsGroup
                title={t("project.group.player")}
                description={t("project.settings.playerDescription")}
                startsFolded={!usesPlayer}
                helpTopic="playerExport"
                trailing={<HelpTrigger topic="playerExport" />}
            >
                <SettingStack
                    title={t("project.settings.publisherTitle")}
                    description={t("project.settings.publisherDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <EnhancedInput
                        value={publisherDraft}
                        onChange={setPublisherDraft}
                        onFocus={() => {
                            publisherFocused.current = true;
                        }}
                        onBlur={commitPublisher}
                        onKeyDown={event => {
                            if (event.key === "Enter") {
                                event.currentTarget.blur();
                            }
                            if (event.key === "Escape") {
                                publisherAbandoning.current = true;
                                event.currentTarget.blur();
                            }
                        }}
                        disabled={freeze.writes().disabled}
                        size="sm"
                        placeholder={t("project.settings.publisherPlaceholder")}
                    />
                    <span className="text-2xs text-fg-subtle">
                        {t("project.settings.playerGameIdPreview", { gameId: playerGameIdPreview })}
                    </span>
                    {derivePlayerPublisher({
                        publisherId: publisherDraft,
                        author: config.metadata?.author ?? "",
                    }) ? null : (
                        <span className="text-2xs text-warning">{t("project.settings.publisherMissing")}</span>
                    )}
                </SettingStack>

                <SettingStack
                    title={t("project.settings.playerWideTileTitle")}
                    description={t("project.settings.playerWideTileDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            className="grid h-14 w-28 place-items-center overflow-hidden rounded-md border border-dashed border-edge-strong bg-fill-subtle transition-colors hover:border-primary"
                            onClick={() => void importTile("wide")}
                            disabled={freeze.writes().disabled}
                            aria-label={t("project.settings.playerWideTileTitle")}
                        >
                            {tileBusy === "wide"
                                ? <Loader2 className="h-4 w-4 animate-spin text-fg-subtle" />
                                : tilePreviews.wide
                                    ? <img src={tilePreviews.wide} alt="" className="h-full w-full object-cover" />
                                    : <ImageIcon className="h-4 w-4 text-fg-subtle" />}
                        </button>
                        <div className="flex items-center gap-2">
                            <Button
                                size="sm"
                                onClick={() => void importTile("wide")}
                                disabled={freeze.writes().disabled}
                            >
                                {player.tiles?.wide
                                    ? t("project.settings.playerTileReplace")
                                    : t("project.settings.playerTileChoose")}
                            </Button>
                            {player.tiles?.wide ? (
                                <IconButton
                                    size="sm"
                                    variant="ghost"
                                    aria-label={t("project.settings.playerTileRemove")}
                                    onClick={() => void removeTile("wide")}
                                    disabled={freeze.writes().disabled}
                                >
                                    <X className="h-3.5 w-3.5" />
                                </IconButton>
                            ) : null}
                        </div>
                    </div>
                </SettingStack>

                <SettingStack
                    title={t("project.settings.playerLargeTileTitle")}
                    description={t("project.settings.playerLargeTileDescription")}
                    tooltip={freeze.writes()["data-tip"]}
                >
                    <div className="flex items-center gap-3">
                        <button
                            type="button"
                            className="grid h-14 w-20 place-items-center overflow-hidden rounded-md border border-dashed border-edge-strong bg-fill-subtle transition-colors hover:border-primary"
                            onClick={() => void importTile("large")}
                            disabled={freeze.writes().disabled}
                            aria-label={t("project.settings.playerLargeTileTitle")}
                        >
                            {tileBusy === "large"
                                ? <Loader2 className="h-4 w-4 animate-spin text-fg-subtle" />
                                : tilePreviews.large
                                    ? <img src={tilePreviews.large} alt="" className="h-full w-full object-cover" />
                                    : <ImageIcon className="h-4 w-4 text-fg-subtle" />}
                        </button>
                        <div className="flex items-center gap-2">
                            <Button
                                size="sm"
                                onClick={() => void importTile("large")}
                                disabled={freeze.writes().disabled}
                            >
                                {player.tiles?.large
                                    ? t("project.settings.playerTileReplace")
                                    : t("project.settings.playerTileChoose")}
                            </Button>
                            {player.tiles?.large ? (
                                <IconButton
                                    size="sm"
                                    variant="ghost"
                                    aria-label={t("project.settings.playerTileRemove")}
                                    onClick={() => void removeTile("large")}
                                    disabled={freeze.writes().disabled}
                                >
                                    <X className="h-3.5 w-3.5" />
                                </IconButton>
                            ) : null}
                        </div>
                    </div>
                </SettingStack>

                <SettingRow
                    title={t("project.settings.quickStartTitle")}
                    description={t("project.settings.quickStartDescription")}
                    checked={player.allowQuickStart}
                    onChange={next => void commitPlayer({ allowQuickStart: next })}
                />
            </SettingsGroup>
        </div>
    );
}

