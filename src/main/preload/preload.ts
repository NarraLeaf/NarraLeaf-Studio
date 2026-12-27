import { contextBridge } from "electron";
import { GlobalBridge, IPCInterface } from "./ipc/interface";
import { RendererInterfaceKey } from "@shared/types/constants";
import { decideBridge } from "./bridgeGate";

/** Reading `window.top` cannot fail for a top document; anything else is not one. */
function isTopDocument(): boolean {
    try {
        return window.top === window;
    } catch {
        return false;
    }
}

// Which documents get the bridge, and why the others do not: `bridgeGate.ts`.
const bridge = decideBridge({ isTop: isTopDocument(), hasOpener: window.opener !== null, href: location.href });

if (bridge.expose) {
    contextBridge.exposeInMainWorld(RendererInterfaceKey, GlobalBridge);
    // The whole bridge, unhardened, on the global of THIS world - the preload's isolated one, which
    // no script on the page can reach. What it is for is a debugger: a CDP client that evaluates in
    // the "Electron Isolated Context" (project/app/cdp.js picks it for any expression that names the
    // bridge) drives Studio exactly as acceptance recipes always have. Attaching a debugger already
    // means owning the process, so this opens nothing that was closed. ⚠ Only while isolated: in a
    // window without isolation this `window` IS the page's, and it would undo everything above.
    if (process.contextIsolated) {
        (window as unknown as Record<string, unknown>)[RendererInterfaceKey] = IPCInterface;
    }
}

// Prevent default navigation when external files dropped on window
const prevent = (e: DragEvent) => { e.preventDefault(); };
window.addEventListener('dragover', prevent);
window.addEventListener('drop', prevent);

const withheld = bridge.expose ? "" : bridge.why === "frame" ? " (a frame inside a page: no bridge)" : " (detached window: no bridge)";
console.log(`[Preload.js] Preload script loaded${withheld}`);
