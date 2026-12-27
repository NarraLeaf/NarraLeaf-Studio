import { useCallback, useEffect, useMemo, useState } from "react";

import { useTranslation } from "@/lib/i18n";
import { Checkbox } from "@/lib/components/elements/Checkbox";
import { FieldLabel } from "@/lib/components/elements/FieldLabel";
import { teamCall, useTeamCapability, useTeamConnection, useTeamTopics } from "@/lib/team";
import type { TeamOutcome } from "@/lib/team";
import { TeamMethod, teamProjectTodosTopic, type TeamTodo } from "@shared/types/team";

import { useTeamProjectSurface } from "./TeamProjectContext";

/** The to-dos of this project that are one account's to do: given to them, or theirs and given to nobody. */
function isMine(todo: TeamTodo, username: string): boolean {
    return todo.assignee === username || (todo.assignee === undefined && todo.owner === username);
}

/**
 * The author's own to-dos in this project, each with a tick that finishes it.
 *
 * A to-do is finished when its author says so and not when a version is saved: which version did it
 * was asked for once, here, and it stood between a finished piece of work and saying so. One ticked
 * here stays in the list, ticked, until the panel is opened again, so a slip can be taken back.
 *
 * Read again whenever the server says the project's to-dos changed: one given to the author while
 * the project is open is in the list without opening it again.
 */
export function TeamTodos() {
    const { t } = useTranslation();
    const team = useTeamProjectSurface();
    const connection = useTeamConnection(team.remoteOrigin);
    const offered = useTeamCapability(connection, "todos");
    const remoteOrigin = team.remoteOrigin;
    const projectId = team.state.kind === "verified" ? team.state.project.id : null;
    const username = connection.account?.username;
    const reading = offered && projectId !== null && username !== undefined ? remoteOrigin : null;

    const read = useCallback(async (): Promise<TeamOutcome<TeamTodo[]>> => {
        const answer = await teamCall(remoteOrigin ?? "", TeamMethod.todosList, { project: projectId ?? "" });
        if (!answer.ok) return answer;
        const list = (answer.value as { todos?: unknown }).todos;
        return { ok: true, value: Array.isArray(list) ? (list as TeamTodo[]) : [] };
    }, [remoteOrigin, projectId]);
    const topics = useMemo(() => (projectId === null ? [] : [teamProjectTodosTopic(projectId)]), [projectId]);
    const listed = useTeamTopics(reading, topics, read);

    /** Finished from here since the panel was opened, kept in the list so a slip can be undone. */
    const [finished, setFinished] = useState<readonly TeamTodo[]>([]);
    const [pending, setPending] = useState<ReadonlySet<string>>(new Set());
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        setFinished([]);
        setPending(new Set());
        setFailed(false);
    }, [remoteOrigin, projectId, username]);

    if (reading === null || username === undefined || listed.value === null) return null;
    const open = listed.value.filter(todo => todo.status !== "done" && isMine(todo, username) && !finished.some(done => done.id === todo.id));
    const rows = [...open, ...finished].sort((left, right) => left.createdAt - right.createdAt);
    if (rows.length === 0) return null;

    const tick = async (todo: TeamTodo, done: boolean) => {
        setFailed(false);
        setPending(current => new Set(current).add(todo.id));
        const answer = await teamCall(reading, TeamMethod.todosUpdate, { todo: todo.id, status: done ? "done" : "open" }).catch(() => null);
        setPending(current => new Set([...current].filter(id => id !== todo.id)));
        if (answer === null || !answer.ok) {
            setFailed(true);
            return;
        }
        setFinished(current => (done ? [...current, todo] : current.filter(each => each.id !== todo.id)));
        listed.refresh();
    };

    return (
        <div data-team-todos="" className="border-t border-edge pt-3">
            <FieldLabel as="div">{t("workspace.shell.team.todos.title")}</FieldLabel>
            <ul className="mt-1 max-h-48 space-y-1 overflow-y-auto">
                {rows.map(todo => {
                    const done = finished.some(each => each.id === todo.id);
                    return (
                        <li key={todo.id} data-team-todo={done ? "done" : "open"}>
                            <Checkbox
                                className="items-start text-sm text-fg"
                                boxClassName="mt-0.5"
                                disabled={connection.state !== "ready" || pending.has(todo.id)}
                                checked={done}
                                onCheckedChange={next => void tick(todo, next)}
                            >
                                <span className={done ? "line-clamp-2 text-fg-subtle line-through" : "line-clamp-2"}>{todo.title}</span>
                            </Checkbox>
                        </li>
                    );
                })}
            </ul>
            {failed && <p role="alert" className="mt-1 text-2xs text-danger">{t("workspace.shell.team.todos.failed")}</p>}
        </div>
    );
}
