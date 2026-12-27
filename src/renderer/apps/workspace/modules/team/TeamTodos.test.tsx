// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { TeamTodo } from "@shared/types/team";

import { TeamTodos } from "./TeamTodos";

vi.mock("@/lib/i18n", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const server = vi.hoisted(() => ({
    todos: [] as TeamTodo[],
    updates: [] as Record<string, unknown>[],
    refuse: false,
    events: new Set<(message: unknown) => void>(),
}));

vi.mock("@/lib/app/bridge", () => ({
    getInterface: () => ({
        team: {
            open: async () => ({ success: true, data: { remoteOrigin: "https://team.example", state: "ready", since: 1, capabilities: ["todos"], account: { id: "a1", username: "ada", displayName: "Ada" } } }),
            connections: async () => ({ success: true, data: { connections: [] } }),
            onConnectionChanged: () => ({ cancel: () => undefined }),
            subscribe: async () => ({ success: true }),
            unsubscribe: async () => ({ success: true }),
            onEvent: (listener: (message: unknown) => void) => {
                server.events.add(listener);
                return { cancel: () => server.events.delete(listener) };
            },
            call: async (_origin: string, method: string, params: Record<string, unknown>) => {
                if (method === "todos.list") return { success: true, data: { ok: true, value: { todos: server.todos } } };
                server.updates.push(params);
                if (server.refuse) return { success: true, data: { ok: false, problem: { kind: "refused", code: "forbidden", detail: "" } } };
                server.todos = server.todos.map(todo => (todo.id === params.todo ? { ...todo, status: params.status as TeamTodo["status"] } : todo));
                return { success: true, data: { ok: true, value: {} } };
            },
        },
    }),
}));
vi.mock("./TeamProjectContext", () => ({
    useTeamProjectSurface: () => ({
        remoteOrigin: "https://team.example",
        state: { kind: "verified", project: { id: "p1", name: "harbour", description: "" } },
    }),
}));

function todo(id: string, fields: Partial<TeamTodo>): TeamTodo {
    return { id, owner: "bob", title: id, status: "open", visibility: "project", project: "p1", createdAt: 1, updatedAt: 1, ...fields };
}

afterEach(() => {
    cleanup();
    server.updates = [];
    server.refuse = false;
    server.events.clear();
});

describe("the author's to-dos in a project", () => {
    it("lists the open ones that are theirs to do, and nothing else", async () => {
        server.todos = [
            todo("given-to-me", { assignee: "ada" }),
            todo("mine-unassigned", { owner: "ada" }),
            todo("mine-given-away", { owner: "ada", assignee: "bob" }),
            todo("somebody-elses", {}),
            todo("already-done", { assignee: "ada", status: "done" }),
        ];
        const view = render(<TeamTodos />);
        await waitFor(() => expect(view.container.querySelectorAll("li")).toHaveLength(2));
        expect(view.container.textContent).toContain("given-to-me");
        expect(view.container.textContent).toContain("mine-unassigned");
    });

    it("finishes one with a tick, on its own, and takes it back with another", async () => {
        server.todos = [todo("one", { assignee: "ada" })];
        const view = render(<TeamTodos />);
        const box = await screen.findByRole("checkbox");
        fireEvent.click(box);
        await waitFor(() => expect(view.container.querySelector("[data-team-todo='done']")).not.toBeNull());
        expect(server.updates).toEqual([{ todo: "one", status: "done" }]);
        fireEvent.click(screen.getByRole("checkbox"));
        await waitFor(() => expect(view.container.querySelector("[data-team-todo='open']")).not.toBeNull());
        expect(server.updates.at(-1)).toEqual({ todo: "one", status: "open" });
    });

    it("shows one given to the author while the project is open", async () => {
        server.todos = [todo("first", { assignee: "ada" })];
        render(<TeamTodos />);
        await screen.findByText("first");
        server.todos = [...server.todos, todo("second", { assignee: "ada", createdAt: 2 })];
        await act(async () => {
            for (const listener of [...server.events]) listener({ remoteOrigin: "https://team.example", topic: "project:p1/todos", payload: {} });
        });
        expect(await screen.findByText("second")).toBeTruthy();
    });

    it("leaves it open and says so when the server refuses", async () => {
        server.todos = [todo("one", { assignee: "ada" })];
        server.refuse = true;
        const view = render(<TeamTodos />);
        fireEvent.click(await screen.findByRole("checkbox"));
        expect(await screen.findByRole("alert")).toBeTruthy();
        expect(view.container.querySelector("[data-team-todo='open']")).not.toBeNull();
    });
});
