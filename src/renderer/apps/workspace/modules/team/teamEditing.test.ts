import { describe, expect, it } from "vitest";
import type { TeamClientInstance } from "@shared/types/team";

import { editingPeers, onePerPerson, readTeamEditing, teamEditingDocument, teamEditingValue } from "./teamEditing";

describe("the document a tab is about, in Team's terms", () => {
    it("names a story for any of its scenes and its flow, and pages, components and blueprints as ui:", () => {
        expect(teamEditingDocument({ id: "story:scene:s1:c1", payload: { storyId: "s1", sceneId: "c1" } })).toBe("story:s1");
        expect(teamEditingDocument({ id: "story:flow:s1" })).toBe("story:s1");
        expect(teamEditingDocument({ id: "blueprint-entry:b1", payload: { blueprintId: "b1" } })).toBe("ui:b1");
        expect(teamEditingDocument({ id: "ui-editor:surface:title" })).toBe("ui:title");
        expect(teamEditingDocument({ id: "ui-editor:component:card" })).toBe("ui:card");
        expect(teamEditingDocument({ id: "narraleaf-studio:character-editor-x" })).toBeNull();
        expect(teamEditingDocument(null)).toBeNull();
    });

    it("adds the row to a story, and only to the story the row is in", () => {
        const row = { storyId: "s1", sceneId: "c1", blockId: "b1" };
        expect(teamEditingValue("story:s1", row)).toBe("story:s1/c1/b1");
        expect(teamEditingValue("story:s2", row)).toBe("story:s2");
        expect(teamEditingValue("ui:title", row)).toBe("ui:title");
        expect(teamEditingValue(null, row)).toBeNull();
        expect(readTeamEditing("story:s1/c1/b1")).toEqual({ document: "story:s1", blockId: "b1" });
        // What a Studio from before rows announces.
        expect(readTeamEditing("story:s1")).toEqual({ document: "story:s1", blockId: null });
    });
});

describe("who else is where", () => {
    const client = (id: string, account: string, fields: Partial<TeamClientInstance>): TeamClientInstance =>
        ({ id, account, label: id, agent: "studio", since: 0, ...fields });

    it("leaves this window out, puts whoever came first first, and names a person once", () => {
        const peers = editingPeers([
            client("me", "ada", { editing: "story:s1", editingSince: 1 }),
            client("late", "bob", { editing: "story:s1/c1/b1", editingSince: 30 }),
            client("early", "eve", { editing: "story:s1", editingSince: 10 }),
            client("again", "bob", { editing: "story:s1", editingSince: 40 }),
            client("idle", "kim", {}),
        ], "me", account => ({ name: account.toUpperCase() }));
        expect(peers.map(peer => peer.id)).toEqual(["early", "late", "again"]);
        expect(onePerPerson(peers).map(peer => peer.name)).toEqual(["EVE", "BOB"]);
    });
});
