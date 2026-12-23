/**
 * The parts a plugin panel is laid out with: `ui.Panel.Root`, `.Header`, `.Toolbar`, `.Section`,
 * `.Row` and `.EmptyState`.
 *
 * A module of their own, importing nothing but React, because they are bundled twice: into
 * Studio's page with the rest of the kit (`ui.tsx`), and into the script a plugin frame runs
 * (`lib/plugins/realm/frame/ui.tsx`), where nothing else of Studio's page may follow them in.
 */

import React from "react";

type DivProps = React.HTMLAttributes<HTMLDivElement>;

function cx(...parts: Array<string | false | null | undefined>): string {
    return parts.filter(Boolean).join(" ");
}

export type PluginPanelRootProps = DivProps & {
    padded?: boolean;
};

export function PluginPanelRoot({
    padded = true,
    className,
    children,
    ...props
}: PluginPanelRootProps) {
    return (
        <div
            className={cx(
                "h-full min-h-0 bg-surface text-fg flex flex-col overflow-hidden",
                padded && "p-3",
                className,
            )}
            {...props}
        >
            {children}
        </div>
    );
}

export type PluginPanelHeaderProps = DivProps & {
    title: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
};

export function PluginPanelHeader({
    title,
    description,
    actions,
    className,
    children,
    ...props
}: PluginPanelHeaderProps) {
    return (
        <div
            className={cx("flex items-start justify-between gap-3 border-b border-edge pb-3 mb-3", className)}
            {...props}
        >
            <div className="min-w-0">
                <div className="text-sm font-semibold text-fg truncate">{title}</div>
                {description && (
                    <div className="mt-1 text-xs text-fg-muted leading-relaxed">{description}</div>
                )}
                {children}
            </div>
            {actions && (
                <div className="flex shrink-0 items-center gap-1">{actions}</div>
            )}
        </div>
    );
}

export type PluginPanelToolbarProps = DivProps;

export function PluginPanelToolbar({
    className,
    children,
    ...props
}: PluginPanelToolbarProps) {
    return (
        <div className={cx("flex items-center gap-2 pb-3", className)} {...props}>
            {children}
        </div>
    );
}

export type PluginPanelSectionProps = DivProps & {
    title?: React.ReactNode;
    actions?: React.ReactNode;
};

export function PluginPanelSection({
    title,
    actions,
    className,
    children,
    ...props
}: PluginPanelSectionProps) {
    return (
        <section className={cx("min-w-0 py-2", className)} {...props}>
            {(title || actions) && (
                <div className="mb-2 flex items-center justify-between gap-2">
                    {title && <h3 className="text-xs font-semibold text-fg">{title}</h3>}
                    {actions && <div className="flex items-center gap-1">{actions}</div>}
                </div>
            )}
            <div className="min-w-0">{children}</div>
        </section>
    );
}

export type PluginPanelRowProps = DivProps & {
    label?: React.ReactNode;
    description?: React.ReactNode;
    control?: React.ReactNode;
};

export function PluginPanelRow({
    label,
    description,
    control,
    className,
    children,
    ...props
}: PluginPanelRowProps) {
    return (
        <div className={cx("flex min-w-0 items-center justify-between gap-3 py-1.5", className)} {...props}>
            <div className="min-w-0">
                {label && <div className="text-sm text-fg truncate">{label}</div>}
                {description && <div className="mt-0.5 text-xs text-fg-subtle leading-relaxed">{description}</div>}
                {children}
            </div>
            {control && <div className="shrink-0">{control}</div>}
        </div>
    );
}

export type PluginPanelEmptyStateProps = DivProps & {
    icon?: React.ReactNode;
    title: React.ReactNode;
    description?: React.ReactNode;
    actions?: React.ReactNode;
};

export function PluginPanelEmptyState({
    icon,
    title,
    description,
    actions,
    className,
    ...props
}: PluginPanelEmptyStateProps) {
    return (
        <div
            className={cx("flex min-h-36 flex-col items-center justify-center rounded-md border border-dashed border-edge px-4 py-6 text-center", className)}
            {...props}
        >
            {icon && <div className="mb-2 text-fg-subtle">{icon}</div>}
            <div className="text-sm font-medium text-fg">{title}</div>
            {description && <div className="mt-1 max-w-xs text-xs leading-relaxed text-fg-subtle">{description}</div>}
            {actions && <div className="mt-3 flex items-center justify-center gap-2">{actions}</div>}
        </div>
    );
}
