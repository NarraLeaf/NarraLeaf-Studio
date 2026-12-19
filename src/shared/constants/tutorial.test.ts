import { describe, expect, it } from "vitest";
import {
    TUTORIAL_VERSION,
    needsTutorialOffer,
    parseTutorialSession,
    tutorialChapterOrdinal,
    tutorialMarkerMovesBack,
} from "./tutorial";

describe("tutorial marker", () => {
    it("offers the tour until the current revision has been answered", () => {
        expect(needsTutorialOffer(undefined)).toBe(true);
        expect(needsTutorialOffer(TUTORIAL_VERSION - 1)).toBe(true);
        expect(needsTutorialOffer(TUTORIAL_VERSION)).toBe(false);
    });

    it("refuses writes that would make an answered profile look unanswered again", () => {
        expect(tutorialMarkerMovesBack(undefined, TUTORIAL_VERSION)).toBe(false);
        expect(tutorialMarkerMovesBack(TUTORIAL_VERSION, TUTORIAL_VERSION - 1)).toBe(true);
        expect(tutorialMarkerMovesBack(TUTORIAL_VERSION, undefined)).toBe(true);
    });
});

describe("tutorial session", () => {
    it("keeps a valid phase and optional project fields", () => {
        expect(parseTutorialSession({ id: "run-1", phase: "workspace", projectPath: "/tmp/game", startedAt: 42 })).toEqual({
            id: "run-1",
            phase: "workspace",
            projectPath: "/tmp/game",
            startedAt: 42,
        });
    });

    it("rejects malformed values", () => {
        expect(parseTutorialSession(null)).toBeNull();
        expect(parseTutorialSession({ id: "run-1", phase: "unknown" })).toBeNull();
        expect(parseTutorialSession({ phase: "launcher" })).toBeNull();
        expect(parseTutorialSession({ id: "run-1", phase: "launcher", projectPath: "" })).toEqual({ id: "run-1", phase: "launcher" });
    });
});

describe("tutorial chapter ordinal", () => {
    it("uses CJK numerals for Chinese and Japanese and plain numbers elsewhere", () => {
        expect(tutorialChapterOrdinal(1, "zh")).toBe("一");
        expect(tutorialChapterOrdinal(7, "zh-Hant")).toBe("七");
        expect(tutorialChapterOrdinal(12, "ja")).toBe("十二");
        expect(tutorialChapterOrdinal(3, "en")).toBe("3");
    });
});
