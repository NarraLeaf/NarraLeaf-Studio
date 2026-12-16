/**
 * What the agent access window is asked about.
 *
 * Every confirmation agent access puts to the author shares the window: four of them decide how
 * far an outside program may reach, and the other two replace files the author may have changed:
 * the skill export writing into a folder the author picked, and the skill install replacing a
 * `SKILL.md` that is not Studio's. The
 * same threat decides where they are asked: a workspace runs plugin code, so none may be answered
 * by anything drawn inside one. The window is Studio's own, and everything in these props is
 * main's record, set when the window is made. The renderer reads them and sends back nothing but
 * the answer, so a plugin has no way to change which client is named or which folders are listed.
 *
 * The folder pickers stay native; only the questions moved here.
 */
export type AgentAccessPromptProps =
    | {
        kind: "folderAccess";
        /**
         * The connected client's name as main recorded it when the call arrived, or null when it
         * gave none. Never the renderer's word.
         */
        clientName: string | null;
        /** The folders an answer of "Allow" adds to the allowed list, already planned and capped. */
        folders: string[];
        /** The agent's own words for what it will do: one line, at most 300 characters. */
        reason?: string;
    }
    | {
        /** Agents may have writes and every folder but Studio's own. Asked in a warning tone. */
        kind: "fullAccess";
    }
    | {
        /**
         * Agent access may be switched on from a workspace's Agent menu: connected agents can then
         * read the projects open in Studio.
         */
        kind: "enable";
    }
    | {
        /** Agents may change projects. */
        kind: "allowWrites";
    }
    | {
        /** The skill export would write into a folder that already holds something. Warning tone. */
        kind: "exportOverwrite";
        /** The folder's own name, as the message names it. */
        folder: string;
        /** Where it is, in full. */
        path: string;
    }
    | {
        /**
         * Installing the Agent Skill into an agent application's skill folder would replace a
         * `SKILL.md` that differs from Studio's. Warning tone.
         */
        kind: "skillOverwrite";
        /** The skill folders whose `SKILL.md` differs, each in full. */
        folders: string[];
    }
    | {
        /**
         * One call a plugin's own agent wants to make that changes the project. Asked before the
         * call runs, one call at a time; the plugin is told the outcome, never the question.
         */
        kind: "pluginToolCall";
        /** The plugin main recorded as the caller. Never the renderer's word. */
        clientName: string;
        /** The tool's name in the tool table, and the title the table gives it. */
        tool: string;
        title: string;
        /** The project the call would change, as the author knows it. */
        project: string;
        /** What the call names, as main reads it off the arguments: one line. */
        summary: string;
    }
    | {
        /** A plugin's own agent wants to send requests to an address the author has not allowed yet. */
        kind: "pluginNetwork";
        clientName: string;
        /** `scheme://host[:port]`, no path. */
        origin: string;
        /**
         * The request is plain http to an address off this machine, so it and any credential travel
         * unencrypted. Main says so; the window warns in turn.
         */
        plainHttp: boolean;
    }
    | {
        /**
         * A plugin's own agent asks to change projects without a confirmation for each call. The
         * widest thing a plugin can be handed, so it is asked in a warning tone.
         */
        kind: "pluginFullAccess";
        clientName: string;
    }
    | {
        /**
         * A plugin's own agent needs a credential. The author types it here, in Studio's own
         * window: it is sealed on this machine and the plugin is only ever told that it was set.
         */
        kind: "pluginSecret";
        clientName: string;
        /** The name the secret is kept under, as the plugin will refer to it. */
        name: string;
        /** What the window calls the value, in the plugin's words. */
        label: string;
    };

export type AgentAccessPromptKind = AgentAccessPromptProps["kind"];

/**
 * How the window ended.
 *
 * `allowed` is the author's answer. `null` where the window closed without one - Escape, the
 * window it was raised over going away - which every caller reads as "no".
 *
 * `scope` is only read for a `pluginToolCall`: `session` also lets later calls of the same tool
 * through. `secret` is only read for a `pluginSecret`: what the author typed. Both stay in the
 * main process - a close result is handed to the caller that raised the window and goes nowhere
 * else.
 */
export type AgentAccessPromptResult =
    | { allowed: true; scope?: "once" | "session"; secret?: string }
    | { allowed: false }
    | null;
