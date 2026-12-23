/**
 * The row frame every project setting shares. Shared by the Settings and Game
 * sub-pages so a setting reads the same wherever it lives, and so a new group
 * costs a list of rows rather than a new layout.
 *
 * **A row's title has to say what the setting is on its own.** It is the first
 * thing read on the page - an author scanning for something scans the titles,
 * not the headings above them - so a heading groups rows, it never completes
 * their sentence. "Enabled" under a heading that says which material it enables
 * is a title that only works if the reader arrived from directly above it, and
 * most do not: they arrive from a search, a diff, or the middle of the page.
 * The cost is a little repetition between heading and title, and it is the right
 * way round to be wrong.
 */

import { HintPopover, Switch } from "@/lib/components/elements";
import { useFreezeGuard } from "@/apps/workspace/components/ui/freezeGuard";
import { PROJECT_SETTINGS_FREEZE_SCOPE } from "../projectSettingsFreeze";

export function SettingShell({
    title,
    description,
    hint,
    tooltip,
    children,
}: {
    title: string;
    description: string;
    /** Optional caveat shown behind a small info icon next to the title. */
    hint?: string;
    /**
     * Hover text for the whole row. The freeze reason goes here rather than on the control, because a
     * `disabled` switch or select never reports a hover of its own on every platform.
     */
    tooltip?: string;
    children: React.ReactNode;
}) {
    return (
        <section className="flex items-start justify-between gap-3 rounded-md border border-edge bg-fill-subtle p-3" data-tip={tooltip}>
            <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-medium text-fg">
                    <span>{title}</span>
                    {hint && <HintPopover text={hint} />}
                </div>
                <div className="mt-1 text-2xs leading-relaxed text-fg-subtle">{description}</div>
            </div>
            {children}
        </section>
    );
}

/**
 * {@link SettingShell}, but with the control on its own line underneath the label.
 *
 * The side-by-side shell is right for a switch or a two-digit number, and wrong for anything that
 * wants the width - a text field, a select whose options are track names. In a 318px panel those
 * end up at their min-content width beside the label and read as broken. Same frame, same title and
 * description, so a stacked row and a beside row still read as one surface.
 *
 * `[&>*]:min-w-0` is load-bearing rather than defensive: a grid item's `min-width` defaults to
 * min-content, and an `<input>` contributes its intrinsic `size` attribute width (~258px) to that -
 * which `min-w-0` on the input itself does NOT remove from its parent's contribution. Without the
 * clamp that number propagates up through every ungated grid to the panel, which is how this
 * surface once came to be 512px wide inside a 318px panel.
 */
export function SettingStack({
    title,
    description,
    hint,
    tooltip,
    helpTopic,
    children,
}: {
    title: string;
    description: string;
    hint?: string;
    tooltip?: string;
    /**
     * Topic `F1` resolves to anywhere inside this row. No `?` is drawn: the row already carries a
     * control, and a second glyph beside the hint icon would be a row of glyphs to skim past.
     */
    helpTopic?: string;
    children: React.ReactNode;
}) {
    return (
        <section
            className="grid gap-2 rounded-md border border-edge bg-fill-subtle p-3 [&>*]:min-w-0"
            data-tip={tooltip}
            data-help-topic={helpTopic}
        >
            <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-sm font-medium text-fg">
                    <span>{title}</span>
                    {hint && <HintPopover text={hint} />}
                </div>
                <div className="mt-1 text-2xs leading-relaxed text-fg-subtle">{description}</div>
            </div>
            {children}
        </section>
    );
}

export function SettingRow({
    title,
    description,
    hint,
    checked,
    disabled,
    onChange,
}: {
    title: string;
    description: string;
    hint?: string;
    checked: boolean;
    disabled?: boolean;
    onChange: (value: boolean) => void;
}) {
    // Every project setting writes `project.json`, so the whole surface goes read-only together. Read
    // here rather than in each section so a new setting row is frozen the day it is added.
    const freeze = useFreezeGuard(PROJECT_SETTINGS_FREEZE_SCOPE);
    const frozen = freeze.writes(disabled);
    return (
        <SettingShell title={title} description={description} hint={hint} tooltip={frozen["data-tip"]}>
            {/* No `loading`, and nothing else that follows a write in flight: a loading Switch refuses
                the click exactly as a disabled one does, and a click that lands while the previous
                one is still being written is the author's next change, not a mistake to swallow. */}
            <Switch
                size="sm"
                checked={checked}
                disabled={frozen.disabled}
                onCheckedChange={onChange}
                aria-label={title}
            />
        </SettingShell>
    );
}
