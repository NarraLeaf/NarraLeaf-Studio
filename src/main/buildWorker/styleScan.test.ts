import path from "node:path";
import { pathToFileURL } from "node:url";
import { beforeAll, describe, expect, it } from "vitest";

/**
 * The element-aware half of the style ratchet (scripts/style-scan.mjs). A count that a regex over
 * every literal would get wrong in either direction is exactly what these metrics exist for, so the
 * cases below are the near misses: a keyword list that holds the word "uppercase", a ring on a `<div>`
 * where it does draw, a ring reached through a constant.
 */
type ElementMetrics = (src: string, file?: string) => Record<"uppercase-label" | "native-control-ring", number[]>;

let elementMetrics: ElementMetrics;

beforeAll(async () => {
    const url = pathToFileURL(path.resolve(__dirname, "../../../scripts/style-scan.mjs")).href;
    ({ elementMetrics } = await import(/* @vite-ignore */ url) as { elementMetrics: ElementMetrics });
});

const count = (src: string) => {
    const found = elementMetrics(src, "sample.tsx");
    return { uppercase: found["uppercase-label"].length, ring: found["native-control-ring"].length };
};

describe("uppercase-label", () => {
    it("counts the utility in a class list", () => {
        expect(count(`const a = <span className="text-2xs uppercase tracking-wide" />;`).uppercase).toBe(1);
        expect(count(`const HEADER = "uppercase text-fg-muted";`).uppercase).toBe(1);
    });

    it("counts a lone token only where the code says it is a class", () => {
        expect(count(`const a = <span className="uppercase" />;`).uppercase).toBe(1);
        expect(count(`const a = cn(open && "uppercase");`).uppercase).toBe(1);
        expect(count(`const labelClass = "uppercase";`).uppercase).toBe(1);
    });

    it("ignores the word outside a class list", () => {
        expect(count(`const node = { keywords: ["uppercase", "upper"] };`).uppercase).toBe(0);
        expect(count(`const a = <span className="normal-case" />; // uppercase`).uppercase).toBe(0);
        expect(count(`const a = "group-hover:uppercased";`).uppercase).toBe(0);
    });
});

describe("native-control-ring", () => {
    it("counts a focus ring on a native control", () => {
        expect(count(`const a = <button className="focus-visible:ring-1 focus-visible:ring-primary/50" />;`).ring).toBe(2);
        expect(count(`const a = <input className={cn("border", "focus:ring-1")} />;`).ring).toBe(1);
        expect(count(`const a = <textarea className={\`px-2 \${x ? "focus:ring-primary" : ""}\`} />;`).ring).toBe(1);
    });

    it("follows a constant declared in the same file, once per declaration", () => {
        const src = `const FIELD = "rounded-md focus:ring-1";\nconst a = <><input className={FIELD} /><select className={cn(FIELD, "w-full")} /></>;`;
        expect(count(src).ring).toBe(1);
    });

    it("leaves rings that draw alone", () => {
        expect(count(`const a = <div className="focus-visible:ring-1" tabIndex={0} />;`).ring).toBe(0);
        expect(count(`const a = <Button className="focus-visible:ring-1" />;`).ring).toBe(0);
        expect(count(`const a = <button className="focus:ring-0 focus:border-primary" />;`).ring).toBe(0);
    });
});
