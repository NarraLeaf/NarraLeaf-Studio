/**
 * The one-way seam from Studio's editors to a plugin that can quote what they show.
 *
 * A row button lives in the story editor, while the reference chip lives in whichever plugin owns
 * the quoting surface. Keeping the listener set here lets the editor stay unaware of that plugin's
 * id or panel, and keeps the listener per workspace context rather than in a module-global bus.
 */

import type { PluginReference } from "@/plugin";
import type { WorkspaceContext } from "@/lib/workspace/services/services";

type QuoteListener = (reference: PluginReference) => void;

const listenersByContext = new WeakMap<WorkspaceContext, Set<QuoteListener>>();

export function subscribeWorkspaceReferenceQuote(
    context: WorkspaceContext,
    listener: QuoteListener,
): () => void {
    let listeners = listenersByContext.get(context);
    if (!listeners) {
        listeners = new Set();
        listenersByContext.set(context, listeners);
    }
    listeners.add(listener);
    return () => {
        const current = listenersByContext.get(context);
        if (!current) {
            return;
        }
        current.delete(listener);
        if (current.size === 0) {
            listenersByContext.delete(context);
        }
    };
}

export function requestWorkspaceReferenceQuote(
    context: WorkspaceContext,
    reference: PluginReference,
): void {
    const listeners = listenersByContext.get(context);
    if (!listeners || listeners.size === 0) {
        return;
    }
    for (const listener of [...listeners]) {
        listener({ ...reference });
    }
}
