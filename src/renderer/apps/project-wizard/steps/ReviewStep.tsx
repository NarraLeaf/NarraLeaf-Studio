import { useTranslation } from "@/lib/i18n";
import { localeAutonym } from "@shared/types/localization";
import { formatStageSize, parseStageSize } from "@shared/types/stageSize";
import { NARRALEAF_TEAM } from "@shared/constants/servers";
import { ProjectData, ProjectTemplate, PublishTarget } from "../types";

/** The parts of the template that do come in, as one line in the author's language. */
function keptPartsSummary(template: ProjectTemplate, leaveOut: readonly string[], locale: string, none: string): string {
    const kept = template.parts.filter(part => !leaveOut.includes(part.id)).map(part => part.name);
    return kept.length > 0 ? new Intl.ListFormat(locale, { type: "conjunction" }).format(kept) : none;
}

interface ReviewStepProps {
    projectData: ProjectData;
    /** The template entry the author picked, when the list has finished loading. */
    template: ProjectTemplate | null;
    /** The server this project is going on to, when it was started from one. */
    publishTo?: PublishTarget | null;
}

/**
 * The last look before anything is written.
 *
 * **Only what cannot be taken back.** Every row here is either impossible to change afterwards
 * (app id, stage size), or is where the files land, or is a thing pressing Create does beyond
 * writing them (version control). The optional details are deliberately absent: restating a
 * description the author can edit in the project panel a minute later turns the page that exists
 * to catch mistakes into a page that is skimmed.
 */
export function ReviewStep({ projectData, template, publishTo = null }: ReviewStepProps) {
    const { t, locale } = useTranslation();
    const stageSize = parseStageSize(projectData.resolution);
    const templateName = template
        ? (template.nameKey ? t(template.nameKey) : template.name)
        : projectData.template;

    const rows: { label: string; value: string }[] = [
        { label: t("wizard.review.template"), value: templateName },
        // Only when something was left out: a template taken whole is what the template row says.
        ...(template && projectData.leaveOutParts.length > 0
            ? [{
                label: t("wizard.template.parts.label"),
                value: keptPartsSummary(template, projectData.leaveOutParts, locale, t("wizard.template.parts.none")),
            }]
            : []),
        { label: t("wizard.project.name"), value: projectData.name },
        { label: t("wizard.fields.appId"), value: projectData.appId },
        { label: t("wizard.fields.stageSize"), value: stageSize ? formatStageSize(stageSize) : "" },
        {
            label: t("wizard.fields.scriptLocale"),
            value: projectData.sourceLocale ? localeAutonym(projectData.sourceLocale) : "",
        },
        { label: t("wizard.fields.location"), value: projectData.location },
        // The server replaces the version-control row rather than sitting beside it: sending
        // a project is what makes it versioned, so two rows would be one answer told twice.
        ...(publishTo === null
            ? [{
                label: t("wizard.fields.versionControl"),
                value: projectData.versionControl === "none" ? t("common.none") : NARRALEAF_TEAM,
            }]
            : [
                { label: t("wizard.review.server"), value: publishTo.server },
                // **The app id, and it is here because it is not the name.** A repository is
                // addressed as `lore://host:port/<name>`, which cannot carry a space, so the
                // project is registered under the one identifier that is always spellable
                // there. Named on the page that exists to catch surprises, rather than found
                // out later on somebody else's list.
                { label: t("wizard.source.parsedName"), value: projectData.appId },
            ]),
    ];

    return (
        <div className="h-full overflow-y-auto p-5" data-tour="wizard-review">
            <div className="max-w-xl overflow-hidden rounded-md border border-edge">
                {rows.map((row, index) => (
                    <div
                        key={row.label}
                        className={`flex items-baseline justify-between gap-4 px-3 py-2 text-sm ${
                            index > 0 ? "border-t border-edge" : ""
                        }`}
                    >
                        <span className="shrink-0 text-fg-muted">{row.label}</span>
                        <span className="min-w-0 break-all text-right text-fg">
                            {row.value || t("wizard.review.notSpecified")}
                        </span>
                    </div>
                ))}
            </div>
        </div>
    );
}
