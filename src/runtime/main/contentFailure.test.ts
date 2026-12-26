import fs from "fs";
import path from "path";
import { describe, expect, it } from "vitest";

import { describeFailedRequest, describeUnreadableContent, REQUEST_LABEL_MAX_LENGTH } from "./contentFailure";
import { refuseToStart, STARTUP_EXIT_CODES } from "./startupRefusal";

/**
 * A failure to read the game's own content has two readers. The author of a preview, a test run or
 * a build made to be inspected gets the error as it was raised; the player of a shipped game gets
 * what failed, and none of the error's own words.
 *
 * The shipped answers are asserted as equalities rather than as "does not contain": the wording
 * that must stay out comes from wherever the read failed, and can change without anything here
 * noticing.
 */

/** An error as a failed read raises one: a message of its own, and a stack. */
function readError(message: string): Error {
    const error = new Error(message);
    error.stack = `Error: ${message}\n    at read (reader.js:1:1)`;
    return error;
}

describe("describeUnreadableContent", () => {
    it("states that the content could not be read, and nothing else, in a shipped game", () => {
        expect(describeUnreadableContent(readError("the reader's own wording"), false)).toEqual({
            reason: "could not start: the game's content could not be read",
            headline: null,
        });
    });

    it("says the same whatever was thrown", () => {
        const shipped = describeUnreadableContent(readError("one"), false);
        expect(describeUnreadableContent(readError("another"), false)).toEqual(shipped);
        expect(describeUnreadableContent("a string", false)).toEqual(shipped);
        expect(describeUnreadableContent(undefined, false)).toEqual(shipped);
    });

    it("gives the error's message and stack in a build its author reads", () => {
        expect(describeUnreadableContent(readError("pack.json is missing"), true)).toEqual({
            reason: "could not start: the game's content could not be read: pack.json is missing",
            detail: "Error: pack.json is missing\n    at read (reader.js:1:1)",
            headline: "pack.json is missing",
        });
    });

    it("explains a thrown value that is not an error", () => {
        expect(describeUnreadableContent("no store", true)).toEqual({
            reason: "could not start: the game's content could not be read: no store",
            headline: "no store",
        });
    });

    it("leaves a shipped game's log, standard error and player with that and no more", () => {
        // Put through the refusal the way the main process puts it.
        const events: string[] = [];
        const failure = describeUnreadableContent(readError("the reader's own wording"), false);
        refuseToStart({
            log: (level, message) => { events.push(`log:${level}:${message}`); },
            writeStandardError: text => { events.push(`stderr:${text}`); },
            exit: code => { events.push(`exit:${code}`); },
        }, {
            kind: "failed",
            reason: failure.reason,
            ...(failure.detail ? { detail: failure.detail } : {}),
            tellPlayer: () => { events.push(`player:${failure.headline ?? "the shell's own sentence"}`); },
        });
        expect(events).toEqual([
            "log:error:could not start: the game's content could not be read",
            "stderr:could not start: the game's content could not be read\n",
            "player:the shell's own sentence",
            `exit:${STARTUP_EXIT_CODES.failed}`,
        ]);
    });
});

describe("describeFailedRequest", () => {
    const request = new URL("nlgame://asset/3f2a9c/motions/idle.json?v=bundle-1");

    it("names the request, and nothing else, in a shipped game", () => {
        expect(describeFailedRequest(request, readError("the reader's own wording"), false))
            .toBe("request failed: asset/3f2a9c/motions/idle.json");
    });

    it("says the same whatever was thrown", () => {
        const shipped = describeFailedRequest(request, readError("one"), false);
        expect(describeFailedRequest(request, readError("another"), false)).toBe(shipped);
        expect(describeFailedRequest(request, "a string", false)).toBe(shipped);
    });

    it("gives the error's message in a build its author reads", () => {
        expect(describeFailedRequest(request, readError("Runtime asset not found: 3f2a9c"), true))
            .toBe("request failed: Runtime asset not found: 3f2a9c");
        expect(describeFailedRequest(request, "no store", true)).toBe("request failed: no store");
    });

    it("keeps a shipped game's line to a bounded length", () => {
        const label = `asset/${"a".repeat(4000)}`;
        expect(describeFailedRequest(new URL(`nlgame://${label}`), readError("the reader's own wording"), false))
            .toBe(`request failed: ${label.slice(0, REQUEST_LABEL_MAX_LENGTH)}...`);
    });
});

/**
 * The game's main process, read as text: both places a failed read of the content is reported take
 * their wording from here, and each asks what kind of build this is.
 */
describe("the game's main process", () => {
    const source = fs.readFileSync(path.join(__dirname, "main.ts"), "utf-8").replace(/\r\n/g, "\n");
    const codeLines = source.split("\n").filter(line => !/^\s*(\/\/|\/?\*)/.test(line)).map(line => line.trim());

    it("words content that would not open through describeUnreadableContent, from the early facts", () => {
        expect(codeLines).toContain("const failure = describeUnreadableContent(error, explainsContentFailures(null));");
        expect(codeLines).toContain("tellPlayer: () => reportFatalRuntimeError(failure.headline ?? shellText().pageDidNotStart),");
        expect(codeLines.filter(line => line.includes("content could not be read"))).toEqual([]);
    });

    it("words a request it could not answer through describeFailedRequest, from the pack", () => {
        expect(codeLines).toContain("registerRuntimeProtocol(allowHttp, networkAllowlist, explainsContentFailures(pack));");
        expect(codeLines).toContain("logRuntime(\"warning\", describeFailedRequest(url, error, explainFailures));");
        expect(codeLines.filter(line => line.includes("request failed"))).toEqual([]);
    });

    it("explains a failed read only in a preview or a build made to be inspected", () => {
        const at = codeLines.indexOf("function explainsContentFailures(pack: GameRuntimePackV1 | null): boolean {");
        expect(at).toBeGreaterThanOrEqual(0);
        expect(codeLines.slice(at + 1, at + 5)).toEqual([
            "return pack",
            "? pack.mode !== \"production\" || packDebuggable(pack)",
            ": shellMode !== \"production\" || shellDebuggable;",
            "}",
        ]);
    });
});

describe("the operating system's code in a shipped game's log", () => {
    /** An error as the file system raises one. */
    function systemError(code: string): Error {
        return Object.assign(new Error(`${code}: something about a path`), { code, syscall: "open", errno: -2 });
    }

    it("is kept for a failure that was the file system's", () => {
        expect(describeUnreadableContent(systemError("ENOENT"), false)).toEqual({
            reason: "could not start: the game's content could not be read (ENOENT)",
            headline: null,
        });
        expect(describeFailedRequest(new URL("nlgame://runtime/assets/one.png?v=1"), systemError("EACCES"), false))
            .toBe("request failed: runtime/assets/one.png (EACCES)");
    });

    it("is not read from an error that names no system call", () => {
        const labelled = Object.assign(new Error("the reader's own wording"), { code: "EREADER" });
        expect(describeUnreadableContent(labelled, false).reason)
            .toBe("could not start: the game's content could not be read");
        expect(describeFailedRequest(new URL("nlgame://runtime/pack"), labelled, false)).toBe("request failed: runtime/pack");
    });

    it("is not read from a code that is not shaped like one", () => {
        const odd = Object.assign(new Error("x"), { code: "the reader's own wording", syscall: "open" });
        expect(describeUnreadableContent(odd, false).reason).toBe("could not start: the game's content could not be read");
    });
});
