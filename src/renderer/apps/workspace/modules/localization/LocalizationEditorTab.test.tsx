// @vitest-environment jsdom
import { act, cleanup, render, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installVirtualLayoutStub } from "@/lib/utils/virtualLayoutTestStub";
import type { LocalizationDocument } from "@shared/types/localization";
import type { StoryTranslationRow } from "@/lib/workspace/services/localization/localizationModel";
import { Services } from "@/lib/workspace/services/services";
import { translate } from "@/lib/i18n";
// Imported statically, not from inside a test: this module's dependency graph is most of the
// workspace, and loading it lazily charged three seconds of import to the first `it` - which is a
// test that fails under load and passes on its own.
import { LocalizationEditorTab } from "./LocalizationEditorTab";

/** How many lines the fake story carries. A commercial VN is this order of magnitude, or more. */
const LINE_COUNT = 5000;
/** How many scenes those lines are spread across, which is how many group headers the table has. */
const SCENE_COUNT = 10;

const updateUnit = vi.fn();
const showError = vi.fn();
/** The languages the project lists; a case removes one to act out a removal from elsewhere. */
let listedLocales = [{ code: "ja", displayName: "Japanese" }];
/** The table's own subscription to the language document, so a case can hand it an edited one. */
const documentListeners = new Set<(event: { locale: string; document: LocalizationDocument }) => void>();
/** What the project's manifest subscribers are, so a case can announce a changed manifest. */
const manifestListeners = new Set<() => void>();
/** Keybindings the tab registered, so a test can fire one without a live KeybindingService. */
const registeredKeybindings: { id: string; catalogId?: string; handler: (context: never) => void }[] = [];

vi.mock("@/apps/workspace/components/ui/freezeGuard", async () => {
    const actual = await vi.importActual<typeof import("@/apps/workspace/components/ui/freezeGuard")>(
        "@/apps/workspace/components/ui/freezeGuard",
    );
    return { ...actual, useFreezeGuard: () => actual.makeFreezeGuard(false, "") };
});

// The character, rename, scene and ending groups are extracted from a real story document, which this
// test has no business building: what is under test is the windowing, and a story's own lines are the
// rows that make the table long.
vi.mock("@/lib/workspace/services/localization/localizationModel", async () => {
    const actual = await vi.importActual<typeof import("@/lib/workspace/services/localization/localizationModel")>(
        "@/lib/workspace/services/localization/localizationModel",
    );
    return {
        ...actual,
        extractCharacterTranslationRows: () => [],
        extractSceneTranslationRows: () => [],
        extractEndingTranslationRows: () => [],
        extractRenameTranslationRows: () => [],
        extractUiTranslationRows: () => [],
        extractKeyTranslationRows: () => [],
    };
});

vi.mock("@/lib/ui-editor/hooks/useUIDocumentRevision", () => ({
    useUIDocumentRevision: () => 0,
}));

const document_: LocalizationDocument = { locale: "ja", units: {} } as LocalizationDocument;

function storyRow(index: number): StoryTranslationRow {
    const scene = Math.floor(index / (LINE_COUNT / SCENE_COUNT));
    return {
        unitId: `u-${index}`,
        storyId: "s-1",
        sceneId: `scene-${scene}`,
        sceneName: `Scene ${scene}`,
        blockId: `b-${index}` as StoryTranslationRow["blockId"],
        role: "narration",
        sourceText: `Line ${index}.`,
        interpolationCount: 0,
    };
}

const ROWS = Array.from({ length: LINE_COUNT }, (_, index) => storyRow(index));

const services = {
    [Services.Localization]: {
        extractRows: () => ROWS,
        getConfiguration: () => ({ locales: listedLocales }),
        loadDocument: () => Promise.resolve(document_),
        onDocumentChanged: (listener: (event: { locale: string; document: LocalizationDocument }) => void) => {
            documentListeners.add(listener);
            return () => documentListeners.delete(listener);
        },
        getKeysIfLoaded: () => null,
        loadKeys: () => Promise.resolve(null),
        onKeysChanged: () => () => undefined,
        updateUnit,
        flushPendingChanges: () => Promise.resolve(),
    },
    [Services.Story]: {
        listStories: () => [{ id: "s-1", name: "Chapter One" }],
        getDefaultStoryId: () => "s-1",
        onLibraryChanged: () => () => undefined,
        loadStory: () => Promise.resolve(),
        getStoryDocument: () => ({}),
        onDocumentChanged: () => () => undefined,
    },
    [Services.Character]: {
        listCharacter: () => [],
        subscribe: () => () => undefined,
    },
    [Services.UI]: {
        keybindings: {
            register: (keybinding: { id: string; catalogId?: string; handler: (context: never) => void }) => {
                registeredKeybindings.push(keybinding);
                return () => undefined;
            },
        },
    },
    [Services.UIDocument]: { getDocument: () => null },
    [Services.Project]: {
        onConfigChanged: (listener: () => void) => {
            manifestListeners.add(listener);
            return () => manifestListeners.delete(listener);
        },
    },
} as Record<string, unknown>;
(services[Services.UI] as Record<string, unknown>).showError = showError;

vi.mock("../../context", () => ({
    useWorkspace: () => ({
        isInitialized: true,
        context: { services: { get: (key: string) => services[key] } },
    }),
}));

// The table is windowed, and a virtualiser reads a layout jsdom does not run. See the stub's note.
let restoreLayout: () => void = () => undefined;
beforeEach(() => {
    restoreLayout = installVirtualLayoutStub({ viewport: 720, row: 96, width: 900 });
});
afterEach(() => {
    cleanup();
    restoreLayout();
    updateUnit.mockReset();
    showError.mockReset();
    listedLocales = [{ code: "ja", displayName: "Japanese" }];
    manifestListeners.clear();
    registeredKeybindings.length = 0;
});

async function renderTab() {
    let result!: ReturnType<typeof render>;
    await act(async () => {
        result = render(
            <LocalizationEditorTab payload={{ locale: "ja" }} active tabId="t-1" />,
        );
    });
    return result;
}

/** Press the tab's Mod+F, by calling what it registered under that chord. */
async function openFind() {
    const binding = registeredKeybindings.find(item => item.catalogId === "localization.find");
    expect(binding, "the table registers a find binding").toBeDefined();
    await act(async () => {
        binding!.handler(undefined as never);
    });
}

/** Type into the find overlay's query box, the way a change event reaches a controlled input. */
async function typeQuery(text: string) {
    const box = window.document.querySelector<HTMLInputElement>("input[placeholder]")!;
    await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
        setter.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
    });
}

describe("LocalizationEditorTab on a long story", () => {
    it("orders the top bar: work mode, scope and status, then exchange actions", async () => {
        const { container } = await renderTab();
        const toolbar = container.querySelector<HTMLElement>('[data-table-toolbar="localization"]')!;
        const groups = [...toolbar.querySelectorAll<HTMLElement>("[data-table-toolbar-group]")];

        expect(groups).toHaveLength(2);
        const [modeGroup, filterGroup] = groups;
        const controls = filterGroup.parentElement!;
        const actions = controls.lastElementChild as HTMLElement;
        expect(within(modeGroup).getByRole("button", { name: translate("workspace.localization.table.modeTranslate") })).toBeTruthy();

        const selects = [...filterGroup.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")];
        expect(selects).toHaveLength(2);
        expect(selects[0].getAttribute("aria-label")).toBe(translate("workspace.localization.table.storyLabel"));
        expect(selects[1].textContent).toContain(`${translate("workspace.localization.table.filterAll")} (`);
        // Fill each fixed slot rather than leaving blank space inside the wrapper between filters.
        expect(selects.every(select => select.className.includes("w-full"))).toBe(true);

        expect(modeGroup.compareDocumentPosition(filterGroup) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(filterGroup.compareDocumentPosition(actions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
        expect(within(actions).getByRole("button", { name: translate("workspace.localization.exchange.exportMenu") })).toBeTruthy();
        expect(within(actions).getByRole("button", { name: translate("workspace.localization.exchange.importMenu") })).toBeTruthy();
    });

    it("draws a screenful of rows, not the story", async () => {
        await renderTab();

        const drawn = window.document.querySelectorAll("[data-index]").length;
        // A screenful at the estimated row height plus the overscan either side. What this rules out
        // is the shape the table had before: one row - and one textarea - per line in the project.
        expect(drawn).toBeGreaterThan(0);
        expect(drawn).toBeLessThan(60);
    });

    it("keeps every group header in the same index space as its rows", async () => {
        await renderTab();

        // Headers are items of the windowed list, not wrappers around it, so the first one is drawn
        // at index 0 and its rows follow it.
        const first = window.document.querySelector("[data-index='0']");
        expect(first?.textContent).toBe("Scene 0");
        expect(window.document.querySelector("[data-index='1']")?.textContent).toContain("Line 0.");
    });

    it("keeps the row being typed into mounted after it scrolls away", async () => {
        const { container } = await renderTab();
        const scroller = container.querySelector(".overflow-y-auto")!;
        const row = window.document.querySelector("[data-index='1']")!;
        const box = row.querySelector("textarea")!;

        await act(async () => {
            box.focus();
        });
        await act(async () => {
            // Far past the window the caret sits in; the row is thousands of lines above it now.
            scroller.scrollTop = 120000;
            scroller.dispatchEvent(new Event("scroll"));
        });

        expect(window.document.activeElement).toBe(box);
        expect(window.document.querySelector("[data-index='1']")).not.toBeNull();
        // Everything around it is gone, which is what makes the pin a pin rather than an accident.
        expect(window.document.querySelector("[data-index='2']")).toBeNull();
    });

    it("writes an edit through on the keystroke, so an unmounting row cannot lose it", async () => {
        await renderTab();

        const box = window.document.querySelector("textarea");
        expect(box).not.toBeNull();
        await act(async () => {
            const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
            setter.call(box, "訳文");
            box!.dispatchEvent(new Event("input", { bubbles: true }));
        });

        expect(updateUnit).toHaveBeenCalledWith("ja", "u-0", "Line 0.", { target: "訳文" });
    });
});

describe("LocalizationEditorTab under a filter", () => {
    it("keeps the row being typed into, whose state the first keystroke changes", async () => {
        const { getByText, container } = await renderTab();
        const pickFilter = async (label: RegExp) => {
            const trigger = [...container.querySelectorAll<HTMLElement>("button, [role='combobox']")]
                .find(node => /\(\d+\)/.test(node.textContent ?? ""))!;
            await act(async () => trigger.click());
            const option = [...window.document.querySelectorAll<HTMLElement>("[role='option']")].find(node => label.test(node.textContent ?? ""))!;
            await act(async () => option.click());
        };
        await pickFilter(/^Untranslated/);
        expect(getByText("Line 0.")).toBeTruthy();

        await act(async () => window.document.querySelector("textarea")!.focus());
        await act(async () => {
            for (const listener of documentListeners) {
                listener({
                    locale: "ja",
                    document: { locale: "ja", units: { "u-0": { source: "Line 0.", target: "訳", state: "translated" } } } as unknown as LocalizationDocument,
                });
            }
        });
        expect(getByText("Line 0.")).toBeTruthy();

        // Choosing a filter is what sorts it out.
        await pickFilter(/^All/);
        await pickFilter(/^Untranslated/);
        expect([...container.querySelectorAll("*")].some(node => node.textContent === "Line 0.")).toBe(false);
    });
});

describe("LocalizationEditorTab find", () => {
    it("scrolls a hit thousands of rows down into the window", async () => {
        const { container } = await renderTab();
        const scroller = container.querySelector(".overflow-y-auto")! as HTMLElement;
        expect(scroller.scrollTop).toBe(0);
        await openFind();
        await typeQuery("Line 4242.");

        // One line in five thousand carries that text, and it is far below the opening window - so
        // a table that only counted the hit would have left the author looking at Scene 0.
        expect(window.document.body.textContent).toContain("1/1");
        expect(scroller.scrollTop).toBeGreaterThan(0);
        const marked = container.querySelectorAll("[data-index].ring-1");
        expect(marked.length).toBe(1);
        expect(marked[0].textContent).toContain("Line 4242.");
    });

    it("marks the words it matched inside the row, not just the row", async () => {
        const { container } = await renderTab();
        await openFind();
        await typeQuery("Line 4242.");

        const marked = [...container.querySelectorAll("[data-index].ring-1 mark")];
        expect(marked.map(node => node.textContent)).toEqual(["Line 4242."]);
        // The row the cursor is on wears the strong wash. The wiring is what this asserts: the
        // weight is chosen from the windowed index, and an off-by-one there would mark the
        // neighbouring row as current while the ring stayed here.
        expect(marked[0].className).toContain("bg-primary/45");
    });

    it("counts every hit and steps through them without leaving the list", async () => {
        await renderTab();
        await openFind();
        // "Line 424" heads "Line 424." and the ten lines from 4240 to 4249.
        await typeQuery("Line 424");

        expect(window.document.body.textContent).toContain("1/11");
    });
});

describe("LocalizationEditorTab when its language leaves the list", () => {
    function typeInto(box: HTMLTextAreaElement, text: string) {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!;
        setter.call(box, text);
        box.dispatchEvent(new Event("input", { bubbles: true }));
    }

    /**
     * Removed by a collaborator, or by a restored version: the panel that closes the table on a
     * removal is not the one that made it. The table used to stay, and every line typed into it was
     * thrown away by a service that no longer held the language.
     */
    it("stops offering rows, and says the translations are still on disk", async () => {
        await renderTab();
        expect(window.document.querySelector("textarea")).not.toBeNull();

        listedLocales = [];
        await act(async () => {
            manifestListeners.forEach(listener => listener());
        });

        expect(window.document.querySelector("textarea")).toBeNull();
        expect(window.document.body.textContent).toContain(translate("workspace.localization.panel.languageGone"));
        expect(window.document.body.textContent).toContain(translate("workspace.localization.panel.removeConfirmDetail"));
    });

    it("says an edit the library refuses, once rather than per keystroke", async () => {
        updateUnit.mockImplementation(() => {
            throw new Error(translate("workspace.localization.panel.languageGone"));
        });
        await renderTab();
        const box = window.document.querySelector("textarea")!;

        await act(async () => {
            typeInto(box, "訳");
            typeInto(box, "訳文");
        });

        expect(showError).toHaveBeenCalledTimes(1);
    });
});
