/**
 * Where each project's last build wrote, kept where only the main process can write it.
 *
 * The record beside the project (`lastRunRecord.ts`) is a report: it is read back to draw the
 * build report, and it sits in a folder the project's own window may write anywhere in, and that a
 * file arriving from a server can land in too. Nothing that reaches the operating system may be
 * read out of it. Two things do reach the operating system on the strength of "the last build put
 * it there" - the folder the file manager is asked to show, and the file that is read off the disk
 * and sent to a server - so those two facts are kept a second time, here, by the pipeline that
 * produced them.
 *
 * Under `authorization/`, which is a protected storage root: no window is given a grant over it,
 * so nothing but this process writes the file. Keyed by the project's path identity, the same rule
 * every other "is this the same project" question uses. A project built before this record existed
 * has no row and answers exactly as a project that was never built does.
 */

import path from "path";
import { UserDataNamespace } from "@shared/types/constants";
import { normalizeProjectPath } from "@shared/utils/recentProject";
import { unpatchedFsPromises as fs } from "../../../../utils/unpatchedFs";

/** What the last run of one project's pipeline produced, as that pipeline reported it. */
export type TrustedBuildOutput = {
    /** The folder the run wrote into; null for a run that produced nothing, such as a failed one. */
    outputDir: string | null;
    /** Absolute paths of the artifacts the run produced. */
    artifacts: string[];
};

type StoredOutputs = {
    version: 1;
    projects: Record<string, TrustedBuildOutput>;
};

/** Where the record sits inside Studio's own data directory. */
export function trustedBuildOutputsPath(userDataDir: string): string {
    return path.join(userDataDir, UserDataNamespace.Authorization, "last-build-outputs.json");
}

function readRow(value: unknown): TrustedBuildOutput | null {
    if (!value || typeof value !== "object") {
        return null;
    }
    const row = value as Partial<TrustedBuildOutput>;
    const outputDir = typeof row.outputDir === "string" && row.outputDir.trim() ? row.outputDir : null;
    if (!Array.isArray(row.artifacts) || !row.artifacts.every(each => typeof each === "string")) {
        return null;
    }
    return { outputDir, artifacts: [...row.artifacts] };
}

export class TrustedBuildOutputs {
    private readonly known = new Map<string, TrustedBuildOutput>();
    private loading: Promise<void> | null = null;
    /** Writes go out one after another, so an older picture of the table never lands last. */
    private writing: Promise<void> = Promise.resolve();

    /**
     * The directory is asked for when it is first needed rather than taken up front: the pipeline
     * is constructed by callers - a test double among them - that have no data directory to give
     * until a run actually finishes.
     */
    constructor(private readonly userDataDir: () => string) {}

    /**
     * Record what a run of this project's pipeline came to.
     *
     * Held in memory before anything touches the disk, so a run that finished is answerable for as
     * long as this process lives even where the file cannot be written. Best effort beyond that,
     * like the report beside the project: a run that produced artifacts has done its job.
     */
    public async remember(projectPath: string, output: TrustedBuildOutput): Promise<void> {
        const key = this.keyOf(projectPath);
        if (!key) {
            return;
        }
        this.known.set(key, { outputDir: output.outputDir, artifacts: [...output.artifacts] });
        // The rows of other projects have to be in hand before the table is written back whole.
        await this.load();
        const write = this.writing.then(() => this.persist());
        this.writing = write.catch(() => undefined);
        await this.writing;
    }

    /** What this project's last run produced, or null when this record holds no run of it. */
    public async recall(projectPath: string): Promise<TrustedBuildOutput | null> {
        const key = this.keyOf(projectPath);
        if (!key) {
            return null;
        }
        await this.load();
        const row = this.known.get(key);
        return row ? { outputDir: row.outputDir, artifacts: [...row.artifacts] } : null;
    }

    private keyOf(projectPath: string): string {
        return typeof projectPath === "string" && projectPath !== ""
            ? normalizeProjectPath(path.resolve(projectPath))
            : "";
    }

    private file(): string | null {
        try {
            const directory = this.userDataDir();
            return typeof directory === "string" && directory !== "" ? trustedBuildOutputsPath(directory) : null;
        } catch {
            return null;
        }
    }

    /** Read the table once. Anything unreadable is an empty table, which answers "no build". */
    private load(): Promise<void> {
        this.loading ??= (async () => {
            const file = this.file();
            if (file === null) {
                return;
            }
            let parsed: Partial<StoredOutputs> | null;
            try {
                parsed = JSON.parse(await fs.readFile(file, "utf-8")) as Partial<StoredOutputs> | null;
            } catch {
                return;
            }
            if (!parsed || typeof parsed !== "object" || !parsed.projects || typeof parsed.projects !== "object") {
                return;
            }
            for (const [key, value] of Object.entries(parsed.projects)) {
                const row = readRow(value);
                // A run recorded since this process started is newer than anything the file holds.
                if (row && !this.known.has(key)) {
                    this.known.set(key, row);
                }
            }
        })();
        return this.loading;
    }

    private async persist(): Promise<void> {
        const file = this.file();
        if (file === null) {
            return;
        }
        const stored: StoredOutputs = { version: 1, projects: Object.fromEntries(this.known) };
        // Written whole to a neighbour and moved into place, so a crash part-way leaves the last
        // complete table rather than half of this one.
        const scratch = `${file}.${process.pid}.tmp`;
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(scratch, JSON.stringify(stored), "utf-8");
        await fs.rename(scratch, file);
    }
}
