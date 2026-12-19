import { Loader2 } from "lucide-react";
import { Button, Modal } from "@/lib/components/elements";
import { useTranslation } from "@/lib/i18n";

/** Final prompt after the build chapter: explain where to get help and offer to restore the project. */
export function TutorialCompleteDialog({
    open,
    busy,
    error,
    onOpenDocs,
    onKeep,
    onRestore,
}: {
    open: boolean;
    busy: boolean;
    error: string | null;
    onOpenDocs: () => void;
    onKeep: () => void;
    onRestore: () => void;
}) {
    const { t } = useTranslation();

    return (
        <Modal
            isOpen={open}
            onClose={() => undefined}
            title={t("tutorial.completion.title")}
            size="sm"
            closeOnOverlayClick={false}
            closeOnEscape={false}
            showCloseButton={false}
            footer={(
                <div className="flex flex-wrap items-center justify-end gap-2">
                    <Button variant="secondary" onClick={onKeep} disabled={busy}>
                        {t("tutorial.completion.keep")}
                    </Button>
                    <Button variant="primary" onClick={onRestore} disabled={busy} data-autofocus="">
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {busy ? t("tutorial.completion.restoring") : t("tutorial.completion.restore")}
                    </Button>
                </div>
            )}
        >
            <div className="space-y-3 text-sm leading-6 text-fg">
                <p>{t("tutorial.completion.description")}</p>
                <p className="text-fg-muted">{t("tutorial.completion.replayHint")}</p>
                <p>{t("tutorial.completion.restoreQuestion")}</p>
                <Button variant="secondary" size="sm" onClick={onOpenDocs} disabled={busy}>
                    {t("tutorial.completion.docs")}
                </Button>
                {error ? (
                    <p role="alert" className="rounded-md border border-danger/25 bg-danger/10 px-3 py-2 text-xs text-danger">
                        {error}
                    </p>
                ) : null}
            </div>
        </Modal>
    );
}
