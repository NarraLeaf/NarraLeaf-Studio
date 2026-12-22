import { describe, expect, it, vi } from "vitest";
import { FocusArea, type FocusContext } from "@/lib/workspace/services/ui/types";
import { createPluginWhenScope, readsContextKeys, type PluginActionDefinition } from "./pluginWhen";

const EDITOR: FocusContext = { area: FocusArea.Editor, targetId: "com.example.notes.tab" };
const LEFT: FocusContext = { area: FocusArea.LeftPanel, targetId: "com.example.notes.panel" };

function scope(frozen = false) {
    const state = { frozen };
    const changed = vi.fn();
    return { state, changed, when: createPluginWhenScope({ frozen: () => state.frozen, changed }) };
}

const action = (when: PluginActionDefinition["when"]): PluginActionDefinition =>
    ({ id: "com.example.notes.run", label: "Run", onClick: () => undefined, when });

describe("a plugin's `when`, as Studio's store takes it", () => {
    it("is answered from the focus Studio hands it, the freeze, and the plugin's own keys", () => {
        const { when, state } = scope();
        const offered = when.action(action("focus.area == 'editor' && !workspace.frozen && notes.hasSelection")).when!;
        expect(offered(EDITOR)).toBe(false);
        when.set("notes.hasSelection", true);
        expect(offered(EDITOR)).toBe(true);
        expect(offered(LEFT)).toBe(false);
        state.frozen = true;
        expect(offered(EDITOR)).toBe(false);
        state.frozen = false;
        when.set("notes.hasSelection", null);
        expect(offered(EDITOR)).toBe(false);

        expect(when.action(action("focus.target == 'com.example.notes.panel'")).when!(LEFT)).toBe(true);
        expect(when.action(action("focus.target == 'com.example.notes.panel'")).when!({ area: FocusArea.None })).toBe(false);
    });

    it("leaves a function as it is, and an action without one always offered", () => {
        const { when } = scope();
        const own = () => false;
        expect(when.action(action(own)).when).toBe(own);
        expect(when.action(action(undefined)).when).toBeUndefined();
        expect(when.keybinding({ id: "k", key: "ctrl+k", handler: () => undefined }).when).toBeUndefined();
    });

    it("throws where the contribution is registered when the expression is not one", () => {
        const { when } = scope();
        expect(() => when.action(action("focus.area = 'editor'"))).toThrow(/`=` is written `==`/);
        expect(() => when.keybinding({ id: "k", key: "ctrl+k", handler: () => undefined, when: "a &&" })).toThrow(/stops short/);
        expect(() => when.action(action(5 as never))).toThrow(/An action's `when` is an expression/);
        expect(() => when.keybinding({ id: "k", key: "ctrl+k", handler: () => undefined, when: {} as never })).toThrow(/A keybinding's `when`/);
        expect(() => when.group({
            id: "g",
            label: "Notes",
            items: [{ id: "sub", label: "More", items: [action("((")] }],
        })).toThrow(/stops short/);
    });

    it("reads every row of a menu, however deep, and keeps separators and submenus as they are", () => {
        const { when } = scope();
        when.set("notes.count", 2);
        const group = when.group({
            id: "g",
            label: "Notes",
            actions: [action("notes.count == 2"), { separator: true }],
            items: [
                { separator: true },
                { id: "sub", label: "More", items: [action("notes.count == 3"), { id: "deeper", label: "Deeper", items: [action("notes.count")] }] },
            ],
        });
        const [first, separator] = group.actions!;
        expect((first as { when: (focus: FocusContext) => boolean }).when(EDITOR)).toBe(true);
        expect(separator).toEqual({ separator: true });
        const submenu = group.items![1] as { label: string; items: Array<{ when?: (focus: FocusContext) => boolean; items?: Array<{ when: (focus: FocusContext) => boolean }> }> };
        expect(submenu.label).toBe("More");
        expect(submenu.items[0]!.when!(EDITOR)).toBe(false);
        expect(submenu.items[1]!.items![0]!.when(EDITOR)).toBe(true);
    });

    it("says a key changed only when it did", () => {
        const { when, changed } = scope();
        when.set("notes.open", true);
        when.set("notes.open", true);
        expect(changed).toHaveBeenCalledTimes(1);
        when.set("notes.open", false);
        when.set("notes.open", null);
        when.set("notes.open", null);
        expect(changed).toHaveBeenCalledTimes(3);
        expect(() => when.set("focus.area", "editor")).toThrow(/Studio's own/);
        expect(() => when.set("notes.open", {})).toThrow(/A context key holds/);
        expect(changed).toHaveBeenCalledTimes(3);
    });

    it("does not let one plugin's keys answer another's expressions", () => {
        const first = scope();
        const second = scope();
        first.when.set("shared.name", true);
        expect(first.when.action(action("shared.name")).when!(EDITOR)).toBe(true);
        expect(second.when.action(action("shared.name")).when!(EDITOR)).toBe(false);
    });
});

describe("whether a menu is offered by expressions", () => {
    it("is so when any row in it is, at any depth", () => {
        expect(readsContextKeys(undefined)).toBe(false);
        expect(readsContextKeys([action(undefined), action(() => true), { separator: true }])).toBe(false);
        expect(readsContextKeys([action("a")])).toBe(true);
        expect(readsContextKeys([{ id: "sub", label: "More", items: [{ separator: true }, action("a")] }])).toBe(true);
    });
});
