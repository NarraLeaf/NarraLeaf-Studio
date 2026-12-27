#!/usr/bin/env node
/**
 * Style debt ratchet.
 *
 * Counts hard-coded styling patterns that the design-system consolidation
 * (docs/design-system.md) is retiring, and fails if any count rises above the
 * committed baseline. Counts may only go DOWN.
 *
 *   yarn style:ratchet          compare current counts against the baseline
 *   yarn style:ratchet --save   write current counts as the new baseline
 *
 * The HARD_METRICS in scripts/style-scan.mjs are defects, not debt: `--save`
 * lowers their baseline but never raises it, so a rise can only be fixed.
 *
 * Scans the string literals of .ts/.tsx under src/renderer, excluding build
 * output (dist/), tests, comment bodies, and identifiers — see
 * scripts/style-scan.mjs for why each of those is out.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, relative } from "node:path";
import { ALL_METRICS, HARD_METRICS, walk, scanFile } from "./style-scan.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCAN_DIR = join(ROOT, "src", "renderer");
const BASELINE = join(ROOT, "scripts", "style-ratchet.baseline.json");

function lineOf(src, offset) {
    let line = 1;
    for (let index = 0; index < offset; index += 1) if (src.charCodeAt(index) === 10) line += 1;
    return line;
}

function scan() {
    const totals = Object.fromEntries(ALL_METRICS.map((k) => [k, 0]));
    const locations = Object.fromEntries(ALL_METRICS.map((k) => [k, new Map()]));
    for (const file of walk(SCAN_DIR)) {
        const { src, offsets } = scanFile(file);
        for (const key of ALL_METRICS) {
            const found = offsets[key] ?? [];
            totals[key] += found.length;
            if (found.length > 0) {
                locations[key].set(relative(ROOT, file).split("\\").join("/"), [...new Set(found.map((offset) => lineOf(src, offset)))]);
            }
        }
    }
    return { totals, locations };
}

const { totals: current, locations } = scan();
const save = process.argv.includes("--save");
const baseline = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : null;

if (save) {
    const next = { ...current };
    for (const key of HARD_METRICS) {
        if (baseline && key in baseline && current[key] > baseline[key]) next[key] = baseline[key];
    }
    writeFileSync(BASELINE, JSON.stringify(next, null, 2) + "\n");
    console.log("Saved style-ratchet baseline:");
    for (const [k, v] of Object.entries(next)) {
        console.log(`  ${k}: ${v}${v !== current[k] ? ` (kept; ${current[k]} found - a hard metric cannot be raised)` : ""}`);
    }
    process.exit(0);
}

if (!baseline) {
    console.error(`No baseline found at ${relative(ROOT, BASELINE)}. Run: yarn style:ratchet --save`);
    process.exit(1);
}

const risen = [];
console.log("Style debt (current / baseline):");
for (const key of ALL_METRICS) {
    const cur = current[key] ?? 0;
    const base = baseline[key] ?? 0;
    const delta = cur - base;
    const mark = delta > 0 ? "  ✗ UP" : delta < 0 ? "  ✓ down" : "";
    const hard = HARD_METRICS.has(key) ? " [hard]" : "";
    console.log(`  ${key}${hard}: ${cur} / ${base}${delta !== 0 ? ` (${delta > 0 ? "+" : ""}${delta})` : ""}${mark}`);
    if (delta > 0) risen.push(key);
}

if (risen.length > 0) {
    // A count says that something rose, not where, and the baseline keeps no locations; so every
    // match is listed, one line per file, and the new one is among the files the change touched.
    for (const key of risen) {
        console.error(`\n${key}: ${current[key]} match${current[key] === 1 ? "" : "es"}`);
        for (const [file, lines] of locations[key]) console.error(`  ${file}:${lines.join(",")}`);
    }
    console.error("\nStyle debt increased above baseline. Use design-system tokens (docs/design-system.md).");
    const soft = risen.filter((key) => !HARD_METRICS.has(key));
    const hard = risen.filter((key) => HARD_METRICS.has(key));
    if (hard.length > 0) {
        console.error(`${hard.join(", ")} cannot be raised: fix the new match${hard.length === 1 ? "" : "es"} (docs/design-system.md §8).`);
    }
    if (soft.length > 0) {
        console.error("If a rise is unavoidable, justify it and run `yarn style:ratchet --save` to reset the baseline.");
    }
    process.exit(1);
}
console.log("\nOK — no style debt increase.");
