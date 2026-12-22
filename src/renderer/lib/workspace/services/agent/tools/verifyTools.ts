/**
 * Checking and playing the game: `lint`, `console_read`, `playtest_*`, and the two calls main hands a
 * workspace that already has the project open - a project test (`__test`) and a build (`__build`).
 *
 * Everything an agent reads here is rendered in English whatever language the author's Studio is
 * in: the model reads it, and an answer in the author's language would be a second thing for it to
 * translate before it could act. What the author reads of a call - the Agent log's target column and
 * the status bar, through `describeCall` - is the other way round: in the author's language, and
 * only the thing's own name.
 *
 * Comments in English per project convention.
 */

import { createTranslator, type TranslationKey } from "@shared/i18n";
import { listSceneBlocksInDocumentOrder } from "@shared/types/story";
import {
    DevModeAgentErrorCode,
    type DevModeAgentAction,
    type DevModeAgentGameState,
    type DevModeAgentIssue,
    type DevModeAgentPointerGesture,
    type DevModeEntry,
} from "@shared/types/devMode";
import type { GameBuildPlatform, GameBuildStateSnapshot } from "@shared/types/gameBuild";
import { getInterface } from "@/lib/app/bridge";
import { translate as translateForAuthor } from "@/lib/i18n";
import { describeLintLocation, LINT_LOCATION_SEPARATOR } from "@/lib/lint/locationText";
import { createStoryRowLocator, type StoryRowLocator } from "@/lib/lint/storyLocator";
import type { SearchJumpTarget } from "@/lib/workspace/services/search/searchJumpTarget";
import { resolveLintMessageParams, type LintSeverity } from "@/lib/lint/types";
import type { TestRunRecord, TestText } from "@/lib/testing/types";
import { TEST_TERMINAL_STATUSES } from "@/lib/testing/types";
import type { TestRunService } from "@/lib/testing/TestRunService";
import { isProjectTrusted } from "@/lib/workspace/projectTrust";
import { Services, type WorkspaceContext } from "../../services";
import type { LintService } from "../../core/LintService";
import type { ConsoleService, ConsoleLogLevel } from "../../core/ConsoleService";
import { DevModeAuthorSessionError, type DevModeService } from "../../core/DevModeService";
import type { BuildService } from "../../core/BuildService";
import {
    answer,
    answerJson,
    readOptionalBoolean,
    readOptionalInteger,
    readOptionalRecord,
    readOptionalString,
    readString,
    refuse,
    type AgentToolHandler,
} from "../agentCall";
import type { AgentCallResult } from "@shared/agent/protocol";
import { resolveScene, resolveStory, storyService } from "../agentLookups";
import { downscaleImage } from "../domRaster";
import { describeLintPage, LINT_PAGE_DEFAULT_LIMIT, LINT_PAGE_MAX_LIMIT, pageLintEntries, SEVERITY_RANK } from "./lintPage";
import { describeAdvance, describeGameState, describeInputResult, describeIssues, gameStateData, launchIsUp, playtestHint } from "./playtestReport";

const english = createTranslator("en");
const translate = (key: TranslationKey, params?: Record<string, string | number>) => english.t(key, params);

// ── lint ─────────────────────────────────────────────────────────────────────────────────────────

export const lint: AgentToolHandler = async (args, { ctx }) => {
    const threshold = (readOptionalString(args, "severity") ?? "warning") as LintSeverity;
    if (!(threshold in SEVERITY_RANK)) {
        throw refuse("invalid_args", "`severity` must be error, warning or info.");
    }
    const rule = readOptionalString(args, "rule");
    const limit = readOptionalInteger(args, "limit", { min: 1, max: LINT_PAGE_MAX_LIMIT }) ?? LINT_PAGE_DEFAULT_LIMIT;
    const cursor = readOptionalString(args, "cursor");
    const offset = cursor === undefined ? 0 : Number(cursor);
    if (!Number.isInteger(offset) || offset < 0) {
        throw refuse("invalid_args", "`cursor` must be the `nextCursor` a previous lint call returned.");
    }
    const request = { threshold, ...(rule ? { rule } : {}), offset, limit };

    const report = await ctx.services.get<LintService>(Services.Lint).run();
    const { byRule, matched, page, nextCursor } = pageLintEntries(report.entries, request);
    // Rendered in English and only for the page: the rule id stays beside every message, so an
    // author reading Studio's own lint panel in their language can find the same finding by it.
    const findings = page.map(entry => {
        const location = describeLintLocation(entry.location, key => translate(key));
        return {
            severity: entry.severity,
            rule: entry.ruleId,
            message: translate(entry.messageKey, resolveLintMessageParams(entry, key => translate(key), (base, count, params) => english.tn(base, count, params))),
            ...(location ? { location } : {}),
        };
    });
    return answerJson(
        {
            counts: report.counts,
            byRule,
            matched,
            from: offset,
            shown: findings.length,
            nextCursor,
            findings,
        },
        describeLintPage(report.counts, { byRule, matched, nextCursor, shown: findings.length }, request),
    );
};

// ── console_read ─────────────────────────────────────────────────────────────────────────────────

const LEVEL_RANK: Record<ConsoleLogLevel, number> = { verbose: 0, info: 1, success: 1, warning: 2, error: 3 };
const ARG_LEVEL_RANK: Record<string, number> = { debug: 0, info: 1, warning: 2, error: 3 };

export const consoleRead: AgentToolHandler = async (args, { ctx }) => {
    const channel = readOptionalString(args, "channel");
    const level = readOptionalString(args, "level") ?? "info";
    const limit = readOptionalInteger(args, "limit", { min: 1, max: 1000 }) ?? 100;
    if (!(level in ARG_LEVEL_RANK)) {
        throw refuse("invalid_args", "`level` must be debug, info, warning or error.");
    }
    const console = ctx.services.get<ConsoleService>(Services.Console);
    const channels = console.getChannels();
    if (channel && !channels.some(item => item.id === channel)) {
        throw refuse("not_found", `No console channel "${channel}".`, `Channels: ${channels.map(item => item.id).join(", ")}.`);
    }
    const minimum = ARG_LEVEL_RANK[level];
    const entries = (channel ? [channel] : channels.map(item => item.id))
        .flatMap(id => console.getEntries(id))
        .filter(entry => LEVEL_RANK[entry.level] >= minimum)
        .sort((a, b) => a.timestamp - b.timestamp)
        .slice(-limit);
    const lines = entries.map(entry => {
        const time = new Date(entry.timestamp).toISOString().slice(11, 19);
        const text = entry.segments.map(segment => segment.text).join("");
        return `${time} [${entry.channel}] ${entry.level}${entry.source ? ` ${entry.source}` : ""}: ${text}`;
    });
    return answer(lines.length > 0 ? lines.join("\n") : "No console lines at this level.", {
        channels: channels.map(item => item.id),
        lines: entries.length,
    });
};

// ── playtest ─────────────────────────────────────────────────────────────────────────────────────

function devMode(ctx: WorkspaceContext): DevModeService {
    return ctx.services.get<DevModeService>(Services.DevMode);
}

async function requireTrusted(ctx: WorkspaceContext): Promise<void> {
    if (!(await isProjectTrusted(ctx.project.getConfig().projectPath))) {
        throw refuse("untrusted", "This project is not trusted in Studio, so its game may not run.", "Ask the author to trust the project (the shield in the status bar).");
    }
}

/** Run a start or stop of Dev Mode, wording main's refusal to touch a window the author has open. */
async function refusedWhileAuthorPlays<T>(act: () => Promise<T>): Promise<T> {
    try {
        return await act();
    } catch (error) {
        throw error instanceof DevModeAuthorSessionError
            ? playtestRefusal({ error: error.message, code: error.code })
            : error;
    }
}

function delay(ms: number): Promise<void> {
    return new Promise(resolve => window.setTimeout(resolve, ms));
}

export const playtestStart: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const sceneRef = readOptionalString(args, "scene");
    const row = readOptionalInteger(args, "row", { min: 1 });
    await requireTrusted(ctx);

    let entry: DevModeEntry = { kind: "surface" };
    // `from` is the agent's English; `shown` is what the author's log names - the scene by its own
    // name, as the story tools do, or the entry page.
    let from = "the title page";
    let shown = translateForAuthor("uiEditor.surfaceKind.mainPage");
    if (sceneRef) {
        const { entry: story, document } = await resolveStory(ctx, undefined);
        const scene = resolveScene(document, sceneRef);
        let blockId: string | undefined;
        if (row !== undefined) {
            const block = listSceneBlocksInDocumentOrder(scene)[row - 1];
            if (!block) {
                throw refuse("invalid_args", `Scene "${scene.name}" has no row ${row}.`);
            }
            blockId = block.id;
        }
        entry = { kind: "story", storyId: story.id, sceneId: scene.id, ...(blockId ? { blockId } : {}) };
        from = row !== undefined ? `row ${row} of "${scene.name}"` : `scene "${scene.name}"`;
        shown = scene.name;
    } else if (row !== undefined) {
        throw refuse("invalid_args", "`row` needs a `scene`.");
    }
    follow.describeCall(request.callId, shown);

    const service = devMode(ctx);
    const projectPath = ctx.project.getConfig().projectPath;
    // A game already running in place is replaced by this launch; how many times it had entered a
    // story is what tells the new game from it below. Nothing running reads as "none yet".
    const before = await getInterface().devMode.agentControl(projectPath, { kind: "state", baseline: true });
    const entriesBefore = before.success && before.data.kind === "state" && before.data.state.ready
        ? before.data.state.entries
        : -1;
    // As the agent: the window comes up without taking the author's focus - or stays off screen when
    // they do not have Studio follow the agent - is read-only, and closes after five idle minutes.
    let status = await refusedWhileAuthorPlays(() => service.launch(entry, {
        agent: true,
        ...(request.clientName ? { agentClient: request.clientName } : {}),
        ...(follow.getState().follow ? {} : { agentHidden: true }),
    }));
    // The launch answers once the window is asked for; compiling follows. Wait (bounded) for the game
    // to be running so the next playtest call has something to act on.
    const deadline = Date.now() + 60_000;
    while ((status === "starting" || status === "compiling" || status === "reloading") && Date.now() < deadline) {
        await delay(500);
        status = await service.refreshStatus();
    }
    if (status === "error") {
        throw refuse("check_failed", "Dev Mode could not start the game.", "Call console_read with channel \"build\" for the reason, fix it, and start again.");
    }
    // "Running" is main having sent the game its documents, not the game being on its first line: an
    // advance sent now used to land in the scene's fade-in and be lost. So wait (bounded) until the
    // game this launch asked for is up - a story entered since the launch, with a line or a menu
    // showing - and then let that first line finish typing, so the first screenshot shows it whole.
    const story = entry.kind === "story";
    let state: DevModeAgentGameState | null = null;
    let sawOutOfStory = false;
    const readyBy = Date.now() + 20_000;
    while (status === "running" && Date.now() < readyBy) {
        const read = await getInterface().devMode.agentControl(projectPath, { kind: "state" });
        if (read.success && read.data.kind === "state") {
            state = read.data.state;
            sawOutOfStory = sawOutOfStory || (state.ready && !state.inGame);
            if (launchIsUp(state, { story, entriesBefore, sawOutOfStory })) {
                break;
            }
        }
        await delay(250);
    }
    let issues: DevModeAgentIssue[] | undefined;
    if (story && state && launchIsUp(state, { story, entriesBefore, sawOutOfStory })) {
        const settled = await getInterface().devMode.agentControl(projectPath, { kind: "state", settle: true });
        if (settled.success && settled.data.kind === "state") {
            state = settled.data.state;
            issues = settled.data.issues;
        }
    } else if (status === "running") {
        const read = await getInterface().devMode.agentControl(projectPath, { kind: "state" });
        if (read.success && read.data.kind === "state") {
            issues = read.data.issues;
        }
    }
    const where = state ? ` ${describeGameState(state)}` : "";
    const reported = describeIssues(issues);
    return answerJson(
        { status, from, ...(state ? gameStateData(state) : {}), ...(issues?.length ? { issues } : {}) },
        `Dev Mode is ${status}, from ${from}.${where} Use playtest_screenshot to look and playtest_advance to read on.${reported ? `\n${reported}` : ""}`,
    );
};

function playtestRefusal(result: { error?: string; code?: string }) {
    return refuse("unavailable", result.error ?? "The game did not answer.", playtestHint(result.code));
}

export const playtestAdvance: AgentToolHandler = async (args, { ctx }) => {
    const steps = readOptionalInteger(args, "steps", { min: 1, max: 50 }) ?? 1;
    const choice = readOptionalInteger(args, "choice", { min: 1, max: 50 });
    // `choice` crosses as the agent gave it - 1-based, over the options as shown - and the window
    // maps it onto the engine's own index (see `DevModeAgentAction`).
    const result = await getInterface().devMode.agentControl(ctx.project.getConfig().projectPath, {
        kind: "advance",
        steps,
        ...(choice !== undefined ? { choice } : {}),
    });
    if (!result.success) {
        throw playtestRefusal(result);
    }
    if (result.data.kind !== "advance") {
        throw refuse("internal", "The game answered something other than an advance.");
    }
    const { advanced, error, ending, changed, state, issues } = result.data;
    const where = state ? ` ${describeGameState(state)}` : "";
    const reported = describeIssues(issues);
    const opened = changed?.some(phrase => phrase.startsWith("now showing")) === true;
    // A `/page` row holds the story until its page closes, and reads to an advance as "no line came
    // up": say what the wait is.
    const besides = (changed?.length ? ` On the way: ${changed.join("; ")}.` : "")
        + (opened && error ? " A page opened over the story is likely what it waits on: act on it (playtest_click, playtest_key), and the story goes on once it closes." : "");
    return answerJson(
        {
            advanced,
            ...(error ? { stoppedBecause: error } : {}),
            ...(ending ? { ending: ending.name } : {}),
            ...(changed?.length ? { changed } : {}),
            ...(state ? gameStateData(state) : {}),
            ...(issues?.length ? { issues } : {}),
        },
        `${describeAdvance(result.data)}${besides}${where}${reported ? `\n${reported}` : ""}`,
    );
};

export const playtestScreenshot: AgentToolHandler = async (args, { ctx }) => {
    const maxSize = readOptionalInteger(args, "maxSize", { min: 64, max: 4096 }) ?? 1280;
    const view = readOptionalString(args, "view") ?? "screen";
    if (view !== "screen" && view !== "stage") {
        throw refuse("invalid_args", "`view` must be \"screen\" (what the player sees) or \"stage\" (the stage alone).");
    }
    const result = await getInterface().devMode.agentControl(ctx.project.getConfig().projectPath, { kind: "capture", view });
    if (!result.success) {
        throw playtestRefusal(result);
    }
    if (result.data.kind !== "capture" || !result.data.png) {
        throw refuse("unavailable", "The game had nothing to capture.");
    }
    const scaled = await downscaleImage(result.data.png, maxSize);
    const note = result.data.source === "screen"
        ? "What the player sees: the stage with its Game UI and every page or layer open over it."
        : result.data.source === "window"
            ? "Captured from the whole Dev Mode window (the game's box could not be found, or the stage had nothing to capture yet)."
            : "The game stage as the engine draws it, Game UI included; pages and layers open over it are not in this view (use view \"screen\").";
    return {
        ok: true,
        content: [
            { type: "image", mimeType: "image/png", data: scaled.png },
            { type: "text", text: `${scaled.width}x${scaled.height} px. ${note}` },
        ],
        structured: { width: scaled.width, height: scaled.height, source: result.data.source },
    };
};

/**
 * A pointer or key act's answer: what was done, what it changed, what is on screen now - and the
 * nudge to look, because a sentence can say a page opened but not whether it is laid out right.
 */
async function playtestInput(ctx: WorkspaceContext, action: DevModeAgentAction): Promise<AgentCallResult> {
    const result = await getInterface().devMode.agentControl(ctx.project.getConfig().projectPath, action);
    if (!result.success) {
        if (result.code === DevModeAgentErrorCode.inputTarget) {
            throw refuse("invalid_args", result.error ?? "The game could not act on that.");
        }
        throw playtestRefusal(result);
    }
    if (result.data.kind !== "input") {
        throw refuse("internal", "The game answered something other than an input.");
    }
    const { did, changed, surfaces, state, issues } = result.data;
    const reported = describeIssues(issues);
    return answerJson(
        { did, changed, surfaces, ...gameStateData(state), ...(issues?.length ? { issues } : {}) },
        `${describeInputResult(result.data)}${reported ? `\n${reported}` : ""}`,
    );
}

export const playtestClick: AgentToolHandler = async (args, { ctx }) => playtestPointer(ctx, args, "click");

export const playtestHover: AgentToolHandler = async (args, { ctx }) => playtestPointer(ctx, args, "hover");

async function playtestPointer(
    ctx: WorkspaceContext,
    args: Record<string, unknown>,
    gesture: DevModeAgentPointerGesture,
): Promise<AgentCallResult> {
    const at = readOptionalRecord(args, "at");
    let point: { x: number; y: number } | undefined;
    if (at) {
        const x = at.x;
        const y = at.y;
        if (typeof x !== "number" || typeof y !== "number" || !Number.isFinite(x) || !Number.isFinite(y) || x < 0 || x > 1 || y < 0 || y > 1) {
            throw refuse("invalid_args", "`at` must be `{ x, y }`, each a share of the element's box from 0 to 1 (0,0 is its top-left corner).");
        }
        point = { x, y };
    }
    const index = readOptionalInteger(args, "index", { min: 1, max: 500 });
    const surface = readOptionalString(args, "surface");
    return playtestInput(ctx, {
        kind: "pointer",
        gesture,
        element: readString(args, "element"),
        ...(surface ? { surface } : {}),
        ...(index !== undefined ? { index } : {}),
        ...(point ? { at: point } : {}),
    });
}

export const playtestKey: AgentToolHandler = async (args, { ctx }) => {
    const key = readString(args, "key");
    const shift = readOptionalBoolean(args, "shift");
    const ctrl = readOptionalBoolean(args, "ctrl");
    const alt = readOptionalBoolean(args, "alt");
    const meta = readOptionalBoolean(args, "meta");
    const holdMs = readOptionalInteger(args, "holdMs", { min: 0, max: 8000 });
    return playtestInput(ctx, {
        kind: "key",
        key,
        ...(shift ? { shift } : {}),
        ...(ctrl ? { ctrl } : {}),
        ...(alt ? { alt } : {}),
        ...(meta ? { meta } : {}),
        ...(holdMs ? { holdMs } : {}),
    });
};

/**
 * The saved and persistent variables as the running game holds them - what a story line, a screen or
 * a page a `/page` row opened has written so far, which `variables_list` (declarations and defaults)
 * cannot say.
 */
export const playtestVariables: AgentToolHandler = async (args, { ctx }) => {
    const query = readOptionalString(args, "query")?.toLowerCase();
    const result = await getInterface().devMode.agentControl(ctx.project.getConfig().projectPath, { kind: "state", variables: true });
    if (!result.success) {
        throw playtestRefusal(result);
    }
    if (result.data.kind !== "state") {
        throw refuse("internal", "The game answered something other than its state.");
    }
    if (!result.data.variables) {
        throw refuse("unavailable", "The game in the Dev Mode window cannot report its variables yet.", "Start a playtest (playtest_start) and try again.");
    }
    const variables = result.data.variables.filter(variable => !query || variable.name.toLowerCase().includes(query));
    const lines = variables.map(variable => `- ${variable.scope} "${variable.name}" = ${JSON.stringify(variable.value) ?? "undefined"}`);
    return answerJson(
        { variables, ...gameStateData(result.data.state) },
        variables.length === 0
            ? (query ? `No saved or persistent variable matches "${query}".` : "The project declares no saved or persistent variables.")
            : `Values in the running game now (scene variables are not listed):\n${lines.join("\n")}`,
    );
};

export const playtestStop: AgentToolHandler = async (_args, { ctx }) => {
    const status = await refusedWhileAuthorPlays(() => devMode(ctx).stop({ agent: true }));
    return answer(`Dev Mode is ${status}.`, { status });
};

// ── Main's internal calls ────────────────────────────────────────────────────────────────────────

function testText(text: TestText | undefined): string {
    if (!text) {
        return "";
    }
    return text.key ? translate(text.key, text.params) : text.text;
}

/**
 * Where a test finding points, spelled the way `lint` spells a story row (`Story / Scene:12`), so a
 * finding such as `"Stay" stops without reaching an ending` says which scene and row it means. The
 * report tab has the jump target for that; an agent has only this text.
 */
function testFindingLocator(ctx: WorkspaceContext): (target: SearchJumpTarget | undefined) => Promise<string | undefined> {
    const locators = new Map<string, Promise<StoryRowLocator | null>>();
    const locatorFor = (storyId: string, storyName: string): Promise<StoryRowLocator | null> => {
        let locator = locators.get(storyId);
        if (!locator) {
            locator = storyService(ctx).loadStory(storyId)
                .then(document => createStoryRowLocator([{ id: storyId, name: storyName, document }]))
                .catch(() => null);
            locators.set(storyId, locator);
        }
        return locator;
    };
    return async target => {
        if (!target || (target.kind !== "storyBlock" && target.kind !== "storyScene")) {
            return undefined;
        }
        const scene = `${target.storyName}${LINT_LOCATION_SEPARATOR}${target.sceneName}`;
        if (target.kind === "storyScene") {
            return scene;
        }
        const row = (await locatorFor(target.storyId, target.storyName))?.(target.storyId, target.sceneId, target.blockId);
        return row ? `${scene}:${row.line}` : scene;
    };
}

/** {@link testText} in the author's language, for what the author reads of the call. */
function testTextForAuthor(text: TestText | undefined): string {
    if (!text) {
        return "";
    }
    return text.key ? translateForAuthor(text.key, text.params) : text.text;
}

function waitFor<T>(subscribe: (listener: () => void) => () => void, read: () => T | null, timeoutMs: number): Promise<T | null> {
    return new Promise(resolve => {
        const immediate = read();
        if (immediate !== null) {
            resolve(immediate);
            return;
        }
        let done = false;
        const finish = (value: T | null) => {
            if (done) {
                return;
            }
            done = true;
            window.clearTimeout(timer);
            unsubscribe();
            resolve(value);
        };
        const unsubscribe = subscribe(() => {
            const value = read();
            if (value !== null) {
                finish(value);
            }
        });
        const timer = window.setTimeout(() => finish(read()), timeoutMs);
    });
}

/** `__test`: run one registered project test here, through the window's own test service. */
export const internalTest: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const id = readString(args, "id");
    const parameters = readOptionalRecord(args, "parameters") as Record<string, string> | undefined;
    const tests = ctx.services.get<TestRunService>(Services.TestRun);
    const definition = tests.listTests().find(test => test.definition.id === id)?.definition;
    if (!definition) {
        throw refuse("not_found", `No test "${id}".`, `Tests: ${tests.listTests().map(test => test.definition.id).join(", ")}.`);
    }
    await tests.prepareAvailability();
    const availability = tests.getAvailability(id);
    if (!availability.available) {
        throw refuse("unavailable", `Test "${id}" cannot run now: ${testText(availability.reason)}`);
    }
    // The test's title, as Studio's test list shows it: the id is internal.
    follow.describeCall(request.callId, testTextForAuthor(definition.title));
    let runId: string;
    try {
        runId = await tests.start(id, parameters);
    } catch (error) {
        throw refuse("unavailable", error instanceof Error ? error.message : String(error));
    }
    const run = await waitFor<TestRunRecord>(
        listener => tests.onChanged(listener),
        () => {
            const record = tests.getRun(runId);
            return record && TEST_TERMINAL_STATUSES.includes(record.status) ? record : null;
        },
        30 * 60_000,
    );
    if (!run) {
        throw refuse("internal", `Test "${id}" did not finish in time.`);
    }
    const where = testFindingLocator(ctx);
    const findings = await Promise.all(run.findings.map(async finding => {
        const location = await where(finding.target);
        return {
            severity: finding.severity,
            ...(finding.ruleId ? { rule: finding.ruleId } : {}),
            message: finding.englishMessage || testText(finding.message),
            ...(location ? { location } : {}),
        };
    }));
    return answerJson(
        { testId: id, status: run.status, summary: testText(run.summary) || null, findings, ...(run.error ? { error: run.error } : {}) },
        `Test ${id}: ${run.status}.${run.summary ? ` ${testText(run.summary)}` : ""}`,
    );
};

function currentPlatform(): GameBuildPlatform {
    const platform = (typeof navigator !== "undefined" ? navigator.platform || navigator.userAgent : "").toLowerCase();
    if (platform.includes("mac")) {
        return "macos";
    }
    if (platform.includes("win")) {
        return "windows";
    }
    return "linux";
}

/** `__build`: build the project through the window's own build pipeline, checks and all. */
export const internalBuild: AgentToolHandler = async (args, { ctx, request, follow }) => {
    const target = readOptionalString(args, "target") ?? "current";
    const output = readOptionalString(args, "output");
    const platform: GameBuildPlatform = target === "current" ? currentPlatform() : (target as GameBuildPlatform);
    if (!["windows", "macos", "linux", "web", "player"].includes(platform)) {
        throw refuse("invalid_args", "`target` must be current, windows, macos, linux, web or player.");
    }
    const build = ctx.services.get<BuildService>(Services.Build);
    if (build.isBuilding()) {
        throw refuse("unavailable", "A build is already running in Studio.", "Wait for it to finish, then try again.");
    }
    // The platform as the build dialog names it, not its id.
    follow.describeCall(request.callId, translateForAuthor(`build.platform.${platform}`));
    let state = await build.start({
        targets: [{
            platform,
            formats: platform === "player" ? ["nlgame"] : ["dir"],
        }],
        ...(output ? { outputDir: output } : {}),
    });
    const finished = (snapshot: GameBuildStateSnapshot) => snapshot.status === "done" || snapshot.status === "error" || snapshot.status === "idle";
    if (!finished(state)) {
        const settled = await waitFor<GameBuildStateSnapshot>(
            listener => build.onStateChanged(() => listener()),
            () => {
                const snapshot = build.getState();
                return finished(snapshot) ? snapshot : null;
            },
            60 * 60_000,
        );
        state = settled ?? build.getState();
    }
    if (state.status !== "done") {
        throw refuse("check_failed", `The build did not finish: ${state.error ?? state.status}.`, "Run lint and fix its errors, then build again; console_read with channel \"build\" has the log.");
    }
    // The checksum list rides along with the artifacts; it is not something to open.
    const artifacts = (state.artifacts ?? []).filter(artifact => !/(^|[\\/])SHA256SUMS(\.asc)?$/.test(artifact));
    return answerJson(
        { outputDir: state.outputDir ?? null, artifacts, platform },
        `Built for ${platform} into ${state.outputDir ?? "the project's dist directory"}.`
            + (artifacts.length > 0 ? `\nTo play it, open: ${artifacts.join(", ")}` : "")
            + (platform === "macos" ? "\nUnless the project is set up to sign macOS builds, Gatekeeper blocks this app on other Macs: tell the author, and that a player opens it once through System Settings > Privacy & Security > Open Anyway." : ""),
    );
};
