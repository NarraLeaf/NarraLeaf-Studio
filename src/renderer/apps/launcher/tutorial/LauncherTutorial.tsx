import { Loader2 } from "lucide-react";
import { Button, Modal } from "@/lib/components/elements";
import { useTranslation } from "@/lib/i18n";
import { TutorialOverlay } from "@/lib/tutorial/TutorialOverlay";
import { tutorialChapterOrdinal } from "@shared/constants/tutorial";

/** The optional offer shown once, after first-run setup and before the launcher home screen. */
export function TutorialOfferModal({
    isOpen,
    busy,
    onStart,
    onSkip,
}: {
    isOpen: boolean;
    busy: boolean;
    onStart: () => void;
    onSkip: () => void;
}) {
    const { t } = useTranslation();
    return (
        <Modal
            isOpen={isOpen}
            onClose={() => undefined}
            title={t("tutorial.offer.title")}
            size="sm"
            closeOnOverlayClick={false}
            closeOnEscape={false}
            showCloseButton={false}
            footer={(
                <div className="flex items-center justify-end gap-2">
                    <Button variant="secondary" onClick={onSkip} disabled={busy}>
                        {t("tutorial.offer.skip")}
                    </Button>
                    <Button variant="primary" onClick={onStart} disabled={busy} data-autofocus="">
                        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        {t("tutorial.offer.start")}
                    </Button>
                </div>
            )}
        >
            <p className="whitespace-pre-wrap text-sm leading-6 text-fg">
                {t("tutorial.offer.description")}
            </p>
        </Modal>
    );
}

/** The first spotlight step in the launcher: the one control that opens project creation. */
export function LauncherTutorial({
    open,
    busy,
    onStartProject,
    onExit,
}: {
    open: boolean;
    busy: boolean;
    onStartProject: () => void;
    onExit: () => void;
}) {
    const { t, locale } = useTranslation();
    return (
        <TutorialOverlay
            open={open}
            currentStep={0}
            totalSteps={1}
            chapterLabel={t("tutorial.chapterProgress", {
                current: tutorialChapterOrdinal(1, locale),
                name: t("tutorial.chapters.creatingProject"),
            })}
            title={t("tutorial.launcher.addProject.title")}
            description={t("tutorial.launcher.addProject.description")}
            targetSelector={'[data-tour="launcher-add-project"]'}
            nextLabel={t("tutorial.launcher.addProject.action")}
            onNext={onStartProject}
            onExit={onExit}
            busy={busy}
        />
    );
}
