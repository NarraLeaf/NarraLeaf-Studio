import { describe, expect, it } from "vitest";
import type { StoryScene } from "@shared/types/story";
import type { StoryScriptScenePlan } from "@/lib/story/script/storyScriptTypes";
import { Character } from "@/lib/workspace/services/character/Character";
import { CharacterProfile } from "@/lib/workspace/services/character/CharacterProfile";
import { applyStoryScriptScenes, createStoryScriptSpeakerResolver } from "./storyScriptIo";

function castMember(id: string, name: string, ...aliases: string[]): Character {
    const profile = CharacterProfile.create(id, name);
    aliases.forEach(alias => profile.addNickname(alias));
    return Character.fromJSON({ profile: profile.toJSON() });
}

/** 饼姐 is one character's alias, 小编 two characters', and 主编 one's alias and another's name. */
const ALIASED_CAST = [castMember("editor", "责编", "饼姐", "小编", "主编"), castMember("intern", "实习生", "小编"), castMember("chief", "主编")];

describe("a speaker label changed in the file", () => {
    it("binds to a name, then to an alias one character has, and to nobody by a shared one", () => {
        const resolve = createStoryScriptSpeakerResolver(ALIASED_CAST);
        expect(resolve(" 饼姐 ")).toEqual({ characterId: "editor" });
        expect(resolve("主编")).toEqual({ characterId: "chief" });
        expect(resolve("小编")).toEqual({ speakerName: "小编" });
        expect(resolve("路人")).toEqual({ speakerName: "路人" });
    });
});

function scenePlan(sceneId: string): StoryScriptScenePlan {
    const scene: StoryScene = { id: sceneId, name: sceneId, runtimeName: sceneId, rootBlockIds: [], blocks: {} };
    return {
        sceneId,
        sceneName: sceneId,
        scene,
        stats: { unchanged: 0, edited: 0, added: 0, removed: 0, cloned: 0, moved: 0 },
        stale: false,
        missing: false,
        diagnostics: [],
    };
}

const SCENES = [scenePlan("a"), scenePlan("b"), scenePlan("c")];

describe("story script apply", () => {
    it("stops at the first scene that refuses, and says which ones were written", () => {
        const written: string[] = [];
        const result = applyStoryScriptScenes(SCENES, scene => {
            if (scene.sceneId === "b") {
                // What `replaceScene` does when the scene was deleted while the dialog was open.
                throw new Error("Scene not found: b");
            }
            written.push(scene.sceneId);
        });

        expect(written).toEqual(["a"]);
        expect(result.applied.map(scene => scene.sceneId)).toEqual(["a"]);
        expect(result.failed?.scene.sceneId).toBe("b");
        expect(String((result.failed?.error as Error).message)).toContain("Scene not found");
    });

    it("reports every scene as applied when nothing refuses", () => {
        const result = applyStoryScriptScenes(SCENES, () => {});

        expect(result.applied).toHaveLength(3);
        expect(result.failed).toBeUndefined();
    });
});
