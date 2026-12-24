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
         *
         * Every plugin is asked here, the built-in Sidekick included. Its panel is drawn in the
         * workspace page, where any enabled plugin can read, rewrite or click what is on screen,
         * so a question drawn there is answered by whoever gets to it first.
         */
        kind: "pluginToolCall";
        /**
         * The plugin main recorded as the caller, named by `pluginAskerName`. Never the renderer's
         * word, and never a name of one of Studio's own plugins on somebody else's. The same in
         * every question below.
         */
        clientName: string;
        /** The tool's name in the tool table, and the title the table gives it. */
        tool: string;
        title: string;
        /**
         * The folder the call would change, in full: the project of the window that asked, which
         * is where main sends the call whatever it named. Absent for the rare call that is not
         * sent to that project - creating a new one - whose destination is among its arguments.
         */
        projectPath?: string;
        /**
         * Every argument the call would run with, whole. Nothing is cut and nothing is summarised:
         * what is listed here is what runs, and a change too long to read at a glance is scrolled,
         * not shortened.
         */
        change: AgentAccessChangeEntry[];
        /**
         * The third answer beside allow and deny. `session` also lets later calls of the same tool
         * through; `correction` refuses this call and hands the model what the author typed.
         */
        answers: "session" | "correction";
    }
    | {
        /** A plugin's own agent wants to send requests to an address the author has not allowed yet. */
        kind: "pluginNetwork";
        clientName: string;
        /** `scheme://host[:port]`, no path. */
        origin: string;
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

/** One argument of a call, as the window lists it: its name and its whole value as text. */
export type AgentAccessChangeEntry = {
    name: string;
    value: string;
};

export type AgentAccessPromptKind = AgentAccessPromptProps["kind"];

/**
 * How the window ended.
 *
 * `allowed` is the author's answer. `null` where the window closed without one - Escape, the
 * window it was raised over going away - which every caller reads as "no".
 *
 * `scope` is only read for a `pluginToolCall`: `session` also lets later calls of the same tool
 * through. `secret` is only read for a `pluginSecret`: what the author typed. `correction` is only
 * read for a `pluginToolCall` that offered one: the call is not run, and the text is what the
 * author wants changed. All three stay in the main process - a close result is handed to the
 * caller that raised the window and goes nowhere else.
 */
export type AgentAccessPromptResult =
    | { allowed: true; scope?: "once" | "session"; secret?: string }
    | { allowed: false; correction?: string }
    | null;
