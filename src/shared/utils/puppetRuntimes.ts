/**
 * The 2D model runtimes Studio knows by name.
 *
 * Studio ships none of their code and is not allowed to: the renderers authors want for animated
 * characters are licensed in terms a source-available, freely modifiable application cannot meet.
 * What Studio *can* do is stop pretending it has never heard of them. Before
 * this table the only authoring surface was a folder name typed into a free-text field and a menu
 * entry reading "External runtime", which told an author nothing about which runtimes exist or how
 * to get one.
 *
 * So this is a table of *identity only* — what a runtime is called, which folder it lives in, where
 * the author obtains it, and what the author has to agree to. It deliberately holds no recipe: how a
 * particular runtime is turned into a loadable module is the installer's business, and keeping that
 * out of here is what lets this module stay shared between the workspace and the main process
 * without either of them learning anything about a renderer.
 *
 * Naming one is not integrating with it. Nothing here links against, downloads, or vendors a line of
 * anyone's runtime.
 */

import { docsUrl } from "./docsSite";

/**
 * `runtimes/puppet` — the project directory holding one folder per backend, as path segments.
 *
 * Here because four places need to agree on it: the editor (which lists what is installed), the
 * installer (which writes one), the pack step (which copies them into a game), and Dev Mode (which
 * loads them). The renderer's `ProjectNameConvention.PuppetRuntimes` is the same path in that module's
 * own directory-marking notation and is checked against this one by a test.
 */
export const PUPPET_RUNTIMES_PROJECT_DIR = ["runtimes", "puppet"] as const;

/**
 * The file a backend directory is loaded through, everywhere. A directory without it is not an
 * install — the pack step skips it with a warning and the editor reports it as incomplete.
 */
export const PUPPET_RUNTIME_ENTRY_FILE = "index.js";

/**
 * Whether a string can name a backend: one folder under `runtimes/puppet/`.
 *
 * ⚠ **A backend name is read out of documents - a character, a widget - and joined into the path of
 * a module that is then imported.** In a team project those documents are written by other people,
 * and trusting the project is trusting its folder, so a name with a separator in it (`../../x`)
 * would have the editor import an `index.js` from anywhere the window can read, as this project's
 * own code. Every place that turns a name into a path asks this first.
 *
 * The rule is the one the installer has always held a folder name to, so every runtime Studio
 * installed passes: a letter or digit, then letters, digits, dots, dashes and underscores. It cannot
 * be `.` or `..`, and it cannot hold a separator, a drive or a space.
 */
export function isPuppetBackendName(value: unknown): value is string {
    return typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
}

/** A runtime Studio can name. Not an exhaustive list of what an author may install. */
export type KnownPuppetRuntimeId = "live2d" | "spine";

export const KNOWN_PUPPET_RUNTIME_IDS: readonly KnownPuppetRuntimeId[] = ["live2d", "spine"];

/**
 * How far Studio can carry the author.
 *
 * - `sdk-zip` — the author supplies the vendor's SDK archive and Studio builds the adapter from it
 *   on this machine. Required rather than chosen for Live2D: the Cubism Framework ships as
 *   TypeScript source and only the Core is redistributable, so no prebuilt adapter can legally be
 *   published by anyone but the author.
 * - `prebuilt` — the author supplies an already-built adapter and Studio validates and files it.
 */
export type PuppetRuntimeInstallMethod = "sdk-zip" | "prebuilt";

export type KnownPuppetRuntime = {
    id: KnownPuppetRuntimeId;
    /**
     * The directory under the project's `runtimes/puppet/` and the name the adapter registers with
     * the engine. These are the same string by convention and the install flow depends on it: a
     * runtime is discovered by its folder and resolved by its backend name.
     */
    backend: string;
    /**
     * The product's own name. A trademark, so it is never translated and never enters the i18n
     * catalogue — the UI reads it from here.
     */
    productName: string;
    /** Where the author gets it. Opened in their browser; Studio never fetches it. */
    vendorUrl: string;
    /**
     * NarraLeaf's own guide for this runtime, as a site-root path. Not a full URL, because the locale
     * goes in the middle of it — see {@link puppetRuntimeDocsUrl}.
     */
    docsPath: string;
    /** How Studio can install this one. Empty is not a legal value; see {@link PuppetRuntimeInstallMethod}. */
    methods: readonly PuppetRuntimeInstallMethod[];
};

const KNOWN_PUPPET_RUNTIMES: Readonly<Record<KnownPuppetRuntimeId, KnownPuppetRuntime>> = {
    live2d: {
        id: "live2d",
        backend: "live2d",
        productName: "Live2D Cubism",
        vendorUrl: "https://www.live2d.com/en/sdk/download/web/",
        docsPath: "/docs/studio/model-runtimes/live2d",
        // Only `sdk-zip`: see PuppetRuntimeInstallMethod. `prebuilt` is not offered because there is
        // nowhere legitimate to obtain a prebuilt Cubism adapter from.
        methods: ["sdk-zip"],
    },
    spine: {
        id: "spine",
        backend: "spine",
        productName: "Spine",
        vendorUrl: "https://esotericsoftware.com/spine-purchase",
        docsPath: "/docs/studio/model-runtimes/spine",
        // `prebuilt` only. Integrating a Spine runtime requires the *integrator* to hold a Spine
        // Editor licence (Editor License Agreement 2.1(b); a trial does not count), and NarraLeaf
        // holds none — so Studio carries no Spine glue to build from, and the author brings their
        // own adapter. Naming the product and linking to it is not integration.
        methods: ["prebuilt"],
    },
};

export function knownPuppetRuntime(id: KnownPuppetRuntimeId): KnownPuppetRuntime {
    return KNOWN_PUPPET_RUNTIMES[id];
}

export function listKnownPuppetRuntimes(): readonly KnownPuppetRuntime[] {
    return KNOWN_PUPPET_RUNTIME_IDS.map(id => KNOWN_PUPPET_RUNTIMES[id]);
}

export function isKnownPuppetRuntimeId(value: unknown): value is KnownPuppetRuntimeId {
    return typeof value === "string" && KNOWN_PUPPET_RUNTIME_IDS.includes(value as KnownPuppetRuntimeId);
}

/** Where to read about installing this runtime. */
export function puppetRuntimeDocsUrl(runtime: KnownPuppetRuntime, locale: string): string {
    return docsUrl(runtime.docsPath, locale);
}

/** The section itself, for a runtime Studio does not name — the "write your own" guide. */
export function customPuppetRuntimeDocsUrl(locale: string): string {
    return docsUrl("/docs/studio/model-runtimes/custom", locale);
}

/**
 * The runtime a string names, or null when nothing here answers to it.
 *
 * Takes a plain `string` rather than an appearance kind or a backend name on purpose. Both of those
 * resolve through the same table, and typing the parameter as either would force this module to
 * import from the renderer's character model — which would put a shared table downstream of a
 * renderer type and make it unusable from the main process. An unrecognised name is the normal case
 * for a runtime the author wrote themselves, not an error.
 */
export function knownPuppetRuntimeFor(value: string | null | undefined): KnownPuppetRuntime | null {
    return isKnownPuppetRuntimeId(value) ? KNOWN_PUPPET_RUNTIMES[value] : null;
}
