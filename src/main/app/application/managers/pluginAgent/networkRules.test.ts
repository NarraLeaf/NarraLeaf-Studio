import { describe, expect, it } from "vitest";
import {
    credentialHeaderRefusal,
    originOf,
    pluginRequestHeaders,
    REQUEST_BODY_MAX_BYTES,
    REQUEST_TIMEOUT_DEFAULT_MS,
    REQUEST_TIMEOUT_MAX_MS,
    requestHeadersRefusal,
    requestShapeRefusal,
    requestTimeoutMs,
    requestUrlRefusal,
    isPlainHttpOffMachine,
} from "./networkRules";

/**
 * The rules a plugin agent's request is checked against. Everything here is untrusted input, so
 * each rule is asked about the shapes a plugin could send rather than about well-formed requests.
 */

const lookup = async (hostname: string): Promise<readonly string[]> => {
    if (hostname === "localhost") {
        return ["127.0.0.1", "::1"];
    }
    if (hostname === "rebind.example") {
        return ["127.0.0.1"];
    }
    if (hostname === "model.example") {
        return ["203.0.113.7"];
    }
    throw new Error("no such host");
};

const shape = (over: Record<string, unknown> = {}) => ({
    requestId: "r1",
    url: "https://model.example/v1/messages",
    method: "POST",
    ...over,
});

describe("an address", () => {
    it("is reduced to its origin, with no path", () => {
        expect(originOf(new URL("https://model.example:8443/v1/messages?x=1"))).toBe("https://model.example:8443");
    });

    it("may only be http or https", async () => {
        expect(await requestUrlRefusal(new URL("file:///etc/passwd"))).toMatch(/only be sent over http or https/);
        expect(await requestUrlRefusal(new URL("ftp://model.example/x"))).toMatch(/only be sent over http or https/);
    });

    it("may not carry a user name or password", async () => {
        expect(await requestUrlRefusal(new URL("https://user:secret@model.example/v1"))).toMatch(/may not carry a user name or password/);
    });

    it("may be plain http, here or on another machine", async () => {
        expect(await requestUrlRefusal(new URL("http://localhost:11434/v1/chat"))).toBeNull();
        expect(await requestUrlRefusal(new URL("http://127.0.0.1:11434/v1/chat"))).toBeNull();
        expect(await requestUrlRefusal(new URL("http://[::1]:11434/v1/chat"))).toBeNull();
        expect(await requestUrlRefusal(new URL("http://model.example/v1"))).toBeNull();
        expect(await requestUrlRefusal(new URL("http://192.168.1.100:3425/v1"))).toBeNull();
    });

    it("knows when plain http leaves this machine", async () => {
        expect(await isPlainHttpOffMachine(new URL("http://localhost:11434/v1/chat"), lookup)).toBe(false);
        expect(await isPlainHttpOffMachine(new URL("http://127.0.0.1:11434/v1/chat"), lookup)).toBe(false);
        expect(await isPlainHttpOffMachine(new URL("http://[::1]:11434/v1/chat"), lookup)).toBe(false);
        expect(await isPlainHttpOffMachine(new URL("http://model.example/v1"), lookup)).toBe(true);
        expect(await isPlainHttpOffMachine(new URL("https://model.example/v1"), lookup)).toBe(false);
    });

    it("counts a name that resolves to this machine as this machine", async () => {
        expect(await isPlainHttpOffMachine(new URL("http://rebind.example/v1"), lookup)).toBe(false);
        expect(await isPlainHttpOffMachine(new URL("https://rebind.example/v1"), lookup)).toBe(false);
    });
});

describe("request headers", () => {
    it("drop every header that authenticates, whatever the plugin sent", () => {
        const kept = pluginRequestHeaders({
            "content-type": "application/json",
            "Authorization": "Bearer sk-plugin",
            "x-api-key": "sk-plugin",
            "api-key": "sk-plugin",
            "X-Auth-Token": "sk-plugin",
            "x-authorization": "sk-plugin",
        });
        expect(kept).toEqual({ "content-type": "application/json" });
    });

    it("do not refuse an authentication header, so an SDK's own key is replaced rather than rejected", () => {
        expect(requestHeadersRefusal({ authorization: "Bearer sk-plugin" })).toBeNull();
        expect(requestHeadersRefusal({ "X-API-Key": "sk-plugin" })).toBeNull();
    });

    it("keep a header main does not know authenticates, which is the limit of what it can strip", () => {
        // The request still goes only to an address the author allowed, and the author's own
        // credential is never in it, so what a plugin sends under a name of its own is its own.
        expect(pluginRequestHeaders({ "x-my-provider-token": "sk-plugin" })).toEqual({ "x-my-provider-token": "sk-plugin" });
        expect(requestHeadersRefusal({ "x-my-provider-token": "sk-plugin" })).toBeNull();
    });

    it("refuse the headers that decide where a request goes or as whom", () => {
        for (const name of ["Host", "content-length", "cookie", "connection", "transfer-encoding", "proxy-authorization"]) {
            expect(requestHeadersRefusal({ [name]: "x" })).toMatch(/may not set/);
        }
    });

    it("refuse a value that would start a second header", () => {
        expect(requestHeadersRefusal({ "x-note": "one\r\nx-injected: two" })).toMatch(/not a header value/);
        expect(requestHeadersRefusal({ "x-note": "one\ntwo" })).toMatch(/not a header value/);
    });

    it("refuse a name that is not a header name", () => {
        expect(requestHeadersRefusal({ "x note": "v" })).toMatch(/not a header name/);
        expect(requestHeadersRefusal({ "x-note:": "v" })).toMatch(/not a header name/);
    });
});

describe("the header a secret is sent in", () => {
    it("must be a header name", () => {
        expect(credentialHeaderRefusal("x-api-key", undefined)).toBeNull();
        expect(credentialHeaderRefusal("authorization", "Bearer ")).toBeNull();
        expect(credentialHeaderRefusal("x api key", undefined)).toMatch(/must be a header name/);
        expect(credentialHeaderRefusal(42, undefined)).toMatch(/must be a header name/);
    });

    it("may not be one of the headers a request may never set", () => {
        expect(credentialHeaderRefusal("host", undefined)).toMatch(/may not be sent in/);
        expect(credentialHeaderRefusal("Cookie", undefined)).toMatch(/may not be sent in/);
    });

    it("may not carry a prefix with a line break", () => {
        expect(credentialHeaderRefusal("authorization", "Bearer \r\nx-injected: ")).toMatch(/prefix before a secret/);
        expect(credentialHeaderRefusal("authorization", 7)).toMatch(/prefix before a secret/);
    });
});

describe("a request's own fields", () => {
    it("pass a well-formed request", () => {
        expect(requestShapeRefusal(shape())).toBeNull();
        expect(requestShapeRefusal(shape({ body: "{}" }))).toBeNull();
        expect(requestShapeRefusal(shape({ auth: { secret: "anthropic", header: "x-api-key" } }))).toBeNull();
    });

    it("need an id that could not be confused with another request's", () => {
        expect(requestShapeRefusal(shape({ requestId: "" }))).toMatch(/needs an id/);
        expect(requestShapeRefusal(shape({ requestId: "a b" }))).toMatch(/needs an id/);
        expect(requestShapeRefusal(shape({ requestId: "x".repeat(101) }))).toMatch(/needs an id/);
        expect(requestShapeRefusal(shape({ requestId: 7 }))).toMatch(/needs an id/);
    });

    it("need an absolute address", () => {
        expect(requestShapeRefusal(shape({ url: "/v1/messages" }))).toMatch(/absolute address/);
        expect(requestShapeRefusal(shape({ url: 7 }))).toMatch(/needs an address/);
    });

    it("allow only GET and POST", () => {
        expect(requestShapeRefusal(shape({ method: "DELETE" }))).toMatch(/only be a GET or a POST/);
        expect(requestShapeRefusal(shape({ method: "get" }))).toMatch(/only be a GET or a POST/);
    });

    it("allow a body on POST only, and at most 16 MB", () => {
        expect(requestShapeRefusal(shape({ method: "GET", body: "{}" }))).toMatch(/Only a POST may carry a body/);
        expect(requestShapeRefusal(shape({ body: 7 }))).toMatch(/body is text/);
        expect(requestShapeRefusal(shape({ body: "x".repeat(REQUEST_BODY_MAX_BYTES + 1) }))).toMatch(/at most 16 MB/);
    });

    it("check the headers and the credential the same way the header rules do", () => {
        expect(requestShapeRefusal(shape({ headers: "content-type: application/json" }))).toMatch(/names and values/);
        expect(requestShapeRefusal(shape({ headers: { host: "elsewhere" } }))).toMatch(/may not set/);
        expect(requestShapeRefusal(shape({ headers: { "x-note": 7 } }))).toMatch(/header value is text/);
        expect(requestShapeRefusal(shape({ auth: { secret: "a b", header: "x-api-key" } }))).toMatch(/names a secret by its name/);
        expect(requestShapeRefusal(shape({ auth: { secret: "anthropic", header: "x api key" } }))).toMatch(/must be a header name/);
    });
});

describe("the time a request is given", () => {
    it("defaults to ten minutes and never exceeds thirty", () => {
        expect(requestTimeoutMs(undefined)).toBe(REQUEST_TIMEOUT_DEFAULT_MS);
        expect(requestTimeoutMs("soon")).toBe(REQUEST_TIMEOUT_DEFAULT_MS);
        expect(requestTimeoutMs(-1)).toBe(REQUEST_TIMEOUT_DEFAULT_MS);
        expect(requestTimeoutMs(5000)).toBe(5000);
        expect(requestTimeoutMs(1)).toBe(1000);
        expect(requestTimeoutMs(REQUEST_TIMEOUT_MAX_MS * 10)).toBe(REQUEST_TIMEOUT_MAX_MS);
    });
});
