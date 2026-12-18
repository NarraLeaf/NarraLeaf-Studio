/**
 * The starter template's track detail, played rather than read.
 *
 * `starterExtraScreen.test.ts` says what the Music rows blueprint and the detail panel are made of;
 * this runs the shipped page and widgets on the Dev Mode host. It presses Music in the rail, opens
 * a row, checks what the title, lyrics and notes show, returns through the panel's own button, and
 * checks that Escape unwinds the detail before it leaves the screen.
 *
 * Comments in English per project convention.
 */

import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Blueprint } from "@shared/types/blueprint/document";
import type { UIDocument } from "@shared/types/ui-editor/document";
import { buildUIListItemInstanceKey, type UIListItemScope } from "@shared/types/ui-editor/list";
import { blueprintNodeRegistry } from "@/lib/ui-editor/blueprint-nodes";
import { registerCoreBlueprintNodes } from "@/lib/ui-editor/blueprint-nodes/registerCoreBlueprintNodes";
import type { BlueprintNodeDef } from "@/lib/ui-editor/blueprint-nodes/types";
import { createRowRuntime } from "@/lib/ui-editor/runtime/testing/rowRuntimeTestKit";
import {
    normalizeGalleryStore,
    projectGalleryEntries,
    readUnlockedVariantIds,
    RUNTIME_UNLOCKED_KEY,
} from "../../../builtin-plugins/gallery/catalog";
import { createGalleryBlueprintNodes } from "../../../builtin-plugins/gallery/nodes";
import { registerBuiltInPluginStructs } from "@/lib/blueprint-cli/builtinPluginNodes";
import { resolveUIStruct } from "@shared/types/ui-editor/builtinStructs";

const TEMPLATE = path.join(process.cwd(), "resources/templates/skeleton/content/editor/ui");
const document = JSON.parse(fs.readFileSync(path.join(TEMPLATE, "uidoc.json"), "utf-8")) as UIDocument;
const shipped = Object.values(
    (JSON.parse(fs.readFileSync(path.join(TEMPLATE, "uigraphs.json"), "utf-8")) as {
        blueprintDocument: { blueprints: Record<string, Blueprint> };
    }).blueprintDocument.blueprints,
);

const EXTRA = document.surfaces.find(surface => surface.name === "Extra")!;

function elementNamed(name: string, type: string): string {
    const found = Object.values(document.elements).filter(element => element.name === name && element.type === type);
    expect(found, `the template has ${found.length} ${type} named ${name}`).toHaveLength(1);
    return found[0]!.id;
}

const MUSIC_BUTTON = elementNamed("Music", "nl.button");
const CG_BUTTON = elementNamed("CG", "nl.button");
const CG_GRID = elementNamed("CG grid", "nl.list");
const MUSIC_ROWS = elementNamed("Music rows", "nl.list");
const MUSIC_DETAIL = elementNamed("Music detail", "nl.container");
const BACK_TO_TRACKS = elementNamed("Back to tracks", "nl.button");
const MUSIC_TITLE = elementNamed("Music title", "nl.text");
const LYRICS = elementNamed("Lyrics", "nl.text");
const TRACK_NOTES = elementNamed("Track notes", "nl.text");

/** The Extra page and every widget blueprint it owns, plus the Global whose cues its graphs call. */
const BLUEPRINTS = shipped.filter(blueprint => {
    const owner = blueprint.owner as { kind: string; surfaceId?: string };
    return owner.kind === "globalMain" || owner.surfaceId === EXTRA.id;
});

/** Three tracks: two the player has found, one still sealed. */
const CATALOG = {
    version: 2,
    items: [
        {
            id: "opening",
            name: "Opening Theme",
            kind: "music",
            variants: [
                {
                    id: "opening.1",
                    name: "Opening Theme",
                    audioAssetId: "audio-opening",
                    lyrics: "Morning light across the hall\nA quiet page before the fall",
                    annotation: "The first track the player hears.",
                },
            ],
        },
        {
            id: "instrumental",
            name: "Afternoon Sketch",
            kind: "music",
            variants: [
                {
                    id: "instrumental.1",
                    name: "Afternoon Sketch",
                    audioAssetId: "audio-instrumental",
                    lyrics: "",
                    annotation: "An instrumental interlude.",
                },
            ],
        },
        {
            id: "sealed",
            name: "Sealed Track",
            kind: "music",
            variants: [
                {
                    id: "sealed.1",
                    name: "Sealed Track",
                    audioAssetId: "audio-sealed",
                    lyrics: "Not yet",
                    annotation: "Not yet",
                },
            ],
        },
    ],
};

const UNLOCKED = ["opening.1", "instrumental.1"];

let persisted: Record<string, unknown> = {};

/** The Gallery plugin's nodes over the catalog above, as a game registers them. */
function registerGalleryNodes(): void {
    for (const def of createGalleryBlueprintNodes(() => CATALOG)) {
        if (blueprintNodeRegistry.get(def.type)) {
            continue;
        }
        blueprintNodeRegistry.register({
            ...(def as unknown as BlueprintNodeDef),
            execute: ctx => def.execute({
                params: ctx.params,
                resolveInput: ctx.resolveInput,
                game: {
                    log: () => undefined,
                    store: {
                        get: async (key: string) => persisted[key] ?? null,
                        set: async (key: string, value: unknown) => {
                            persisted[key] = value;
                        },
                    },
                },
            } as never) as never,
        });
    }
}

function galleryEntryShape() {
    registerBuiltInPluginStructs();
    return resolveUIStruct(document, "narraleaf.gallery.entry")!;
}

function rowFor(artworkId: string): UIListItemScope {
    const store = normalizeGalleryStore(CATALOG);
    const unlocked = readUnlockedVariantIds(UNLOCKED, store.items);
    const rows = projectGalleryEntries(store, unlocked, { kind: "music" });
    const index = rows.findIndex(row => row.id === artworkId);
    return {
        item: rows[index] as unknown as Record<string, unknown>,
        index,
        count: rows.length,
        key: artworkId,
        struct: galleryEntryShape(),
        selected: false,
    };
}

type Page = ReturnType<typeof createRowRuntime>;

let page: Page;
let leftThePage = 0;

function open(): Page {
    page = createRowRuntime(BLUEPRINTS, {
        document,
        surfaceId: EXTRA.id,
        onPageBack: () => {
            leftThePage += 1;
        },
    });
    return page;
}

async function press(elementId: string): Promise<void> {
    await page.runtime.dispatchElementBlueprintEvent(elementId, "mouseClick", {});
}

async function pressRow(artworkId: string): Promise<void> {
    const scope = rowFor(artworkId);
    await page.runtime.dispatchElementBlueprintEvent(MUSIC_ROWS, "itemClick", { index: scope.index }, {
        listItemScope: scope,
        instanceKey: buildUIListItemInstanceKey(undefined, MUSIC_ROWS, artworkId),
    });
}

async function escape(): Promise<void> {
    await page.runtime.dispatchSurfaceInputAction!({ actionId: "dismiss", source: "key" });
}

/** Whether an element is showing, from its resting layout and the visibility writes since. */
function visible(elementId: string): boolean {
    const resting = document.elements[elementId]?.layout.visible !== false;
    const writes = page.visibleWrites().filter(([address]) => address === elementId);
    return writes.length > 0 ? writes[writes.length - 1]![1] === true : resting;
}

function text(elementId: string): string {
    return page.hostApi.widget.getTextProperties(elementId).text;
}

beforeAll(() => {
    registerCoreBlueprintNodes();
    registerGalleryNodes();
});

beforeEach(() => {
    persisted = { [RUNTIME_UNLOCKED_KEY]: [...UNLOCKED] };
    leftThePage = 0;
});

afterEach(() => {
    page.release();
    expect(page.errors).toEqual([]);
});

describe("the starter template's track detail, played", () => {
    it("fills the title, lyrics and notes from an unlocked row and returns to the list", async () => {
        open();
        await press(MUSIC_BUTTON);
        expect(visible(MUSIC_ROWS)).toBe(true);
        expect(visible(MUSIC_DETAIL)).toBe(false);

        await pressRow("opening");
        expect(visible(MUSIC_DETAIL)).toBe(true);
        expect(visible(MUSIC_ROWS)).toBe(false);
        expect(text(MUSIC_TITLE)).toBe("Opening Theme");
        expect(text(LYRICS)).toBe("Morning light across the hall\nA quiet page before the fall");
        expect(text(TRACK_NOTES)).toBe("The first track the player hears.");

        await press(BACK_TO_TRACKS);
        expect(visible(MUSIC_DETAIL)).toBe(false);
        expect(visible(MUSIC_ROWS)).toBe(true);
    });

    it("does nothing for a locked row", async () => {
        open();
        await press(MUSIC_BUTTON);
        const writesBefore = page.visibleWrites().length;

        await pressRow("sealed");
        expect(page.visibleWrites()).toHaveLength(writesBefore);
        expect(visible(MUSIC_DETAIL)).toBe(false);
        expect(visible(MUSIC_ROWS)).toBe(true);
        expect(text(MUSIC_TITLE)).toBe("");
        expect(text(LYRICS)).toBe("");
        expect(text(TRACK_NOTES)).toBe("");
    });

    it("clears the previous lyrics when the next track has none", async () => {
        open();
        await press(MUSIC_BUTTON);
        await pressRow("opening");
        await press(BACK_TO_TRACKS);

        await pressRow("instrumental");
        expect(visible(MUSIC_DETAIL)).toBe(true);
        expect(text(MUSIC_TITLE)).toBe("Afternoon Sketch");
        expect(text(LYRICS)).toBe("");
        expect(text(TRACK_NOTES)).toBe("An instrumental interlude.");
    });

    it("returns to the Music rows on the music button and closes the detail when another category is chosen", async () => {
        open();
        await press(MUSIC_BUTTON);
        await pressRow("opening");
        expect(visible(MUSIC_DETAIL)).toBe(true);

        await press(MUSIC_BUTTON);
        expect(visible(MUSIC_DETAIL)).toBe(false);
        expect(visible(MUSIC_ROWS)).toBe(true);

        await pressRow("opening");
        await press(CG_BUTTON);
        expect(visible(MUSIC_DETAIL)).toBe(false);
        expect(visible(CG_GRID)).toBe(true);
    });

    it("closes the detail on Escape before leaving the screen", async () => {
        open();
        await press(MUSIC_BUTTON);
        await pressRow("opening");
        expect(visible(MUSIC_DETAIL)).toBe(true);

        await escape();
        expect(visible(MUSIC_DETAIL)).toBe(false);
        expect(visible(MUSIC_ROWS)).toBe(true);
        expect(leftThePage).toBe(0);

        await escape();
        expect(leftThePage).toBe(1);
    });
});
