/**
 * The three bands a dialog's contents are laid out in.
 *
 * A module of their own, importing nothing but React and the class helper, because they are
 * drawn from two places: Studio's own dialogs, and the contents of a dialog a plugin in a frame of
 * its own asks Studio to show - which the plugin draws, inside the dialog Studio draws
 * (lib/plugins/realm/frame/standIns.tsx).
 */

import React from "react";
import { cn } from "../../utils/cn";

/**
 * Modal header component for consistent styling
 */
export function ModalHeader({
    className = "",
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={cn("flex items-center justify-between px-6 py-4 border-b border-edge", className)}>
            {children}
        </div>
    );
}

/**
 * Modal body component
 */
export function ModalBody({
    className = "",
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={cn("px-6 py-4 text-fg", className)}>
            {children}
        </div>
    );
}

/**
 * Modal footer component
 */
export function ModalFooter({
    className = "",
    children,
}: {
    className?: string;
    children: React.ReactNode;
}) {
    return (
        <div className={cn("flex items-center justify-end gap-2 px-6 py-4 border-t border-edge bg-surface-overlay", className)}>
            {children}
        </div>
    );
}
