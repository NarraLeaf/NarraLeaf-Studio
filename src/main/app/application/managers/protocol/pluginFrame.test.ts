import { createHash } from "crypto";
import os from "os";
import path from "path";
import { promises as fs } from "fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { APP_SCHEME_PRIVILEGES } from "./types";
import {
    PLUGIN_FRAME_DOCUMENT,
    PLUGIN_VIEW_DOCUMENT,
    PluginFrameHandler,
    decidePluginFrameRequest,
    isPluginFrameHost,
    pluginFrameCsp,
    pluginFrameDocumentCsp,
    pluginFrameHost,
    pluginFrameUrl,
    pluginViewCsp,
} from "./pluginFrame";

const DEMO = "com.example.demo";
const OTHER = "com.example.other";

function directive(csp: string, name: string): string[] {
    const found = csp.split("; ").find(part => part.startsWith(`${name} `));
    return found ? found.split(" ").slice(1) : [];
}

describe("a plugin frame's origin", () => {
    it("is a single host label of its own per plugin", () => {
        const host = pluginFrameHost(DEMO);
        expect(host).toMatch(/^pf-[0-9a-f]{32}$/);
        expect(isPluginFrameHost(host)).toBe(true);
        expect(pluginFrameHost(DEMO)).toBe(host);
        expect(pluginFrameHost(OTHER)).not.toBe(host);
        // Ids that share a last label must not share a site, which a host built from the id would.
        expect(pluginFrameHost("org.someone.demo")).not.toBe(host);
        expect(pluginFrameUrl(DEMO)).toBe(`app://${host}/frame.html`);
    });

    it("is not mistaken for one of Studio's own hosts", () => {
        for (const host of ["windows", "fs", "public", "plugins", "plugin-api", "app-icon"]) {
            expect(isPluginFrameHost(host)).toBe(false);
        }
    });
});

describe("the policy a plugin frame is served with", () => {
    const csp = pluginFrameCsp(DEMO);

    it("allows scripts from the frame itself, the plugin API modules and the plugin's own entries only", () => {
        expect(directive(csp, "script-src")).toEqual([
            "'self'",
            "app://plugin-api",
            "app://plugins/com.example.demo/",
        ]);
    });

    it("allows no connection, worker, nested frame, form or base change", () => {
        expect(directive(csp, "default-src")).toEqual(["'none'"]);
        for (const name of ["connect-src", "frame-src", "child-src", "worker-src", "object-src", "base-uri", "form-action"]) {
            expect(directive(csp, name)).toEqual(["'none'"]);
        }
    });

    it("names no source that would reach Studio's page code or the project's files", () => {
        expect(csp).not.toMatch(/app:\/\/windows|app:\/\/fs|app:\/\/public/);
        expect(csp).not.toMatch(/(^|[ ;])app:([ ;]|$)/);
        expect(csp).not.toContain("'unsafe-eval'");
        expect(directive(csp, "script-src")).not.toContain("'unsafe-inline'");
        expect(csp).not.toMatch(/https?:|\*/);
    });

    it("allows the document's one inline block, the import map, by the hash of what is served", () => {
        const map = /<script type="importmap">(.*?)<\/script>/.exec(PLUGIN_FRAME_DOCUMENT)?.[1];
        expect(map).toBeTruthy();
        const hash = `'sha256-${createHash("sha256").update(map!).digest("base64")}'`;
        expect(directive(pluginFrameDocumentCsp(DEMO), "script-src")).toContain(hash);
        // And nothing else inline exists to need more than that.
        expect(PLUGIN_FRAME_DOCUMENT.match(/<script/g)).toHaveLength(2);
        expect(PLUGIN_FRAME_DOCUMENT).toContain('<script type="module" src="/frame.js"></script>');
    });

    it("maps the plugin API specifiers and nothing of the game runtime's", () => {
        const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(PLUGIN_FRAME_DOCUMENT)![1]) as {
            imports: Record<string, string>;
        };
        expect(Object.keys(map.imports).sort()).toEqual([
            "narraleaf-studio/plugin",
            "react",
            "react-dom",
            "react-dom/client",
            "react/jsx-dev-runtime",
            "react/jsx-runtime",
        ]);
        for (const target of Object.values(map.imports)) {
            expect(target.startsWith("app://plugin-api/")).toBe(true);
        }
    });
});

describe("what a plugin frame may request", () => {
    const allowed = (url: string, pluginId = DEMO) => decidePluginFrameRequest({ pluginId, url });
    const own = pluginFrameHost(DEMO);

    it("its own documents, script and stylesheet", () => {
        expect(allowed(`app://${own}/frame.html`)).toBe(true);
        expect(allowed(`app://${own}/frame.js`)).toBe(true);
        expect(allowed(`app://${own}/view.html`)).toBe(true);
        expect(allowed(`app://${own}/view.css`)).toBe(true);
        expect(allowed(`app://${own}/anything-else.js`)).toBe(false);
    });

    it("the plugin API modules", () => {
        expect(allowed("app://plugin-api/plugin.js")).toBe(true);
        expect(allowed("app://plugin-api/react.js")).toBe(true);
    });

    it("its own entries, and no other plugin's", () => {
        expect(allowed("app://plugins/com.example.demo/1.0.0/main.js?nlsLoad=3")).toBe(true);
        expect(allowed("app://plugins/com.example.other/1.0.0/main.js")).toBe(false);
        expect(allowed("app://plugins/com.example.demo.evil/1.0.0/main.js")).toBe(false);
        expect(allowed("app://plugins/")).toBe(false);
        // An encoded id is compared decoded, the way the handler resolves it.
        expect(allowed("app://plugins/com%2Eexample%2Edemo/1.0.0/main.js")).toBe(true);
        expect(allowed("app://plugins/com%2Eexample%2Eother/1.0.0/main.js")).toBe(false);
        expect(allowed("app://plugins/%E0%A4%A/1.0.0/main.js")).toBe(false);
    });

    it("nothing of Studio's page, the project, another plugin's frame, or the network", () => {
        for (const url of [
            "app://windows/workspace/index.js",
            "app://windows/workspace/chunk-abc.js",
            "app://fs/C:/project/story.json",
            "app://public/logo.svg",
            "app://app-icon/default",
            `app://${pluginFrameHost(OTHER)}/frame.html`,
            `app://${pluginFrameHost(OTHER)}/frame.js`,
            "https://example.com/beacon",
            "http://127.0.0.1:9222/json",
            "ws://localhost:1234/",
            "file:///C:/Windows/win.ini",
            "not a url",
        ]) {
            expect(allowed(url), url).toBe(false);
        }
    });
});

describe("serving a plugin frame", () => {
    let dir: string;
    let scriptPath: string;
    let stylePath: string;

    beforeAll(async () => {
        dir = await fs.mkdtemp(path.join(os.tmpdir(), "nls-plugin-frame-"));
        scriptPath = path.join(dir, "index.js");
        await fs.writeFile(scriptPath, "console.log('frame');");
        stylePath = path.join(dir, "index.css");
        await fs.writeFile(stylePath, "body{color:red}");
    });

    afterAll(async () => {
        await fs.rm(dir, { recursive: true, force: true });
    });

    const handler = () => new PluginFrameHandler(
        "app",
        APP_SCHEME_PRIVILEGES,
        { resolvePluginFrame: async hostname => (hostname === pluginFrameHost(DEMO) ? DEMO : null) },
        () => scriptPath,
        () => stylePath,
    );
    const get = (url: string) => handler().handle(new Request(url));

    it("handles plugin frame hosts and no other", () => {
        expect(handler().canHandle(new URL(pluginFrameUrl(DEMO)))).toBe(true);
        expect(handler().canHandle(new URL("app://windows/workspace/index.js"))).toBe(false);
        expect(handler().canHandle(new URL("app://plugins/com.example.demo/1.0.0/main.js"))).toBe(false);
    });

    it("serves the document with the plugin's policy", async () => {
        const response = await get(pluginFrameUrl(DEMO));
        expect(response.statusCode).toBe(200);
        expect(response.data).toBe(PLUGIN_FRAME_DOCUMENT);
        expect(response.headers["Content-Type"]).toBe("text/html; charset=utf-8");
        expect(response.headers["Content-Security-Policy"]).toBe(pluginFrameDocumentCsp(DEMO));
        expect(response.headers["X-Content-Type-Options"]).toBe("nosniff");
    });

    it("serves Studio's frame script from the build", async () => {
        const response = await get(`app://${pluginFrameHost(DEMO)}/frame.js`);
        expect(response.statusCode).toBe(200);
        expect(String(response.data)).toBe("console.log('frame');");
        expect(response.headers["Content-Type"]).toBe("text/javascript; charset=utf-8");
    });

    it("serves a view document that can run no script, with Studio's stylesheet beside it", async () => {
        const view = await get(`app://${pluginFrameHost(DEMO)}/view.html`);
        expect(view.statusCode).toBe(200);
        expect(view.data).toBe(PLUGIN_VIEW_DOCUMENT);
        expect(view.headers["Content-Security-Policy"]).toBe(pluginViewCsp());
        expect(directive(pluginViewCsp(), "script-src")).toEqual(["'none'"]);
        expect(directive(pluginViewCsp(), "connect-src")).toEqual(["'none'"]);
        expect(directive(pluginViewCsp(), "frame-src")).toEqual(["'none'"]);
        expect(pluginViewCsp()).not.toMatch(/app:|https?:|\*|unsafe-eval/);
        expect(PLUGIN_VIEW_DOCUMENT).not.toContain("<script");
        expect(PLUGIN_VIEW_DOCUMENT).toContain('<div id="root"></div>');

        const style = await get(`app://${pluginFrameHost(DEMO)}/view.css`);
        expect(style.statusCode).toBe(200);
        expect(String(style.data)).toBe("body{color:red}");
        expect(style.headers["Content-Type"]).toBe("text/css; charset=utf-8");
        expect((await get(`app://${pluginFrameHost(OTHER)}/view.html`)).statusCode).toBe(404);
    });

    it("serves nothing else on the host, and nothing at all for a host that names no framed plugin", async () => {
        expect((await get(`app://${pluginFrameHost(DEMO)}/main.js`)).statusCode).toBe(404);
        expect((await get(`app://${pluginFrameHost(DEMO)}/../windows/workspace/index.js`)).statusCode).toBe(404);
        expect((await get(pluginFrameUrl(OTHER))).statusCode).toBe(404);
        expect((await get(`app://${pluginFrameHost(OTHER)}/frame.js`)).statusCode).toBe(404);
    });
});
