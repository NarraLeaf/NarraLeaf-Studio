import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BuildPreflightSection, GameBuildFormat, GameBuildPlatform } from "@shared/types/gameBuild";
import type { PlatformGaps } from "@/lib/lint/rules/portability";
import { AssetType } from "@/lib/workspace/services/assets/assetTypes";
import type { SigningCredential } from "@shared/types/signing";
import { APP_TAG_ID_RELEASE, RELEASE_APP_TAG, resolveAppTagIdentity, type ProjectAppTag } from "@shared/types/appTag";
import type { PluginBuildConfigFieldContribution } from "@shared/types/plugins";
import type { PluginBuildConfigDeclaringPlugin } from "@shared/utils/pluginBuildConfig";
import { resolveDependencies } from "@shared/utils/resolveDependencies";
import type { AppTagService } from "@/lib/workspace/services/appTag/AppTagService";
import type { ProjectDependencyResolution, ProjectDependencyTable } from "@shared/types/pluginDependencies";
import {
    buildPluginEntries,
    BuildDialogContent,
    ContentSection,
    OutputSection,
    type BuildDialogInfo,
    type BuildPluginEntry,
} from "./BuildDialog";
import { build as enBuild } from "@shared/i18n/catalog/en/build";
import {
    BUILD_DIALOG_PAGES,
    BUILD_DIALOG_SECTIONS,
    initialDialogState,
    OFFERED_FORMATS,
    togglePlatform,
} from "./buildDialogState";
import { SigningSection, SigningSummary } from "./BuildSigningSection";

/**
 * Guards the things about the Signing section that cannot be seen from its own
 * file: that the dialog's rail actually shows it, that the editable rows the
 * project panel hosts appear one per signable platform, and that the dialog's
 * read-only mirror reports the same selection without claiming anything the
 * vault has not answered for yet.
 *
 * Rendered with `renderToStaticMarkup`, so effects never run - what is being
 * checked is the shape each takes before it has heard from the vault, which is
 * also the first thing an author sees.
 */

/**
 * Every section a preflight finding can name. Written as a total record so the
 * union growing breaks this file at compile time, and the assertion below then
 * fails until the rail grows with it - which is the failure that shipped once
 * already: `signing` findings existed with no section to render them in.
 */
const EVERY_SECTION: Record<BuildPreflightSection, true> = {
    targets: true,
    identity: true,
    content: true,
    plugins: true,
    signing: true,
    output: true,
};

const noop = () => undefined;
const neverRemoves = async (_credential: SigningCredential) => false;

/** A project called "My Game", with only the release variant and no plugin asking for anything. */
const info: BuildDialogInfo = {
    dlcs: [],
    player: { publisherId: "", author: "" },
    hostPlatform: "macos",
    hostArch: "arm64",
    productName: "My Game",
    appId: "com.example.game",
    appTags: [RELEASE_APP_TAG],
    baseIdentity: { displayName: "My Game", identifier: "com.example.game", version: "1.0.0" },
    configurablePlugins: [],
    locales: [],
    defaultOutputDir: "/tmp/dist",
    electronMirror: "",
};

const DEMO_TAG: ProjectAppTag = { id: "tag-demo", name: "Demo", overrides: {} };

const withVariant: BuildDialogInfo = { ...info, appTags: [RELEASE_APP_TAG, DEMO_TAG] };

describe("the build dialog's rail", () => {
    it("has a section for every section a finding can name", () => {
        expect([...BUILD_DIALOG_SECTIONS].sort()).toEqual(Object.keys(EVERY_SECTION).sort());
    });

    it("keeps Output last, so the footer's Build button is the end of the walk", () => {
        expect(BUILD_DIALOG_SECTIONS[BUILD_DIALOG_SECTIONS.length - 1]).toBe("output");
    });

    /**
     * The variant page is a page and not a section, and it comes first. A finding filed against it
     * would render nowhere for a project that has only the release variant, which is the project the
     * page is hidden for.
     */
    it("is the sections with the variant page in front of them", () => {
        expect(BUILD_DIALOG_PAGES).toEqual(["variant", ...BUILD_DIALOG_SECTIONS]);
        expect(Object.keys(EVERY_SECTION)).not.toContain("variant");
    });
});

/**
 * The targets section renders one pill per offered format, straight off
 * OFFERED_FORMATS and labelled by `build.format.<format>`. That indirection is
 * what makes a new format cheap and also what makes it silent: a format added
 * to the table with no label renders an untranslated key in the dialog, and
 * nothing else in the suite would notice.
 */
describe("the targets section's format pills", () => {
    it("offers Android both of its packages, with the APK first, and the editable project", () => {
        // Two packages plus one source project: same platform, same identity,
        // but the project is not a package and needs no signing credential.
        expect(OFFERED_FORMATS.android).toEqual(["apk", "aab", "android-project"]);
    });

    it("has a label for every format any platform offers", () => {
        for (const [platform, formats] of Object.entries(OFFERED_FORMATS)) {
            for (const format of formats) {
                expect(enBuild.format[format], `build.format.${format} is missing (offered by ${platform})`)
                    .toBeTruthy();
            }
        }
    });

    it("starts Android on the APK alone, so the AAB is a deliberate choice", () => {
        // Both formats mean a second container built from the same payload; the
        // preflight warning is what points a publishing author at the AAB.
        const state = togglePlatform(initialDialogState(null, "windows", "x64"), "android", true);
        expect([...state.formats.android]).toEqual(["apk"]);
    });
});

describe("SigningSection", () => {
    it("shows one row per signable target in the selection", () => {
        const markup = renderToStaticMarkup(
            <SigningSection
                platforms={["windows", "android"]}
                signing={{}}
                onChange={noop}
                onRemove={neverRemoves}
            />,
        );

        expect(markup).toContain("Windows");
        expect(markup).toContain("Android");
        // macOS signing is a later batch and must not offer a row; Linux and iOS
        // are signable but were not selected here.
        expect(markup).not.toContain("macOS");
        expect(markup).not.toContain("Linux");
        expect(markup).not.toContain("iOS");
    });

    it("says so when nothing selected can be signed", () => {
        const markup = renderToStaticMarkup(
            <SigningSection platforms={[]} signing={{}} onChange={noop} onRemove={neverRemoves} />,
        );

        expect(markup).toContain("Select a target that can be signed.");
    });

    it("renders the section's findings underneath the rows", () => {
        const markup = renderToStaticMarkup(
            <SigningSection platforms={["linux"]} signing={{}} onChange={noop} onRemove={neverRemoves}>
                <p>a finding</p>
            </SigningSection>,
        );

        expect(markup).toContain("a finding");
    });
});

/**
 * The dialog's half: a last look, not a second place to change things.
 *
 * The picker and the import form live in Project ▸ Settings now, so what a regression could take
 * away here is the reporting - and one specific lie. `signing.list()` has not answered during a
 * static render, so an id that IS on this machine still resolves to nothing; saying "Missing on this
 * machine" at that moment would be a warning that appears on every open and then withdraws itself.
 */
describe("SigningSummary", () => {
    it("names what signs each target, and says so where nothing is chosen", () => {
        const markup = renderToStaticMarkup(
            <SigningSummary platforms={["windows", "android"]} signing={{}} />,
        );

        expect(markup).toContain("Windows");
        expect(markup).toContain("Android");
        expect(markup).toContain("Not signed");
        expect(markup).not.toContain("macOS");
    });

    it("offers no control: choosing and importing are the panel's, not the dialog's", () => {
        const markup = renderToStaticMarkup(
            <SigningSummary platforms={["windows"]} signing={{ windows: "cred-1" }} />,
        );

        expect(markup).not.toContain("<select");
        expect(markup).not.toContain("Import");
    });

    it("does not call a credential missing before the vault has answered", () => {
        const markup = renderToStaticMarkup(
            <SigningSummary platforms={["windows"]} signing={{ windows: "cred-1" }} />,
        );

        expect(markup).not.toContain("Missing on this machine");
    });

    it("says so when nothing selected can be signed", () => {
        const markup = renderToStaticMarkup(<SigningSummary platforms={[]} signing={{}} />);

        expect(markup).toContain("Select a target that can be signed.");
    });

    it("renders the findings and the jump back to the panel underneath the rows", () => {
        const markup = renderToStaticMarkup(
            <SigningSummary platforms={["linux"]} signing={{}}>
                <p>a finding</p>
            </SigningSummary>,
        );

        expect(markup).toContain("a finding");
    });
});

describe("buildPluginEntries", () => {
    const table: ProjectDependencyTable = {
        schemaVersion: 1,
        plugins: [
            { id: "narraleaf.gallery", name: "Gallery", builtIn: true, authoredVersion: "1.2.0", hard: true, usedBy: {} },
            { id: "someone.unnamed", builtIn: false, authoredVersion: "0.4.1", hard: true, usedBy: {} },
        ],
    };

    it("prefers the resolution, which is the only thing that knows the plugin is unusable here", () => {
        const resolution: ProjectDependencyResolution = {
            entries: [{
                dependency: table.plugins[0],
                installedVersion: "2.0.0",
                status: "incompatible",
                suppressed: true,
            }],
            suppressedPluginIds: ["narraleaf.gallery"],
            overall: "blocked",
        };

        expect(buildPluginEntries(resolution, table, [])).toEqual([{
            id: "narraleaf.gallery",
            label: "Gallery",
            version: "1.2.0",
            status: "incompatible",
            suppressed: true,
        }]);
    });

    it("carries the installed plugin's name translations for the row to apply", () => {
        const localized = { zh: { name: "画廊" } };
        const resolution: ProjectDependencyResolution = {
            entries: [{
                dependency: table.plugins[0],
                installedVersion: "1.2.0",
                installedLocalized: localized,
                status: "satisfied",
                suppressed: false,
            }],
            suppressedPluginIds: [],
            overall: "ok",
        };

        const [entry] = buildPluginEntries(resolution, table, []);
        expect(entry.label).toBe("Gallery");
        expect(entry.localized).toEqual(localized);
    });

    it("still names what ships before the first resolve, without claiming a status", () => {
        expect(buildPluginEntries(null, table, [])).toEqual([
            { id: "narraleaf.gallery", label: "Gallery", version: "1.2.0" },
            // No recorded name - the id is what is left to call it, and it beats an empty row.
            { id: "someone.unnamed", label: "someone.unnamed", version: "0.4.1" },
        ]);
    });

    it("is empty rather than undefined when the project has no plugin table at all", () => {
        expect(buildPluginEntries(null, null, [])).toEqual([]);
        expect(buildPluginEntries(null, undefined, [])).toEqual([]);
    });

    it("leaves out what the build does not package: an editor-only plugin, and one only data is kept for", () => {
        const dependency = (id: string, hard: boolean) => ({ id, builtIn: false, authoredVersion: "1.0.0", hard, usedBy: {} });
        const used: ProjectDependencyTable = {
            schemaVersion: 1,
            plugins: [dependency("a.game", true), dependency("a.editor", true), dependency("a.data", false), dependency("a.gone", true)],
        };
        const installed = [
            { pluginId: "a.game", manifest: { entries: { studio: "main.js", runtime: "runtime.js" } } },
            { pluginId: "a.editor", manifest: { entries: { studio: "main.js" } } },
            { pluginId: "a.data", manifest: { entries: { studio: "main.js", runtime: "runtime.js" } } },
        ];
        const resolution = resolveDependencies(used, installed.map(plugin => ({ id: plugin.pluginId, version: "1.0.0", enabled: true })));
        const shown = [["a.game", false], ["a.gone", true]];
        expect(buildPluginEntries(resolution, used, installed).map(entry => [entry.id, entry.suppressed])).toEqual(shown);
        expect(buildPluginEntries(null, used, installed).map(entry => entry.id)).toEqual(["a.game", "a.gone"]);
    });
});

describe("the signing page's target selection", () => {
    function renderSigning(selected: Partial<Record<GameBuildPlatform, GameBuildFormat[]>>): string {
        const base = initialDialogState(null, "windows", "x64");
        const formats = { ...base.formats };
        for (const platform of Object.keys(formats) as GameBuildPlatform[]) {
            formats[platform] = new Set(selected[platform] ?? []);
        }
        return renderToStaticMarkup(
            <BuildDialogContent
                info={info}
                initialState={{ ...base, formats }}
                initialPage="signing"
                copyright=""
                signing={{ android: "cred-android", linux: "cred-gpg" }}
                initialContent={{ encryptAssets: false, networkPolicy: "off" as const }}
                initialPlugins={[]}
                appTagService={null}
                loadStoryUsage={null}
                loadPlatformGaps={null}
                onChange={noop}
                onPersistContent={async () => undefined}
                onRescanPlugins={async () => []}
                onEditIdentity={noop}
                onEditSigning={noop}
                onCommit={noop}
                onCancel={noop}
                runPreflight={async () => []}
            />,
        );
    }

    it("hides Android signing for a project-only export while keeping the folder GPG row", () => {
        const markup = renderSigning({ android: ["android-project"] });

        expect(markup).not.toContain("Android");
        expect(markup).not.toContain("Select a target that can be signed.");
        expect(markup).toContain("Detached signatures");
    });

    it("restores Android and GPG rows once an APK is also selected", () => {
        for (const formats of [["apk"], ["android-project", "apk"]] as GameBuildFormat[][]) {
            const markup = renderSigning({ android: formats });
            expect(markup).toContain("Android");
            expect(markup).toContain("Detached signatures");
        }
    });
});

/**
 * The Content section's whole point is that these are controls now, not sentences: an author who
 * disagrees with what it says changes it here rather than closing the dialog and crossing the
 * workspace. So what is asserted is that the switches exist, carry the current setting, and go
 * read-only with the workspace - the three things a regression would silently take away.
 */
describe("ContentSection", () => {
    const desktopOnly = initialDialogState(null, "macos", "arm64");
    const noop = () => undefined;

    const render = (
        overrides: Partial<Parameters<typeof ContentSection>[0]> = {},
    ) => renderToStaticMarkup(
        <ContentSection
            info={info}
            state={desktopOnly}
            content={{ encryptAssets: false, networkPolicy: "off" as const }}
            plugins={[]}
            saving={null}
            rescanning={false}
            findings={[]}
            onContentChange={noop}
            onRescanPlugins={noop}
            {...overrides}
        />,
    );

    beforeEach(() => {
        frozen = false;
    });

    it("offers a control per setting, reporting what the project currently says", () => {
        const markup = render({ content: { encryptAssets: true, networkPolicy: "off" as const } });

        expect(markup).toContain('aria-label="Asset protection"');
        expect(markup).toContain('aria-label="Network policy"');
        // The consequence line follows the control, so the two never disagree.
        expect(markup).toContain("Assets are encrypted in desktop builds.");
        expect(markup).toContain("The packaged game refuses every HTTP and HTTPS request.");
    });

    it("names the chosen position on the chooser, and its consequence underneath", () => {
        // Three positions rather than a switch, so the pair has to stay in step for each of them.
        const listed = render({ content: { encryptAssets: false, networkPolicy: "allowlist" as const } });
        expect(listed).toContain("Allowlist");
        expect(listed).toContain("The packaged game reaches only the addresses on the project allowlist.");

        const wide = render({ content: { encryptAssets: false, networkPolicy: "any" as const } });
        expect(wide).toContain("The packaged game can reach any address over HTTP or HTTPS.");
    });

    it("switches off with the workspace rather than offering a write that cannot happen", () => {
        frozen = true;
        const markup = render();

        // Every control in the section, switches and Rescan alike.
        expect([...markup.matchAll(/disabled=""/g)]).toHaveLength(3);
    });

    it("says a plugin is unusable here, which the read-only version left out", () => {
        const plugins: BuildPluginEntry[] = [
            { id: "a.fine", label: "Fine", version: "1.0.0", status: "satisfied", suppressed: false },
            { id: "b.broken", label: "Broken", version: "1.0.0", status: "incompatible", suppressed: true },
        ];
        const markup = render({ plugins });

        expect(markup).toContain("Fine 1.0.0");
        expect(markup).toContain("Broken 1.0.0");
        // Suppression outranks the status word: "incompatible" is why, being withheld from this
        // project is what it costs. Not "Disabled", which is the word for the author's own switch.
        expect(markup).toContain(">Off for this project<");
        expect(markup).not.toContain(">Disabled<");
        // A word beside every row would hide the one row that needs it.
        expect(markup).not.toContain("Ready");
    });

    it("says a plugin ships that the author switched off, which reads as ready otherwise", () => {
        const plugins: BuildPluginEntry[] = [
            { id: "a.off", label: "Off", version: "1.0.0", status: "satisfied", suppressed: false, installedEnabled: false },
        ];

        expect(render({ plugins })).toContain(">Disabled<");
    });

    it("raises the web caveat only for a selection that includes the web export", () => {
        const notice = "Asset encryption and the HTTP restriction do not apply to it.";

        expect(render()).not.toContain(notice);
        expect(render({ state: togglePlatform(desktopOnly, "web", true) })).toContain(notice);
    });

    it("names the media the ticked platforms cannot play, before any build of them", () => {
        const asset = (name: string, type = AssetType.Audio) => ({ id: name, type, name, meta: {}, tags: [] });
        const songs = ["a.ogg", "b.ogg", "c.ogg", "d.ogg"].map(name => asset(name));
        const gaps = (platforms: GameBuildPlatform[], assets = songs): PlatformGaps => ({
            media: assets.map(entry => ({ asset: entry, platforms, gap: "someSafari" })),
            overlays: [],
        });

        expect(render()).not.toContain("Safari");
        expect(render({ platformGaps: gaps(["web"], songs.slice(0, 1)) }))
            .toContain("a.ogg does not play in some versions of Safari (Web).");
        // The first few by name and the rest by the count: this is a line in a dialog, not a report.
        expect(render({ platformGaps: gaps(["web", "ios"]) }))
            .toContain("4 files do not play in some versions of Safari (Web, iOS): a.ogg, b.ogg, c.ogg…");
        const clip = { asset: asset("cut.ogv", AssetType.Video), platforms: ["windows" as const], gap: "never" as const };
        expect(render({ platformGaps: { media: [clip], overlays: [] } }))
            .toContain("cut.ogv does not play on Windows.");
    });

    it("names the overlays Safari draws opaque, each clip once however many rows play it", () => {
        const row = (name: string) => ({
            asset: { id: name, type: AssetType.Video, name, meta: {}, tags: [] },
            platforms: ["ios" as const, "web" as const],
        });
        const gaps = (...names: string[]) => ({ media: [], overlays: names.map(row) }) as unknown as PlatformGaps;

        expect(render({ platformGaps: gaps("petals.webm", "petals.webm") }))
            .toContain("petals.webm loses its transparency in Safari and covers the stage (Web, iOS).");
        expect(render({ platformGaps: gaps("petals.webm", "rain.webm") }))
            .toContain("2 overlay clips lose their transparency in Safari and cover the stage (Web, iOS): petals.webm, rain.webm");
    });

    describe("the notice that this build will not accept patches", () => {
        const missingKey = [{ code: "distribution-key-missing" as const, severity: "warning" as const, section: "content" as const }];
        const sentence = enBuild.preflight["distribution-key-missing"];

        it("says so, and offers to create the key right there", () => {
            const markup = render({ findings: missingKey, onCreateDistributionKey: noop });

            expect(markup).toContain(sentence);
            expect(markup).toContain('data-build-finding="distribution-key-missing"');
            expect(markup).toMatch(/<button[^>]*>Create<\/button>/);
        });

        it("is not there once the project has a key, which is when preflight stops filing it", () => {
            const markup = render({ onCreateDistributionKey: noop });

            expect(markup).not.toContain(sentence);
            expect(markup).not.toContain('data-build-finding="distribution-key-missing"');
        });

        it("does not stop the build: it is a warning, never an error", () => {
            // The dialog sends an error to its section instead of building; a warning ships.
            expect(render({ findings: missingKey, onCreateDistributionKey: noop })).not.toContain("text-danger");
        });

        it("goes read-only with the workspace, since creating the key writes the project", () => {
            frozen = true;
            const markup = render({ findings: missingKey, onCreateDistributionKey: noop });

            // The three controls the section always has, plus the Create button.
            expect([...markup.matchAll(/disabled=""/g)]).toHaveLength(4);
        });

        it("is still said where there is no way to create the key from here", () => {
            const markup = render({ findings: missingKey });

            expect(markup).toContain(sentence);
            expect(markup).not.toMatch(/<button[^>]*>Create<\/button>/);
        });
    });
});

/**
 * The page that picks the variant, and the one thing about it that is not visible from its own
 * markup: it is there at all only for a project that has something to pick.
 */
describe("the variant page", () => {
    const render = (dialogInfo: BuildDialogInfo, appTagId: string) => renderToStaticMarkup(
        <BuildDialogContent
            info={dialogInfo}
            initialState={{ ...initialDialogState(null, "macos", "arm64"), appTagId }}
            initialPage="variant"
            copyright=""
            signing={{}}
            initialContent={{ encryptAssets: false, networkPolicy: "off" as const }}
            initialPlugins={[]}
            appTagService={null}
            loadStoryUsage={null}
            loadPlatformGaps={null}
            onChange={noop}
            onPersistContent={async () => undefined}
            onRescanPlugins={async () => []}
            onEditIdentity={noop}
            onEditSigning={noop}
            onCommit={noop}
            onCancel={noop}
            runPreflight={async () => []}
        />,
    );

    it("lists every variant, release first, and marks the selected one", () => {
        const markup = render(withVariant, "tag-demo");

        // Built from the constant rather than the word: the release edition's id is `main`, and a
        // literal here is how a rename passes a test that is checking the wrong thing.
        const releaseOption = `data-build-app-tag-option="${APP_TAG_ID_RELEASE}"`;
        expect(markup).toContain('data-build-app-tag="tag-demo"');
        expect(markup).toContain(releaseOption);
        expect(markup).toContain('data-build-app-tag-option="tag-demo"');
        expect(markup.indexOf(releaseOption))
            .toBeLessThan(markup.indexOf('data-build-app-tag-option="tag-demo"'));
    });

    it("says of each identity value whether the variant states it or reads the project's", () => {
        const stated: ProjectAppTag = { ...DEMO_TAG, overrides: { displayName: "My Game Demo" } };
        const markup = render({ ...info, appTags: [RELEASE_APP_TAG, stated] }, "tag-demo");

        expect(markup).toContain("My Game Demo");
        expect(markup).toContain("From the build variant");
        // The two values it does not state.
        expect([...markup.matchAll(/From the project/g)]).toHaveLength(2);
    });

    it("claims nothing about what is blocking until preflight has answered", () => {
        // Effects do not run under a static render, so this is the dialog before its first check.
        expect(render(withVariant, "")).not.toContain("Nothing is blocking this build.");
    });

    it("is absent for a project whose only variant is Release", () => {
        const markup = render(info, "");

        expect(markup).not.toContain("data-build-app-tag-option");
        // The rail falls back to the first page it does show.
        expect(markup).toContain("Targets");
    });

    it("is the only place the variant is picked", () => {
        // The Identity page reports what the selected variant ships; it no longer chooses it.
        expect(renderToStaticMarkup(
            <BuildDialogContent
                info={withVariant}
                initialState={initialDialogState(null, "macos", "arm64")}
                initialPage="identity"
                copyright=""
                signing={{}}
                initialContent={{ encryptAssets: false, networkPolicy: "off" as const }}
                initialPlugins={[]}
                appTagService={null}
            loadStoryUsage={null}
            loadPlatformGaps={null}
                onChange={noop}
                onPersistContent={async () => undefined}
                onRescanPlugins={async () => []}
                onEditIdentity={noop}
                onEditSigning={noop}
                onCommit={noop}
                onCancel={noop}
                runPreflight={async () => []}
            />,
        )).not.toContain("<select");
    });
});

/**
 * The page that holds what plugins asked the author for.
 *
 * Two things about it are invisible from its own markup and are what a regression would take away:
 * it is there only where a plugin asks something of the platforms *currently* selected, and a value
 * the variant states itself is the only one that grows a Restore.
 */
describe("the plugins page", () => {
    const declaring = (fields: PluginBuildConfigFieldContribution[]): PluginBuildConfigDeclaringPlugin => ({
        pluginId: "acme.storefront",
        enabled: true,
        manifest: { name: "Acme Storefront", contributes: { buildConfig: fields } },
    });

    const appId: PluginBuildConfigFieldContribution = {
        key: "appId",
        label: "Storefront app id",
        type: "text",
        scope: "variant",
        required: true,
    };

    /**
     * Only what the page reads while rendering. The service's mutations are immediate and not
     * undoable, so nothing here may call one; a stub keeps the test honest about that.
     */
    const stubService = (stated?: string) => ({
        resolvePluginConfigValue: (id: string | null | undefined) => (stated !== undefined && id
            ? { value: stated, overridden: true }
            : { value: "inherited-id", overridden: false }),
        onTagsChanged: () => () => undefined,
    }) as unknown as AppTagService;

    const render = (
        plugins: PluginBuildConfigDeclaringPlugin[],
        options: { appTagId?: string; service?: AppTagService | null } = {},
    ) => renderToStaticMarkup(
        <BuildDialogContent
            info={{ ...withVariant, configurablePlugins: plugins }}
            initialState={{
                ...initialDialogState(null, "macos", "arm64"),
                appTagId: options.appTagId ?? "tag-demo",
            }}
            initialPage="plugins"
            copyright=""
            signing={{}}
            initialContent={{ encryptAssets: false, networkPolicy: "off" as const }}
            initialPlugins={[]}
            appTagService={options.service ?? stubService()}
            loadStoryUsage={null}
            loadPlatformGaps={null}
            onChange={noop}
            onPersistContent={async () => undefined}
            onRescanPlugins={async () => []}
            onEditIdentity={noop}
            onEditSigning={noop}
            onCommit={noop}
            onCancel={noop}
            runPreflight={async () => []}
        />,
    );

    it("groups the fields under the plugin that declared them", () => {
        const markup = render([declaring([appId])]);

        expect(markup).toContain("Acme Storefront");
        expect(markup).toContain("Storefront app id");
        expect(markup).toContain('data-build-plugin-field="acme.storefront:appId"');
    });

    it("shows the inherited value as the placeholder, and no Restore, until the variant states one", () => {
        const markup = render([declaring([appId])]);

        expect(markup).toContain('placeholder="inherited-id"');
        expect(markup).not.toContain("data-build-plugin-restore");
    });

    it("grows a Restore exactly where the variant states its own value", () => {
        const markup = render([declaring([appId])], { service: stubService("demo-id") });

        expect(markup).toContain('value="demo-id"');
        expect(markup).toContain('data-build-plugin-restore="acme.storefront:appId"');
    });

    it("never shows a secret, and says which of the three states it is in", () => {
        const secret: PluginBuildConfigFieldContribution = {
            key: "uploadToken",
            label: "Upload token",
            type: "secret",
            scope: "global",
        };
        // A global field reads the project's record, which this stub answers nothing for.
        const empty = { resolvePluginConfigValue: () => ({ value: "", overridden: false }) } as unknown as AppTagService;
        const markup = render([declaring([secret])], { service: empty });

        expect(markup).toContain("Not set");
        expect(markup).toContain("Enter a new value");
        expect(markup).toContain('type="password"');
    });

    it("is absent when no installed plugin asks for anything", () => {
        // The rail falls back to the first page it does show, and the walk is what it always was.
        expect(render([])).not.toContain("data-build-plugin-field");
    });

    it("is absent when the only field belongs to a platform this build is not producing", () => {
        // The selection is macOS alone, so a Windows-only field is not a question about this build.
        const markup = render([declaring([{ ...appId, platforms: ["windows"] }])]);

        expect(markup).not.toContain("data-build-plugin-field");
        expect(markup).not.toContain("Storefront app id");
    });
});

/**
 * The predicted file names. They are a promise about what lands in the output folder, so what is
 * asserted is the promise a variant changes: two variants built into one folder must not name the
 * same file, and release must keep naming what it always named.
 */
describe("OutputSection's artifact prediction", () => {
    const windowsZip = { ...initialDialogState(null, "windows", "x64") };
    const render = (variant: ProjectAppTag, state = windowsZip, signing = {}) => renderToStaticMarkup(
        <OutputSection
            info={info}
            state={state}
            variant={variant}
            identity={resolveAppTagIdentity(variant, info.baseIdentity)}
            signing={signing}
            findings={[]}
            onChange={noop}
        />,
    );

    it("offers DLC only with a desktop game, which is what it is cut from", () => {
        const dlcs = [{ id: "extra", name: "Extra", attachTo: RELEASE_APP_TAG.id }] as unknown as BuildDialogInfo["dlcs"];
        const player = togglePlatform(togglePlatform(windowsZip, "windows", false), "player", true);
        const markup = (state: typeof windowsZip) => renderToStaticMarkup(
            <OutputSection
                info={{ ...info, dlcs }}
                state={{ ...state, includeDlc: true }}
                variant={RELEASE_APP_TAG}
                identity={resolveAppTagIdentity(RELEASE_APP_TAG, info.baseIdentity)}
                signing={{}}
                findings={[]}
                onChange={noop}
            />,
        );

        expect(markup(windowsZip)).not.toContain(enBuild.output.includeDlcDesktopOnly);
        expect(markup(player)).toContain(enBuild.output.includeDlcDesktopOnly);
        expect(markup(player)).toContain('disabled=""');
    });

    it("names release's artifacts from the project alone", () => {
        expect(render(RELEASE_APP_TAG)).toContain("My-Game-1.0.0-win-x64.zip");
    });

    it("lists the checksum file, which the report and the console count as well", () => {
        expect(render(RELEASE_APP_TAG)).toContain("SHA256SUMS");

        const folderOnly = { ...windowsZip, formats: { ...windowsZip.formats, windows: new Set(["dir" as const]) } };
        expect(render(RELEASE_APP_TAG, folderOnly)).not.toContain("SHA256SUMS");
    });

    it("lists the signatures too, and only for a project that signs its files with GPG", () => {
        expect(render(RELEASE_APP_TAG)).not.toContain(".asc");
        // Filed under "linux", and beside a Windows build's files all the same.
        const signed = render(RELEASE_APP_TAG, windowsZip, { linux: "gpg-credential" });
        expect(signed).toContain("My-Game-1.0.0-win-x64.zip.asc");
        expect(signed).toContain("SHA256SUMS.asc");
        expect(render(RELEASE_APP_TAG, windowsZip, { windows: "certificate" })).not.toContain(".asc");
    });

    it("carries the variant's name, even where the variant overrides nothing", () => {
        expect(render(DEMO_TAG)).toContain("My-Game-Demo-1.0.0-win-x64.zip");
    });

    it("names the project and the edition, not the application the variant renames to", () => {
        const renamed: ProjectAppTag = { ...DEMO_TAG, overrides: { displayName: "Something Else" } };
        const markup = render(renamed);

        expect(markup).toContain("My-Game-Demo-1.0.0-win-x64.zip");
        expect(markup).not.toContain("Something-Else");
    });
});

/**
 * The icon rows read the project's icons through the workspace context, which a static render has
 * none of. Stubbed so the Identity page can be rendered at all; what is asserted about that page is
 * what it no longer contains.
 */
vi.mock("./BuildIconRow", () => ({
    BuildIconRow: () => null,
}));

// The section reaches the vault through the app bridge, which does not exist
// outside Electron. Effects do not run under static rendering, so this only has
// to be importable.
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => {
        throw new Error("the build dialog must not reach the vault while rendering");
    },
}));

/**
 * The freeze is read through the workspace context, which no static render has. Mocked at the
 * context-reading hook rather than at `useFreezeGuard`, so the guard under test is the real one -
 * what is being checked is which controls it switches off, and a stubbed guard would only check
 * that the stub was called.
 */
let frozen = false;
vi.mock("../../hooks/useWorkspaceFrozen", () => ({
    useWorkspaceFrozen: () => frozen,
    // The guard reads the whole reason now, so it can ask whether a partial freeze spares the
    // document a surface names. Nothing in this dialog names one, so any kind will do.
    useWorkspaceFreeze: () => (frozen ? { kind: "manual" } : null),
}));

// The plugins page names `editor/app-tags.json`, which a live session carries - so its fields read
// the claims on it. Outside a workspace there is no session and nothing is claimed, which is what an
// absent context already means.
vi.mock("../../context", () => ({
    useWorkspace: () => ({ context: null, isInitialized: false }),
}));
