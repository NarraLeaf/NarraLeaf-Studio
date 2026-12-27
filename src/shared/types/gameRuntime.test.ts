import { describe, expect, it } from "vitest";
import { sidecarEntryForThisMachine } from "./gameRuntime";

describe("sidecarEntryForThisMachine", () => {
    it("uses a universal macOS entry for thin macOS machines", () => {
        const entry = { "macos-universal": "sidecars/steam/bridge" };
        expect(sidecarEntryForThisMachine(entry, "macos-arm64")).toBe("sidecars/steam/bridge");
        expect(sidecarEntryForThisMachine(entry, "macos-x64")).toBe("sidecars/steam/bridge");
        expect(sidecarEntryForThisMachine(entry, "darwin-arm64")).toBe("sidecars/steam/bridge");
        expect(sidecarEntryForThisMachine(entry, "darwin-x64")).toBe("sidecars/steam/bridge");
    });

    it("does not use a universal entry for another platform", () => {
        expect(sidecarEntryForThisMachine({ "macos-universal": "bridge" }, "linux-x64")).toBeNull();
    });
});
