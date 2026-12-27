// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

// Keys rather than wording: the vitest alias maps `@` at Studio's live i18n store, and what is
// under test is which affordances are drawn and which language the stack is scoped to.
vi.mock("@/lib/i18n", () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

import { runtimeSaveNotices } from "../runtimeSaveFailures";
import { setShellGameLocale } from "./shellLocale";
import { StorageAlerts } from "./StorageAlerts";
import type { GameRuntimePreloadBridge } from "@shared/types/gameRuntime";

/** A game with one unconfirmed write on it, already published to the shell. */
function gameWithFailure(target = "slot-a") {
    const game = {};
    runtimeSaveNotices(game).publish("save", target, "slot:" + target, async () => "checked");
    return game as GameRuntimePreloadBridge;
}

afterEach(() => {
    cleanup();
    setShellGameLocale(null);
    localStorage.clear();
});

describe("StorageAlerts", () => {
    it("draws nothing while nothing is unconfirmed", () => {
        const { container } = render(<StorageAlerts bridge={{} as GameRuntimePreloadBridge} />);
        expect(container.innerHTML).toBe("");
    });

    it("is scoped to the shell's language and follows a change made while it is up", () => {
        const bridge = gameWithFailure();
        setShellGameLocale("ja");
        render(<StorageAlerts bridge={bridge} />);
        const heading = screen.getByText("game.storage.save 1");
        expect(heading.closest("[lang]")?.getAttribute("lang")).toBe("ja");
        act(() => setShellGameLocale("zh"));
        expect(heading.closest("[lang]")?.getAttribute("lang")).toBe("zh");
    });

    it("keeps a dismissed unconfirmed write reachable", () => {
        const bridge = gameWithFailure();
        render(<StorageAlerts bridge={bridge} />);
        fireEvent.click(screen.getByRole("button", { name: "game.storage.dismiss" }));
        expect(screen.queryByRole("alert")).toBeNull();
        fireEvent.click(screen.getByRole("button", { name: "game.storage.restore" }));
        expect(screen.getByRole("alert")).toBeTruthy();
    });

    it("offers checking, stopping and dismissing, and disables them while a check runs", async () => {
        const bridge = {} as GameRuntimePreloadBridge;
        let finish: (state: "checked") => void = () => undefined;
        runtimeSaveNotices(bridge).publish("save", "slot-a", "slot:slot-a",
            () => new Promise(resolve => { finish = resolve; }));
        render(<StorageAlerts bridge={bridge} />);
        const check = screen.getByRole("button", { name: "game.storage.check" });
        fireEvent.click(check);
        expect((check as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole("button", { name: "game.storage.dismiss" }) as HTMLButtonElement).disabled).toBe(true);
        await act(async () => finish("checked"));
        expect(screen.queryByRole("button", { name: "game.storage.check" })).toBeNull();
    });
});
