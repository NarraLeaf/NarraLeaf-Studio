import fs from "fs/promises";
import os from "os";
import path from "path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STORY_CUSTOM_COMMANDS_DOCUMENT_PATH } from "@shared/story/customCommands";
import type { WeatherBakeSpec } from "@shared/weather/model";
import { bakeWeatherClipsForPack } from "./weatherClipsForPack";
import type { WeatherBakeManager } from "./WeatherBakeManager";

/**
 * Weather a scene asks for through one of the project's own commands. The rows of a custom command
 * are in no scene until its call is written out, and the shipped game compiles them written out - so
 * a bake that read the scenes as authored would leave the package without the clip.
 */
describe("weather inside a custom command", () => {
    let project = "";

    beforeEach(async () => {
        project = await fs.mkdtemp(path.join(os.tmpdir(), "nls-weather-pack-"));
        const write = async (relative: string, value: unknown) => {
            const file = path.join(project, ...relative.split("/"));
            await fs.mkdir(path.dirname(file), { recursive: true });
            await fs.writeFile(file, JSON.stringify(value), "utf8");
        };
        const row = (id: string, payload: unknown) => ({ id, kind: "action", parentId: null, childrenIds: [], payload });
        await write("editor/story/index.json", { stories: [{ id: "0b6f9f0e-6a43-4d0e-8a53-1f2f4f0f2a11", name: "Main" }] });
        await write("editor/story/stories/0b6f9f0e-6a43-4d0e-8a53-1f2f4f0f2a11/storydoc.json", {
            id: "0b6f9f0e-6a43-4d0e-8a53-1f2f4f0f2a11",
            scenes: {
                s1: { id: "s1", rootBlockIds: ["call"], blocks: { call: row("call", { action: "customCommand", commandId: "storm", args: {} }) } },
            },
        });
        await write(STORY_CUSTOM_COMMANDS_DOCUMENT_PATH, {
            schemaVersion: 1,
            commands: [{
                id: "storm",
                name: "storm",
                params: [],
                rows: [{ block: row("r1", { action: "vfx", operation: "create", objectName: "rain", seed: { seed: "rain" } }), bindings: [] }],
            }],
        });
    });

    afterEach(async () => {
        await fs.rm(project, { recursive: true, force: true });
    });

    it("is baked for the package", async () => {
        const ensure = vi.fn(async (_request: { specs: WeatherBakeSpec[] }) => ({ paths: new Map(), failures: new Map() }));
        await bakeWeatherClipsForPack({ abandon: vi.fn(), ensure } as unknown as WeatherBakeManager, project, { threads: null });
        expect(ensure.mock.calls[0]?.[0].specs.map(spec => spec.ref.seed)).toEqual(["rain"]);
    });
});
