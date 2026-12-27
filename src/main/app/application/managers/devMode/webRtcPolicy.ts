import type { WebContents } from "electron";

/**
 * How WebRTC is held back in a window that is cut off from the network.
 *
 * The request hook that cuts a window off (`devModeNetworkPolicy.confine`) never sees WebRTC: ICE
 * talks to whatever server a page names over sockets no request is made for. This takes away the
 * half of it that can be taken away - with no proxy there is no UDP at all, so no STUN, and no
 * address of this machine is handed to the page.
 *
 * It does not close WebRTC. A relay the page names and reaches over TCP is still reached
 * (measured on Electron 38, with this policy set), and Electron offers nothing that stops that:
 * no Content-Security-Policy directive this Chromium honours, no switch that removes
 * `RTCPeerConnection`. `project/docs/plugin.md` says so instead of promising a window with no
 * way out.
 */
export const CONFINED_WEBRTC_POLICY = "disable_non_proxied_udp";

export function holdBackWebRtc(webContents: Pick<WebContents, "setWebRTCIPHandlingPolicy">): void {
    webContents.setWebRTCIPHandlingPolicy(CONFINED_WEBRTC_POLICY);
}
