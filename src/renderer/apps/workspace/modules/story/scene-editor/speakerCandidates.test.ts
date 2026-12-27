import { describe, expect, it } from "vitest";
import { createTranslator, type LocaleCode } from "@shared/i18n";
import type { TempSpeakerRef } from "@/lib/workspace/services/story/storyModel";
import { getSpeakerCandidates } from "./StorySceneEditorRows";
import { Character } from "@/lib/workspace/services/character/Character";
import { CharacterProfile } from "@/lib/workspace/services/character/CharacterProfile";

function character(id: string, name: string): Character {
    return Character.fromJSON({ profile: CharacterProfile.create(id, name).toJSON() });
}

const alice = character("char-alice", "Alice");
const bob = character("char-bob", "Bob");

function temps(...names: string[]): TempSpeakerRef[] {
    return names.map(name => ({ name, blockIds: ["b1"] }));
}

function castMember(id: string, name: string, ...aliases: string[]): Character {
    const profile = CharacterProfile.create(id, name);
    aliases.forEach(alias => profile.addNickname(alias));
    return Character.fromJSON({ profile: profile.toJSON() });
}

/** 饼姐 is one character's alias, 小编 two characters', and 主编 one's alias and another's name. */
const ALIASED_CAST = [castMember("editor", "责编", "饼姐", "小编", "主编"), castMember("intern", "实习生", "小编"), castMember("chief", "主编")];

describe("getSpeakerCandidates", () => {
    const listed = (query: string, speakers: TempSpeakerRef[] = []) =>
        getSpeakerCandidates(ALIASED_CAST, speakers, query).map(candidate => candidate.name);

    it("finds a character by its alias, ahead of the bare name, even one the story already uses", () => {
        expect(listed("饼姐")).toEqual(["责编", "饼姐"]);
        expect(listed("饼姐", temps("饼姐"))).toEqual(["责编", "饼姐"]);
        // Part of an alias lists the character as well.
        expect(listed("饼")).toEqual(["责编", "饼"]);
    });

    it("puts the character with that name ahead of one with that alias", () => {
        expect(listed("主编")).toEqual(["主编", "责编"]);
    });

    it("leads with the name as typed when two characters share the alias, so Enter picks neither", () => {
        expect(listed("小编")).toEqual(["小编", "责编", "实习生"]);
    });

    // The property the whole `#` interaction rests on: there is always something to take, so Enter
    // and Tab never have to mean anything different.
    it("always offers the typed name, so the list is never empty", () => {
        const candidates = getSpeakerCandidates([], [], "Zoe");
        expect(candidates).toEqual([{ key: "name:Zoe", kind: "temp", name: "Zoe" }]);
    });

    it("is empty only when nothing is typed and nothing exists", () => {
        expect(getSpeakerCandidates([], [], "")).toEqual([]);
    });

    it("puts real characters first, so the default highlight prefers them", () => {
        const candidates = getSpeakerCandidates([alice], temps("Alfred"), "Al");

        expect(candidates.map(candidate => candidate.name)).toEqual(["Alice", "Alfred", "Al"]);
        expect(candidates[0].kind).toBe("character");
    });

    it("does not offer the typed name a second time when it already matches", () => {
        const candidates = getSpeakerCandidates([alice], [], "Alice");
        expect(candidates).toHaveLength(1);
        expect(candidates[0].kind).toBe("character");
    });

    it("offers previously-used names back, which is how a name is findable later", () => {
        const candidates = getSpeakerCandidates([], temps("Narrator's friend"), "friend");
        expect(candidates.map(candidate => candidate.name)).toEqual(["Narrator's friend", "friend"]);
    });

    it("does not let a temp speaker shadow a real character of the same name", () => {
        const candidates = getSpeakerCandidates([alice], temps("Alice"), "");
        expect(candidates).toHaveLength(1);
        expect(candidates[0].kind).toBe("character");
    });

    it("puts a speaker typed in full ahead of a character that only contains the letters", () => {
        const anna = character("char-anna", "Anna");
        const candidates = getSpeakerCandidates([anna], temps("Ann"), "ann");
        expect(candidates.map(candidate => candidate.name)).toEqual(["Ann", "Anna"]);
    });

    it("filters both kinds by the query", () => {
        const candidates = getSpeakerCandidates([alice, bob], temps("Carol"), "bo");
        expect(candidates.map(candidate => candidate.name)).toEqual(["Bob", "bo"]);
    });
});

describe("the words for a speaker who is only a name", () => {
    // The paste wizard, the speaker picker and the row menu name the same choice; ja had 名前だけ in
    // the first two and 名前のみ in the third.
    it("are one word in every locale", () => {
        for (const locale of ["en", "zh", "ja"] as LocaleCode[]) {
            const t = createTranslator(locale).t;
            const word = t("story.rows.tempSpeaker").toLowerCase();
            expect(t("story.paste.target.tempSpeaker").toLowerCase(), locale).toBe(word);
            expect(t("story.rowMenu.speakerNameOnly", { name: "X" }).toLowerCase(), locale).toContain(word);
        }
    });
});
