// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { TeamNotificationList, TeamNotificationsProvider, useTeamNotifications } from "./TeamNotifications";

function Panel() {
    const state = useTeamNotifications();
    return state === null ? null : <><b>{state.unread}</b><TeamNotificationList state={state} /></>;
}
const Mounted = () => <TeamNotificationsProvider><Panel /></TeamNotificationsProvider>;

const server = vi.hoisted(() => ({
    account: "account-a",
    openExternal: vi.fn(async (_url: string) => ({ success: true })),
    reads: [] as Array<(value: unknown) => void>,
    event: undefined as undefined | ((message: { remoteOrigin: string; topic: string }) => void),
}));

vi.mock("@/lib/i18n", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("@/lib/team", () => ({
    useTeamConnection: () => ({ state: "ready", since: 1, account: { id: server.account } }),
    useTeamCapability: () => true,
    teamCall: () => new Promise(resolve => { server.reads.push(resolve); }),
}));
vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({ app: { openExternal: server.openExternal }, team: {
        subscribe: async () => undefined,
        unsubscribe: async () => undefined,
        onEvent: (handler: typeof server.event) => {
            server.event = handler;
            return { cancel: () => { server.event = undefined; } };
        },
    } }),
}));
vi.mock("@/lib/vcs/servers", () => ({ useServers: () => ({ servers: [{ remoteOrigin: "team", authUrl: "https://team.example:43680" }] }) }));
vi.mock("./teamProfiles", async original => ({ ...(await original<typeof import("./teamProfiles")>()), useTeamProfiles: () => ({ arno: { displayName: "Arno" } }) }));
vi.mock("./TeamProjectContext", () => ({ useTeamProjectSurface: () => ({ remoteOrigin: "team" }) }));
vi.mock("../story-comments/storyCommentsState", () => ({ useStoryCommentsService: () => null, openStoryCommentPopover: vi.fn() }));

beforeEach(() => { server.account = "account-a"; server.reads = []; });
afterEach(cleanup);

it("keeps the newest notification list when an earlier read finishes last", async () => {
    const view = render(<Mounted />);
    expect(server.reads).toHaveLength(1);
    act(() => server.event?.({ remoteOrigin: "team", topic: "account:account-a/notifications" }));
    expect(server.reads).toHaveLength(2);

    await act(async () => { server.reads[1]!({ ok: true, value: { notifications: [], unread: 1 } }); });
    await waitFor(() => expect(view.container.textContent).toContain("1"));
    await act(async () => { server.reads[0]!({ ok: true, value: { notifications: [], unread: 7 } }); });
    expect(view.container.textContent).toContain("1");
    expect(view.container.textContent).not.toContain("7");
});

it("clears the previous account while the new account's notifications load", async () => {
    const view = render(<Mounted />);
    await act(async () => { server.reads[0]!({ ok: true, value: { notifications: [], unread: 7 } }); });
    expect(view.container.textContent).toContain("7");
    server.account = "account-b";
    view.rerender(<Mounted />);
    expect(view.container.textContent).not.toContain("7");
    expect(view.container.querySelector("[data-team-notifications]")?.getAttribute("data-team-notifications")).toBe("read");
});

it("opens a review on the web console's own address, and names who asked", async () => {
    render(<Mounted />);
    await act(async () => { server.reads[0]!({ ok: true, value: { notifications: [{ id: 1, kind: "review-requested", project: "p1", actor: "arno", summary: "[[attachment:1e4a32fa-8615-4000-8000-000000000000]] look", at: 1 }], unread: 1 } }); });
    const row = screen.getByRole("button", { name: /review-requested/ });
    expect(row.textContent).not.toContain("attachment");
    await act(async () => { fireEvent.click(row); });
    // `remoteOrigin` is where versions are kept; a browser opens nothing there.
    expect(server.openExternal).toHaveBeenCalledWith("https://team.example:43680/console/p/p1/reviews");
    expect(screen.queryByRole("alert")).toBeNull();
});

it("says so when the page could not be opened", async () => {
    server.openExternal.mockResolvedValueOnce({ success: false });
    render(<Mounted />);
    await act(async () => { server.reads[0]!({ ok: true, value: { notifications: [{ id: 1, kind: "access-requested", at: 1 }], unread: 1 } }); });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /access-requested/ })); });
    expect((await screen.findByRole("alert")).textContent).toBe("workspace.shell.team.notifications.openFailed");
});
