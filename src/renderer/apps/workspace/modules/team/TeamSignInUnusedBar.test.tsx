// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VcsServerSession } from "@shared/types/vcs";

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({
        t: (key: string, params?: Record<string, unknown>) => params ? `${key}(${Object.values(params).join("|")})` : key,
        locale: "en",
    }),
}));

import { TeamSignInUnusedBar } from "./TeamHistoryRail";

afterEach(cleanup);

const session = {
    remoteOrigin: "lore://team.example.lan:41337",
    authUrl: "https://team.example.lan:54080",
    name: "Blackwood Studio",
    account: { userId: "u-1", displayName: "Ada", username: "ada", email: "", identity: "", expiresAt: 0 },
    signedInAt: 0,
} as VcsServerSession;

function bar(over: Partial<Parameters<typeof TeamSignInUnusedBar>[0]["surface"]> = {}) {
    const useServerSession = vi.fn(() => Promise.resolve());
    const { container } = render(<TeamSignInUnusedBar surface={{
        remote: "lore://team.example.lan:41337/moonlit",
        serverSession: null,
        availableSession: session,
        availableDeclined: false,
        busy: null,
        useServerSession,
        ...over,
    }} />);
    return { container, useServerSession };
}

describe("a project that does not use the sign-in it could", () => {
    it("says its changes stay here, and asks from there", () => {
        const { container, useServerSession } = bar();
        expect(container.textContent).toContain("workspace.shell.team.signInUnusedHint(Blackwood Studio)");
        fireEvent.click(screen.getByText("workspace.shell.team.useSignIn(Ada)"));
        expect(useServerSession).toHaveBeenCalled();
    });

    it("says nothing once answered, either way, nor where there is no sign-in to use", () => {
        expect(bar({ availableDeclined: true }).container.textContent).toBe("");
        expect(bar({ serverSession: session, availableSession: null }).container.textContent).toBe("");
        expect(bar({ availableSession: null }).container.textContent).toBe("");
        expect(bar({ remote: null }).container.textContent).toBe("");
    });
});
