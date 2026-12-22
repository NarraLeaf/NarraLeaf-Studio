import { describe, expect, it } from "vitest";
import { translate } from "@/lib/i18n";
import { fontWeightChoice, fontWeightOptions } from "./fontWeightOptions";

describe("the font weight menu", () => {
    it("recognizes a weight stored as a number", () => {
        expect(["400", 400, "700", 700, "600", "bold", undefined].map(fontWeightChoice)).toEqual([
            "normal", "normal", "bold", "bold", "600", "bold", "normal",
        ]);
    });

    it("offers a stored weight it has no name for under its number", () => {
        const values = (stored: unknown) => fontWeightOptions(stored, translate).map(option => option.value);
        expect(values("700")).toEqual(["normal", "600", "bold"]);
        expect(values("500")).toEqual(["normal", "600", "bold", "500"]);
    });
});
