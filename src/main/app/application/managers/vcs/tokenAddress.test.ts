import { describe, expect, it } from "vitest";
import { keptTokenIsFor, signInAddressKey } from "./tokenAddress";

const token = (claims: Record<string, unknown>) => `h.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.s`;

describe("where a kept token may be sent", () => {
    const AUTH = "https://team.example.lan:54080";
    const named = token({ sub: "u-ada", aud: [AUTH, "lore://team.example.lan:41337"] });

    it("goes to the address it names, however that is spelled", () => {
        expect(keptTokenIsFor(named, AUTH)).toBe(true);
        expect(keptTokenIsFor(named, "HTTPS://Team.Example.LAN:54080/")).toBe(true);
        expect(keptTokenIsFor(token({ sub: "u", aud: "https://one.example" }), "https://one.example:443")).toBe(true);
        expect(keptTokenIsFor(token({ sub: "u", aud: ["https://a.example", "ucs-auth://b.example:1"] }), "ucs-auth://b.example:1")).toBe(true);
    });

    it("goes nowhere else", () => {
        expect(keptTokenIsFor(named, "https://evil.example:54080")).toBe(false);
        expect(keptTokenIsFor(named, "https://team.example.lan:54081")).toBe(false);
        expect(keptTokenIsFor(named, "http://team.example.lan:54080")).toBe(false);
        expect(keptTokenIsFor(named, "https://team.example.lan.evil.example:54080")).toBe(false);
        expect(keptTokenIsFor(named, "not an address")).toBe(false);
        expect(keptTokenIsFor(named, "")).toBe(false);
    });

    it("is not held to anything when it names no sign-in address or cannot be read", () => {
        // A plain loreserver's token: its session's address is the only one there is.
        expect(keptTokenIsFor(token({ sub: "u" }), "https://anywhere.example")).toBe(true);
        expect(keptTokenIsFor(token({ sub: "u", aud: ["lore://only.a.remote:1"] }), "https://anywhere.example")).toBe(true);
        expect(keptTokenIsFor("opaque", "https://anywhere.example")).toBe(true);
        expect(keptTokenIsFor("a.%%%.c", "https://anywhere.example")).toBe(true);
    });

    it("compares addresses by scheme and host", () => {
        expect(signInAddressKey("https://Team.example:443/x")).toBe("https://team.example");
        expect(signInAddressKey("ucs-auth://Team.example:7")).toBe("ucs-auth://team.example:7");
        expect(signInAddressKey("nope")).toBeNull();
    });
});
