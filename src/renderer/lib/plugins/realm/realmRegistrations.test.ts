import { describe, expect, it } from "vitest";
import { createPluginPrivilegedFacade } from "@/lib/app/privilegedFacade";
import { PRIVILEGED_SUBSCRIPTIONS } from "./protocol";

describe("the subscriptions among the privileged members", () => {
    it("are exactly the facade's: each listed one exists, and none is missing", () => {
        const facade = createPluginPrivilegedFacade({ id: "com.example.demo", version: "1.0.0" }).app;
        const found: string[] = [];
        const visit = (node: object, prefix: string): void => {
            for (const [key, value] of Object.entries(node)) {
                const at = prefix ? `${prefix}.${key}` : key;
                if (typeof value === "function") {
                    if (/^on[A-Z]/.test(key)) {
                        found.push(at);
                    }
                } else if (typeof value === "object" && value !== null) {
                    visit(value as object, at);
                }
            }
        };
        visit(facade, "");
        expect([...PRIVILEGED_SUBSCRIPTIONS].sort()).toEqual(found.sort());
    });
});
