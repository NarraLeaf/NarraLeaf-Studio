import { describe, expect, it, vi } from "vitest";
import type { ContextMenuDef } from "@/lib/components/elements/ContextMenu";
import type { WorkspaceFreezeReason } from "@/lib/app/writeFreeze";
import { createTranslator, type LocaleCode, type TranslationKey } from "@shared/i18n";
import { freezeContextMenuRows, freezeUnavailableKey, isDeferredWriteAllowed, isFreezeBlocking, makeFreezeGuard } from "./freezeGuard";

/**
 * The frozen editors' read-only affordance, asserted on the decision rather than on rendered React.
 *
 * There is no component-test precedent under `apps/workspace/**` (no testing-library, no jsdom
 * harness), and the thing worth pinning is not the markup: it is that a blocked control keeps
 * rendering with a reason, that an already-disabled one does not start blaming the freeze, and that a
 * gesture comes back as `undefined` rather than as a handler that does nothing. The last is the one
 * that would go wrong quietly - a drag that starts and refuses to drop reads as a broken editor.
 */

const REASON = "Not available while the project is frozen — unfreeze it to use this again.";

describe("isDeferredWriteAllowed", () => {
    it("lets an unprompted bake run on a writable workspace", () => {
        expect(isDeferredWriteAllowed(false)).toBe(true);
    });

    it("defers it while frozen, so opening a panel writes nothing", () => {
        expect(isDeferredWriteAllowed(true)).toBe(false);
    });
});

/**
 * The sentence on a greyed control names a way out, so it has to be the way out this freeze has.
 */
describe("freezeUnavailableKey", () => {
    it("sends an author looking at a past version to the control that leaves it", () => {
        const key = freezeUnavailableKey({ kind: "revision", revision: "rev-1", label: "#3" });

        expect(key).toBe("workspace.shell.freeze.unavailableRevision");
        // Said with the words on that control, in every language, and without the word for
        // unfreezing - there is no such button while a version is open.
        const said = (locale: LocaleCode, name: TranslationKey) => createTranslator(locale).t(name);
        for (const [locale, unfreeze] of [["zh", "解除冻结"], ["zh-Hant", "解除凍結"], ["ja", "凍結"], ["en", "nfreeze"]] as const) {
            expect(said(locale, key)).not.toContain(unfreeze);
        }
        for (const locale of ["zh", "zh-Hant", "ja"] as const) {
            // The Japanese label ends in the dictionary form the sentence conjugates.
            const leave = said(locale, "workspace.shell.versionControl.returnToCurrent").replace(/る$/, "");
            expect(said(locale, key)).toContain(leave);
        }
        expect(said("en", key).toLowerCase())
            .toContain(said("en", "workspace.shell.versionControl.returnToCurrent").toLowerCase());
    });

    it("keeps the ordinary sentence for a freeze that is unfrozen, and the session's for a session", () => {
        expect(freezeUnavailableKey({ kind: "manual" })).toBe("workspace.shell.freeze.unavailable");
        expect(freezeUnavailableKey(null)).toBe("workspace.shell.freeze.unavailable");
        expect(freezeUnavailableKey({ kind: "live-session", session: "room-1", writable: [] }))
            .toBe("workspace.shell.freeze.unavailableLive");
        expect(freezeUnavailableKey({ kind: "live-session", session: "team-documents", writable: [] }))
            .toBe("workspace.shell.freeze.unavailableTeam");
    });
});

describe("isFreezeBlocking", () => {
    const SESSION_STORY = "editor/story/stories/chapter-one/storydoc.json";
    const OTHER_STORY = "editor/story/stories/chapter-two/storydoc.json";
    const LIVE_SESSION: WorkspaceFreezeReason = {
        kind: "live-session",
        session: "room-1",
        writable: [SESSION_STORY],
    };

    it("blocks nothing while the workspace is writable", () => {
        expect(isFreezeBlocking(null)).toBe(false);
        expect(isFreezeBlocking(null, SESSION_STORY)).toBe(false);
    });

    it("blocks a caller that names no document, whatever the freeze is", () => {
        // The default the dozens of un-migrated call sites rely on. A default that answered
        // "writable" would unlock every one of them the day a partial freeze shipped.
        expect(isFreezeBlocking({ kind: "manual" })).toBe(true);
        expect(isFreezeBlocking(LIVE_SESSION)).toBe(true);
    });

    it("leaves the session's own document alone, and refuses every other one", () => {
        expect(isFreezeBlocking(LIVE_SESSION, SESSION_STORY)).toBe(false);
        expect(isFreezeBlocking(LIVE_SESSION, OTHER_STORY)).toBe(true);
        expect(isFreezeBlocking(LIVE_SESSION, "editor/characters/characters.json")).toBe(true);
    });

    it("blocks a caller that names several documents unless EVERY one is allowed", () => {
        // The asset library is the first surface with more than one file behind it - its rows are
        // filed in a shard per type - and a session carries all of them or none. "Any of them" would
        // offer an edit that lands in one shard and is refused in the next, which is the half that
        // lands that makes it hard to notice.
        const bothCarried: WorkspaceFreezeReason = {
            kind: "live-session",
            session: "room-1",
            writable: [SESSION_STORY, OTHER_STORY],
        };
        expect(isFreezeBlocking(bothCarried, [SESSION_STORY, OTHER_STORY])).toBe(false);
        expect(isFreezeBlocking(LIVE_SESSION, [SESSION_STORY, OTHER_STORY])).toBe(true);
        expect(isFreezeBlocking(LIVE_SESSION, [SESSION_STORY])).toBe(false);
        // An empty list is a caller that names nothing to refuse, not a caller that named nothing.
        expect(isFreezeBlocking(LIVE_SESSION, [])).toBe(false);
    });

    it("blocks a scoped caller under every total freeze", () => {
        // Naming a document is not a way out of a freeze; it is a way of asking the one predicate
        // that knows whether this freeze is partial, and four of the five are not.
        for (const kind of ["manual", "merge", "recovery"] as const) {
            expect(isFreezeBlocking({ kind }, SESSION_STORY), kind).toBe(true);
        }
        expect(isFreezeBlocking({ kind: "revision", revision: "abc" }, SESSION_STORY)).toBe(true);
    });
});

describe("makeFreezeGuard - writes()", () => {
    it("leaves a control alone while the workspace is writable", () => {
        expect(makeFreezeGuard(false, REASON).writes()).toEqual({ disabled: false, "data-tip": undefined });
    });

    it("disables and explains while frozen", () => {
        expect(makeFreezeGuard(true, REASON).writes()).toEqual({ disabled: true, "data-tip": REASON });
    });

    it("keeps the caller's own tooltip when the workspace is writable", () => {
        expect(makeFreezeGuard(false, REASON).writes(false, "Add row")).toEqual({
            disabled: false,
            "data-tip": "Add row",
        });
    });

    it("replaces the caller's tooltip while frozen, so a greyed button is never unexplained", () => {
        expect(makeFreezeGuard(true, REASON).writes(false, "Add row")).toEqual({
            disabled: true,
            "data-tip": REASON,
        });
    });

    it("does not blame the freeze for a control that was already disabled", () => {
        // The lie this prevents outlives the thaw: the author unfreezes, the button is still off, and
        // the last thing it told them was that freezing was why.
        expect(makeFreezeGuard(true, REASON).writes(true, "Select a scene first")).toEqual({
            disabled: true,
            "data-tip": "Select a scene first",
        });
        expect(makeFreezeGuard(false, REASON).writes(true, "Select a scene first")).toEqual({
            disabled: true,
            "data-tip": "Select a scene first",
        });
    });
});

describe("makeFreezeGuard - menuRow()", () => {
    it("puts the reason on the row, now that `ContextMenuItemDef` has somewhere to put one", () => {
        expect(makeFreezeGuard(true, REASON).menuRow()).toEqual({ disabled: true, tooltip: REASON });
        expect(makeFreezeGuard(false, REASON).menuRow()).toEqual({ disabled: false, tooltip: undefined });
    });

    it("keeps a row that was already disabled disabled, and does not blame the freeze for it", () => {
        expect(makeFreezeGuard(false, REASON).menuRow(true)).toEqual({ disabled: true, tooltip: undefined });
        expect(makeFreezeGuard(true, REASON).menuRow(true)).toEqual({ disabled: true, tooltip: undefined });
    });
});

describe("makeFreezeGuard - gesture()", () => {
    it("passes the handler through untouched while writable, by identity", () => {
        const handler = () => {};
        expect(makeFreezeGuard(false, REASON).gesture(handler)).toBe(handler);
    });

    it("withholds the handler entirely while frozen", () => {
        // `undefined`, not a no-op: `draggable`, `onDragOver` and React Flow's `nodesDraggable` key
        // off whether a handler is present, and half a gesture looks like a defect.
        expect(makeFreezeGuard(true, REASON).gesture(() => {})).toBeUndefined();
    });
});

describe("freezeContextMenuRows", () => {
    /** The shape the UI editor's canvas menu comes back in: read-only rows, writes, and a submenu. */
    function canvasMenu(): ContextMenuDef {
        return [
            { id: "paste", label: "Paste", onClick: () => {} },
            { id: "insert", label: "Insert", submenu: [{ id: "insert:nl.text", label: "Text", onClick: () => {} }] },
            { id: "select-all", label: "Select All", onClick: () => {} },
            { separator: true, id: "sep-edit" },
            { id: "copy", label: "Copy", onClick: () => {} },
            { id: "delete", label: "Delete", onClick: () => {} },
        ];
    }

    const READ_ONLY = new Set(["copy", "select-all"]);

    it("returns the menu untouched while writable, by identity", () => {
        const items = canvasMenu();
        expect(freezeContextMenuRows(items, false, READ_ONLY)).toBe(items);
    });

    it("disables every row that is not named read-only", () => {
        const frozen = freezeContextMenuRows(canvasMenu(), true, READ_ONLY);
        const disabledById = new Map(
            frozen.filter(item => !("separator" in item && item.separator)).map(item => [item.id, (item as { disabled?: boolean }).disabled]),
        );
        expect(disabledById.get("paste")).toBe(true);
        expect(disabledById.get("delete")).toBe(true);
        expect(disabledById.get("copy")).toBeUndefined();
        expect(disabledById.get("select-all")).toBeUndefined();
    });

    it("keeps a submenu openable and disables what is inside it", () => {
        // A group that could not be opened would hide what the freeze is doing, and the author is here
        // to look at the project - so the parent stays live and the leaves go inert.
        const frozen = freezeContextMenuRows(canvasMenu(), true, READ_ONLY);
        const insert = frozen.find(item => item.id === "insert") as { disabled?: boolean; submenu: ContextMenuDef };
        expect(insert.disabled).toBeUndefined();
        expect((insert.submenu[0] as { disabled?: boolean }).disabled).toBe(true);
    });

    it("leaves separators alone", () => {
        const frozen = freezeContextMenuRows(canvasMenu(), true, READ_ONLY);
        expect(frozen.find(item => item.id === "sep-edit")).toEqual({ separator: true, id: "sep-edit" });
    });

    it("does not mutate the menu it was given - the caller rebuilds it after the thaw", () => {
        const items = canvasMenu();
        freezeContextMenuRows(items, true, READ_ONLY);
        expect((items[0] as { disabled?: boolean }).disabled).toBeUndefined();
    });

    it("puts the reason on the rows it switches off, and only on those", () => {
        const frozen = freezeContextMenuRows(canvasMenu(), true, READ_ONLY, REASON);
        const tooltipById = new Map(
            frozen
                .filter(item => !("separator" in item && item.separator))
                .map(item => [item.id, (item as { tooltip?: string }).tooltip]),
        );
        expect(tooltipById.get("paste")).toBe(REASON);
        expect(tooltipById.get("delete")).toBe(REASON);
        expect(tooltipById.get("copy")).toBeUndefined();
        // A submenu parent stays live, so it gets no reason - its leaves do.
        expect(tooltipById.get("insert")).toBeUndefined();
        const insert = frozen.find(item => item.id === "insert") as { submenu: ContextMenuDef };
        expect((insert.submenu[0] as { tooltip?: string }).tooltip).toBe(REASON);
    });

    it("keeps a row's own tooltip, which describes the action the author is looking at", () => {
        const items: ContextMenuDef = [{ id: "delete", label: "Delete", tooltip: "Removes the element", onClick: () => {} }];
        const frozen = freezeContextMenuRows(items, true, READ_ONLY, REASON);
        expect((frozen[0] as { tooltip?: string }).tooltip).toBe("Removes the element");
    });
});

describe("makeFreezeGuard - run()", () => {
    it("calls through and returns the result while writable", () => {
        const handler = vi.fn((n: number) => n + 1);
        expect(makeFreezeGuard(false, REASON).run(handler)(1)).toBe(2);
        expect(handler).toHaveBeenCalledWith(1);
    });

    it("never calls the handler while frozen", () => {
        const handler = vi.fn(() => "written");
        expect(makeFreezeGuard(true, REASON).run(handler)()).toBeUndefined();
        expect(handler).not.toHaveBeenCalled();
    });
});
