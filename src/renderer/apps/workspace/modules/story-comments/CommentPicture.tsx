import { useEffect, useState } from "react";

import { Modal } from "@/lib/components/elements/Modal";
import { useTranslation } from "@/lib/i18n";
import { readAvatar } from "@/lib/team";
import { teamAttachmentPath } from "@shared/types/team";

import { useTeamProjectSurface } from "../team/TeamProjectContext";

/** Pictures already read, for as long as the window is open: a comment's picture never changes. */
const read = new Map<string, Promise<string | null>>();
const KEPT = 40;

function readPicture(remoteOrigin: string, project: string, id: string): Promise<string | null> {
    const key = `${remoteOrigin}\n${project}\n${id}`;
    const held = read.get(key);
    if (held !== undefined) return held;
    const reading = readAvatar(remoteOrigin, teamAttachmentPath(project, id)).then(url => {
        if (url === null) read.delete(key);
        return url;
    });
    read.set(key, reading);
    if (read.size > KEPT) read.delete(read.keys().next().value as string);
    return reading;
}

/** One picture put beside a comment, kept on the project's server; a press opens it full size. */
export function CommentPicture({ id }: { id: string }) {
    const { t } = useTranslation();
    const team = useTeamProjectSurface();
    const remoteOrigin = team.state.kind === "verified" ? team.remoteOrigin : null;
    const project = team.state.kind === "verified" ? team.state.project.id : null;
    const [url, setUrl] = useState<string | null | undefined>(undefined);
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (remoteOrigin === null || project === null) {
            setUrl(null);
            return;
        }
        let alive = true;
        setUrl(undefined);
        void readPicture(remoteOrigin, project, id).then(answer => {
            if (alive) setUrl(answer);
        });
        return () => {
            alive = false;
        };
    }, [remoteOrigin, project, id]);

    if (url === undefined) return <div className="mt-1 h-24 w-full rounded-md bg-fill-subtle" />;
    if (url === null) return <p className="mt-1 text-2xs text-fg-subtle">{t("storyComments.pictureUnavailable")}</p>;
    return (
        <>
            <button
                type="button"
                className="mt-1 block w-full cursor-default overflow-hidden rounded-md border border-edge"
                aria-label={t("storyComments.openPicture")}
                data-tip={t("storyComments.openPicture")}
                data-comment-picture
                onClick={() => setOpen(true)}
            >
                <img src={url} alt="" className="max-h-48 w-full object-contain" />
            </button>
            <Modal isOpen={open} onClose={() => setOpen(false)} title={t("storyComments.picture")} size="xl">
                <img src={url} alt="" className="max-h-[75vh] w-full object-contain" />
            </Modal>
        </>
    );
}
