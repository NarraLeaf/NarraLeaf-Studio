/**
 * `ui.useFreezeGuard()` for a plugin that runs in a frame of its own.
 *
 * Whether the view's writing controls are off, and the sentence that says why, are worked out by
 * Studio and sent with the view (`RealmViewFreeze`). What is here is only the shape Studio's own
 * guard has, built from that answer - the same few rules as `makeFreezeGuard` in
 * apps/workspace/components/ui/freezeGuard.ts, which cannot be imported into the frame because it
 * reads Studio's own state. A test holds the two to the same answers.
 *
 * As everywhere, this is only the half that keeps a panel from offering what cannot happen. What
 * stops a write is Studio refusing it, whatever a plugin's controls look like.
 */

import * as React from "react";
import type { FreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import type { RealmViewFreeze } from "../protocol";

export const NOT_FROZEN: RealmViewFreeze = Object.freeze({ frozen: false, reason: "" });

/** What Studio last said for the view a component is drawn in. */
export const RealmFreezeContext = React.createContext<RealmViewFreeze>(NOT_FROZEN);

export function frameFreezeGuard({ frozen, reason }: RealmViewFreeze): FreezeGuard {
    return {
        frozen,
        reason,
        writes(ownDisabled = false, ownTooltip) {
            return {
                disabled: ownDisabled || frozen,
                "data-tip": ownDisabled ? ownTooltip : frozen ? reason : ownTooltip,
            };
        },
        menuRow(ownDisabled = false) {
            return { disabled: ownDisabled || frozen, tooltip: !ownDisabled && frozen ? reason : undefined };
        },
        gesture(handler) {
            return frozen ? undefined : handler;
        },
        run(handler) {
            return (...args) => (frozen ? undefined : handler(...args));
        },
    };
}

// What Studio last said for what is drawn from no view: a dialog an action opened.
let ambient: RealmViewFreeze = NOT_FROZEN;
const ambientListeners = new Set<() => void>();

export function setAmbientFreeze(freeze: RealmViewFreeze): void {
    ambient = freeze;
    for (const listener of [...ambientListeners]) {
        listener();
    }
}

export function useAmbientFreeze(): RealmViewFreeze {
    return React.useSyncExternalStore(
        listener => {
            ambientListeners.add(listener);
            return () => ambientListeners.delete(listener);
        },
        () => ambient,
    );
}

/**
 * A plugin may name the document it edits, as Studio's own panels do to stay live inside a
 * partial freeze. In a frame that is not looked at: a view is switched off by any freeze, which is
 * the answer for a surface that names nothing, and the safe one.
 */
export function useFreezeGuard(_scope?: string | readonly string[]): FreezeGuard {
    const freeze = React.useContext(RealmFreezeContext);
    return React.useMemo(() => frameFreezeGuard(freeze), [freeze]);
}
