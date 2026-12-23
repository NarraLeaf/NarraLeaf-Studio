import { useSyncExternalStore, type ReactNode } from "react";
import type { GameRuntimePreloadBridge } from "@shared/types/gameRuntime";
import { useTranslation } from "@/lib/i18n";
import { runtimeSaveNotices, type RuntimeSaveNotice, type RuntimeSaveNotices } from "../runtimeSaveFailures";
import { getShellLocale, subscribeShellLocale } from "./shellLocale";

/**
 * What a game shows while something it tried to store is unconfirmed.
 *
 * The shell's own voice, not the author's: the failure happens outside any authored screen, and the
 * player has to be able to see it over whatever the game is drawing. It sits in the top right, clear
 * of the dialogue box, and scrolls within itself so a long list never outgrows a 480x320 window.
 *
 * It is a sibling of the game rather than something the game renders, for the same reason the crash
 * screen is: the game may be exactly what cannot draw any more.
 *
 * Three rules shape the markup:
 *
 * - **It never claims an outcome the shell does not know.** A lost reply can follow a committed
 *   write, so each card says which state it is in - checked, still unknown, or cannot check - and
 *   offers only the actions that state makes meaningful.
 * - **It is news, not a modal.** Nothing here blocks the game, and every card can be put aside.
 *   A dismissed card whose outcome is still unknown leaves "Show pending reviews" behind, because
 *   dismissing it is not the same as it being resolved.
 * - **It is worded in the shell's language** (`shellLocale`), read through the hook: a title screen
 *   can change that language while a review is on screen.
 */

/**
 * The shell's buttons, written out: the runtime bundle may only reach Studio renderer code through
 * `@/lib/ui-editor`, so the shared `Button` cannot be imported here. These two lists are its `md`
 * size and its `secondary` / `ghost` variants (docs/design-system.md §3), and stay that way.
 */
const ACTION =
    "inline-flex min-h-9 cursor-default items-center justify-center gap-2 rounded-md bg-fill px-3 py-1 text-sm font-medium text-fg-muted transition-all duration-150 ease-out hover:bg-fill-strong hover:text-fg focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

/** Putting a card aside is not an action on the write, so it reads quieter than one. */
const QUIET =
    "inline-flex min-h-9 cursor-default items-center justify-center gap-2 rounded-md px-3 py-1 text-sm font-medium text-fg-muted transition-all duration-150 ease-out hover:bg-fill hover:text-fg focus:outline-none disabled:cursor-not-allowed disabled:opacity-50";

function AlertCard({ notice, store }: { notice: RuntimeSaveNotice; store: RuntimeSaveNotices }): ReactNode {
    const { t } = useTranslation();
    const checking = notice.phase === "checking";
    return (
        <div
            role="alert"
            className="nl-selectable-text rounded-lg border border-edge bg-surface-overlay p-3 text-fg shadow-2xl"
        >
            <p className="text-xs font-medium">
                {t(`game.storage.${notice.kind}`)} {notice.number}
            </p>
            {notice.kind !== "scan" && (
                <p className="mt-1 break-all text-2xs text-fg-muted">
                    {notice.target || t("game.storage.unknown")}
                </p>
            )}
            {notice.history && <p className="mt-1 text-2xs text-fg-muted">{t(`game.storage.${notice.history}`)}</p>}
            {notice.current && <p className="mt-1 text-2xs text-fg-muted">{t(`game.storage.${notice.current}`)}</p>}
            <p className="mt-2 text-xs text-fg-muted" aria-live="polite">
                {t(`game.storage.${notice.phase ?? "verify"}`)}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
                {notice.review && notice.phase !== "checked" && (
                    <button type="button" disabled={checking} onClick={() => void store.check(notice)} className={ACTION}>
                        {t("game.storage.check")}
                    </button>
                )}
                {notice.close && !checking && (
                    <button type="button" onClick={() => void store.check(notice, true)} className={ACTION}>
                        {t("game.storage.stop")}
                    </button>
                )}
                <button type="button" disabled={checking} onClick={() => store.dismiss(notice)} className={QUIET}>
                    {t("game.storage.dismiss")}
                </button>
            </div>
        </div>
    );
}

export function StorageAlerts({ bridge }: { bridge: GameRuntimePreloadBridge }): ReactNode {
    const store = runtimeSaveNotices(bridge);
    const notices = useSyncExternalStore(store.subscribe, store.snapshot);
    const { t } = useTranslation();
    // The document's own `lang` belongs to the game; this stack is the shell speaking, so it says
    // so on itself (see `shellLocale`).
    const lang = useSyncExternalStore(subscribeShellLocale, getShellLocale);
    if (!notices.length) return null;
    return (
        <div lang={lang} className="fixed right-4 top-4 z-50 flex w-80 max-w-[calc(100vw-2rem)] flex-col gap-2">
            {notices.some(notice => notice.hidden) && (
                <button type="button" onClick={() => store.restore()} className={`${QUIET} self-end`}>
                    {t("game.storage.restore")}
                </button>
            )}
            <div className="flex max-h-[70vh] flex-col gap-2 overflow-y-auto">
                {notices.filter(notice => !notice.hidden).map(notice => (
                    <AlertCard key={notice.key} notice={notice} store={store} />
                ))}
            </div>
        </div>
    );
}
