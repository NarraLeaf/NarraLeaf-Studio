import { createContext, useContext, type ReactNode } from "react";

/**
 * A control whose value several things hold differently: it shows that they differ instead of one of
 * their values, and calls `touch` right before it writes what the author chose.
 *
 * `touch` is what makes choosing count for all of them. The value chosen may be the one the first of
 * them already has, and a write that changes nothing on the first says nothing about the others.
 */
export type MixedValue = { touch(): void };

const MixedValueContext = createContext<MixedValue | null>(null);

/** Marks every control inside as showing a mixed value, or (null) as showing an ordinary one. */
export function MixedValueScope({ value, children }: { value: MixedValue | null; children: ReactNode }) {
    return <MixedValueContext.Provider value={value}>{children}</MixedValueContext.Provider>;
}

/** What the control was handed, or else what the scope around it says. */
export function useMixedValue(own?: MixedValue | null): MixedValue | null {
    const around = useContext(MixedValueContext);
    return own === undefined ? around : own;
}
