import { describe, expect, it } from "vitest";
import { layerDescriptor } from "./layerDescriptor";

describe("layerDescriptor", () => {
    it("states the variant of an ordinary patch at the top level", () => {
        expect(layerDescriptor({ dlc: null, appTagId: "demo" })).toEqual({ attachTo: "demo" });
    });

    it("states the variant of a DLC beside its id", () => {
        expect(layerDescriptor({ dlc: { id: "summer", name: "Summer Route" }, appTagId: "main" })).toEqual({
            name: "Summer Route",
            dlc: { id: "summer", attachTo: "main" },
        });
    });

    it("prefers the name from the dialog and leaves a zero order unsaid", () => {
        expect(layerDescriptor({ name: " Fix 2 ", order: 0, dlc: { id: "summer", name: "Summer Route" }, appTagId: "main" }))
            .toEqual({ name: "Fix 2", dlc: { id: "summer", attachTo: "main" } });
        expect(layerDescriptor({ order: -3, dlc: null, appTagId: "main" })).toEqual({ order: -3, attachTo: "main" });
        expect(layerDescriptor({ order: 1.5, dlc: null, appTagId: "main" })).toEqual({ attachTo: "main" });
    });
});
