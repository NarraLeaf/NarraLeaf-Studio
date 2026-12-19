/**
 * Optional newcomer tour: the marker that records the offer was answered, and the live session
 * shared by the launcher, project wizard and workspace windows.
 */

/**
 * Which revision of the optional newcomer tour this installation has answered.
 *
 * Deliberately absent from `GLOBAL_STATE_DEFAULTS`: absence is what makes the one-time offer
 * appear. The marker advances when the offer is answered, whether the tour is started or skipped,
 * so a mid-tour exit is never followed by the same offer on the next launch.
 */
export const TUTORIAL_STATE_KEY = "app.tutorialVersion" as const;

/** The revision of the optional newcomer tour the current build offers. */
export const TUTORIAL_VERSION = 1;

/**
 * The live tutorial session, shared by every window in the tour.
 *
 * Absence means no active tour. The value is deleted when the author exits, finishes, or when the
 * app starts again, so a crash never resumes a tour the next time Studio opens.
 */
export const TUTORIAL_SESSION_KEY = "app.tutorialSession" as const;

/** The bundled project template the guided project-creation flow selects. */
export const TUTORIAL_TEMPLATE_ID = "skeleton";

const CJK_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"] as const;

/**
 * Format a chapter number for the tutorial header. Chinese and Japanese read it as a CJK numeral
 * ("第一部分", "第二部"), while other locales keep the plain number for their own copy.
 */
export function tutorialChapterOrdinal(current: number, locale: string): string {
    if (!Number.isInteger(current) || current <= 0) return String(current);
    const language = locale.toLowerCase();
    if (!language.startsWith("zh") && !language.startsWith("ja")) return String(current);
    if (current < 10) return CJK_DIGITS[current];
    if (current === 10) return "十";
    if (current < 20) return `十${CJK_DIGITS[current - 10]}`;
    if (current < 100) {
        const tens = Math.floor(current / 10);
        const ones = current % 10;
        return `${CJK_DIGITS[tens]}十${ones === 0 ? "" : CJK_DIGITS[ones]}`;
    }
    return String(current);
}

export type TutorialPhase = "launcher" | "wizard" | "workspace";

export type TutorialSession = {
    /** Identifies one run of the tour across the launcher, wizard and workspace windows. */
    id: string;
    phase: TutorialPhase;
    projectPath?: string;
    startedAt?: number;
};

const TUTORIAL_PHASES: ReadonlySet<string> = new Set<TutorialPhase>(["launcher", "wizard", "workspace"]);

/** Whether an installation carrying this stored value still needs to be asked about the tour. */
export function needsTutorialOffer(stored: unknown): boolean {
    return typeof stored !== "number" || !Number.isFinite(stored) || stored < TUTORIAL_VERSION;
}

/**
 * Whether writing `next` over the stored marker would move it backwards.
 *
 * The answer is installation state: a renderer may record that the offer was answered, never make
 * the profile look as though it still needs to be asked.
 */
export function tutorialMarkerMovesBack(stored: unknown, next: unknown): boolean {
    if (needsTutorialOffer(next)) {
        return true;
    }
    return typeof stored === "number" && Number.isFinite(stored) && (next as number) < stored;
}

/** Read a persisted tutorial session, rejecting values a damaged or older profile may carry. */
export function parseTutorialSession(stored: unknown): TutorialSession | null {
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) {
        return null;
    }
    const record = stored as Record<string, unknown>;
    if (typeof record.id !== "string" || record.id.length === 0) {
        return null;
    }
    if (typeof record.phase !== "string" || !TUTORIAL_PHASES.has(record.phase)) {
        return null;
    }
    const session: TutorialSession = { id: record.id, phase: record.phase as TutorialPhase };
    if (typeof record.projectPath === "string" && record.projectPath.length > 0) {
        session.projectPath = record.projectPath;
    }
    if (typeof record.startedAt === "number" && Number.isFinite(record.startedAt)) {
        session.startedAt = record.startedAt;
    }
    return session;
}
