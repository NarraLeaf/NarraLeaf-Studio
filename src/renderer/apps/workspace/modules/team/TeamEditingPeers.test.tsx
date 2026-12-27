// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { TeamEditingPeers, TeamRowPeers, TeamTabPeers } from "./TeamEditingPeers";

const team = vi.hoisted(() => ({ clients: [] as Array<Record<string, unknown>>, state: "verified" }));

vi.mock("@/lib/i18n", () => ({ useTranslation: () => ({ t: (key: string, values?: Record<string, string>) => values?.name ?? key }) }));
vi.mock("./TeamProjectContext", () => ({ useTeamProjectSurface: () => ({ state: { kind: team.state }, remoteOrigin: "team", clients: team.clients, instance: "me" }) }));
vi.mock("./teamProfiles", async original => ({
    ...(await original<typeof import("./teamProfiles")>()),
    useTeamProfiles: () => PROFILES,
}));
const PROFILES = vi.hoisted(() => ({ anuo: { displayName: "画师阿诺" } }));

afterEach(() => {
    cleanup();
    team.clients = [];
    team.state = "verified";
});

function Window() {
    return (
        <>
            <TeamEditingPeers />
            <div data-testid="row-1"><TeamRowPeers blockId="row-1" /></div>
            <div data-testid="row-2"><TeamRowPeers blockId="row-2" /></div>
            <div data-testid="story"><TeamTabPeers tab={{ id: "story:flow:s1" }} /></div>
            <div data-testid="page"><TeamTabPeers tab={{ id: "ui-editor:surface:title" }} /></div>
        </>
    );
}

it("names people where they are, by the name they go by", async () => {
    team.clients = [
        { id: "me", account: "ada", editing: "story:s1/c1/row-2", editingSince: 1 },
        { id: "w2", account: "anuo", editing: "story:s1/c1/row-1", editingSince: 2 },
        { id: "w3", account: "bob", editing: "ui:title", editingSince: 3 },
    ];
    const view = render(<Window />);
    expect(view.getByTestId("row-1").textContent).toBe("画师阿诺");
    expect(view.getByTestId("row-2").textContent).toBe("");
    expect(view.getByTestId("story").querySelector("[data-team-tab-peers]")?.getAttribute("aria-label")).toBe("画师阿诺");
    expect(view.getByTestId("page").querySelector("[data-team-tab-peers]")?.getAttribute("aria-label")).toBe("bob");

    // They move on: the name goes with them.
    team.clients = [{ id: "w2", account: "anuo", editing: "story:s1/c1/row-2", editingSince: 4 }];
    await act(async () => view.rerender(<Window />));
    expect(view.getByTestId("row-1").textContent).toBe("");
    expect(view.getByTestId("row-2").textContent).toBe("画师阿诺");
    expect(view.getByTestId("page").textContent).toBe("");
});

it("stops saying where people are once the server is out of reach", async () => {
    team.clients = [{ id: "w2", account: "anuo", editing: "story:s1/c1/row-1", editingSince: 2 }];
    const view = render(<Window />);
    expect(view.getByTestId("row-1").textContent).toBe("画师阿诺");
    team.state = "unreachable";
    await act(async () => view.rerender(<Window />));
    expect(view.getByTestId("row-1").textContent).toBe("");
    expect(view.getByTestId("story").textContent).toBe("");
});
