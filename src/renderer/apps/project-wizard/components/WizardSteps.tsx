import { Check } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { StepConfig, WizardStep } from "../types";

interface WizardStepsProps {
    steps: StepConfig[];
    currentStep: WizardStep;
    /** Go back to a page already passed. Pages ahead are not offered. */
    onGoBack?: (step: WizardStep) => void;
}

/**
 * Where the author is, said once.
 *
 * This replaced a header that said it three times over - a percentage bar, a row of numbered dots
 * joined by rules, and "Step 2 of 4" - stacked above every page and costing a fifth of a window
 * that cannot be resized. A vertical rail says the same thing in the margin, and it says the part
 * the bar could not: what the remaining pages are called.
 *
 * Pages already passed can be clicked to go back to, as first-run setup's rail can. Pages ahead
 * cannot: they gate each other (there is no location to validate before there is an app id to
 * derive one from), so they stay plain text rather than a row of dead targets.
 */
export function WizardSteps({ steps, currentStep, onGoBack }: WizardStepsProps) {
    const currentIndex = steps.findIndex(step => step.key === currentStep);

    return (
        <nav className="w-36 shrink-0 border-r border-edge py-3">
            {steps.map((step, index) => {
                const done = index < currentIndex;
                const active = index === currentIndex;
                const className = cn(
                    "flex w-full items-center gap-1.5 border-l-2 py-1.5 pl-3 pr-2 text-left text-xs",
                    active ? "border-primary text-fg" : "border-transparent",
                    !active && (done ? "text-fg-muted" : "text-fg-subtle"),
                );
                if (done && onGoBack) {
                    return (
                        <button
                            key={step.key}
                            type="button"
                            onClick={() => onGoBack(step.key)}
                            className={cn(className, "cursor-default hover:bg-fill hover:text-fg focus-visible:bg-fill focus-visible:text-fg")}
                        >
                            <Check className="h-3 w-3 shrink-0" />
                            <span className="truncate">{step.label}</span>
                        </button>
                    );
                }
                return (
                    <div key={step.key} aria-current={active ? "step" : undefined} className={className}>
                        {done ? <Check className="h-3 w-3 shrink-0" /> : null}
                        <span className="truncate">{step.label}</span>
                    </div>
                );
            })}
        </nav>
    );
}
