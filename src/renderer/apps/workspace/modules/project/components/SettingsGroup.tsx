import { createContext, useContext, useState, type ReactNode } from "react";
import { SectionTitle } from "@/lib/components/elements";

/**
 * The part of the open sub-page a jump asked for, while its mark lasts.
 *
 * Provided by the Project panel, read by the part that carries the matching {@link SettingsGroup}
 * `part` id - which is the only thing a deep link into a sub-page needs from the page itself.
 */
export const ProjectPartRevealContext = createContext<string | null>(null);

const GROUP_CLASS = "grid gap-2.5 border-t border-edge pt-3 first:border-t-0 first:pt-0 [&>*]:min-w-0";

/**
 * The mark a jump leaves on the part it opened: an outline drawn just outside the group, clear of
 * its heading and controls.
 */
const REVEALED_CLASS = "rounded-md outline outline-1 outline-offset-4 outline-primary";

/**
 * One titled part of a project sub-page.
 *
 * The sub-pages hold several parts each now, so a part needs a name of its own. This is that name,
 * and it is a heading - `text-xs` on `fg` - rather than the `FieldLabel` eyebrow used by the groups
 * *inside* a part (the preference groups, the lint categories). Two weights, two levels, and no
 * third: a page that needs a third level is two pages.
 *
 * The hairline belongs above the heading and is dropped on the first group, where it would only
 * double the border the sub-page header already draws. `first:` rather than a prop, so a page that
 * reorders its parts cannot forget to move the flag - which also means every part must be a direct
 * child of the page's grid (a component rendering two parts returns a fragment, not a wrapper).
 *
 * `group/help` on the header block so a `HelpTrigger` passed as `trailing` reveals on hover, the same
 * way a panel header carries one.
 *
 * The heading and its `trailing` controls are their own row, centred against each other, and the
 * description sits *under* both. A control is taller than a `text-xs` line, so aligning the two on
 * the block would hang the heading off the top of the button beside it - which is what a row of
 * `items-start` did. Centring on the row holds for any control height, and it is the heading the
 * button belongs to, not the paragraph below it.
 */
export function SettingsGroup({
    title,
    description,
    trailing,
    helpTopic,
    part,
    startsFolded,
    children,
}: {
    title: string;
    /** One line under the heading, for a part whose rows do not say it between them. */
    description?: string;
    /** The part's own actions, on the heading row. */
    trailing?: ReactNode;
    /** Tags the whole part for `F1`. */
    helpTopic?: string;
    /**
     * The part's address for a deep link (`projectPage` jump targets): a part with one is scrolled
     * into view and marked when a jump names it.
     */
    part?: string;
    /**
     * Makes the heading a toggle, and says whether the part opens folded: for one most projects have
     * no use for. Read once, so a value that changes later does not fold what the author is editing.
     */
    startsFolded?: boolean;
    children: ReactNode;
}) {
    const [folded, setFolded] = useState(startsFolded === true);
    const revealedPart = useContext(ProjectPartRevealContext);
    const revealed = part !== undefined && revealedPart === part;
    return (
        <section
            className={revealed ? `${GROUP_CLASS} ${REVEALED_CLASS}` : GROUP_CLASS}
            data-help-topic={helpTopic}
            data-project-part={part}
            data-revealed={revealed ? "" : undefined}
        >
            <div className="group/help min-w-0">
                {startsFolded !== undefined ? (
                    <SectionTitle collapsed={folded} onToggle={() => setFolded(value => !value)} actions={trailing}>
                        <span className="text-xs font-medium">{title}</span>
                    </SectionTitle>
                ) : (
                    <div className="flex min-w-0 items-center justify-between gap-2">
                        <h3 className="min-w-0 truncate text-xs font-medium text-fg">{title}</h3>
                        {trailing ? <div className="flex shrink-0 items-center gap-1">{trailing}</div> : null}
                    </div>
                )}
                {description ? (
                    <p className="mt-1 text-2xs leading-relaxed text-fg-subtle">{description}</p>
                ) : null}
            </div>
            {folded ? null : children}
        </section>
    );
}
