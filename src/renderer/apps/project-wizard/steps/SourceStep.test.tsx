// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { VcsServerSession } from "@shared/types/vcs";

/** The page a clone starts on, for a project chosen off a server and for one that is not. */

const ORIGIN = "lore://team.example.lan:41337";

const bridge = vi.hoisted(() => ({ servers: [] as unknown[], methods: [] as string[] }));

vi.mock("@/lib/i18n", async importOriginal => ({
    ...(await importOriginal<Record<string, unknown>>()),
    useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        vcs: { listServers: () => Promise.resolve({ success: true, data: { servers: bridge.servers } }) },
        team: {
            call: (_origin: string, method: string) => {
                bridge.methods.push(method);
                return Promise.resolve({ success: true, data: { ok: true, value: { projects: [
                    { id: "a1", name: "com.ada.sakura", title: "Letter from Sakura Hill", description: "", createdAt: 0, remote: `${ORIGIN}/com.ada.sakura` },
                ] } } });
            },
        },
    }),
}));

import { SourceStep } from "./SourceStep";

afterEach(() => {
    cleanup();
    bridge.servers = [];
    bridge.methods = [];
});

const session = {
    remoteOrigin: ORIGIN,
    authUrl: "https://team.example.lan:54080",
    name: "Blackwood Studio",
    account: { userId: "u-1", displayName: "Ada", username: "ada", email: "", identity: "", expiresAt: 0 },
    signedInAt: 0,
} as VcsServerSession;

function show(props: { addressGiven?: boolean; givenTitle?: string }) {
    const remoteUrl = `${ORIGIN}/com.ada.sakura`;
    return render(
        <SourceStep
            projectData={{ remoteUrl, location: "D:/games" } as never}
            remote={{ origin: ORIGIN, name: "com.ada.sakura" }}
            updateRemoteUrl={vi.fn()}
            validationErrors={{}}
            directoryValidation={null}
            isValidatingDirectory={false}
            onLocationChange={vi.fn()}
            onLocationBlur={() => Promise.resolve()}
            onLocationFocus={vi.fn()}
            onSelectDirectory={() => Promise.resolve()}
            isSelectingDirectory={false}
            {...props}
        />,
    );
}

describe("the page a clone starts on", () => {
    it("names the project and the server it was handed, and shows no storage address", async () => {
        bridge.servers = [session];
        const { container } = show({ addressGiven: true, givenTitle: "Moonlit" });
        await waitFor(() => expect(container.textContent).toContain("Blackwood Studio"));
        expect(container.textContent).toContain("Moonlit");
        expect(container.textContent).not.toContain("lore://");
        expect(screen.queryByText("wizard.source.addressLabel")).toBeNull();
    });

    it("reads a typed address back by name, asking for the list of projects and nothing more", async () => {
        bridge.servers = [session];
        const { container } = show({});
        await waitFor(() => expect(container.textContent).toContain("Letter from Sakura Hill"));
        expect(screen.getByText("wizard.source.addressLabel")).toBeTruthy();
        // The one call this window is given (`teamWindowReach.ts`).
        expect(new Set(bridge.methods)).toEqual(new Set(["projects.list"]));
    });

    it("reads it back as it is spelt for a server nobody signed in to", () => {
        const { container } = show({});
        expect(container.textContent).toContain(ORIGIN);
        expect(container.textContent).toContain("com.ada.sakura");
    });
});
