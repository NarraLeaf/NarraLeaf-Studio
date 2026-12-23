import { describe, expect, it } from "vitest";
import { decideBridge } from "./bridgeGate";

const page = { isTop: true, hasOpener: false, href: "app://windows/workspace/index.html" };

describe("which documents a preload gives Studio's bridge", () => {
    it("gives it to a window's own page", () => {
        expect(decideBridge(page)).toEqual({ expose: true });
        expect(decideBridge({ ...page, href: "file:///C:/Studio/dist/windows/launcher/index.html" })).toEqual({ expose: true });
    });

    it("gives it to no frame inside a page, whatever the frame has loaded", () => {
        for (const href of [
            "app://pf-0123456789abcdef0123456789abcdef/frame.html",
            "app://pf-0123456789abcdef0123456789abcdef/view.html",
            // Even the page's own address, loaded inside the page.
            page.href,
            "about:srcdoc",
            "about:blank",
        ]) {
            expect(decideBridge({ isTop: false, hasOpener: false, href }), href).toEqual({ expose: false, why: "frame" });
        }
    });

    it("gives it to no detached editor window", () => {
        expect(decideBridge({ ...page, hasOpener: true })).toEqual({ expose: false, why: "detached" });
        expect(decideBridge({ ...page, href: "about:blank" })).toEqual({ expose: false, why: "detached" });
    });
});
