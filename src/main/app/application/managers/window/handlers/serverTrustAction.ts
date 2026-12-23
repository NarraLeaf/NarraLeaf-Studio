import { IPCMessageType } from "@shared/types/ipc";
import { IPCEventType, IPCEvents, RequestStatus } from "@shared/types/ipcEvents";
import { WindowAppType, WindowCloseResults } from "@shared/types/window";
import { requireServerSetupWindow } from "../../vcs/serverSetupWindows";
import { AppWindow } from "../appWindow";
import { IPCHandler } from "./IPCHandler";

/**
 * Put one question to the author in a window of its own, and answer with what came of it.
 *
 * The same shape as the plugin permission prompt: a modal child of the window that asked,
 * a promise held open until it closes, and a resolver reading the close result. What the
 * window does with a yes is the certificate install itself, through `vcs.trustAuthority` -
 * there is one path onto this machine's trust store and this window does not add a second.
 *
 * ⚠ **The question is this process's, not the asking window's.** A window asks for the trust
 * window to be raised and names the authority it means, and that is all its request is used for:
 * a key. What the trust window is opened on - the address, the authority, its fingerprint, the
 * file - is the record this process made when its own probe, asked for by that same window,
 * found the authority (`authorityTrustRequests.ts`). So the author reads what was actually met
 * rather than what a window said was met, and a window whose probe raised nothing has no
 * question to put. The trust window is then recorded as the one opened for that request, which
 * is what lets its press install that certificate and no other.
 *
 * Asked only by a window that adds servers, which are the windows that probe.
 *
 * A window closed without an answer arrives here as `null` and is read as a refusal,
 * which is the only reading that keeps the caller from waiting forever.
 */
export class ServerTrustPromptHandler extends IPCHandler<IPCEventType.serverTrustPrompt> {
    readonly name = IPCEventType.serverTrustPrompt;
    readonly type = IPCMessageType.request;

    public async handle(
        window: AppWindow,
        { props }: IPCEvents[IPCEventType.serverTrustPrompt]["data"],
    ): Promise<RequestStatus<{ trusted: boolean }>> {
        let promptWindow: AppWindow<WindowAppType.ServerTrustPrompt>;
        const vcs = window.getApp().getVcsManager();
        try {
            requireServerSetupWindow(window, "serverTrust.prompt");
            const fingerprint = typeof props?.authority?.fingerprint === "string" ? props.authority.fingerprint : "";
            const request = vcs.takeAuthorityTrustRequest(window, fingerprint);
            if (request === null) {
                throw new Error("No server is waiting to be trusted from this window.");
            }
            promptWindow = await window.getApp().launchServerTrustPrompt(window, {
                address: request.address,
                authority: request.authority,
            });
            vcs.putAuthorityTrustRequestTo(promptWindow, request);
        } catch (error) {
            return this.failed(error);
        }
        window.addChild(promptWindow);

        return new Promise<RequestStatus<{ trusted: boolean }>>(resolve => {
            promptWindow.setCloseResultResolver((result: WindowCloseResults[WindowAppType.ServerTrustPrompt]) => {
                // Closed: nothing more can be installed on the strength of this window.
                vcs.settleAuthorityTrustRequest(promptWindow);
                resolve(this.success({ trusted: result?.trusted === true }));
            });
        });
    }
}
