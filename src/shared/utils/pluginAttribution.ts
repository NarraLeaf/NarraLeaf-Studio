import { APP_DISPLAY_NAME } from "../constants/app";
import type { PluginManifestLocalized } from "../types/plugins";
import { pluginDisplayName } from "./pluginDisplayText";

/**
 * The name Studio puts on something of its own to say which plugin it is about: the frame of a
 * dialog it draws for one, and the window that asks the author to approve what one wants to do.
 *
 * A manifest's name is any text its author liked, so in these places it is not taken as written. A
 * plugin that could be called what Studio or one of Studio's own plugins is called would be asking
 * under somebody else's name.
 */

/** Characters that say which way text runs, and so can make what is written read as something else. */
const BIDI_CONTROLS = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;
/** Characters that draw nothing at all: a name made of them is no name, and one hidden in a name makes it another. */
const UNSEEN = /[\u0000-\u001F\u007F-\u009F\u00AD\u034F\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200D\u2060-\u2064\u206A-\u206F\u3164\uFEFF\uFFA0]|\uDB40[\uDC00-\uDC7F]/g;

/** Text with nothing in it that turns it around, on one line. */
export function withoutBidiControls(text: string): string {
    return text.replace(BIDI_CONTROLS, "").replace(/\s+/g, " ").trim();
}

function clean(text: string | undefined): string {
    return withoutBidiControls((text ?? "").replace(UNSEEN, "")).slice(0, 80);
}

/** What a name comes to once everything that is not a letter or a digit is out of it. */
function bare(name: string): string {
    return name.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

/** Studio's own names. Something that says it is one of these is saying it is not a plugin's. */
const OWN_NAMES = [bare(APP_DISPLAY_NAME), "narraleaf", "studio"];

/** Whether a name is nothing but `names`, in whatever order and with whatever between them. */
function isMadeOf(plain: string, names: readonly string[]): boolean {
    const left = names
        .map(bare)
        .filter(name => name !== "")
        // Longest first, so a name that contains another is taken out whole.
        .sort((a, b) => b.length - a.length)
        .reduce((rest, name) => rest.split(name).join(""), plain);
    return left === "";
}

/**
 * A plugin's name as Studio shows it over its own window: nothing that draws nothing, nothing that
 * turns the text around, and not a name that is somebody else's - Studio's, or one of `taken`. A
 * name that comes to nothing, or to one of those, is replaced by the plugin's id, which is what the
 * Plugins panel knows it by and is not free text.
 */
export function attributedPluginName(
    pluginName: string | undefined,
    pluginId?: string,
    taken: readonly string[] = [],
): string | undefined {
    const name = clean(pluginName);
    const plain = bare(name);
    const refused = plain === ""
        || OWN_NAMES.includes(plain)
        || plain.startsWith(OWN_NAMES[0]!)
        || isMadeOf(plain, taken);
    return (refused ? clean(pluginId) : name) || undefined;
}

/** The part of an installed plugin's record a name is worked out from. */
export type AttributedPlugin = {
    pluginId: string;
    /** Whether it is one Studio is published with, as Studio's own record says - never the manifest. */
    builtIn: boolean;
    manifest: { name?: string; localized?: PluginManifestLocalized };
};

/** Every name a plugin's manifest gives it, in any language. */
function manifestNames({ manifest }: AttributedPlugin): string[] {
    return [manifest.name, ...Object.values(manifest.localized ?? {}).map(text => text.name)]
        .filter((name): name is string => typeof name === "string");
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;

/**
 * What the window that asks the author to approve something calls the plugin asking.
 *
 * One of Studio's own plugins is given its name in the interface language and then the name it has
 * everywhere, in brackets, so the question reads as the panel it came from does and can still be
 * looked up by the other name; where the two are the same it is said once. Any other plugin is
 * given its manifest's plain name, cleaned, and never a name one of Studio's own plugins has in any
 * language - which includes the bracketed one, since it is made of nothing else.
 */
export function pluginAskerName(pluginId: string, plugins: readonly AttributedPlugin[], locale: string | undefined): string {
    const plugin = plugins.find(entry => entry.pluginId === pluginId);
    if (plugin?.builtIn === true) {
        const plain = plugin.manifest.name?.trim() || pluginId;
        const localized = pluginDisplayName({ ...plugin.manifest, name: plain }, locale);
        if (localized === plain) {
            return plain;
        }
        return CJK.test(localized) ? `${localized}（${plain}）` : `${localized} (${plain})`;
    }
    const taken = plugins.filter(entry => entry.builtIn === true).flatMap(manifestNames);
    return attributedPluginName(plugin?.manifest.name, pluginId, taken) ?? pluginId;
}
