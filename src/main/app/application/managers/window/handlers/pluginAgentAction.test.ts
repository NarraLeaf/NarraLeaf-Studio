import { beforeEach, describe, expect, it, vi } from "vitest";
import { PluginCapability } from "@shared/types/pluginCapabilities";
import type { AppWindow } from "../appWindow";
import {
    PluginAgentNetworkRequestHandler,
    PluginAgentSecretListHandler,
    PluginAgentSecretSetHandler,
    PluginAgentToolsApprovalResponseHandler,
    PluginAgentToolsCallHandler,
    PluginAgentToolsFullAccessHandler,
} from "./pluginAgentAction";

/**
 * Who these channels answer. They exist for a plugin's own agent, and a workspace runs plugin
 * code - so the properties worth pinning are the ones that keep a plugin inside its own grants:
 * only a plugin actor is answered, only for a capability the author granted that plugin, and only
 * while the plugin is enabled.
 */

vi.mock("electron", () => ({
    clipboard: { writeText: vi.fn() },
}));

const PLUGIN = { kind: "plugin" as const, pluginId: "narraleaf.sidechat", version: "1.0.0" };
const OTHER = { kind: "plugin" as const, pluginId: "narraleaf.other", version: "1.0.0" };
const FACADE = { kind: "facade" as const, id: "default" as const };

type Grants = Partial<Record<string, string[]>>;

function makeWindow(options: { grants?: Grants; enabled?: string[] } = {}) {
    const grants = options.grants ?? {};
    const enabled = options.enabled ?? [PLUGIN.pluginId, OTHER.pluginId];
    const manager = {
        networkRequest: vi.fn(async () => ({ requestId: "r1", status: 200, headers: {} })),
        secretList: vi.fn(async () => ({ secrets: [] })),
        secretSet: vi.fn(async () => ({ stored: true })),
        callTool: vi.fn(async () => ({ ok: true, content: [] })),
        respondApproval: vi.fn(),
        toolsFullAccess: vi.fn(async () => ({ fullAccess: true })),
    };
    // The capability check reads `window.app`, which is the one the facade was bound to.
    const pluginPermissionManager = {
        isPluginCapabilityAllowed: (pluginId: string, _version: string | undefined, capability: string) =>
            (grants[pluginId] ?? []).includes(capability),
    };
    const window = {
        app: { pluginPermissionManager },
        getApp: () => ({
            getPluginAgentManager: () => manager,
            pluginManager: {
                listPlugins: async () => [PLUGIN.pluginId, OTHER.pluginId].map(pluginId => ({
                    pluginId,
                    status: enabled.includes(pluginId) ? "enabled" : "disabled",
                })),
            },
        }),
    } as unknown as AppWindow;
    return { window, manager };
}

const all = [PluginCapability.NetworkRequest, PluginCapability.SecretsUse, PluginCapability.AgentToolsCall];

beforeEach(() => {
    vi.clearAllMocks();
});

describe("who these channels answer", () => {
    it("is a plugin and nobody else", async () => {
        const { window, manager } = makeWindow({ grants: { [PLUGIN.pluginId]: all } });
        for (const call of [
            () => new PluginAgentSecretListHandler().handle(window, { actor: FACADE }),
            () => new PluginAgentNetworkRequestHandler().handle(window, { actor: FACADE, request: { requestId: "r1", url: "https://model.example/v1", method: "GET" } }),
            () => new PluginAgentToolsCallHandler().handle(window, { actor: FACADE, call: { name: "story_list" } }),
            () => new PluginAgentToolsCallHandler().handle(window, { actor: undefined as never, call: { name: "story_list" } }),
            () => new PluginAgentToolsApprovalResponseHandler().handle(window, { actor: FACADE, approvalId: "a1", decision: "allow" }),
        ]) {
            const result = await call();
            expect(result.success).toBe(false);
            expect(result.success === false && result.error).toMatch(/answers a plugin's own agent/);
        }
        expect(manager.secretList).not.toHaveBeenCalled();
        expect(manager.networkRequest).not.toHaveBeenCalled();
        expect(manager.callTool).not.toHaveBeenCalled();
        expect(manager.respondApproval).not.toHaveBeenCalled();
    });

    it("is the plugin whose actor it carries, and only for what that plugin was granted", async () => {
        const { window, manager } = makeWindow({ grants: { [PLUGIN.pluginId]: [PluginCapability.AgentToolsCall] } });
        const granted = await new PluginAgentToolsCallHandler().handle(window, { actor: PLUGIN, call: { name: "story_list" } });
        expect(granted.success).toBe(true);
        expect(manager.callTool).toHaveBeenCalledTimes(1);

        for (const call of [
            () => new PluginAgentSecretListHandler().handle(window, { actor: PLUGIN }),
            () => new PluginAgentSecretSetHandler().handle(window, { actor: PLUGIN, request: { name: "key", label: "Key" } }),
            () => new PluginAgentNetworkRequestHandler().handle(window, { actor: PLUGIN, request: { requestId: "r1", url: "https://model.example/v1", method: "GET" } }),
            () => new PluginAgentToolsCallHandler().handle(window, { actor: OTHER, call: { name: "story_list" } }),
        ]) {
            const result = await call();
            expect(result.success).toBe(false);
            expect(result.success === false && result.error).toMatch(/denied/);
        }
        expect(manager.callTool).toHaveBeenCalledTimes(1);
        expect(manager.secretList).not.toHaveBeenCalled();
        expect(manager.secretSet).not.toHaveBeenCalled();
        expect(manager.networkRequest).not.toHaveBeenCalled();
    });

    it("is the plugin that is enabled", async () => {
        const { window, manager } = makeWindow({ grants: { [PLUGIN.pluginId]: all }, enabled: [OTHER.pluginId] });
        const result = await new PluginAgentToolsCallHandler().handle(window, { actor: PLUGIN, call: { name: "story_list" } });
        expect(result.success).toBe(false);
        expect(result.success === false && result.error).toMatch(/is not enabled/);
        expect(manager.callTool).not.toHaveBeenCalled();
    });

    it("passes the plugin's own actor to the manager, not whatever else came with the payload", async () => {
        const { window, manager } = makeWindow({ grants: { [PLUGIN.pluginId]: all } });
        await new PluginAgentToolsFullAccessHandler().handle(window, { actor: PLUGIN, on: true });
        expect(manager.toolsFullAccess).toHaveBeenCalledWith(window, { kind: "plugin", pluginId: PLUGIN.pluginId, version: PLUGIN.version }, true);

        const approval = await new PluginAgentToolsApprovalResponseHandler().handle(window, {
            actor: PLUGIN,
            approvalId: "a1",
            decision: "correct",
            correction: "keep the hallway",
        });
        expect(approval.success).toBe(true);
        expect(manager.respondApproval).toHaveBeenCalledWith(
            window,
            { kind: "plugin", pluginId: PLUGIN.pluginId, version: PLUGIN.version },
            { approvalId: "a1", decision: "correct", correction: "keep the hallway" },
        );
    });
});

describe("an approval response", () => {
    it("needs the plugin capability and a known decision", async () => {
        const { window, manager } = makeWindow({ grants: { [OTHER.pluginId]: all } });
        const denied = await new PluginAgentToolsApprovalResponseHandler().handle(window, {
            actor: PLUGIN,
            approvalId: "a1",
            decision: "allow",
        });
        expect(denied.success).toBe(false);
        expect(manager.respondApproval).not.toHaveBeenCalled();

        const granted = makeWindow({ grants: { [PLUGIN.pluginId]: all } });
        const unknown = await new PluginAgentToolsApprovalResponseHandler().handle(granted.window, {
            actor: PLUGIN,
            approvalId: "a1",
            decision: "maybe" as never,
        });
        expect(unknown.success).toBe(false);
        expect(granted.manager.respondApproval).not.toHaveBeenCalled();
    });
});

describe("a tool call", () => {
    it("is answered with what the tool answered, a refusal included", async () => {
        const { window, manager } = makeWindow({ grants: { [PLUGIN.pluginId]: all } });
        manager.callTool.mockResolvedValueOnce({ ok: false, error: { code: "unavailable", message: "The author declined to run story_apply. Nothing was changed." } } as never);
        const result = await new PluginAgentToolsCallHandler().handle(window, { actor: PLUGIN, call: { name: "story_apply", args: { source: "x" } } });
        expect(result).toEqual({
            success: true,
            data: { ok: false, error: { code: "unavailable", message: "The author declined to run story_apply. Nothing was changed." } },
        });
    });

    it("is an IPC failure only when the channel itself refuses it", async () => {
        const { window } = makeWindow();
        const result = await new PluginAgentToolsCallHandler().handle(window, { actor: PLUGIN, call: { name: "story_list" } });
        expect(result.success).toBe(false);
    });
});
