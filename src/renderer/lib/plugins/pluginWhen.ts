/**
 * A plugin's `when` conditions and the context keys they read, as Studio keeps them for one plugin.
 *
 * Studio's store takes `when` as a function. A plugin may still pass one while it runs in the page,
 * but what it is meant to write - and all it can write from a frame of its own - is an expression
 * (`realm/when.ts`). This is where an expression becomes the function the store calls: it reads
 * Studio's own keys from the focus it is handed and from the freeze service, and the plugin's keys
 * from what the plugin last set.
 */

import type {
    ActionDefinition,
    ActionGroup,
    ActionMenuItem,
    ActionSeparator,
    ActionSubmenu,
} from "@/apps/workspace/registry/types";
import type { FocusContext, Keybinding } from "@/lib/workspace/services/ui/types";
import { createWhenKeys, parseWhen, type WhenValue } from "./realm/when";

/**
 * When a contribution is offered: an expression over context keys.
 *
 *     when: "focus.area == 'editor' && notes.hasSelection"
 *
 * Studio answers `focus.area`, `focus.target` and `workspace.frozen`; every other key is one the
 * plugin sets with `app.services.ui.context.set`. `project/docs/studio-api.md` has the whole language.
 *
 * Write an expression. A function is taken only from the plugins that come with Studio; from every
 * other, which runs in a frame of its own, it is refused where it is registered.
 */
export type PluginWhen = string | ((context: FocusContext) => boolean);

export type PluginActionDefinition = Omit<ActionDefinition, "when"> & { when?: PluginWhen };
export type PluginActionSubmenu = Omit<ActionSubmenu, "items"> & { items: PluginActionMenuItem[] };
export type PluginActionMenuItem = PluginActionDefinition | PluginActionSubmenu | ActionSeparator;
export type PluginActionGroup = Omit<ActionGroup, "actions" | "items"> & {
    actions?: (PluginActionDefinition | ActionSeparator)[];
    items?: PluginActionMenuItem[];
};
export type PluginKeybinding = Omit<Keybinding, "when"> & { when?: PluginWhen };

/** What a context key may hold. */
export type PluginContextValue = WhenValue;

/**
 * The values a plugin's `when` expressions read.
 *
 * Set a key whenever what it describes changes; Studio evaluates the expressions that name it
 * from then on. Keys are the plugin's own - no other plugin reads them - and `focus.*`,
 * `workspace.*` and `studio.*` are Studio's and cannot be set. `null` clears a key.
 */
export type PluginContextService = {
    set(key: string, value: PluginContextValue | null): void;
};

export type PluginWhenScope = {
    action(action: PluginActionDefinition): ActionDefinition;
    group(group: PluginActionGroup): ActionGroup;
    keybinding(keybinding: PluginKeybinding): Keybinding;
    /** Set or clear a key. Throws on a key or a value that cannot be held. */
    set(key: unknown, value: unknown): void;
};

function isSeparator(item: unknown): item is ActionSeparator {
    return typeof item === "object" && item !== null && (item as { separator?: unknown }).separator === true;
}

function isSubmenu(item: PluginActionMenuItem): item is PluginActionSubmenu {
    return Array.isArray((item as { items?: unknown }).items);
}

/** Whether anything in a menu is offered by an expression, and so changes with the keys. */
export function readsContextKeys(items: readonly PluginActionMenuItem[] | undefined): boolean {
    return (items ?? []).some(item =>
        isSeparator(item) ? false : isSubmenu(item) ? readsContextKeys(item.items) : typeof item.when === "string");
}

/**
 * @param options.frozen What `workspace.frozen` answers.
 * @param options.changed Called when a key that expressions may read has changed, so whatever
 *   is drawn from them can be drawn again.
 */
export function createPluginWhenScope(options: { frozen(): boolean; changed(): void }): PluginWhenScope {
    const keys = createWhenKeys();

    const compile = (when: unknown, whose: string): ActionDefinition["when"] => {
        if (when === undefined || typeof when === "function") {
            return when as ActionDefinition["when"];
        }
        if (typeof when !== "string") {
            throw new TypeError(`${whose} \`when\` is an expression, written as text.`);
        }
        const expression = parseWhen(when);
        return focus => expression(key => {
            switch (key) {
                case "focus.area":
                    return focus.area;
                case "focus.target":
                    return focus.targetId;
                case "workspace.frozen":
                    return options.frozen();
                default:
                    return keys.read(key);
            }
        });
    };

    const action = (definition: PluginActionDefinition): ActionDefinition =>
        ({ ...definition, when: compile(definition.when, "An action's") });
    const menuItem = (item: PluginActionMenuItem): ActionMenuItem => {
        if (isSeparator(item)) {
            return item;
        }
        return isSubmenu(item) ? { ...item, items: item.items.map(menuItem) } : action(item);
    };

    return {
        action,
        group: group => ({
            ...group,
            actions: group.actions?.map(item => (isSeparator(item) ? item : action(item))),
            items: group.items?.map(menuItem),
        }),
        keybinding: keybinding => ({ ...keybinding, when: compile(keybinding.when, "A keybinding's") }),
        set: (key, value) => {
            if (keys.set(key, value)) {
                options.changed();
            }
        },
    };
}
