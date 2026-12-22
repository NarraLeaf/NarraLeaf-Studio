import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { CONFINED_WEBRTC_POLICY, holdBackWebRtc } from "./webRtcPolicy";

describe("WebRTC in a window that is cut off from the network", () => {
    it("is left no UDP, which is the one policy that sends no STUN and gives the page no local address", () => {
        const setWebRTCIPHandlingPolicy = vi.fn();
        holdBackWebRtc({ setWebRTCIPHandlingPolicy });
        expect(setWebRTCIPHandlingPolicy).toHaveBeenCalledTimes(1);
        expect(setWebRTCIPHandlingPolicy).toHaveBeenCalledWith("disable_non_proxied_udp");
        expect(CONFINED_WEBRTC_POLICY).toBe("disable_non_proxied_udp");
    });

    it("is applied to every workspace window where the window is cut off", () => {
        // The call sits in the one place a workspace window is confined; this is what notices it
        // being dropped from there, which no test of the function above would.
        const app = readFileSync(path.resolve(__dirname, "../../../app.ts"), "utf-8");
        const confined = app.indexOf("devModeNetworkPolicy.confine(workspaceWebContentsId)");
        expect(confined).toBeGreaterThan(0);
        expect(app.slice(confined, confined + 400)).toContain("holdBackWebRtc(window.getWebContents())");
    });

    it("is not described to plugin authors as a window with no way out", () => {
        const doc = readFileSync(path.resolve(__dirname, "../../../../../../project/docs/plugin.md"), "utf-8");
        expect(doc).toContain("RTCPeerConnection");
        expect(doc).toContain("dns-prefetch");
        expect(doc).not.toMatch(/已断网/);
    });
});
