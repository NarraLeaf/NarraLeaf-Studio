import { elideGeneratedIdentifiers } from "@/lib/vcs/identifierDisplay";
import type { Translator } from "@shared/i18n";
import { recogniseSystemRevisionMessage } from "@shared/vcs/systemRevisionMessage";

/** The machine-written trailer every Team snapshot carries. */
const SNAPSHOT_TRAILER = /(?:^|\n\n)Team snapshot at seq \d+\s*$/;

/** What the server names a version it made by putting an earlier one back. */
const RESTORED = /^Restored [0-9a-f]{7,64}$/i;
/** What the server names the version it made from an uploaded project package. */
const IMPORTED = /^Imported from a project package \((.*)\)$/;

/**
 * Name a saved version without exposing its generated identity, in the reader's language where a
 * machine named it. One nobody named is called auto-saved and nothing more: numbering it by where it
 * stands in the list gave it another name with every version saved after it. Its time tells it apart,
 * and goes with the name wherever that is read away from the list.
 */
export function teamVersionLabel(message: string | undefined, t: Translator["t"]): string {
    const name = (message ?? "").replace(SNAPSHOT_TRAILER, "").trim().split("\n")[0] ?? "";
    if (name === "") {
        return t("workspace.shell.team.docs.automatic");
    }
    if (RESTORED.test(name)) {
        return t("workspace.shell.team.docs.restoredVersion");
    }
    const imported = IMPORTED.exec(name);
    if (imported !== null) {
        return t("workspace.shell.team.docs.importedVersion", { name: imported[1] ?? "" });
    }
    const system = recogniseSystemRevisionMessage(name);
    if (system !== null) {
        return t(system.key, system.params);
    }
    return elideGeneratedIdentifiers(name);
}
