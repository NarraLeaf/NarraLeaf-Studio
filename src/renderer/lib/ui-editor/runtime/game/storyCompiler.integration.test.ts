import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BlurDissolve, Control, Darkness, DevTools, Dissolve, Exposure, Pause, Push, Reveal, ThroughColor, Transition } from "narraleaf-react";
import { setActiveBrandPalette } from "@shared/brand/brandRegistry";
import { BUILTIN_BRAND_COLORS } from "@shared/types/brand";
import type { CharacterAppearanceSummary, DevModeCharacterSummary } from "@shared/types/devMode";
import type { StoryActionPayload, StoryAnimationAsset, StoryBlock, StoryConditionRef, StoryDocument, StoryEndingPage, StoryTransitionRef } from "@shared/types/story";
import {
    isPlayableStoryTransitionKind,
    STORY_DOCUMENT_SCHEMA_VERSION,
    STORY_TRANSITION_KINDS,
    UNPLAYABLE_STORY_TRANSITION_KINDS,
} from "@shared/types/story";
import { BUILTIN_AUDIO_TRACKS } from "@shared/types/audioTrack";
import { LOOP_TO_END_OF_FILE_SECONDS } from "@shared/types/audio";
import { compileStudioStoryToNlr, resolveBundleEntry, STORY_WHILE_LOOP_MAX_ITERATIONS, type StoryEndingReach } from "@/lib/ui-editor/runtime/game/storyCompiler";
import { characterAvatarAssetId } from "@shared/utils/characterAvatar";

/** A character with no sprites: enough to be a speaker, which is all these cases need. */
const EMPTY_APPEARANCE: CharacterAppearanceSummary = { kind: "preset", poses: [], defaultPoseId: null };
import { computeStoryStageSnapshot } from "@/lib/ui-editor/runtime/game/storyStageSnapshot";
import { ScopeStoreBridge } from "@/lib/ui-editor/blueprint-runtime/ScopeStoreBridge";
import { openStoryPersistence } from "@/lib/ui-editor/runtime/app/storyPersistence";
import { declaredPersistentDefaults } from "@shared/variables/mergedPersistentView";

function declarationBlock(id: string, valueType: "boolean" | "number", defaultValue?: number | boolean): StoryBlock {
    return {
        id,
        kind: "declaration",
        parentId: null,
        childrenIds: [],
        payload: {
            scope: "scene",
            name: id,
            valueType,
            ...(defaultValue !== undefined ? { defaultValue } : {}),
            storageKey: id,
        },
    };
}

function baseDocument(blocks: Record<string, StoryBlock>, rootBlockIds: string[] = Object.keys(blocks)): StoryDocument {
    // v6: scene variables are declaration ROWS in the block tree; the block id is the variableId.
    const declarations: Record<string, StoryBlock> = {
        locked: declarationBlock("locked", "boolean"),
        started: declarationBlock("started", "boolean"),
        gold: declarationBlock("gold", "number", 100),
    };
    return {
        schemaVersion: STORY_DOCUMENT_SCHEMA_VERSION,
        id: "story-1",
        name: "Story",
        chapters: [{ id: "chapter-1", name: "Chapter", sceneIds: ["scene-1", "scene-2"] }],
        scenes: {
            "scene-1": {
                id: "scene-1",
                name: "Scene 1",
                runtimeName: "Scene 1",
                rootBlockIds: [...Object.keys(declarations), ...rootBlockIds],
                blocks: { ...declarations, ...blocks },
            },
            "scene-2": {
                id: "scene-2",
                name: "Scene 2",
                runtimeName: "Scene 2",
                rootBlockIds: [],
                blocks: {},
            },
        },
    };
}

function narrationBlock(id: string, textId: string, value: string, childrenIds: string[] = []): StoryBlock {
    return {
        id,
        kind: "nodeAction",
        parentId: null,
        childrenIds,
        payload: {
            action: "narration",
            text: { textId, value, role: "narration" },
        },
    };
}

/**
 * The actions one of the scene's statements stands for. The compiler hands a scene each statement
 * already turned into its actions (so they can be named), and a chain or a list of either is read
 * the way the engine reads it.
 */
function statementActions(statement: any): any[] {
    if (Array.isArray(statement)) {
        return statement.flatMap(statementActions);
    }
    if (typeof statement?.getActions === "function") {
        return DevTools.chainToActions(statement).flat(Number.POSITIVE_INFINITY).flatMap(statementActions);
    }
    return statement ? [statement] : [];
}

/** What the scene's menu holds - its prompt and its choices - read off the menu's action. */
function menuOnScene(scene: unknown): any {
    const menu = ((scene as any).actions as unknown[]).flatMap(statementActions).find(action => action?.type === "menu:action");
    return menu?.contentNode?.getContent();
}

function collectActionTree(action: any, story: unknown, seen = new Set<any>()): any[] {
    if (!action || seen.has(action)) {
        return [];
    }
    seen.add(action);
    const children = typeof action.getFutureActions === "function"
        ? action.getFutureActions(story, { allowFutureScene: true })
        : [];
    return [action, ...children.flatMap((child: any) => collectActionTree(child, story, seen))];
}

function getDisplayableTransformProps(actions: any[]): Record<string, unknown>[] {
    return getDisplayableTransforms(actions)
        .flatMap(transform => transform?.sequences?.map(sequence => sequence.props ?? {}) ?? []);
}

function getDisplayableTransforms(actions: any[]): { sequences?: { props?: Record<string, unknown>; options?: Record<string, unknown> }[]; config?: Record<string, unknown> }[] {
    return actions
        .filter(action => action?.type === "displayable:applyTransform")
        .flatMap(action => {
            const transform = action.contentNode?.getContent?.()[0] as { sequences?: { props?: Record<string, unknown>; options?: Record<string, unknown> }[]; config?: Record<string, unknown> } | undefined;
            return transform ? [transform] : [];
        });
}

describe("compileStudioStoryToNlr", () => {
    it("compiles core scene actions, resolves assets, and assigns stable ids", async () => {
        const blocks: Record<string, StoryBlock> = {
            bg: {
                id: "bg",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "setBackground",
                    assetId: "asset-bg",
                    transition: { kind: "dissolve", durationMs: 250 },
                },
            },
            say: {
                id: "say",
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "dialogue",
                    characterId: "char-alice",
                    voiceAssetId: "asset-voice",
                    text: { textId: "text-say", value: "Hello", role: "dialogue" },
                },
            },
            wait: {
                id: "wait",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "wait", mode: "duration", durationMs: 100 },
            },
            jump: {
                id: "jump",
                kind: "jump",
                parentId: null,
                childrenIds: [],
                payload: { targetSceneId: "scene-2", transition: { kind: "fadeIn", durationMs: 120 } },
            },
        };
        const calls: string[] = [];

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["bg", "say", "wait", "jump"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            resolveAssetUrl: async (assetId, assetType) => {
                calls.push(`${assetType}:${assetId}`);
                return `nlr://${assetId}`;
            },
        });

        expect(compiled.scene).toBe(compiled.scenes["scene-1"]);
        expect(compiled.diagnostics).toEqual([]);
        expect(calls).toEqual(["image:asset-bg", "audio:asset-voice"]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(expect.arrayContaining(["bg", "say", "wait", "jump"]));
        expect(compiled.actionIdBindings.every(binding => DevTools.getStaticId(binding.action) === binding.staticId)).toBe(true);
        expect(compiled.actionIdBindings.find(binding => binding.blockId === "say")?.staticId).toContain("text-say");
    });

    it("marks the action of a /wait click row, and only that one, as waiting for a click", async () => {
        // An agent's play-test reads this off the play head: the screen shows nothing that says the
        // story is stopped for a click.
        const blocks: Record<string, StoryBlock> = {
            a: narrationBlock("a", "text-a", "Before."),
            click: { id: "click", kind: "action", parentId: null, childrenIds: [], payload: { action: "wait", mode: "click" } },
            pause: { id: "pause", kind: "action", parentId: null, childrenIds: [], payload: { action: "wait", mode: "duration", durationMs: 100 } },
            b: narrationBlock("b", "text-b", "After."),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["a", "click", "pause", "b"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const waiting = compiled.actionIdBindings.filter(binding => binding.waitsForClick).map(binding => binding.blockId);
        expect(waiting.length).toBeGreaterThan(0);
        expect(new Set(waiting)).toEqual(new Set(["click"]));
        // A timed wait says how long, so a driver waits it out rather than calling the game stuck.
        const paused = compiled.actionIdBindings.filter(binding => binding.pause);
        expect(paused.map(binding => [binding.blockId, binding.pause])).toEqual([["pause", { kind: "timed", ms: 100 }]]);
    });

    it("compiles a disabled row out — no output, no diagnostic (schema v7)", async () => {
        const blocks: Record<string, StoryBlock> = {
            a: narrationBlock("a", "text-a", "Kept."),
            skip: { ...narrationBlock("skip", "text-skip", "Skipped."), disabled: true },
            b: narrationBlock("b", "text-b", "Also kept."),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["a", "skip", "b"]),
            sceneId: "scene-1",
            characters: [],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(compiled.diagnostics).toEqual([]);
        const compiledIds = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(compiledIds).toEqual(expect.arrayContaining(["a", "b"]));
        expect(compiledIds).not.toContain("skip");
    });

    it("skips a disabled container's whole subtree", async () => {
        const blocks: Record<string, StoryBlock> = {
            grp: { id: "grp", kind: "control", parentId: null, childrenIds: ["inner"], disabled: true, payload: { control: "sequence", mode: "do" } },
            inner: { ...narrationBlock("inner", "text-inner", "Inside."), parentId: "grp" },
            after: narrationBlock("after", "text-after", "After."),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["grp", "after"]),
            sceneId: "scene-1",
            characters: [],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(compiled.diagnostics).toEqual([]);
        const compiledIds = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(compiledIds).not.toContain("grp");
        expect(compiledIds).not.toContain("inner");
        expect(compiledIds).toContain("after");
    });

    it("uses the NarraLeaf scene initial background for scene defaults", async () => {
        const document = baseDocument({
            say: narrationBlock("say", "text-say", "The room is quiet."),
        }, ["say"]);
        document.scenes["scene-1"].defaultBackgroundAssetId = "asset-default-bg";
        const calls: string[] = [];

        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            resolveAssetUrl: async (assetId, assetType) => {
                calls.push(`${assetType}:${assetId}`);
                return `nlr://${assetId}`;
            },
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(calls).toEqual(["image:asset-default-bg"]);
        expect((compiled.scene.background as any).state.currentSrc).toBe("nlr://asset-default-bg");
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(["say"]);
    });

    it("compiles character enter as a visible stage image", async () => {
        const blocks: Record<string, StoryBlock> = {
            enter: {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "character",
                    operation: "enter",
                    characterId: "char-alice",
                    transform: { mode: "props", to: { position: { xalign: 0.5, yalign: 0.5, xoffset: 24, yoffset: -12 }, zoom: 0.5 }, durationMs: 300 },
                },
            },
        };
        const calls: string[] = [];

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["enter"]),
            sceneId: "scene-1",
            characters: [{
                id: "char-alice",
                name: "Alice",
                appearance: { kind: "preset", poses: [{ id: "pose-Neutral", name: "Neutral", assetId: "asset-alice-neutral" }], defaultPoseId: "pose-Neutral" },
            }],
            resolveAssetUrl: async (assetId, assetType) => {
                calls.push(`${assetType}:${assetId}`);
                return `nlr://${assetId}`;
            },
        });

        const enterActions = compiled.actionIdBindings
            .filter(binding => binding.blockId === "enter")
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const actionTypes = enterActions.map(action => action.type);
        const transformProps = getDisplayableTransformProps(enterActions);
        const setSrcAction = enterActions.find(action => action?.type === "image:setSrc");

        expect(compiled.diagnostics).toEqual([]);
        expect(calls).toEqual(["image:asset-alice-neutral"]);
        expect(actionTypes).toContain("image:setSrc");
        expect(setSrcAction?.callee?.state?.currentSrc).toBe("nlr://asset-alice-neutral");
        expect(transformProps).toEqual([
            expect.objectContaining({
                opacity: 1,
                position: expect.objectContaining({ xalign: 0.5, yalign: 0.5, xoffset: 24, yoffset: -12 }),
                zoom: 0.5,
            }),
        ]);
    });

    it("compiles hidden story animation assets into NarraLeaf transform sequences", async () => {
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-000000000101",
            name: "Slide in",
            targetKind: "image",
            sequences: [
                {
                    id: "step-1",
                    props: {
                        position: { xalign: 0.35, yalign: 0.5, xoffset: -12 },
                        zoom: 0.9,
                    },
                    options: { durationMs: 420, easing: "easeOut", delayMs: 40, at: "+20" },
                },
            ],
            config: { repeat: 2, repeatDelayMs: 60 },
        };
        const blocks: Record<string, StoryBlock> = {
            // The row that puts `hero` on stage. The three rows under it only address it, and a row
            // that addresses a name no row declares is reported rather than conjuring a blank image.
            create: {
                id: "create",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" },
            },
            show: {
                id: "show",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "image",
                    operation: "show",
                    objectName: "hero",
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
            transform: {
                id: "transform",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "hero", kind: "image" },
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
            hide: {
                id: "hide",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "image",
                    operation: "hide",
                    objectName: "hero",
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create", "show", "transform", "hide"]),
            sceneId: "scene-1",
            animations: { [animation.id]: animation },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const byBlock = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const showTransform = getDisplayableTransforms(byBlock("show"))[0];
        const moveTransform = getDisplayableTransforms(byBlock("transform"))[0];
        const hideTransform = getDisplayableTransforms(byBlock("hide"))[0];

        expect(compiled.diagnostics).toEqual([]);
        expect(showTransform?.sequences?.[0]?.props).toEqual(expect.objectContaining({
            opacity: 1,
            position: expect.objectContaining({ xalign: 0.35, yalign: 0.5, xoffset: -12 }),
            zoom: 0.9,
        }));
        expect(showTransform?.sequences?.[0]?.options).toEqual(expect.objectContaining({
            duration: 420,
            ease: "easeOut",
            delay: 40,
            at: "+20",
        }));
        expect(showTransform?.config).toEqual(expect.objectContaining({ repeat: 2, repeatDelay: 60 }));
        expect(moveTransform?.sequences?.[0]?.props).not.toHaveProperty("opacity");
        expect(hideTransform?.sequences?.[0]?.props).toEqual(expect.objectContaining({ opacity: 0 }));
    });

    it("compiles keyframe timeline tracks into grouped NarraLeaf transform sequences", async () => {
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-000000000104",
            name: "Keyframed slide",
            targetKind: "image",
            sequences: [],
            timeline: {
                fps: 30,
                durationMs: 420,
                tracks: [
                    {
                        id: "track-position",
                        property: "position",
                        keyframes: [
                            { id: "position-start", timeMs: 0, value: { xalign: 0.5, yalign: 0.55, xoffset: -120 }, easing: "linear" },
                            { id: "position-end", timeMs: 420, value: { xalign: 0.5, yalign: 0.55, xoffset: 0 }, easing: "easeOut" },
                        ],
                    },
                    {
                        id: "track-zoom",
                        property: "zoom",
                        keyframes: [
                            { id: "zoom-end", timeMs: 420, value: 1.1, easing: "easeOut" },
                        ],
                    },
                ],
            },
        };
        const blocks: Record<string, StoryBlock> = {
            create: {
                id: "create",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" },
            },
            show: {
                id: "show",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "image",
                    operation: "show",
                    objectName: "hero",
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
            transform: {
                id: "transform",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "hero", kind: "image" },
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create", "show", "transform"]),
            sceneId: "scene-1",
            animations: { [animation.id]: animation },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const byBlock = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const showFinal = getDisplayableTransforms(byBlock("show"))[0]?.sequences?.find(sequence => sequence.options?.duration === 420);
        const moveFinal = getDisplayableTransforms(byBlock("transform"))[0]?.sequences?.find(sequence => sequence.options?.duration === 420);

        expect(compiled.diagnostics).toEqual([]);
        expect(showFinal?.options).toEqual(expect.objectContaining({ duration: 420, ease: "easeOut", at: 0 }));
        expect(showFinal?.props).toEqual(expect.objectContaining({
            opacity: 1,
            position: expect.objectContaining({ xalign: 0.5, yalign: 0.55, xoffset: 0 }),
            zoom: 1.1,
        }));
        expect(moveFinal?.props).toEqual(expect.objectContaining({
            position: expect.objectContaining({ xalign: 0.5, yalign: 0.55, xoffset: 0 }),
            zoom: 1.1,
        }));
        expect(moveFinal?.props).not.toHaveProperty("opacity");
    });

    it("keeps character enter asset resolution when using animation transforms", async () => {
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-000000000102",
            name: "Alice enter",
            targetKind: "character",
            sequences: [
                { id: "step-1", props: { position: { xalign: 0.5, yalign: 0.5 } }, options: { durationMs: 300 } },
            ],
        };
        const blocks: Record<string, StoryBlock> = {
            enter: {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "character",
                    operation: "enter",
                    characterId: "char-alice",
                    transition: { kind: "dissolve", durationMs: 120 },
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
        };
        const calls: string[] = [];

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["enter"]),
            sceneId: "scene-1",
            characters: [{
                id: "char-alice",
                name: "Alice",
                appearance: { kind: "preset", poses: [{ id: "pose-base", name: "base", assetId: "asset-alice" }], defaultPoseId: "pose-base" },
            }],
            animations: { [animation.id]: animation },
            resolveAssetUrl: async (assetId, assetType) => {
                calls.push(`${assetType}:${assetId}`);
                return `nlr://${assetId}`;
            },
        });

        const enterActions = compiled.actionIdBindings
            .filter(binding => binding.blockId === "enter")
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const transformProps = getDisplayableTransformProps(enterActions);

        expect(compiled.diagnostics).toEqual([]);
        expect(calls).toEqual(["image:asset-alice"]);
        expect(enterActions.map(action => action.type)).toContain("image:setSrc");
        expect(transformProps).toEqual([
            expect.objectContaining({
                opacity: 1,
                position: expect.objectContaining({ xalign: 0.5, yalign: 0.5 }),
            }),
        ]);
    });

    it("reuses story animation assets across displayable target kinds", async () => {
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-000000000105",
            name: "Universal pulse",
            targetKind: "image",
            sequences: [],
            timeline: {
                fps: 30,
                durationMs: 240,
                tracks: [
                    {
                        id: "track-zoom",
                        property: "zoom",
                        keyframes: [
                            { id: "zoom-end", timeMs: 240, value: 1.1, easing: "easeOut" },
                        ],
                    },
                ],
            },
        };
        const blocks: Record<string, StoryBlock> = {
            // Declared on its own row, because a create row no longer reveals anything: the animation
            // belongs to the row that SHOWS the caption, which is also what keeps the opacity
            // assertion below meaningful (a reveal ends at opacity 1; a bare transform says nothing
            // about opacity at all).
            textCreate: {
                id: "textCreate",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "text",
                    operation: "create",
                    objectName: "caption",
                    text: "Hello",
                },
            },
            text: {
                id: "text",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "text",
                    operation: "show",
                    objectName: "caption",
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
            layer: {
                id: "layer",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "layer",
                    operation: "transform",
                    objectName: "foreground",
                    transform: { mode: "animation", animationId: animation.id },
                },
            },
        };

        // A custom layer is the scene's: the transform row below addresses the layer the scene declares.
        const document = baseDocument(blocks, ["textCreate", "text", "layer"]);
        document.scenes["scene-1"].layers = [{ kind: "custom", id: "foreground-layer", name: "foreground" }, { kind: "displayable" }, { kind: "background" }];
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            animations: { [animation.id]: animation },
        });

        const byBlock = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const textTransform = getDisplayableTransforms(byBlock("text"))[0];
        const layerTransform = getDisplayableTransforms(byBlock("layer"))[0];

        expect(compiled.diagnostics).toEqual([]);
        expect(textTransform?.sequences?.at(-1)?.props).toEqual(expect.objectContaining({ opacity: 1, zoom: 1.1 }));
        expect(layerTransform?.sequences?.at(-1)?.props).toEqual(expect.objectContaining({ zoom: 1.1 }));
        expect(layerTransform?.sequences?.at(-1)?.props).not.toHaveProperty("opacity");
    });

    it("resolves image/text layer refs to custom and built-in NLR layers", async () => {
        const blocks: Record<string, StoryBlock> = {
            img: {
                id: "img",
                kind: "action",
                parentId: null,
                childrenIds: [],
                // One of the scene's own layers, bound by its id.
                payload: { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero", layer: { kind: "custom", sourceBlockId: "layer" } },
            },
            caption: {
                id: "caption",
                kind: "action",
                parentId: null,
                childrenIds: [],
                // Built-in NLR background layer.
                payload: { action: "text", operation: "create", objectName: "cap", text: "Hi", layer: { kind: "default", layer: "background" } },
            },
        };

        const document = baseDocument(blocks, ["img", "caption"]);
        document.scenes["scene-1"].layers = [{ kind: "custom", id: "layer", name: "Foreground" }, { kind: "displayable" }, { kind: "background" }];
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // Compiling touches Scene.backgroundLayer (built-in getter) + the scene's own layer with no throw.
        expect(compiled.diagnostics).toEqual([]);
    });

    it("still compiles a layer-action transform (back-compat: no longer offered in the UI)", async () => {
        const blocks: Record<string, StoryBlock> = {
            bgZoom: {
                id: "bgZoom",
                kind: "action",
                parentId: null,
                childrenIds: [],
                // The `layer` action no longer offers `transform` in the operation menu (transforms go
                // through the unified displayable target list), but existing blocks must still compile.
                payload: {
                    action: "layer",
                    operation: "transform",
                    objectName: "",
                    target: { kind: "default", layer: "background" },
                    transform: { mode: "props", to: { zoom: 1.4 }, durationMs: 300 },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["bgZoom"]),
            sceneId: "scene-1",
        });

        const byBlock = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));

        // Background layer resolved as a transform target (no "not found") and a real zoom was applied.
        expect(compiled.diagnostics).toEqual([]);
        expect(getDisplayableTransformProps(byBlock("bgZoom"))).toContainEqual(expect.objectContaining({ zoom: 1.4 }));
    });

    it("transforms built-in singletons (scene background + built-in layer) via displayable targets", async () => {
        const blocks: Record<string, StoryBlock> = {
            bg: {
                id: "bg",
                kind: "action",
                parentId: null,
                childrenIds: [],
                // The unified transform list: pick the scene background image (no create block needed).
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { builtin: "background", kind: "image", name: "Scene background" },
                    transform: { mode: "props", to: { zoom: 1.25 }, durationMs: 300 },
                },
            },
            fgLayer: {
                id: "fgLayer",
                kind: "action",
                parentId: null,
                childrenIds: [],
                // ...and the built-in displayable layer.
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { builtin: "displayableLayer", kind: "layer", name: "Displayable layer" },
                    transform: { mode: "props", to: { opacity: 0.5 }, durationMs: 200 },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["bg", "fgLayer"]),
            sceneId: "scene-1",
        });

        const byBlock = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));

        // Both built-ins resolved as transform targets with no "not found" diagnostic.
        expect(compiled.diagnostics).toEqual([]);
        expect(getDisplayableTransformProps(byBlock("bg"))).toContainEqual(expect.objectContaining({ zoom: 1.25 }));
        expect(getDisplayableTransformProps(byBlock("fgLayer"))).toContainEqual(expect.objectContaining({ opacity: 0.5 }));
    });

    it("compiles displayable visual effects on an existing stage image", async () => {
        const blocks: Record<string, StoryBlock> = {
            show: {
                id: "show",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" },
            },
            reveal: {
                id: "reveal",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "hero", kind: "image" },
                    transform: { mode: "props", clipReveal: { kind: "circleReveal", fromRadius: 0, toRadius: 150 }, durationMs: 600 },
                },
            },
            darken: {
                id: "darken",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "hero", kind: "image" },
                    transform: { mode: "props", to: { filter: { brightness: 0.4 } }, durationMs: 200 },
                },
            },
            wipe: {
                id: "wipe",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "hero", kind: "image" },
                    transform: { mode: "props", clipReveal: { kind: "wipe", direction: "right", reverse: true } },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["show", "reveal", "darken", "wipe"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(expect.arrayContaining([
            "reveal",
            "darken",
            "wipe",
        ]));
    });

    it("warns when a mask effect has no image asset", async () => {
        const blocks: Record<string, StoryBlock> = {
            show: {
                id: "show",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" },
            },
            mask: {
                id: "mask",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "displayable", operation: "transform", target: { name: "hero", kind: "image" }, transform: { mode: "props", to: { maskAssetId: "" } } },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["show", "mask"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([
            { level: "warning", blockId: "mask", message: "This mask effect has no image." },
        ]);
    });

    it("compiles rich dialogue runs into a sentence prompt", async () => {
        const blocks: Record<string, StoryBlock> = {
            say: {
                id: "say",
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "dialogue",
                    characterId: "char-alice",
                    text: {
                        textId: "text-say",
                        value: "Hello brave world",
                        role: "dialogue",
                        rich: [
                            { text: "Hello " },
                            { text: "brave", marks: { bold: true, color: "#ff0000" } },
                            { pause: 200 },
                            { text: " world", marks: { italic: true } },
                        ],
                    },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("say");
    });

    describe("inline expression events", () => {
        /** A character summary whose "angry" form resolves to one differential asset. */
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [
                    { id: "pose-default", name: "default", assetId: "asset-default" },
                    { id: "pose-angry", name: "angry", assetId: "asset-angry" },
                ],
                defaultPoseId: "pose-default",
            },
        };

        function eventDialogue(event: unknown): Record<string, StoryBlock> {
            return {
                say: {
                    id: "say",
                    kind: "nodeAction",
                    parentId: null,
                    childrenIds: [],
                    payload: {
                        action: "dialogue",
                        characterId: "char-alice",
                        text: {
                            textId: "text-say",
                            value: "AB",
                            role: "dialogue",
                            rich: [{ text: "A" }, event as never, { text: "B" }],
                        },
                    },
                },
            };
        }

        /** The compiled say sentence's NLR word array. */
        function sayWords(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>): any[] {
            const binding = compiled.actionIdBindings.find(entry => entry.blockId === "say");
            const content = (binding!.action as any).contentNode?.getContent?.();
            const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
            return sentence.text as any[];
        }

        /** Plain projection: a token word (Pause/TextEvent) contributes no glyphs. */
        function plainText(words: any[]): string {
            return words.map(word => (typeof word.text === "string" ? word.text : "")).join("");
        }

        it("compiles an expression event into a zero-width TextEvent token", async () => {
            // The expression swaps the character's *on-stage* portrait, so the character must be shown
            // first - otherwise the swap has no target and the compiler warns (see `compileEventRun`).
            const enter: StoryBlock = {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation: "enter", characterId: "char-alice" },
            };
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(
                    { enter, ...eventDialogue({ event: { expression: { characterId: "char-alice", pose: "pose-angry" } } }) },
                    ["enter", "say"],
                ),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const words = sayWords(compiled);
            const tokens = words.filter(word => word.isTextEvent?.());
            expect(tokens).toHaveLength(1);
            const event = tokens[0].text as any;
            expect(event.config.expression?.appearance).toBe("nlr://asset-angry");
            expect(event.config.expression?.image).toBeTruthy();
            // The token contributes no glyphs: the plain projection is just the surrounding text.
            expect(plainText(words)).toBe("AB");
            // No fade asked for: the swap is the instant one it always was.
            expect(event.config.expression?.transition).toBeUndefined();
        });

        it("compiles an expression's fade into a Dissolve of that length", async () => {
            const enter: StoryBlock = {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation: "enter", characterId: "char-alice" },
            };
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(
                    { enter, ...eventDialogue({ event: { expression: { characterId: "char-alice", pose: "pose-angry", fadeMs: 200 } } }) },
                    ["enter", "say"],
                ),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const event = sayWords(compiled).filter(word => word.isTextEvent?.())[0].text as any;
            expect(event.config.expression?.appearance).toBe("nlr://asset-angry");
            const transition = event.config.expression?.transition;
            expect(transition).toBeInstanceOf(Dissolve);
            expect(transition.duration).toBe(200);
        });

        it("gives a change with no fade of its own the one set before it in the scene", async () => {
            const enter: StoryBlock = {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation: "enter", characterId: "char-alice" },
            };
            const line = (id: string, fadeMs?: number): StoryBlock => ({
                id,
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "dialogue",
                    characterId: "char-alice",
                    text: {
                        textId: `text-${id}`,
                        value: "AB",
                        role: "dialogue",
                        rich: [
                            { text: "A" },
                            { event: { expression: { characterId: "char-alice", pose: "pose-angry", ...(fadeMs === undefined ? {} : { fadeMs }) } } },
                            { text: "B" },
                        ],
                    },
                },
            });
            const order = ["one", "two", "three", "four"];
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(
                    { enter, one: line("one", 200), two: line("two"), three: line("three", 0), four: line("four") },
                    ["enter", ...order],
                ),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const fadeOf = (blockId: string) => {
                const binding = compiled.actionIdBindings.find(entry => entry.blockId === blockId);
                const content = (binding!.action as any).contentNode?.getContent?.();
                const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
                const token = (sentence.text as any[]).find(word => word.isTextEvent?.());
                return token.text.config.expression?.transition?.duration ?? 0;
            };
            // 200 is set on the first line and carried by the second; 0 on the third turns it off for
            // the fourth as well, and leaves the first two as they were.
            expect(order.map(fadeOf)).toEqual([200, 200, 0, 0]);
        });

        it("compiles a sound-only event into a TextEvent carrying the SE", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(eventDialogue({ event: { sound: { assetId: "asset-sting" } } }), ["say"]),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const tokens = sayWords(compiled).filter(word => word.isTextEvent?.());
            expect(tokens).toHaveLength(1);
            const event = tokens[0].text as any;
            expect(event.config.sound).toBeTruthy();
            expect(event.config.expression).toBeUndefined();
        });

        it("plays a line's inline sound at its clip's gain", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(eventDialogue({ event: { sound: { assetId: "asset-sting" } } }), ["say"]),
                sceneId: "scene-1",
                characters: [alice],
                audioClips: { "asset-sting": { gainDb: -6 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const event = sayWords(compiled).filter(word => word.isTextEvent?.())[0].text as any;
            expect(event.config.sound.state.volume).toBeCloseTo(Math.pow(10, -6 / 20), 9);
        });

        it("warns and omits an event whose character image cannot be resolved", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(eventDialogue({ event: { expression: { characterId: "char-ghost", formName: "angry" } } }), ["say"]),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([
                { level: "warning", blockId: "say", message: "The character of this row is no longer in this project." },
            ]);
            // The event is dropped, but the surrounding line still compiles.
            const words = sayWords(compiled);
            expect(words.some(word => word.isTextEvent?.())).toBe(false);
            expect(plainText(words)).toBe("AB");
        });

        it("warns and omits an expression whose character is not on stage", async () => {
            // The image resolves, but char-alice was never shown, so there is no on-stage portrait to
            // swap - the token would be a silent no-op, so surface it instead of dropping it quietly.
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(eventDialogue({ event: { expression: { characterId: "char-alice", pose: "pose-angry" } } }), ["say"]),
                sceneId: "scene-1",
                characters: [alice],
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toHaveLength(1);
            expect(compiled.diagnostics[0]).toMatchObject({ level: "warning", blockId: "say" });
            expect(compiled.diagnostics[0].message).toContain("not on stage");
            const words = sayWords(compiled);
            expect(words.some(word => word.isTextEvent?.())).toBe(false);
            expect(plainText(words)).toBe("AB");
        });
    });

    describe("character nametag fallbacks", () => {
        function dialogueBlocks(characterId: string): Record<string, StoryBlock> {
            return {
                say: {
                    id: "say",
                    kind: "nodeAction",
                    parentId: null,
                    childrenIds: [],
                    payload: {
                        action: "dialogue",
                        characterId,
                        text: { textId: "text-say", value: "Hello", role: "dialogue" },
                    },
                },
            };
        }

        /** The Character the compiler bound to the `say` block, via `sentence.config.character`. */
        async function compileSpeaker(characters: DevModeCharacterSummary[], characterId = "char-alice") {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(dialogueBlocks(characterId), ["say"]),
                sceneId: "scene-1",
                characters,
            });
            expect(compiled.diagnostics).toEqual([]);
            const sayAction = compiled.actionIdBindings.find(binding => binding.blockId === "say")?.action as any;
            const speaker = sayAction?.contentNode?.getContent?.()?.config?.character;
            expect(speaker).toBeTruthy();
            return speaker;
        }

        it("keeps an authored name as the nametag", async () => {
            const speaker = await compileSpeaker([{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }]);
            expect(speaker.state.name).toBe("Alice");
        });

        // A blank name must not produce `new Character("")`: NLR's Narrator collapses to
        // `state.name === ""`, so useDialog would report this real character as `isNarrator` and
        // Avatar would bail on `!character.state.name` - both silent.
        it.each([
            ["empty", ""],
            ["whitespace-only", "   "],
        ])("does not collapse a %s character name into the Narrator", async (_label, name) => {
            const speaker = await compileSpeaker([{ id: "char-alice", name, appearance: EMPTY_APPEARANCE }]);

            expect(speaker.state.name).not.toBe("");
            expect(speaker.state.name).toBeTruthy();
        });

        it("falls back to a neutral label rather than leaking the characterId UUID", async () => {
            const uuid = "0f1c6b3e-8a2d-4c77-9f5a-1b2c3d4e5f60";

            // Unnamed character, and a character the host never sent a summary for.
            const unnamed = await compileSpeaker([{ id: uuid, name: "", appearance: EMPTY_APPEARANCE }], uuid);
            const missing = await compileSpeaker([], uuid);

            for (const speaker of [unnamed, missing]) {
                expect(speaker.state.name).not.toBe(uuid);
                expect(speaker.state.name).toBe("Unknown");
            }
        });

        // That label is read by the player, so it is in the game's language, not in English.
        it("words the neutral label in the game's language", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(dialogueBlocks("char-gone"), ["say"]),
                sceneId: "scene-1",
                characters: [],
                localization: {
                    sourceLocale: "zh-CN",
                    locales: [
                        { code: "zh-CN", displayName: "简体中文" },
                        { code: "ja", displayName: "日本語" },
                    ],
                    tables: {},
                    getLocale: () => "ja",
                },
            });
            const sayAction = compiled.actionIdBindings.find(binding => binding.blockId === "say")?.action as any;
            expect(sayAction?.contentNode?.getContent?.()?.config?.character?.state.name).toBe("不明");
        });

        it("still binds one Character instance per characterId when names collide", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    say: dialogueBlocks("char-alice").say,
                    say2: {
                        id: "say2",
                        kind: "nodeAction",
                        parentId: null,
                        childrenIds: [],
                        payload: {
                            action: "dialogue",
                            characterId: "char-bob",
                            text: { textId: "text-say2", value: "Hi", role: "dialogue" },
                        },
                    },
                }, ["say", "say2"]),
                sceneId: "scene-1",
                characters: [{ id: "char-alice", name: "", appearance: { kind: "preset", poses: [], defaultPoseId: null } }, { id: "char-bob", name: "", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            });

            const speakers = ["say", "say2"].map(blockId => {
                const action = compiled.actionIdBindings.find(binding => binding.blockId === blockId)?.action as any;
                return action?.contentNode?.getContent?.()?.config?.character;
            });

            // Both render "Unknown", but identity is keyed on characterId, not the nametag.
            expect(speakers[0].state.name).toBe("Unknown");
            expect(speakers[1].state.name).toBe("Unknown");
            expect(speakers[0]).not.toBe(speakers[1]);
        });

        // `CharacterConfig.color` is what NLR's `Nametag` paints the speaker's name with.
        // `Character.config` is `@internal` and stripped from the published types, so this reads it
        // the way the avatar probe below does; production code only ever calls the constructor.
        function nametagColor(speaker: unknown): unknown {
            return (speaker as { config?: { color?: unknown } }).config?.color;
        }

        it("hands the author's accent to the runtime nametag", async () => {
            const speaker = await compileSpeaker([
                { id: "char-alice", name: "Alice", color: "#40A8C4", appearance: EMPTY_APPEARANCE },
            ]);

            expect(nametagColor(speaker)).toBe("#40A8C4");
        });

        // The readability band is a statement about *Studio's* two chrome surfaces, not about the
        // author's dialogue box. A near-white name over a dark box is an ordinary choice, and
        // dropping it here would ship a game that disagrees with the colour the author picked.
        it("forwards an accent Studio's own chrome would refuse to draw", async () => {
            const speaker = await compileSpeaker([
                { id: "char-alice", name: "Alice", color: "#FFFFFF", appearance: EMPTY_APPEARANCE },
            ]);

            expect(nametagColor(speaker)).toBe("#FFFFFF");
        });

        it.each([
            ["unset", undefined],
            ["blank", "   "],
            ["not a hex colour", "cornflowerblue"],
            ["malformed", "#12345"],
        ])("leaves the nametag untinted when the accent is %s", async (_label, color) => {
            const speaker = await compileSpeaker([
                { id: "char-alice", name: "Alice", ...(color === undefined ? {} : { color }), appearance: EMPTY_APPEARANCE },
            ]);

            expect(nametagColor(speaker)).toBeUndefined();
        });

        /**
         * The accent pointed at the project palette rather than frozen as a hex.
         *
         * This is the seam the whole feature turns on and the one that breaks silently. The summary
         * carries the stored string unfiltered, so a `nlbrand:` link arrives here intact and has to
         * be resolved before `CHARACTER_ACCENT_HEX` — which is right to refuse a link — is asked
         * about it. Miss the resolve and the test would still pass every other row in this describe:
         * the nametag simply comes back untinted, exactly as it does for a character with no colour,
         * in the editor's preview *and* in the shipped game, with nothing to say why.
         */
        describe("an accent that points at the project palette", () => {
            beforeEach(() => {
                setActiveBrandPalette([
                    ...BUILTIN_BRAND_COLORS,
                    { id: "cast.alice", value: "#123456" },
                    { id: "cast.echo", value: "nlbrand:cast.alice" },
                ]);
            });

            afterEach(() => {
                setActiveBrandPalette(BUILTIN_BRAND_COLORS);
            });

            it.each([
                ["a seeded id", "nlbrand:primary", "#40A8C4"],
                ["an author's own colour", "nlbrand:cast.alice", "#123456"],
                ["a link through a link", "nlbrand:cast.echo", "#123456"],
            ])("hands the runtime nametag the resolved hex for %s", async (_label, stored, expected) => {
                const speaker = await compileSpeaker([
                    { id: "char-alice", name: "Alice", color: stored, appearance: EMPTY_APPEARANCE },
                ]);

                expect(nametagColor(speaker)).toBe(expected);
            });

            it("follows the palette rather than the value stored the day it was picked", async () => {
                setActiveBrandPalette([...BUILTIN_BRAND_COLORS, { id: "cast.alice", value: "#ABCDEF" }]);

                const speaker = await compileSpeaker([
                    { id: "char-alice", name: "Alice", color: "nlbrand:cast.alice", appearance: EMPTY_APPEARANCE },
                ]);

                expect(nametagColor(speaker)).toBe("#ABCDEF");
            });

            it.each([
                ["names nothing", "nlbrand:gone"],
                ["lands on a translucent entry no hex can spell", "nlbrand:button.shadow"],
            ])("leaves the nametag untinted for a link that %s", async (_label, stored) => {
                const speaker = await compileSpeaker([
                    { id: "char-alice", name: "Alice", color: stored, appearance: EMPTY_APPEARANCE },
                ]);

                expect(nametagColor(speaker)).toBeUndefined();
            });

            /**
             * The invariant the resolver must not quietly break: an optional field with nothing in
             * it stays empty. A resolver that answered a default for "no value" would give every
             * uncoloured character in the project the palette's primary.
             */
            it("still leaves a character with no accent untinted", async () => {
                const speaker = await compileSpeaker([
                    { id: "char-alice", name: "Alice", appearance: EMPTY_APPEARANCE },
                ]);

                expect(nametagColor(speaker)).toBeUndefined();
            });
        });
    });

    // A speaker the author typed that has no Studio character behind it. NLR's dialogue box only
    // displays the name its Character carries, so these are valid lines rather than errors.
    describe("temp speakers", () => {
        function speakerLine(id: string, payload: { characterId?: string; speakerName?: string }): StoryBlock {
            return {
                id,
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "dialogue",
                    ...payload,
                    text: { textId: `text-${id}`, value: "Hello", role: "dialogue" },
                },
            };
        }

        async function compileSpeakers(blocks: Record<string, StoryBlock>, characters: DevModeCharacterSummary[] = []) {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(blocks, Object.keys(blocks)),
                sceneId: "scene-1",
                characters,
            });
            expect(compiled.diagnostics).toEqual([]);
            return Object.keys(blocks).map(blockId => {
                const action = compiled.actionIdBindings.find(binding => binding.blockId === blockId)?.action as any;
                return action?.contentNode?.getContent?.()?.config?.character;
            });
        }

        it("renders a bare speakerName as the nametag", async () => {
            const [speaker] = await compileSpeakers({ say: speakerLine("say", { speakerName: "Alice" }) });
            expect(speaker.state.name).toBe("Alice");
        });

        it("binds one Character instance per temp speaker name", async () => {
            const [first, second, other] = await compileSpeakers({
                say: speakerLine("say", { speakerName: "Alice" }),
                say2: speakerLine("say2", { speakerName: "Alice" }),
                say3: speakerLine("say3", { speakerName: "Bob" }),
            });

            expect(first).toBe(second);
            expect(first).not.toBe(other);
        });

        it("prefers a resolving characterId over speakerName", async () => {
            const [speaker] = await compileSpeakers(
                { say: speakerLine("say", { characterId: "char-alice", speakerName: "Stale" }) },
                [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            );
            expect(speaker.state.name).toBe("Alice");
        });

        // Deleting a character should degrade the line to the name the author wrote, not to "Unknown".
        it("falls back to speakerName when the characterId no longer resolves", async () => {
            const [speaker] = await compileSpeakers({ say: speakerLine("say", { characterId: "char-gone", speakerName: "Alice" }) });
            expect(speaker.state.name).toBe("Alice");
        });

        // Same trap as the authored-name case: `new Character("")` collapses into NLR's Narrator.
        it.each([
            ["empty", ""],
            ["whitespace-only", "   "],
        ])("does not collapse a %s speakerName into the Narrator", async (_label, speakerName) => {
            const [speaker] = await compileSpeakers({ say: speakerLine("say", { speakerName }) });

            expect(speaker.state.name).not.toBe("");
            expect(speaker.state.name).toBe("Unknown");
        });
    });

    it("compiles choice, condition and variables", async () => {
        const optionChild = narrationBlock("option-child", "text-option-child", "Selected");
        optionChild.parentId = "option";
        const option: StoryBlock = {
            id: "option",
            kind: "nodeAction",
            parentId: "choice",
            childrenIds: ["option-child"],
            payload: {
                action: "choiceOption",
                text: { textId: "text-option", value: "Go", role: "choiceText" },
                disabledWhen: {
                    kind: "variable",
                    target: { scope: "scene", variableId: "locked" },
                    operator: "isTrue",
                },
            },
        };
        const choice: StoryBlock = {
            id: "choice",
            kind: "nodeAction",
            parentId: null,
            childrenIds: ["option"],
            payload: {
                action: "choice",
                prompt: { textId: "text-choice", value: "Pick one", role: "choicePrompt" },
            },
        };
        const setVariable: StoryBlock = {
            id: "set-var",
            kind: "action",
            parentId: "if-branch",
            childrenIds: [],
            payload: {
                action: "setVariable",
                target: { scope: "scene", variableId: "locked" },
                value: true,
            },
        };
        const branch: StoryBlock = {
            id: "if-branch",
            kind: "control",
            parentId: "condition",
            childrenIds: ["set-var"],
            payload: {
                control: "conditionBranch",
                branch: "if",
                condition: {
                    kind: "variable",
                    target: { scope: "scene", variableId: "started" },
                    operator: "isFalse",
                },
            },
        };
        const condition: StoryBlock = {
            id: "condition",
            kind: "control",
            parentId: null,
            childrenIds: ["if-branch"],
            payload: { control: "condition" },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                choice,
                option,
                "option-child": optionChild,
                condition,
                "if-branch": branch,
                "set-var": setVariable,
            }, ["choice", "condition"]),
            sceneId: "scene-1",
        });

        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(expect.arrayContaining([
            "option-child",
            "condition",
            "set-var",
        ]));
        expect(compiled.diagnostics).toEqual([]);
    });

    it("validates persistent references against the declared set", async () => {
        const persistentDecl: StoryBlock = {
            id: "flag-decl",
            kind: "declaration",
            parentId: null,
            childrenIds: [],
            payload: { scope: "persistent", name: "flag", valueType: "boolean", storageKey: "flag" },
        };
        const setDeclared: StoryBlock = {
            id: "set-declared",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "setVariable", target: { scope: "persistent", variableId: "flag" }, value: true },
        };
        const setGhost: StoryBlock = {
            id: "set-ghost",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "setVariable", target: { scope: "persistent", variableId: "ghost" }, value: true },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ "flag-decl": persistentDecl, "set-declared": setDeclared, "set-ghost": setGhost }, ["flag-decl", "set-declared", "set-ghost"]),
            sceneId: "scene-1",
        });
        // The undeclared reference is caught - as an ERROR, because whether a variable is declared is
        // a fact about the document. The declared one passes validation and only trips the separate
        // "needs host persistence" gate, which is a fact about the HOST and stays a warning.
        expect(compiled.diagnostics).toContainEqual({ level: "error", blockId: "set-ghost", message: "The persistent variable this row assigns is no longer declared; the assignment was skipped." });
        expect(compiled.diagnostics.find(d => d.blockId === "set-declared")?.message).toBe("Persistent variables cannot be written here; the assignment was skipped.");
        expect(compiled.diagnostics.some(d => d.blockId === "set-declared" && d.message.includes("not found"))).toBe(false);
    });

    it("flags two scenes sharing a runtime name (colliding scene-local namespaces)", async () => {
        const document = baseDocument({ say: narrationBlock("say", "text-say", "Hi.") }, ["say"]);
        // Force the collision: both scenes now resolve to the same NLR Scene name.
        document.scenes["scene-2"].runtimeName = document.scenes["scene-1"].runtimeName;
        const compiled = await compileStudioStoryToNlr({ document, sceneId: "scene-1" });
        expect(compiled.diagnostics).toContainEqual({
            level: "error",
            message: `The scenes “${document.scenes["scene-1"].name}” and “${document.scenes["scene-2"].name}” keep their scene variables under one name, so each overwrites the other's.`,
        });
    });

    it("flags a scene stored without a runtime name whose display name another scene's runtime name matches", async () => {
        // A document from before every scene had one compiles such a scene under its display name, so
        // that is the name it collides under - and the name Studio would otherwise have handed out.
        const document = baseDocument({ say: narrationBlock("say", "text-say", "Hi.") }, ["say"]);
        document.scenes["scene-1"].runtimeName = "chapter_1";
        document.scenes["scene-2"].runtimeName = "";
        document.scenes["scene-2"].name = "chapter_1";
        const compiled = await compileStudioStoryToNlr({ document, sceneId: "scene-1" });
        expect(compiled.diagnostics).toContainEqual({
            level: "error",
            message: "The scenes “Scene 1” and “chapter_1” keep their scene variables under one name, so each overwrites the other's.",
        });
    });

    it("names two colliding scenes once when the author gave them one title", async () => {
        // The pair a project made before internal names were minted unique most often holds: two
        // scenes both called "Chapter 1". Naming the title twice would read as a fault in the sentence.
        const document = baseDocument({ say: narrationBlock("say", "text-say", "Hi.") }, ["say"]);
        for (const id of ["scene-1", "scene-2"] as const) {
            document.scenes[id].name = "Chapter 1";
            document.scenes[id].runtimeName = "chapter_1";
        }
        const compiled = await compileStudioStoryToNlr({ document, sceneId: "scene-1" });
        expect(compiled.diagnostics).toContainEqual({
            level: "error",
            message: "The two scenes named “Chapter 1” keep their scene variables under one name, so each overwrites the other's.",
        });
    });

    it("says nothing about two scenes whose display names match but whose runtime names do not", async () => {
        // What Studio makes of a second "Chapter 1" now: the same title, its own namespace.
        const document = baseDocument({ say: narrationBlock("say", "text-say", "Hi.") }, ["say"]);
        document.scenes["scene-1"].name = "Chapter 1";
        document.scenes["scene-1"].runtimeName = "chapter_1";
        document.scenes["scene-2"].name = "Chapter 1";
        document.scenes["scene-2"].runtimeName = "chapter_1_2";
        const compiled = await compileStudioStoryToNlr({ document, sceneId: "scene-1" });
        expect(compiled.diagnostics.some(entry => entry.message.includes("keep their scene variables"))).toBe(false);
    });

    it("seeds declared scene-local defaults at the scene head and compiles declaration rows to nothing", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: narrationBlock("say", "text-say", "Hello.") }, ["say"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics).toEqual([]);
        // The declaration rows themselves emit no statements and bind no actions...
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(["say"]);
        // ...but `gold`'s declared default (100) becomes a head-of-scene `local.set` statement, so a
        // fresh scene entry reads 100 rather than null (`Scene.local.init` resets on every entry).
        // `locked`/`started` declare no default and must not be seeded.
        const statements = ((compiled.scene as any).actions ?? []) as unknown[];
        const statementTypes = statements.map(statement => statementActions(statement).map((action: any) => action?.type as string));
        const seedStatements = statementTypes.filter(types => types.includes("persistent:set"));
        expect(seedStatements).toHaveLength(1);
        // Head of the scene, but no longer index 0: the visited record's `script:action` is seeded
        // ahead of the variable defaults (see `storyVisited.ts`). What matters is that the seed runs
        // before any authored row, so the search is bounded by the first bound action instead of
        // being pinned to a literal index.
        const firstAuthoredIndex = statementTypes.findIndex(types => types.includes("character:say"));
        const seedIndex = statementTypes.findIndex(types => types.includes("persistent:set"));
        expect(seedIndex).toBeGreaterThanOrEqual(0);
        expect(seedIndex).toBeLessThan(firstAuthoredIndex);
    });

    describe("expression assignments and conditions", () => {
        /** A `setVariable` whose right-hand side is computed - `/set gold gold + 1`. */
        function incrementGold(): StoryBlock {
            return {
                id: "set-var",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "setVariable",
                    target: { scope: "scene", variableId: "gold" },
                    value: null,
                    expression: {
                        source: "gold + 1",
                        ast: {
                            kind: "binary",
                            op: "+",
                            left: { kind: "var", target: { scope: "scene", variableId: "gold" }, name: "gold" },
                            right: { kind: "literal", value: 1 },
                        },
                    },
                },
            };
        }

        it("compiles a computed assignment with no diagnostics", async () => {
            // The headline of the change: adding one to a number no longer needs a blueprint. If this
            // regresses, `/set gold gold + 1` silently stops assigning.
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({ "set-var": incrementGold() }, ["set-var"]),
                sceneId: "scene-1",
            });
            expect(compiled.diagnostics).toEqual([]);
            expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("set-var");
        });

        it("skips the assignment and says so when the expression never resolved", async () => {
            // A tree carrying an `invalid` node must not be evaluated around - writing whatever the
            // rest of it computes would produce a plausible wrong number.
            const broken: StoryBlock = {
                id: "set-var",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "setVariable",
                    target: { scope: "scene", variableId: "gold" },
                    value: null,
                    expression: { source: "gone + 1", ast: { kind: "invalid", source: "gone + 1" } },
                },
            };
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({ "set-var": broken }, ["set-var"]),
                sceneId: "scene-1",
            });
            expect(compiled.diagnostics).toEqual([
                { level: "warning", blockId: "set-var", message: "Expression `gone + 1` did not resolve; the assignment was skipped." },
            ]);
        });

        it("compiles an expression condition instead of refusing it", async () => {
            // v4 returned a constant false here and emitted a "raw script is outside the NLR action
            // surface" warning. A clean compile is the whole point of the v5 migration.
            const branch: StoryBlock = {
                id: "if-branch",
                kind: "control",
                parentId: "condition",
                childrenIds: [],
                payload: {
                    control: "conditionBranch",
                    branch: "if",
                    condition: {
                        kind: "expression",
                        expression: {
                            source: "gold >= 100",
                            ast: {
                                kind: "binary",
                                op: ">=",
                                left: { kind: "var", target: { scope: "scene", variableId: "gold" }, name: "gold" },
                                right: { kind: "literal", value: 100 },
                            },
                        },
                    },
                },
            };
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    condition: { id: "condition", kind: "control", parentId: null, childrenIds: ["if-branch"], payload: { control: "condition" } },
                    "if-branch": branch,
                }, ["condition"]),
                sceneId: "scene-1",
            });
            expect(compiled.diagnostics).toEqual([]);
        });
    });

    it("builds every playable kind in the union, with nothing to report", async () => {
        // Derived from the shared tuple rather than listed here, and that is the point: this is the
        // half that keeps `UNPLAYABLE_STORY_TRANSITION_KINDS` honest. `createTransition`'s switch is
        // exhaustive, so a kind added to the union must get a branch - but a branch that merely
        // routes it to `reportUnplayableTransition` would satisfy the compiler while leaving the
        // author with a cut. Then this fails, unless the tuple above it says so out loud.
        const playable = STORY_TRANSITION_KINDS.filter(kind => kind !== "none" && isPlayableStoryTransitionKind(kind));
        expect(playable.length).toBe(STORY_TRANSITION_KINDS.length - 1 - UNPLAYABLE_STORY_TRANSITION_KINDS.length);

        for (const kind of playable) {
            const compiled = await compileBackgroundTransition(kind);
            expect(compiled.diagnostics, `kind=${kind}`).toEqual([]);
            expect(findTransition(compiled), `kind=${kind}`).toBeInstanceOf(Transition);
        }
    });

    it("plays `none` as a cut and says nothing about it", async () => {
        // `none` is the author asking for a cut, not a transition that went missing - it returns
        // before the switch and must never reach the report the other two cases below do.
        const compiled = await compileBackgroundTransition("none");

        expect(compiled.diagnostics).toEqual([]);
        expect(findTransition(compiled)).toBeUndefined();
    });

    it("plays a ref that names no kind as a cut, and says nothing about it either", async () => {
        // The shape the v17→v18 migration used to leave behind when it ran a transition ref through
        // the transform migration: the row keeps its `transition` field and loses the only word in
        // it. The word is not recoverable from anything else in the row, so this is read as the cut
        // it now names rather than reported as a transition this build cannot find - "choose a
        // transition on this row" is not advice an author can act on about a field that was eaten,
        // and the row is indistinguishable from one that was never given a transition at all.
        const bg: StoryBlock = {
            id: "bg",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "setBackground",
                assetId: "asset-bg",
                transition: { mode: "props", to: {} } as unknown as StoryTransitionRef,
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ bg }, ["bg"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(findTransition(compiled)).toBeUndefined();
    });

    it("reports a kind outside the union as an error and plays the change as a cut", async () => {
        // The bug this file's `default` branch used to hide. A stored `kind` is a string on disk, so
        // a document written by a newer Studio - or one carrying a kind since retired - reaches the
        // compiler with a word no build here can play. `as never` is how a test writes what only a
        // document can: the union has no room for it, which is exactly the situation.
        const compiled = await compileBackgroundTransition("maskFade" as never);

        expect(compiled.diagnostics).toEqual([
            {
                level: "error",
                blockId: "bg",
                message: "Transition “maskFade” is not available; the change was played as a cut. Choose a transition on this row.",
            },
        ]);
        expect(findTransition(compiled)).toBeUndefined();
    });

    it("reports `custom` the same way, though the union does contain it", async () => {
        // The escape hatch nothing builds. It is a member of the union, so the exhaustiveness check
        // cannot speak for it and it is routed by hand - but the author sees what they see either
        // way, so it is the same verdict and the same sentence.
        const compiled = await compileBackgroundTransition("custom");

        expect(compiled.diagnostics).toEqual([
            {
                level: "error",
                blockId: "bg",
                message: "Transition “custom” is not available; the change was played as a cut. Choose a transition on this row.",
            },
        ]);
        expect(findTransition(compiled)).toBeUndefined();
    });

    it("builds each whole-screen kind out of the engine's own transitions", async () => {
        // 0.16.1 adoption: `slide` is native `Push` (no Studio-side Slide any more) and `darkness` is
        // the now-exported `Darkness`. Both are engine classes, so a future engine rename breaks here
        // rather than silently downgrading a transition to a no-op.
        const expected: Partial<Record<NonNullable<StoryTransitionRef["kind"]>, unknown>> = {
            slide: Push,
            darkness: Darkness,
            softWipe: Reveal,
            softIris: Reveal,
            blinds: Reveal,
            blurDissolve: BlurDissolve,
            throughColor: ThroughColor,
            exposure: Exposure,
        };
        for (const [kind, ctor] of Object.entries(expected)) {
            const compiled = await compileBackgroundTransition(kind as StoryTransitionRef["kind"]);
            expect(findTransition(compiled), `kind=${kind}`).toBeInstanceOf(ctor as never);
        }
    });

    it("keeps the stored shape of `slide` untouched by the native-Push switch", async () => {
        // Hard requirement of the 0.16.1 adoption: existing projects migrate by doing nothing. The
        // stored ref keeps `kind: "slide"` with a `direction` prop, and the compiler still honours it.
        const stored: StoryTransitionRef = { kind: "slide", durationMs: 400, props: { direction: "right" } };
        const bg: StoryBlock = {
            id: "bg",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "setBackground", assetId: "asset-bg", transition: stored },
        };
        const document = baseDocument({ bg }, ["bg"]);
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect((document.scenes["scene-1"].blocks.bg.payload as any).transition).toEqual(stored);
        const transition = findTransition(compiled) as any;
        expect(transition).toBeInstanceOf(Push);
        expect(transition.direction).toBe("right");
        expect(transition.duration).toBe(400);
    });

    it("slides in stage-relative %, never viewport units", async () => {
        // The whole reason Studio shipped its own `Slide` until 0.16.1: a `100vw`/`100vh` travel is
        // measured against the *window*, so on any non-design aspect ratio the slide overshoots the
        // letterboxed stage and exposes the backdrop mid-transition. This is the seam test that used
        // to live beside the custom class - it now guards the engine's `Push` in its place.
        const compiled = await compileBackgroundTransition("slide");
        const push = findTransition(compiled) as any;
        // The asPrev/asTarget resolvers merge the transition's srcs in and throw when unset.
        push._setPrevSrc("#000000");
        push._setTargetSrc("#000000");
        const task = push.createTask();
        const translateAt = (index: number, t: number) => {
            const entry = task.resolve[index];
            return (typeof entry === "function" ? entry(t) : entry.resolver(t)).style.translate as string;
        };

        expect(task.resolve).toHaveLength(2);
        // Outgoing rests at offset 0 (no jump) and travels one full stage width toward `direction`.
        expect(translateAt(0, 0)).toBe("0% 0px");
        expect(translateAt(0, 1)).toBe("100% 0px");
        // Incoming starts one stage width away on the opposite edge and lands at rest.
        expect(translateAt(1, 0)).toBe("-100% 0px");
        expect(translateAt(1, 1)).toBe("0% 0px");
        expect([translateAt(0, 0.5), translateAt(1, 0.5)].join(" ")).not.toMatch(/vw|vh/);
    });

    it("clamps the darkness pair into the 0-1 the engine's filter can express", async () => {
        // `Darkness` renders darkness `d` as `brightness(1 - d)` and, unlike `Image.darken`, does not
        // clamp its own inputs. An inspector value outside 0-1 would emit `brightness(-1)` - invalid
        // CSS the browser drops entirely, turning the transition into a silent no-op instead of
        // saturating at black. So the compiler clamps before the value ever reaches the engine.
        const compiled = await compileBackgroundTransition("darkness", { from: 2, to: -0.5 });
        const darkness = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(darkness).toBeInstanceOf(Darkness);
        expect(darkness.from).toBe(1);
        expect(darkness.to).toBe(0);
    });

    it("passes exposure through in stops, with the hold as the milliseconds it is", async () => {
        // `ev` is stops, not a multiplier — the engine raises 2 to it. The hold used to be stored as
        // a percentage of the duration and divided by 100 here; since v22 it is a length of time,
        // in the same unit as the duration beside it, and goes through untouched.
        const compiled = await compileBackgroundTransition("exposure", { ev: 3, lift: 0.06 }, { holdMs: 160 });
        const exposure = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(exposure).toBeInstanceOf(Exposure);
        expect(exposure.ev).toBe(3);
        expect(exposure.lift).toBe(0.06);
        expect(exposure.holdMs).toBe(160);
    });

    it("holds the colour for the time the row asks for, out of the duration rather than on top", async () => {
        // The whole point of v22. A share of the run could not promise a number of seconds, and the
        // engine spent it as a share of *eased* progress on top of that - a nominal 30% played as
        // 17.8% of the wall clock. Both halves are gone: the compiler hands over milliseconds and the
        // engine runs its channel linearly.
        const compiled = await compileBackgroundTransition("throughColor", { pattern: "plain" }, { durationMs: 4000, holdMs: 2000 });
        const through = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(through).toBeInstanceOf(ThroughColor);
        expect(through.holdMs).toBe(2000);
        // Fully covered from a quarter of the run to three quarters of it - one second in, two of
        // colour, one out - and that is read off the compiled transition, not recomputed here.
        const overlay = through.createTask().resolve[2];
        const opacityAt = (t: number) => (typeof overlay === "function" ? overlay(t) : overlay.resolver(t)).style.opacity;
        expect(opacityAt(0.25)).toBe(1);
        expect(opacityAt(0.75)).toBe(1);
        expect(opacityAt(0.2)).toBeLessThan(1);
        expect(opacityAt(0.8)).toBeLessThan(1);
    });

    it("leaves the hold unstated when the row states none, so the transition keeps its own default", async () => {
        const compiled = await compileBackgroundTransition("throughColor", { pattern: "plain" });
        expect((findTransition(compiled) as any).holdMs).toBeUndefined();
    });

    it("gives darkness the same hold, sitting at the darkness it starts from", async () => {
        const compiled = await compileBackgroundTransition("darkness", { from: 1, to: 0 }, { durationMs: 3000, holdMs: 2000 });
        const darkness = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(darkness).toBeInstanceOf(Darkness);
        expect(darkness.holdMs).toBe(2000);
    });

    it("covers through every geometry the mask catalogue has, not the four the editor once offered", async () => {
        // A colour can cover through any shape a direct cut can reveal through - they are the same
        // `Mask` patterns - so offering four of the seven made "cover the frame with a clock"
        // unreachable while "cut to the new frame with a clock" was one menu item away.
        for (const pattern of ["linear", "blinds", "iris", "barnDoor", "clock", "fan", "dots"]) {
            const compiled = await compileBackgroundTransition("throughColor", { pattern });
            const through = findTransition(compiled) as any;
            expect(compiled.diagnostics, pattern).toEqual([]);
            expect(through.pattern, pattern).toBeTruthy();
        }
        expect((await compileBackgroundTransition("throughColor", { pattern: "plain" }).then(findTransition) as any).pattern).toBeNull();
    });

    it("carries a blind's slat delay into both the direct cut and the colour cover", async () => {
        // The delay is a property of the geometry rather than of the engine playing it, so the
        // same number has to reach the pattern on either side. A staggered blind is drawn as one
        // gradient layer per slat, where the lockstep one stays a single tiled gradient - which is
        // what tells the two apart from the outside.
        const cut = findTransition(await compileBackgroundTransition("blinds", { slats: 4, stagger: 1 })) as any;
        expect(cut.pattern.mask(0.5)).not.toContain("repeating-linear-gradient");
        expect(cut.pattern.mask(0.5).split("), ")).toHaveLength(4);

        const lockstep = findTransition(await compileBackgroundTransition("blinds", { slats: 4 })) as any;
        expect(lockstep.pattern.mask(0.5)).toContain("repeating-linear-gradient");

        const covered = findTransition(await compileBackgroundTransition("throughColor", { pattern: "blinds", slats: 4, stagger: 1 })) as any;
        expect(covered.pattern.mask(0.5)).toBe(cut.pattern.mask(0.5));
    });

    it("closes an iris rim-in unless the row says otherwise, and lets it say otherwise", async () => {
        // The classic iris-to-black, and what every stored iris was getting while the orientation was
        // hard-coded - so the default has to stay what it was, and the toggle is additive.
        const covered = await compileBackgroundTransition("throughColor", { pattern: "iris" });
        expect((findTransition(covered) as any).inverted).toBe(true);
        const outward = await compileBackgroundTransition("throughColor", { pattern: "iris", inverted: false });
        expect((findTransition(outward) as any).inverted).toBe(false);
        const wipe = await compileBackgroundTransition("throughColor", { pattern: "linear" });
        expect((findTransition(wipe) as any).inverted).toBe(false);
    });

    it("passes the uncover mode through, and states nothing when the row wants the default", async () => {
        const kept = await compileBackgroundTransition("throughColor", { pattern: "clock", uncover: "continue" });
        expect((findTransition(kept) as any).uncover).toBe("continue");
        const backed = await compileBackgroundTransition("throughColor", { pattern: "clock" });
        expect((findTransition(backed) as any).uncover).toBe("retreat");
    });

    it("clamps exposure's lift into the 0-1 its filter can express", async () => {
        // Same failure as `darkness`: the lift lands inside a CSS `brightness()`, and one
        // out-of-range value makes the browser drop the whole filter declaration — the transition
        // goes silently inert rather than saturating. The stops are capped for a milder reason:
        // past the point where every channel has clipped, more stops only lengthen the white.
        const compiled = await compileBackgroundTransition("exposure", { ev: 40, lift: -1 });
        const exposure = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(exposure.ev).toBe(12);
        expect(exposure.lift).toBe(0);
    });

    it("defaults exposure to a burn that reaches the shadows", async () => {
        // The defaults are the whole difference from a white plate, so they are pinned here rather
        // than left to whatever the engine happens to default to: without a lift the shadows never
        // whiten, and this is the surface that decides an author who set nothing still gets one.
        // Built here rather than through the shared helper: that one always sets a props superset,
        // so "the author set nothing" cannot be spelled through it.
        const bg: StoryBlock = {
            id: "bg",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "setBackground", assetId: "asset-bg", transition: { kind: "exposure", durationMs: 400 } },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ bg }, ["bg"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const exposure = findTransition(compiled) as any;

        expect(compiled.diagnostics).toEqual([]);
        expect(exposure.ev).toBe(4.6);
        expect(exposure.lift).toBe(0.04);
        expect(exposure.holdMs).toBe(0);
    });

    /** Compile a one-row scene whose `/bg` carries `kind`, with every custom transition's props set. */
    async function compileBackgroundTransition(
        kind: StoryTransitionRef["kind"],
        overrides: StoryTransitionRef["props"] = {},
        ref: Partial<StoryTransitionRef> = {},
    ) {
        const bg: StoryBlock = {
            id: "bg",
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "setBackground",
                assetId: "asset-bg",
                transition: {
                    kind,
                    durationMs: 400,
                    // `ruleReveal` is the one kind that reads an asset, and reports the row as
                    // unfinished without one. Supplied for every kind because only that one looks.
                    ruleAssetId: "asset-bg",
                    // Superset of every custom transition's params; each kind reads only its own.
                    props: { pattern: "iris", color: "#000000", blur: 12, direction: "right", orientation: "vertical", slats: 6, feather: 20, center: "50% 50%", ...overrides },
                    ...ref,
                },
            },
        };
        return compileStudioStoryToNlr({
            document: baseDocument({ bg }, ["bg"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
    }

    /**
     * The engine transition a compiled scene carries, found by walking the recorded actions.
     *
     * Where exactly NLR parks the instance inside an action is an engine implementation detail, so the
     * walk looks for the base class rather than for a path that an engine bump could move.
     */
    function findTransition(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>): Transition | undefined {
        const seen = new Set<unknown>();
        const visit = (node: unknown, depth: number): Transition | undefined => {
            if (!node || typeof node !== "object" || depth > 24 || seen.has(node)) {
                return undefined;
            }
            seen.add(node);
            if (node instanceof Transition) {
                return node;
            }
            for (const value of Object.values(node as Record<string, unknown>)) {
                const found = visit(value, depth + 1);
                if (found) {
                    return found;
                }
            }
            return undefined;
        };
        return visit(compiled.actionIdBindings.map(binding => binding.action), 0);
    }
});

describe("compileStudioStoryToNlr localization", () => {
    /** Sentence of a compiled say action; its `.text` is the NLR word array. */
    function getSaySentence(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>, blockId: string): any {
        const binding = compiled.actionIdBindings.find(entry => entry.blockId === blockId);
        expect(binding, `say binding for ${blockId}`).toBeTruthy();
        const content = (binding!.action as any).contentNode?.getContent?.();
        const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
        expect(sentence?.text, `sentence of ${blockId}`).toBeTruthy();
        return sentence;
    }

    /** Flatten a DynamicWordResult into plain text, resolving nested dynamic words. */
    function renderDynamicResult(result: unknown, scriptCtx: unknown = {}): string {
        const parts = Array.isArray(result) ? result : [result];
        return parts.map(part => {
            if (typeof part === "string") {
                return part;
            }
            const inner = (part as any)?.text;
            if (typeof inner === "function") {
                return renderDynamicResult(inner(scriptCtx), scriptCtx);
            }
            return typeof inner === "string" ? inner : "";
        }).join("");
    }

    const localizationSetup = (getLocale: () => string) => ({
        sourceLocale: "zh-CN",
        locales: [
            { code: "zh-CN", displayName: "简体中文" },
            { code: "en", displayName: "English" },
            { code: "yue", displayName: "粵語", fallback: "en" },
        ],
        tables: {
            en: { "text-say": "Hello there." },
        },
        getLocale,
    });

    it("renders the translation for the current locale and re-resolves after a switch", async () => {
        let locale = "zh-CN";
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: narrationBlock("say", "text-say", "你好。") }, ["say"]),
            sceneId: "scene-1",
            localization: localizationSetup(() => locale),
        });
        expect(compiled.diagnostics).toEqual([]);

        const words = getSaySentence(compiled, "say").text as any[];
        expect(words).toHaveLength(1);
        const dynamic = words[0].text;
        expect(typeof dynamic).toBe("function");

        expect(renderDynamicResult(dynamic({}))).toBe("你好。");
        locale = "en";
        expect(renderDynamicResult(dynamic({}))).toBe("Hello there.");
        // Unknown stored locale falls back to the source language.
        locale = "fr";
        expect(renderDynamicResult(dynamic({}))).toBe("你好。");
        // Fallback chain: yue has no table, falls through to en.
        locale = "yue";
        expect(renderDynamicResult(dynamic({}))).toBe("Hello there.");
    });

    it("keeps untranslated segments as plain compiled prompts (no dynamic wrapper)", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: narrationBlock("say", "text-other", "没有翻译的行。") }, ["say"]),
            sceneId: "scene-1",
            localization: localizationSetup(() => "en"),
        });
        const words = getSaySentence(compiled, "say").text as any[];
        expect(words.every(word => typeof word.text !== "function")).toBe(true);
        expect(renderDynamicResult(words.map(word => word.text))).toBe("没有翻译的行。");
    });

    it("carries styling, an inline pause and a reveal-time event through into a translation", async () => {
        let locale = "en";
        const say: StoryBlock = {
            id: "say",
            kind: "nodeAction",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "narration",
                text: {
                    textId: "text-marked",
                    value: "我去年决定的。",
                    role: "narration",
                    rich: [
                        { text: "我" },
                        { text: "去年", marks: { emphasis: "under-dot", bold: true } },
                        { pause: 400 },
                        { text: "决定的。" },
                    ],
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say }, ["say"]),
            sceneId: "scene-1",
            localization: {
                sourceLocale: "zh-CN",
                locales: [{ code: "zh-CN", displayName: "简体中文" }, { code: "en", displayName: "English" }],
                // The translator moved the emphasis onto the English words it belongs on, and the
                // beat to where English wants it.
                tables: { en: { "text-marked": "I ‹1›did‹/1› decide‹2› last year." } },
                getLocale: () => locale,
            },
        });
        expect(compiled.diagnostics).toEqual([]);

        const dynamic = (getSaySentence(compiled, "say").text as any[])[0].text;
        const parts = dynamic({}) as any[];
        expect(renderDynamicResult(parts)).toBe("I did decide last year.");

        // The tagged span wears run 1's marks, and only that span does.
        const marked = parts.filter(part => part?.config?.emphasis);
        expect(marked).toHaveLength(1);
        expect(marked[0].text).toBe("did");
        expect(marked[0].config).toMatchObject({
            bold: true,
            emphasis: { mark: "dot", fill: "filled", position: "under" },
        });

        // The pause survives as a pause, not as the characters of its own tag.
        // `Pause.isPause` is internal to the engine and stripped from the shipped declarations.
        const pauses = parts.filter(part => part instanceof Pause);
        expect(pauses).toHaveLength(1);
        expect((pauses[0] as any).config.duration).toBe(400);
        expect(renderDynamicResult(parts)).not.toContain("‹");

        // The source language still renders its own runs, untouched.
        locale = "zh-CN";
        expect(renderDynamicResult(dynamic({}))).toBe("我去年决定的。");
    });

    it("renders a translation written before run tags existed exactly as it always did", async () => {
        const say: StoryBlock = {
            id: "say",
            kind: "nodeAction",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "narration",
                text: {
                    textId: "text-old",
                    value: "我去年决定的。",
                    role: "narration",
                    rich: [
                        { text: "我" },
                        { text: "去年", marks: { bold: true } },
                        { text: "决定的。" },
                    ],
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say }, ["say"]),
            sceneId: "scene-1",
            localization: {
                sourceLocale: "zh-CN",
                locales: [{ code: "zh-CN", displayName: "简体中文" }, { code: "en", displayName: "English" }],
                tables: { en: { "text-old": "I decided last year." } },
                getLocale: () => "en",
            },
        });
        const dynamic = (getSaySentence(compiled, "say").text as any[])[0].text;
        const parts = dynamic({}) as any[];
        expect(renderDynamicResult(parts)).toBe("I decided last year.");
        expect(parts.some(part => part?.config?.bold)).toBe(false);
    });

    it("maps {n} placeholders in translations back to the source interpolation words", async () => {
        let locale = "en";
        // The persistent variable the interpolation reads must be declared, so a
        // persistent `//persis playerName` row seeds it; the host still supplies the live value.
        const playerNameDecl: StoryBlock = {
            id: "playerName",
            kind: "declaration",
            parentId: null,
            childrenIds: [],
            payload: { scope: "persistent", name: "playerName", valueType: "string", storageKey: "playerName" },
        };
        const say: StoryBlock = {
            id: "say",
            kind: "nodeAction",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "narration",
                text: {
                    textId: "text-interp",
                    value: "你好，！",
                    role: "narration",
                    rich: [
                        { text: "你好，" },
                        { interpolation: { kind: "variable", target: { scope: "persistent", variableId: "playerName" } } },
                        { text: "！" },
                    ],
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ playerName: playerNameDecl, say }, ["playerName", "say"]),
            sceneId: "scene-1",
            persistence: {
                get: key => (key === "playerName" ? "Alice" : undefined),
                set: () => undefined,
            },
            localization: {
                sourceLocale: "zh-CN",
                locales: [
                    { code: "zh-CN", displayName: "简体中文" },
                    { code: "en", displayName: "English" },
                ],
                tables: {
                    en: { "text-interp": "Hi, {0}! Welcome." },
                },
                getLocale: () => locale,
            },
        });
        expect(compiled.diagnostics).toEqual([]);

        const words = getSaySentence(compiled, "say").text as any[];
        const dynamic = words[0].text;
        expect(renderDynamicResult(dynamic({}))).toBe("Hi, Alice! Welcome.");
        locale = "zh-CN";
        expect(renderDynamicResult(dynamic({}))).toBe("你好，Alice！");
    });

    it("localizes choice prompts and option texts", async () => {
        const optionChild = narrationBlock("option-child", "text-option-child", "留下了。");
        optionChild.parentId = "option";
        const option: StoryBlock = {
            id: "option",
            kind: "nodeAction",
            parentId: "choice",
            childrenIds: ["option-child"],
            payload: {
                action: "choiceOption",
                text: { textId: "text-option", value: "留下", role: "choiceText" },
            },
        };
        const choice: StoryBlock = {
            id: "choice",
            kind: "nodeAction",
            parentId: null,
            childrenIds: ["option"],
            payload: {
                action: "choice",
                prompt: { textId: "text-prompt", value: "怎么办？", role: "choicePrompt" },
            },
        };
        let locale = "en";
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ choice, option, "option-child": optionChild }, ["choice"]),
            sceneId: "scene-1",
            localization: {
                sourceLocale: "zh-CN",
                locales: [
                    { code: "zh-CN", displayName: "简体中文" },
                    { code: "en", displayName: "English" },
                ],
                tables: {
                    en: { "text-prompt": "What now?", "text-option": "Stay" },
                },
                getLocale: () => locale,
            },
        });
        expect(compiled.diagnostics).toEqual([]);

        // The scene holds the menu's action, built from the Menu chain by the compiler so it can be
        // named; what the chain held is the action's content.
        const menuElement = menuOnScene(compiled.scene);
        expect(menuElement, "menu element on scene actions").toBeTruthy();
        const promptWords = menuElement.prompt?.text as any[];
        expect(renderDynamicResult(promptWords[0].text({}))).toBe("What now?");
        const choiceEntries = menuElement.choices as any[];
        expect(choiceEntries).toHaveLength(1);
        const optionWords = choiceEntries[0].prompt?.text as any[];
        expect(renderDynamicResult(optionWords[0].text({}))).toBe("Stay");
        locale = "zh-CN";
        expect(renderDynamicResult(promptWords[0].text({}))).toBe("怎么办？");
        expect(renderDynamicResult(optionWords[0].text({}))).toBe("留下");
    });

    /**
     * An option left empty is drawn with Studio's word for one. The player reads it, so it is in the
     * language the game is being read in - and, for a language Studio has no words in, in the
     * project's source language rather than in English.
     */
    it("words an option left empty in the game's language", async () => {
        const option: StoryBlock = {
            id: "option",
            kind: "nodeAction",
            parentId: "choice",
            childrenIds: [],
            payload: { action: "choiceOption", text: { textId: "text-option", value: "", role: "choiceText" } },
        };
        const choice: StoryBlock = {
            id: "choice",
            kind: "nodeAction",
            parentId: null,
            childrenIds: ["option"],
            payload: { action: "choice", prompt: { textId: "text-prompt", value: "怎么办？", role: "choicePrompt" } },
        };
        let locale = "zh-CN";
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ choice, option }, ["choice"]),
            sceneId: "scene-1",
            localization: {
                sourceLocale: "zh-CN",
                locales: [
                    { code: "zh-CN", displayName: "简体中文" },
                    { code: "en", displayName: "English" },
                    { code: "ja", displayName: "日本語" },
                    { code: "fr", displayName: "Français" },
                ],
                tables: {},
                getLocale: () => locale,
            },
        });
        const optionWords = menuOnScene(compiled.scene).choices[0].prompt?.text as any[];
        const drawn = () => renderDynamicResult(optionWords[0].text({}));
        expect(drawn()).toBe("选项");
        locale = "ja";
        expect(drawn()).toBe("選択肢");
        locale = "en";
        expect(drawn()).toBe("Option");
        locale = "fr";
        expect(drawn()).toBe("选项");
    });

    /**
     * A character enter block has no `objectName` until the author types one, so its portrait is
     * registered under `characterId`. A displayable op that resolved the same creator block to the
     * word "Character" looked up a name nothing was registered under, and compiled to nothing.
     */
    it("compiles a displayable effect against a character portrait with no explicit stage name", async () => {
        const blocks: Record<string, StoryBlock> = {
            enter: {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "character",
                    operation: "enter",
                    characterId: "char-alice",
                    assetId: "asset-alice",
                    transform: { mode: "props", to: { position: { xalign: 0.5, yalign: 0.5 } }, durationMs: 300 },
                },
            },
            darken: {
                id: "darken",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "displayable",
                    operation: "transform",
                    target: { name: "Character", kind: "character", sourceBlockId: "enter" },
                    transform: { mode: "props", to: { filter: { brightness: 0.4 } }, durationMs: 400 },
                },
            },
        };

        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["enter", "darken"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        // The op resolved to a real object, so it emitted a statement bound to the block.
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("darken");
    });
});

describe("compileStudioStoryToNlr voice", () => {
    /** Compiled say action's Sentence (its `.config` carries voiceId/voice). */
    function getSaySentence(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>, blockId: string): any {
        const binding = compiled.actionIdBindings.find(entry => entry.blockId === blockId);
        expect(binding, `say binding for ${blockId}`).toBeTruthy();
        const content = (binding!.action as any).contentNode?.getContent?.();
        const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
        expect(sentence?.text, `sentence of ${blockId}`).toBeTruthy();
        return sentence;
    }

    function dialogueBlock(id: string, textId: string, value: string, extra: { voiceAssetId?: string } = {}): StoryBlock {
        return {
            id,
            kind: "nodeAction",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "dialogue",
                characterId: "char-alice",
                text: { textId, value, role: "dialogue" },
                ...(extra.voiceAssetId ? { voiceAssetId: extra.voiceAssetId } : {}),
            },
        };
    }

    const voiceSetup = (getVoiceLocale: () => string) => ({
        voicedLocales: [{ code: "ja", displayName: "日本語" }],
        tables: { ja: { "text-say": "asset-ja-say" } },
        getVoiceLocale,
    });

    it("attaches the voiceId and resolves the take onto the scene voice map", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-say", "こんにちは。") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: voiceSetup(() => "ja"),
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(compiled.diagnostics).toEqual([]);
        expect(getSaySentence(compiled, "say").config?.voiceId).toBe("text-say");
        const scene = compiled.scenes["scene-1"] as any;
        expect(scene.config?.voices?.["text-say"]).toBe("nlr://asset-ja-say");
    });

    it("carries a take's gain as its volume, in the scene table and in a replay", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-say", "こんにちは。") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: voiceSetup(() => "ja"),
            audioClips: { "asset-ja-say": { gainDb: -6 } },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const gain = Math.pow(10, -6 / 20);
        // Not the bare URL a take on the plain bus otherwise is: the gain has to travel as a volume.
        const take = (compiled.scenes["scene-1"] as any).config?.voices?.["text-say"];
        expect(take.config.src).toBe("nlr://asset-ja-say");
        expect(take.state.volume).toBeCloseTo(gain, 6);
        const replay = compiled.getVoicePlayback?.("text-say");
        expect(replay?.src).toBe("nlr://asset-ja-say");
        expect(replay?.volume).toBeCloseTo(gain, 6);
    });

    it("voices narration lines as well", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: narrationBlock("say", "text-say", "……。") }, ["say"]),
            sceneId: "scene-1",
            voice: voiceSetup(() => "ja"),
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(getSaySentence(compiled, "say").config?.voiceId).toBe("text-say");
    });

    it("leaves unvoiced lines and voiceless projects untouched", async () => {
        // A line with no take for the active language gets no voiceId.
        const partial = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-other", "no take") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: voiceSetup(() => "ja"),
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(getSaySentence(partial, "say").config?.voiceId ?? null).toBeNull();

        // A project with no voice bundle compiles exactly as before.
        const none = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-say", "hi") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
        });
        expect(getSaySentence(none, "say").config?.voiceId ?? null).toBeNull();
        expect((none.scenes["scene-1"] as any).config?.voices ?? null).toBeNull();
    });

    /**
     * Switching dub language has to reach the table the SCENE reads.
     *
     * `Scene` copies the config object it is handed, so the table the compiler built is not the one
     * `getVoice` consults. Mutating only the compiler's copy made `setVoiceLocale` return true and
     * change nothing at all - a switch that reports success and plays the old language. Asserted
     * through `scene.config.voices` for exactly that reason: a test that read the compiler's own
     * object would have passed against the broken build.
     */
    it("re-points the scene's own take table when the dub language changes", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-say", "hi") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: {
                voicedLocales: [{ code: "ja", displayName: "日本語" }, { code: "en", displayName: "English" }],
                tables: { ja: { "text-say": "asset-ja-say" }, en: { "text-say": "asset-en-say" } },
                getVoiceLocale: () => "ja",
            },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const scene = compiled.scenes["scene-1"] as any;
        expect(scene.config?.voices?.["text-say"]).toBe("nlr://asset-ja-say");

        expect(compiled.setVoiceLocale?.("en")).toBe(true);
        expect(scene.config?.voices?.["text-say"]).toBe("nlr://asset-en-say");

        // A language this build does not ship leaves the table exactly where it was.
        expect(compiled.setVoiceLocale?.("fr")).toBe(false);
        expect(scene.config?.voices?.["text-say"]).toBe("nlr://asset-en-say");
    });

    /**
     * Each scene carries its OWN takes and nobody else's.
     *
     * The engine copies the config a `Scene` is constructed with, so a table shared by every scene
     * is a copy of every take in the project per scene - `scenes x takes` entries built on each
     * compile and held for as long as the story is loaded. A scene resolves only the ids its own
     * lines carry, so that is what it is given.
     */
    it("gives each scene only the takes its own lines speak", async () => {
        const document = baseDocument({ say: dialogueBlock("say", "text-say", "hi") }, ["say"]);
        // A second scene with a line, and therefore a take, of its own.
        document.scenes["scene-2"] = {
            id: "scene-2",
            name: "Scene 2",
            runtimeName: "Scene 2",
            rootBlockIds: ["say-2"],
            blocks: { "say-2": dialogueBlock("say-2", "text-say-2", "there") },
        };
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: {
                voicedLocales: [{ code: "en", displayName: "English" }],
                tables: { en: { "text-say": "asset-say", "text-say-2": "asset-say-2" } },
                getVoiceLocale: () => "en",
            },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const first = (compiled.scenes["scene-1"] as any).config?.voices ?? {};
        const second = (compiled.scenes["scene-2"] as any).config?.voices ?? {};
        expect(Object.keys(first)).toEqual(["text-say"]);
        expect(Object.keys(second)).toEqual(["text-say-2"]);

        // The switch still reaches every scene's own copy, each with its own subset.
        expect(compiled.setVoiceLocale?.("en")).toBe(true);
        expect(Object.keys((compiled.scenes["scene-2"] as any).config?.voices ?? {})).toEqual(["text-say-2"]);

        // Replay reads the whole project's table, not one scene's - a backlog row can be anywhere.
        expect(compiled.getVoicePlayback?.("text-say-2")).toEqual({ src: "nlr://asset-say-2", busId: "voice" });
    });

    it("carries a voiceId for a line voiced in some other language", async () => {
        // English-first build, line recorded only in Japanese: without the id on the sentence,
        // switching to Japanese mid-game would find nothing to play.
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-say", "hi") }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            voice: {
                voicedLocales: [{ code: "en", displayName: "English" }, { code: "ja", displayName: "日本語" }],
                tables: { en: {}, ja: { "text-say": "asset-ja-say" } },
                getVoiceLocale: () => "en",
            },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(getSaySentence(compiled, "say").config?.voiceId).toBe("text-say");
        expect(compiled.getVoicePlayback?.("text-say")).toBeNull();
        compiled.setVoiceLocale?.("ja");
        expect(compiled.getVoicePlayback?.("text-say")).toEqual({ src: "nlr://asset-ja-say", busId: "voice" });
    });

    /**
     * The menu never speaks an option itself, so the id travels as sentence metadata - the one thing
     * the choice slot surface can read back to hand a row's blueprint something to play.
     */
    it("stamps a voiced choice option with its unit id", async () => {
        const option: StoryBlock = {
            id: "option",
            kind: "nodeAction",
            parentId: "choice",
            childrenIds: [],
            payload: { action: "choiceOption", text: { textId: "text-option", value: "Stay", role: "choiceText" } },
        };
        const plain: StoryBlock = {
            id: "plain",
            kind: "nodeAction",
            parentId: "choice",
            childrenIds: [],
            payload: { action: "choiceOption", text: { textId: "text-plain", value: "Go", role: "choiceText" } },
        };
        const choice: StoryBlock = {
            id: "choice",
            kind: "nodeAction",
            parentId: null,
            childrenIds: ["option", "plain"],
            payload: { action: "choice", prompt: { textId: "text-prompt", value: "Well?", role: "choicePrompt" } },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ choice, option, plain }, ["choice"]),
            sceneId: "scene-1",
            voice: {
                voicedLocales: [{ code: "ja", displayName: "日本語" }],
                tables: { ja: { "text-option": "asset-ja-option" } },
                getVoiceLocale: () => "ja",
            },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(compiled.diagnostics).toEqual([]);

        const menuElement = menuOnScene(compiled.scene);
        const choices = menuElement.choices as any[];
        expect(choices[0].prompt.getMetadata?.()).toEqual({ voiceId: "text-option" });
        // The words survive the wrapper: a voiced option is the same shape as an unvoiced one, which
        // the engine wraps itself, so nothing downstream can tell them apart by anything but the id.
        expect(choices[0].prompt.text[0].text).toBe("Stay");
        expect(choices[1].prompt.text[0].text).toBe("Go");
        // An unvoiced option is left exactly as it was before any of this existed.
        expect(choices[1].prompt.getMetadata?.() ?? null).toBeNull();
        expect(compiled.getVoicePlayback?.("text-option")).toEqual({ src: "nlr://asset-ja-option", busId: "voice" });
    });

    it("keeps the legacy per-line voiceAssetId as an inline fallback", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-legacy", "hi", { voiceAssetId: "asset-voice" }) }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const sentence = getSaySentence(compiled, "say");
        // Inline voice remains for back-compat; no id-keyed take overrides it.
        expect(sentence.config?.voice).toBeTruthy();
        expect(sentence.config?.voiceId ?? null).toBeNull();
    });

    it("plays the legacy per-line voice at its clip's gain", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: dialogueBlock("say", "text-legacy", "hi", { voiceAssetId: "asset-voice" }) }, ["say"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
            audioClips: { "asset-voice": { gainDb: -6 } },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const voice = getSaySentence(compiled, "say").config?.voice as any;
        expect(voice.state.volume).toBeCloseTo(Math.pow(10, -6 / 20), 9);
    });

    it("compiles /camera onto story.camera and clamps every numeric input", async () => {
        // The clamp is the point: the engine's Darkness does not clamp, so an out-of-range darkness
        // compiles to an invalid filter and fails SILENTLY. Same reasoning for a zero/negative zoom.
        const cameraBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "camera" }>): StoryBlock => ({
            id,
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload,
        });
        const blocks: Record<string, StoryBlock> = {
            zoom: cameraBlock("zoom", { action: "camera", operation: "transform", transform: { mode: "props", to: { zoom: 0 }, durationMs: 800 } }),
            pan: cameraBlock("pan", { action: "camera", operation: "transform", transform: { mode: "props", to: { position: { xalign: 0.25, yalign: 0.5 } }, durationMs: 600 } }),
            rotate: cameraBlock("rotate", { action: "camera", operation: "transform", transform: { mode: "props", to: { rotation: 15 }, durationMs: 400 } }),
            dark: cameraBlock("dark", { action: "camera", operation: "transform", transform: { mode: "props", to: { filter: { brightness: -1 } }, durationMs: 500 } }),
            reset: cameraBlock("reset", { action: "camera", operation: "reset", durationMs: 600 }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["zoom", "pan", "rotate", "dark", "reset"]),
            sceneId: "scene-1",
        });

        const propsOf = (blockId: string) => getDisplayableTransformProps(
            compiled.actionIdBindings
                .filter(binding => binding.blockId === blockId)
                .flatMap(binding => collectActionTree(binding.action, compiled.story)),
        );

        expect(compiled.diagnostics).toEqual([]);
        // Every camera row produced a statement bound back to its block.
        for (const blockId of Object.keys(blocks)) {
            expect(compiled.actionIdBindings.some(binding => binding.blockId === blockId)).toBe(true);
        }
        // zoom 0 would be a degenerate transform; it lands on the floor instead.
        expect(propsOf("zoom")).toEqual([expect.objectContaining({ zoom: 0.05 })]);
        expect(propsOf("pan")).toEqual([expect.objectContaining({ position: expect.objectContaining({ xalign: 0.25, yalign: 0.5 }) })]);
        expect(propsOf("rotate")).toEqual([expect.objectContaining({ rotation: 15 })]);
        // darkness 2 → brightness(-1), which renders as nothing at all. Clamped to 1 → brightness(0).
        expect(propsOf("dark")).toEqual([expect.objectContaining({ filter: "brightness(0)" })]);
    });

    it("compiles /camera motion into a camera Transform, and settles its end pose into the snapshot", async () => {
        // The camera is a Displayable in the engine, so a Story Motion drives it exactly as it drives a
        // sprite. Two things this pins: the transform reaches `story.camera` (not some other element),
        // and the motion's settled end state is what a row-precise launch pre-poses - the pose is the
        // shot the author left the camera in, so a launch after this row must not open on neutral.
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-000000000501",
            name: "Camera push in",
            targetKind: "camera",
            sequences: [],
            timeline: {
                tracks: [{
                    id: "track-zoom",
                    property: "zoom",
                    keyframes: [
                        { id: "kf-zoom-0", timeMs: 0, value: 1, easing: "linear" },
                        { id: "kf-zoom-1600", timeMs: 1600, value: 1.35, easing: "easeInOut" },
                    ],
                }],
            },
        };
        const blocks: Record<string, StoryBlock> = {
            shot: {
                id: "shot",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "camera", operation: "transform", transform: { mode: "animation", animationId: animation.id } },
            },
            target: narrationBlock("target", "target-text", "After the push"),
        };
        const document = baseDocument(blocks, ["shot", "target"]);

        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            animations: { [animation.id]: animation },
        });
        const transforms = getDisplayableTransforms(
            compiled.actionIdBindings
                .filter(binding => binding.blockId === "shot")
                .flatMap(binding => collectActionTree(binding.action, compiled.story)),
        );

        expect(compiled.diagnostics).toEqual([]);
        expect(transforms[0]?.sequences?.map(sequence => sequence.props)).toEqual([
            expect.objectContaining({ zoom: 1 }),
            expect.objectContaining({ zoom: 1.35 }),
        ]);

        const snapshot = computeStoryStageSnapshot({
            document,
            sceneId: "scene-1",
            targetBlockId: "target",
            animations: { [animation.id]: animation },
        });
        expect(snapshot.camera).toEqual({ props: { zoom: 1.35 }, effects: {} });
    });

    it("diagnoses a /camera motion row with nothing bound instead of emitting a broken transform", async () => {
        const blocks: Record<string, StoryBlock> = {
            shot: {
                id: "shot",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "camera", operation: "transform", transform: { mode: "animation" } },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["shot"]),
            sceneId: "scene-1",
        });

        expect(compiled.actionIdBindings.some(binding => binding.blockId === "shot")).toBe(false);
        expect(compiled.diagnostics.map(diagnostic => diagnostic.level)).toEqual(["warning"]);
    });

    it("pre-poses the stage camera when a row-precise launch starts after a /camera op", async () => {
        // A launch that starts after `/camera zoom 2` must open on the zoomed shot. The pose is
        // pre-posed onto story.camera through the same DevTools path the built-in layers use, and its
        // darkness compiles to a `camera.darken(d, 0)` statement here - this guards that the camera
        // element is actually reachable at compile time (an undefined `story.camera` would throw).
        const cameraBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "camera" }>): StoryBlock => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        });
        const document = baseDocument({
            zoom: cameraBlock("zoom", { action: "camera", operation: "transform", transform: { mode: "props", to: { zoom: 2 } } }),
            dark: cameraBlock("dark", { action: "camera", operation: "transform", transform: { mode: "props", to: { filter: { brightness: 0.4 } } } }),
            target: narrationBlock("target", "target-text", "Here"),
        }, ["zoom", "dark", "target"]);
        const snapshot = computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "target" });
        expect(snapshot.camera).toEqual({
            props: { zoom: 2, filter: "brightness(0.4)" },
            effects: { darkness: expect.closeTo(0.6, 10), filter: undefined },
        });

        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            launch: { targetBlockId: "target", snapshot },
        });
        expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
        expect(compiled.story).toBeDefined();
    });

    it("compiles /label and /goto, and refuses the two shapes the engine would refuse", async () => {
        const control = (id: string, payload: Extract<StoryBlock["payload"], { control: string }>): StoryBlock => ({
            id, kind: "control", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            start: control("start", { control: "label", name: "start" }),
            back: control("back", { control: "goto", targetLabel: "start" }),
            // Both faults make the engine's own Story.build throw, with no row to blame - which is
            // why the compiler diagnoses them first, and at `error` so a production build refuses.
            dupe: control("dupe", { control: "label", name: "start" }),
            nowhere: control("nowhere", { control: "goto", targetLabel: "elsewhere" }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["start", "back", "dupe", "nowhere"]),
            sceneId: "scene-1",
        });

        const typeOf = (blockId: string) => compiled.actionIdBindings.find(binding => binding.blockId === blockId)?.action as { type?: string } | undefined;
        expect(typeOf("start")?.type).toBe("control:label");
        expect(typeOf("back")?.type).toBe("control:jump");
        // The faulted rows emit nothing at all - a half-built jump is worse than an absent one.
        expect(typeOf("dupe")).toBeUndefined();
        expect(typeOf("nowhere")).toBeUndefined();
        expect(compiled.diagnostics).toEqual([
            { level: "error", blockId: "dupe", message: "Label “start” is declared more than once in this scene." },
            { level: "error", blockId: "nowhere", message: "Label “elsewhere” is not in this scene." },
        ]);
    });

    it("matches label names exactly, as the engine's own label Map does", async () => {
        // `Scene.constructLabels` keys a plain `Map` on the declared string. Studio compared folded, so
        // it was wrong in both directions: a `/goto start` left behind by a label renamed `Start` passed
        // here and then threw in `Story.build`, and a legal `start`/`Start` pair was faulted as a
        // duplicate. Both directions are pinned here, because both defeat the check's whole purpose.
        const control = (id: string, payload: Extract<StoryBlock["payload"], { control: string }>): StoryBlock => ({
            id, kind: "control", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            lower: control("lower", { control: "label", name: "start" }),
            upper: control("upper", { control: "label", name: "Start" }),
            exact: control("exact", { control: "goto", targetLabel: "Start" }),
            miscased: control("miscased", { control: "goto", targetLabel: "START" }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["lower", "upper", "exact", "miscased"]),
            sceneId: "scene-1",
        });

        const typeOf = (blockId: string) => compiled.actionIdBindings.find(binding => binding.blockId === blockId)?.action as { type?: string } | undefined;
        // Two labels the engine accepts, so both compile - neither is a duplicate of the other.
        expect(typeOf("lower")?.type).toBe("control:label");
        expect(typeOf("upper")?.type).toBe("control:label");
        // A goto spelled exactly as declared resolves; one that only case-folds to it does not.
        expect(typeOf("exact")?.type).toBe("control:jump");
        expect(typeOf("miscased")).toBeUndefined();
        expect(compiled.diagnostics).toEqual([
            { level: "error", blockId: "miscased", message: "Label “START” is not in this scene." },
        ]);
    });

    it("declares on a create row and reveals only on a show row", async () => {
        // The rule for every stage object except a layer: `create` names it, sources it and poses it,
        // and nothing is on screen until something shows it. A layer is exempt because a layer is a
        // container - one that mounted invisible would take its contents with it.
        const blocks: Record<string, StoryBlock> = {
            image: {
                id: "image", kind: "action", parentId: null, childrenIds: [],
                payload: { action: "image", operation: "create", objectName: "poster", assetId: "asset-poster" },
            },
            reveal: {
                id: "reveal", kind: "action", parentId: null, childrenIds: [],
                payload: { action: "image", operation: "show", objectName: "poster" },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["image", "reveal"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const typesOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story))
            .map(action => action.type);

        expect(compiled.diagnostics).toEqual([]);
        // The source lands and nothing else: no transform, so nothing raises the element's opacity
        // off the zero it mounts at.
        expect(typesOf("image")).toContain("image:setSrc");
        expect(typesOf("image")).not.toContain("displayable:applyTransform");
        expect(typesOf("reveal")).toContain("displayable:applyTransform");
    });

    it("hands the warm order the clip a play row built, not only its url", async () => {
        // The preload plan names a clip by element, because warming one means putting that element
        // on the stage early and the element that buffered has to be the one that plays. A url is
        // all the warm order can record when the asset resolves, so the row that builds the clip
        // has to come back and say which element it built.
        const blocks: Record<string, StoryBlock> = {
            video: {
                id: "video", kind: "action", parentId: null, childrenIds: [],
                payload: { action: "video", operation: "play", objectName: "opening", assetId: "asset-opening" },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["video"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
            collectWarmOrder: true,
        });

        const resources = compiled.sceneWarmOrder?.["scene-1"]?.byBlock["video"] ?? [];
        expect(resources).toEqual([{
            type: "video",
            url: "nlr://asset-opening",
            // The asset the url was resolved from, which is what the performance timeline names.
            assetId: "asset-opening",
            video: compiled.sceneElements?.["scene-1"]?.videos.get("opening"),
        }]);
        expect(compiled.sceneElements?.["scene-1"]?.videos.get("opening")).toBeDefined();
    });

    it("compiles /vfx onto one Vfx, declaring on create and clamping its knobs", async () => {
        const vfxBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "vfx" }>): StoryBlock => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            create: vfxBlock("create", {
                action: "vfx", operation: "create", objectName: "rain", assetId: "asset-rain",
                blendMode: "screen", opacity: 2, loop: true, fit: "cover", zIndex: 3, durationMs: 600,
            }),
            rate: vfxBlock("rate", { action: "vfx", operation: "setRate", objectName: "rain", rate: -1 }),
            freeze: vfxBlock("freeze", { action: "vfx", operation: "pause", objectName: "rain" }),
            hide: vfxBlock("hide", { action: "vfx", operation: "hide", objectName: "rain", durationMs: 400 }),
            show: vfxBlock("show", {
                action: "vfx", operation: "show", objectName: "rain", durationMs: 300, opacity: 0.4, rate: 2,
            }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create", "rate", "freeze", "hide", "show"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const actionOf = (blockId: string) => compiled.actionIdBindings.find(binding => binding.blockId === blockId)?.action as any;

        expect(compiled.diagnostics).toEqual([]);
        // A create DECLARES the overlay and warms its clip; nothing appears until a row shows it.
        expect(actionOf("create")?.type).toBe("vfx:preload");
        expect(actionOf("show")?.type).toBe("vfx:show");
        // Opacity and rate on a show row belong to that showing, so they travel as options - and are
        // clamped on the way, like every other knob the compiler passes through.
        expect(actionOf("show")?.contentNode?.getContent?.()[0]).toMatchObject({ duration: 300, opacity: 0.4, rate: 2 });
        expect(actionOf("freeze")?.type).toBe("vfx:pause");
        expect(actionOf("hide")?.type).toBe("vfx:hide");
        expect(actionOf("hide")?.contentNode?.getContent?.()[0]).toMatchObject({ duration: 400 });
        // Out-of-range knobs are clamped here, not trusted: a negative rate is not a speed.
        expect(actionOf("rate")?.contentNode?.getContent?.()).toEqual([0]);
        // Every row addresses the SAME overlay - `create` is what registers the name.
        expect(actionOf("hide")?.callee).toBe(actionOf("create")?.callee);
        expect(actionOf("create")?.callee?.config).toMatchObject({ blendMode: "screen", opacity: 1, zIndex: 3, fit: "cover" });
    });

    it("composites a weather seed's clip with screen, whatever the row says", async () => {
        const vfxBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "vfx" }>): StoryBlock => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            create: vfxBlock("create", {
                action: "vfx", operation: "create", objectName: "snow",
                seed: { seed: "snow" },
                // An author cannot reach this on a seed row through the inspector, but a document
                // written by an older Studio - or by hand - can carry it, and honouring it would put
                // an opaque black rectangle over the stage.
                blendMode: "normal",
            }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
            resolveWeatherClip: async ref => `nlr://weather/${ref.seed}`,
        });

        const create = compiled.actionIdBindings.find(binding => binding.blockId === "create")?.action as any;
        expect(compiled.diagnostics).toEqual([]);
        expect(create?.callee?.config).toMatchObject({ src: "nlr://weather/snow", blendMode: "screen" });
    });

    it("leaves out a weather overlay the host cannot produce, and says so", async () => {
        const vfxBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "vfx" }>): StoryBlock => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            create: vfxBlock("create", { action: "vfx", operation: "create", objectName: "snow", seed: { seed: "snow" } }),
        };
        // A `Vfx` with no src throws inside the engine, so "no clip" has to mean "no overlay".
        const noHost = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(noHost.actionIdBindings.find(binding => binding.blockId === "create")).toBeUndefined();
        expect(noHost.diagnostics).toEqual([
            { level: "warning", blockId: "create", message: "Ambience effect “snow” needs its weather produced, which is not possible here." },
        ]);

        const failedBake = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
            resolveWeatherClip: async () => null,
        });
        expect(failedBake.actionIdBindings.find(binding => binding.blockId === "create")).toBeUndefined();
        expect(failedBake.diagnostics).toEqual([
            { level: "warning", blockId: "create", message: "The weather for ambience effect “snow” could not be produced." },
        ]);
    });

    it("compiles the video transport operations, converting seek to seconds", async () => {
        const videoBlock = (id: string, payload: Extract<StoryBlock["payload"], { action: "video" }>): StoryBlock => ({
            id, kind: "action", parentId: null, childrenIds: [], payload,
        });
        const blocks: Record<string, StoryBlock> = {
            create: videoBlock("create", { action: "video", operation: "play", objectName: "clip", assetId: "asset-clip", waitForEnd: false }),
            pause: videoBlock("pause", { action: "video", operation: "pause", objectName: "clip" }),
            resume: videoBlock("resume", { action: "video", operation: "resume", objectName: "clip" }),
            stop: videoBlock("stop", { action: "video", operation: "stop", objectName: "clip" }),
            // Negative is not a frame; it floors at the start of the clip.
            seek: videoBlock("seek", { action: "video", operation: "seek", objectName: "clip", timeMs: 3500 }),
            rewind: videoBlock("rewind", { action: "video", operation: "seek", objectName: "clip", timeMs: -1000 }),
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["create", "pause", "resume", "stop", "seek", "rewind"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const typeOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .map(binding => (binding.action as { type?: string }).type);
        const contentOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => (binding.action as any).contentNode?.getContent?.() ?? []);

        expect(compiled.diagnostics).toEqual([]);
        expect(typeOf("pause")).toEqual(["video:pause"]);
        expect(typeOf("resume")).toEqual(["video:resume"]);
        expect(typeOf("stop")).toEqual(["video:stop"]);
        // Milliseconds in the payload, seconds at the engine boundary.
        expect(contentOf("seek")).toEqual([3.5]);
        expect(contentOf("rewind")).toEqual([0]);
    });

    it("compiles /rename onto the same Character the dialogue rows speak through", async () => {
        // The point of setName is that the NEXT line by that character reads differently, so the
        // rename and the dialogue must resolve to one Character instance, not two.
        const blocks: Record<string, StoryBlock> = {
            rename: {
                id: "rename",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation: "setName", characterId: "char-alice", displayName: "Alice" },
            },
            line: {
                id: "line",
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: { action: "dialogue", characterId: "char-alice", text: { textId: "t1", role: "dialogue", value: "Hello." } },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["rename", "line"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "？？？", appearance: { kind: "preset", poses: [], defaultPoseId: null } }],
        });

        const actionsOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const setName = actionsOf("rename").find(action => action?.type === "character:setName");
        const say = actionsOf("line").find(action => action?.type === "character:say");

        expect(compiled.diagnostics).toEqual([]);
        expect(setName?.contentNode?.getContent?.()).toEqual(["Alice"]);
        expect(setName?.callee).toBe(say?.callee);
    });

    it("warns when a persistent name is declared in both the registry and a story row (M-VAR merged view)", async () => {
        // Story `/persis Score` row and a blueprint-registry entry also named "Score" - ambiguous.
        const scoreRow: StoryBlock = {
            id: "score-decl",
            kind: "declaration",
            parentId: null,
            childrenIds: [],
            payload: { scope: "persistent", name: "Score", valueType: "number", storageKey: "story_score" },
        };
        const document = baseDocument({ "score-decl": scoreRow }, ["score-decl"]);
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            characters: [],
            persistentVariables: {
                bp_score: { id: "bp_score", name: "Score", scope: "persistent", valueType: "number", storageKey: "bp_score" },
            },
        });
        expect(compiled.diagnostics).toContainEqual({
            level: "warning",
            blockId: undefined,
            message: "The persistent variable “Score” is declared both in the project's variables and by a story row; references to it are ambiguous.",
        });
    });

    it("reads a REGISTRY-declared persistent variable's default while the host has stored nothing", async () => {
        // The registry is where persistent variables are declared after the migration. A flag the
        // author gave a starting value once reached the running story with no default at all and
        // read as empty until something wrote it - while Dev Mode's variables panel, which reads the
        // merged view, showed the default and disagreed with the running game.
        //
        // The default comes from the persistence scope a game builds, not from the compiler: the
        // port here is the one `GameApp` hands a story, over a scope declared from the bundle.
        const persistentVariables = {
            "reg-chapter": {
                id: "reg-chapter",
                name: "Chapter",
                scope: "persistent" as const,
                valueType: "number" as const,
                defaultValue: 3,
                storageKey: "key_chapter",
            },
        };
        const scope = new ScopeStoreBridge({ persistentDefaults: declaredPersistentDefaults({ ui: { persistentVariables } }) });
        const persistence = await openStoryPersistence(scope);
        const say: StoryBlock = {
            id: "say",
            kind: "nodeAction",
            parentId: null,
            childrenIds: [],
            payload: {
                action: "narration",
                text: {
                    textId: "text-persist",
                    value: "Chapter ",
                    role: "narration",
                    rich: [
                        { text: "Chapter " },
                        { interpolation: { kind: "variable", target: { scope: "persistent", variableId: "key_chapter" } } },
                    ],
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say }, ["say"]),
            sceneId: "scene-1",
            // The host has never written this key, which is the whole state under test.
            persistence: persistence.port,
            persistentVariables,
        });

        expect(compiled.diagnostics).toEqual([]);
        const words = getSaySentence(compiled, "say").text as any[];
        const rendered = words
            .map(word => (typeof word?.text === "function" ? word.text({}) : (word?.text ?? word)))
            .join("");
        expect(rendered).toBe("Chapter 3");
    });

    /** A `/save`-scope declaration row, i.e. the story-document half of the saved population. */
    function savedDeclarationRow(id: string, name: string, storageKey: string, defaultValue: number): StoryBlock {
        return {
            id,
            kind: "declaration",
            parentId: null,
            childrenIds: [],
            payload: { scope: "saved", name, valueType: "number", defaultValue, storageKey },
        };
    }

    /** `/set <saved var> <literal>`, addressing a saved variable by its id whichever surface declared it. */
    function setSavedRow(id: string, variableId: string, value: number): StoryBlock {
        return {
            id,
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "setVariable", target: { scope: "saved", variableId }, value },
        };
    }

    it("seeds registry-backed saved variables into the saved namespace beside story-declared ones (M-VAR)", async () => {
        // `saved` is a project-registry scope as well as a story-row one. Both surfaces have to land in
        // the SAME Storable namespace, each under its own storage key, and a `/set` on either has to
        // resolve - the registry entry id and the declaration block id are both uuids, so one flat
        // id-keyed table can carry them together.
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(
                {
                    "gold-save-decl": savedDeclarationRow("gold-save-decl", "Gold", "story_gold", 5),
                    "set-story-gold": setSavedRow("set-story-gold", "gold-save-decl", 12),
                    "set-registry-affection": setSavedRow("set-registry-affection", "reg-affection", 3),
                },
                ["gold-save-decl", "set-story-gold", "set-registry-affection"],
            ),
            sceneId: "scene-1",
            savedVariables: {
                "reg-affection": {
                    id: "reg-affection",
                    name: "Affection",
                    scope: "saved",
                    valueType: "number",
                    defaultValue: 2,
                    storageKey: "reg_affection",
                },
            },
        });

        expect(compiled.diagnostics).toEqual([]);
        // The seed record, read off the Persistent the compiler registered on the story. That record is
        // where the defaults live until a game boots and initializes the namespace from it, so it is the
        // only place a compile-level test can observe the seeding at all.
        const savedPersistent = ((compiled.story as unknown as { persistent: unknown[] }).persistent)
            .find(entry => DevTools.getNamespaceName(entry as never) === compiled.savedNamespaceName) as
            { defaultContent: Record<string, unknown> } | undefined;
        expect(savedPersistent?.defaultContent).toEqual({ story_gold: 5, reg_affection: 2 });

        // ...and both rows write into that one namespace under their own keys.
        const setsOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story))
            .filter((action: any) => action?.type === "persistent:set")
            .map((action: any) => ({
                namespace: DevTools.getNamespaceName(action.callee),
                content: action.contentNode?.getContent?.(),
            }));
        expect(setsOf("set-story-gold")).toEqual([
            { namespace: compiled.savedNamespaceName, content: ["story_gold", 12] },
        ]);
        expect(setsOf("set-registry-affection")).toEqual([
            { namespace: compiled.savedNamespaceName, content: ["reg_affection", 3] },
        ]);
    });

    it("warns when a saved name is declared in both the registry and a story row (M-VAR merged view)", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(
                { "gold-save-decl": savedDeclarationRow("gold-save-decl", "Gold", "story_gold", 5) },
                ["gold-save-decl"],
            ),
            sceneId: "scene-1",
            savedVariables: {
                "reg-gold": { id: "reg-gold", name: "Gold", scope: "saved", valueType: "number", storageKey: "reg_gold" },
            },
        });
        expect(compiled.diagnostics).toContainEqual({
            level: "warning",
            blockId: undefined,
            message: "The saved variable “Gold” is declared both in the project's variables and by a story row; references to it are ambiguous.",
        });
    });
});

describe("dialog avatars", () => {
    /** Read the avatar strategy the compiler installed, the way the engine's `useAvatar` does. */
    function resolveAvatar(
        compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>,
        characterId: string,
        context: { currentSrc?: string | null; tags?: string[] | null },
    ): string | null | undefined {
        // `Character.config` is `@internal` and stripped from the published types, so the probe
        // duck-types it the way `nlrDialogReaders` does. Production code never reads it - it only
        // calls the public `setAvatar`.
        const character = compiled.characters.get(characterId) as unknown as { config?: { avatar?: unknown } } | undefined;
        const avatar = character?.config?.avatar;
        if (typeof avatar !== "function") {
            return avatar as null | undefined;
        }
        return (avatar as (ctx: unknown) => string | null | undefined)({
            currentSrc: context.currentSrc ?? null,
            tags: context.tags ?? null,
        });
    }

    function enterBlock(characterId: string, tags?: Record<string, string>): Record<string, StoryBlock> {
        return {
            enter: {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation: "enter", characterId, ...(tags ? { tags } : {}) },
            },
        };
    }

    /** A line spoken by a character that never appears on stage. */
    function sayBlock(characterId: string, id = "say"): Record<string, StoryBlock> {
        return {
            [id]: {
                id,
                kind: "nodeAction",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "dialogue",
                    characterId,
                    text: { textId: `text-${id}`, value: "Hello", role: "dialogue" },
                },
            },
        };
    }

    /** Whether the compiler installed a *resolver* (live stage state) or a flat url. */
    function avatarIsResolver(
        compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>,
        characterId: string,
    ): boolean {
        const character = compiled.characters.get(characterId) as unknown as { config?: { avatar?: unknown } } | undefined;
        return typeof character?.config?.avatar === "function";
    }

    it("resolves a preset character's avatar from the pose src the engine reports", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [
                    { id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" },
                    { id: "pose-angry", name: "Angry", assetId: "asset-angry" },
                ],
                defaultPoseId: "pose-neutral",
                avatars: {
                    "pose-neutral": { overrideAssetId: "asset-avatar-neutral" },
                    "pose-angry": { overrideAssetId: "asset-avatar-angry" },
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-alice"), ["enter"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // The engine hands back the sprite currently on screen; the avatar has to follow it, not the
        // pose the row happened to name.
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-angry" }))
            .toBe("nlr://asset-avatar-angry");
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-neutral" }))
            .toBe("nlr://asset-avatar-neutral");
    });

    it("resolves a layered character's avatar from the active tags", async () => {
        const bob: DevModeCharacterSummary = {
            id: "char-bob",
            name: "Bob",
            appearance: {
                kind: "layered",
                canvas: { width: 100, height: 200 },
                axes: [{
                    id: "mood",
                    name: "Mood",
                    tags: [{ id: "happy", name: "Happy" }, { id: "sad", name: "Sad" }],
                    defaultTagId: "happy",
                }],
                layers: [{ id: "face", name: "Face", axisId: "mood", options: { happy: "asset-happy", sad: "asset-sad" } }],
                avatars: {
                    happy: { overrideAssetId: "asset-avatar-happy" },
                    sad: { overrideAssetId: "asset-avatar-sad" },
                },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-bob"), ["enter"]),
            sceneId: "scene-1",
            characters: [bob],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // A layered image has no single src, so the engine reports tags instead of a URL.
        expect(resolveAvatar(compiled, "char-bob", { tags: ["sad"] })).toBe("nlr://asset-avatar-sad");
        expect(resolveAvatar(compiled, "char-bob", { tags: ["happy"] })).toBe("nlr://asset-avatar-happy");
    });

    it("falls back to the character default when the speaker has no differential on stage", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            defaultAvatarAssetId: "asset-avatar-default",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
                avatars: { "pose-neutral": { overrideAssetId: "asset-avatar-neutral" } },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-alice"), ["enter"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // No portrait on stage: the engine reports neither a src nor tags.
        expect(resolveAvatar(compiled, "char-alice", {})).toBe("nlr://asset-avatar-default");
        // A src the appearance does not know (a sprite swapped by an `/image` row) is not guessed at.
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-stranger" }))
            .toBe("nlr://asset-avatar-default");
    });

    // `defaultAvatarAssetId`'s own contract is "shown when the character is speaking from off-stage".
    // It used to reach the runtime only through the resolver that stage rows install, so a character
    // who spoke without ever being shown got no avatar at all - while a puppet, which never stages,
    // got one unconditionally.
    it("gives a character that never appears on stage its default avatar", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            defaultAvatarAssetId: "asset-avatar-default",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(sayBlock("char-alice"), ["say"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(resolveAvatar(compiled, "char-alice", {})).toBe("nlr://asset-avatar-default");
        expect(compiled.avatarAssetIdByUrl.get("nlr://asset-avatar-default")).toBe("asset-avatar-default");
    });

    // With no profile avatar, the dialogue box stayed empty for a speaker off stage while the backlog
    // and `Get Character` showed her default look's avatar for the same line. Both now answer alike.
    it("gives an off-stage speaker with no profile avatar her default look's avatar", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }, { id: "pose-smile", name: "Smile", assetId: "asset-smile" }],
                defaultPoseId: "pose-neutral",
                avatars: {
                    "pose-neutral": { overrideAssetId: "asset-avatar-neutral" },
                    "pose-smile": { overrideAssetId: "asset-avatar-smile" },
                },
            },
        };
        const neverShown = await compileStudioStoryToNlr({
            document: baseDocument(sayBlock("char-alice"), ["say"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        expect(resolveAvatar(neverShown, "char-alice", {})).toBe("nlr://asset-avatar-neutral");

        const staged = await compileStudioStoryToNlr({
            document: baseDocument({ ...enterBlock("char-alice"), ...sayBlock("char-alice") }, ["enter", "say"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        // On stage the live look decides; off it, the default look.
        expect(resolveAvatar(staged, "char-alice", { currentSrc: "nlr://asset-smile" })).toBe("nlr://asset-avatar-smile");
        expect(resolveAvatar(staged, "char-alice", {})).toBe("nlr://asset-avatar-neutral");
        // A src the appearance does not know is still not guessed at.
        expect(resolveAvatar(staged, "char-alice", { currentSrc: "nlr://asset-stranger" })).toBeNull();
    });

    // The other half of the same fix, and the one that must not regress: a character that IS staged
    // keeps the resolver reading the engine's live `Image`. A flat url would freeze the avatar at
    // compile time and break undo / load / skip, which is exactly what Studio must not mirror.
    it("does not overwrite a staged character's live resolver with the flat default", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            defaultAvatarAssetId: "asset-avatar-default",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
                avatars: { "pose-neutral": { overrideAssetId: "asset-avatar-neutral" } },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ ...enterBlock("char-alice"), ...sayBlock("char-alice") }, ["enter", "say"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(avatarIsResolver(compiled, "char-alice")).toBe(true);
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-neutral" }))
            .toBe("nlr://asset-avatar-neutral");
        // And off-stage the resolver still answers with the character default, as it always did.
        expect(resolveAvatar(compiled, "char-alice", {})).toBe("nlr://asset-avatar-default");
    });

    // Scene-crossing version of the same hazard: the `Character` instances are shared across every
    // scene of one compile, so a per-scene "was anyone staged here" answer would let scene 2 undo
    // what scene 1 bound.
    it("keeps the resolver for a character staged in one scene and only heard in another", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            defaultAvatarAssetId: "asset-avatar-default",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
                avatars: { "pose-neutral": { overrideAssetId: "asset-avatar-neutral" } },
            },
        };
        const document = baseDocument(enterBlock("char-alice"), ["enter"]);
        document.scenes["scene-2"] = {
            ...document.scenes["scene-2"],
            rootBlockIds: ["say"],
            blocks: sayBlock("char-alice"),
        };
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(avatarIsResolver(compiled, "char-alice")).toBe(true);
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-neutral" }))
            .toBe("nlr://asset-avatar-neutral");
    });

    it("leaves a character with no default avatar alone", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: { kind: "preset", poses: [], defaultPoseId: null },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(sayBlock("char-alice"), ["say"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(resolveAvatar(compiled, "char-alice", {})).toBeUndefined();
    });

    it("resolves a baked avatar through its synthetic id", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-angry", name: "Angry", assetId: "asset-angry" }],
                defaultPoseId: "pose-angry",
                // No override: the bake is the avatar, addressed by the id the baker wrote it under.
                avatars: { "pose-angry": { baked: true } },
            },
        };
        const requested: string[] = [];
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-alice"), ["enter"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => {
                requested.push(assetId);
                return `nlr://${assetId}`;
            },
        });

        const bakedId = characterAvatarAssetId("char-alice", "pose-angry");
        expect(requested).toContain(bakedId);
        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-angry" }))
            .toBe(`nlr://${bakedId}`);
        // And the inverse the dialog bridge maps back through carries it too.
        expect(compiled.avatarAssetIdByUrl.get(`nlr://${bakedId}`)).toBe(bakedId);
    });

    it("answers null rather than substituting the sprite when nothing resolves", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-alice"), ["enter"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(resolveAvatar(compiled, "char-alice", { currentSrc: "nlr://asset-neutral" })).toBeNull();
    });

    it("keeps avatars out of the scene preloader, which caches them where nothing can read them", async () => {
        const alice: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            defaultAvatarAssetId: "asset-avatar-default",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-neutral", name: "Neutral", assetId: "asset-neutral" }],
                defaultPoseId: "pose-neutral",
                avatars: { "pose-neutral": { overrideAssetId: "asset-avatar-neutral" } },
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock("char-alice"), ["enter"]),
            sceneId: "scene-1",
            characters: [alice],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // `ImageCacheManager` stores a base64 re-encoding and decodes that, reachable only through
        // `cacheManager.get(url)`. The engine's `<Image>` reads it; its `<Avatar>` and a Studio
        // Image widget do not. Registering avatars here would buy a fetch, a base64 blowup, a
        // decode and a retained full-resolution bitmap that every avatar consumer then ignores.
        const srcManager = (compiled.scene as unknown as { srcManager: { src: { type: string; src: unknown }[] } }).srcManager;
        const preloaded = srcManager.src.filter(entry => entry.type === "image").map(entry => entry.src);
        expect(preloaded).not.toContain("nlr://asset-avatar-neutral");
        expect(preloaded).not.toContain("nlr://asset-avatar-default");

        // Not vacuous: the compile really did resolve those avatars, it just routed them to the
        // warm that helps (`characterAvatarAssets`) instead of to the cache that does not.
        expect([...compiled.avatarAssetIdByUrl]).toEqual(expect.arrayContaining([
            ["nlr://asset-avatar-neutral", "asset-avatar-neutral"],
            ["nlr://asset-avatar-default", "asset-avatar-default"],
        ]));
    });
});

describe("character entrance defaults", () => {
    const ALICE: DevModeCharacterSummary = {
        id: "char-alice",
        name: "Alice",
        appearance: { kind: "preset", poses: [{ id: "pose-base", name: "base", assetId: "asset-alice" }], defaultPoseId: "pose-base" },
        entranceTransform: { zoom: 0.54, scaleX: -1, position: { xalign: 0.5, yalign: 0.1 } },
    };

    function enterBlock(transform?: StoryActionPayload extends never ? never : Record<string, unknown>): Record<string, StoryBlock> {
        return {
            enter: {
                id: "enter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "character",
                    operation: "enter",
                    characterId: "char-alice",
                    ...(transform ? { transform } : {}),
                } as StoryActionPayload,
            },
        };
    }

    async function compileEntrance(blocks: Record<string, StoryBlock>) {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, Object.keys(blocks)),
            sceneId: "scene-1",
            characters: [ALICE],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const actions = compiled.actionIdBindings
            .filter(binding => binding.blockId === "enter")
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        return { compiled, props: getDisplayableTransformProps(actions) };
    }

    it("poses an entrance that states nothing from the character", async () => {
        const { compiled, props } = await compileEntrance(enterBlock());

        expect(compiled.diagnostics).toEqual([]);
        expect(props).toEqual([
            expect.objectContaining({
                opacity: 1,
                zoom: 0.54,
                scaleX: -1,
                position: expect.objectContaining({ xalign: 0.5, yalign: 0.1 }),
            }),
        ]);
    });

    it("keeps the character's baseline when the row states only an alignment", async () => {
        // The ordinary entrance line: `/show Alice pos=left` names one axis. Replacing the bag whole
        // would drop the scale and the baseline with it.
        const { props } = await compileEntrance(enterBlock({ mode: "props", to: { position: { xalign: 0 } } }));

        expect(props).toEqual([
            expect.objectContaining({
                zoom: 0.54,
                position: expect.objectContaining({ xalign: 0, yalign: 0.1 }),
            }),
        ]);
    });

    it("lets the row win on a channel it states", async () => {
        const { props } = await compileEntrance(enterBlock({ mode: "props", to: { zoom: 1.2 } }));

        expect(props).toEqual([
            expect.objectContaining({ zoom: 1.2, scaleX: -1 }),
        ]);
    });

    it("draws a character at her artwork's own pixels, not stretched to the stage", async () => {
        // `autoFit` scales a displayable's width to the stage's, which is what a full-width CG wants
        // and what a sprite never does: under it a 1600px character and a 3000px one came out the
        // same stage-wide size, and every entrance row had to carry a zoom computed from pixels the
        // interface never states.
        const { compiled } = await compileEntrance(enterBlock());
        const image = compiled.sceneElements?.["scene-1"]?.images.get("char-alice");
        const config = image ? (image as unknown as { config: Record<string, unknown> }).config : null;

        expect(config).toEqual(expect.objectContaining({ autoFit: false }));
    });

    it("bakes the defaults into the element, so a motion entrance is still her own size", async () => {
        // A Story Motion states its own keyframes and has no bag to merge into, so what carries the
        // character's scale under one is the constructor pose.
        const animation: StoryAnimationAsset = {
            schemaVersion: 1,
            id: "00000000-0000-4000-8000-0000000001a1",
            name: "Drift in",
            targetKind: "image",
            sequences: [{ id: "step-1", props: { position: { xalign: 0.5, yalign: 0.5 } }, options: { durationMs: 200 } }],
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(enterBlock({ mode: "animation", animationId: animation.id }), ["enter"]),
            sceneId: "scene-1",
            characters: [ALICE],
            animations: { [animation.id]: animation },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const image = compiled.sceneElements?.["scene-1"]?.images.get("char-alice");
        // The engine folds constructor transform props into the element's transform state - the
        // pose it starts at and comes back to after `reset()` - rather than leaving them on `config`.
        const pose = image ? (image as unknown as { transformState: { state: Record<string, unknown> } }).transformState.state : null;

        expect(compiled.diagnostics).toEqual([]);
        expect(pose).toEqual(expect.objectContaining({ zoom: 0.54, scaleX: -1 }));
    });

    it("leaves move and exit rows alone", async () => {
        // Both address a character an earlier row put on stage, and the engine's transform is
        // incremental - re-stating the defaults here would undo whatever those rows had done.
        const blocks: Record<string, StoryBlock> = {
            ...enterBlock(),
            move: {
                id: "move",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: {
                    action: "character",
                    operation: "move",
                    characterId: "char-alice",
                    transform: { mode: "props", to: { position: { xalign: 0.2 } } },
                } as StoryActionPayload,
            },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(blocks, ["enter", "move"]),
            sceneId: "scene-1",
            characters: [ALICE],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });
        const moveProps = getDisplayableTransformProps(compiled.actionIdBindings
            .filter(binding => binding.blockId === "move")
            .flatMap(binding => collectActionTree(binding.action, compiled.story)));

        expect(moveProps).toEqual([{ position: { xalign: 0.2 } }]);
    });

    it("pre-poses a mid-scene launch the same way the compile does", async () => {
        // The snapshot is replayed as the element's constructor pose, so a launch from a row below
        // the entrance has to settle on the size the entrance would have given her.
        const blocks: Record<string, StoryBlock> = {
            ...enterBlock(),
            after: narrationBlock("after", "text-after", "After."),
        };
        const snapshot = computeStoryStageSnapshot({
            document: baseDocument(blocks, ["enter", "after"]),
            sceneId: "scene-1",
            targetBlockId: "after",
            characters: [ALICE],
        });

        expect(snapshot.displayables[0]?.props).toEqual(expect.objectContaining({ zoom: 0.54, scaleX: -1 }));
    });
});

describe("puppet characters", () => {
    /** What Studio hands the engine. Read off the element because a puppet's config is fixed at construction. */
    function puppetConfig(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>, name: string) {
        const puppet = compiled.sceneElements?.["scene-1"]?.puppets.get(name);
        return puppet ? (puppet as unknown as { config: Record<string, unknown> }).config : null;
    }

    const PUPPET: DevModeCharacterSummary = {
        id: "char-doll",
        name: "Doll",
        appearance: {
            kind: "puppet",
            assetId: "asset-model",
            backend: "some-runtime",
            entry: null,
            size: { width: 900, height: 1200 },
            options: { scale: 0.5 },
        },
    };

    function characterBlock(
        operation: Extract<StoryActionPayload, { action: "character" }>["operation"],
        characterId = "char-doll",
    ): Record<string, StoryBlock> {
        return {
            row: {
                id: "row",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "character", operation, characterId } as Extract<StoryActionPayload, { action: "character" }>,
            },
        };
    }

    it("compiles a puppet character to a Puppet element carrying the author's declaration", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [PUPPET],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });

        expect(compiled.diagnostics).toEqual([]);
        // No Image was created for it: a puppet is a different element class, not a sourceless sprite.
        expect(compiled.sceneElements?.["scene-1"]?.images.get("char-doll")).toBeUndefined();
        expect(puppetConfig(compiled, "char-doll")).toMatchObject({
            backend: "some-runtime",
            src: "nlr://bundle/asset-model/model.json",
            size: { width: 900, height: 1200 },
            options: { scale: 0.5 },
        });
    });

    /**
     * The scene mounts the box and starts the model loading at its top; nothing waited for the load
     * to end, so an entrance near the top faded an empty box in and the model popped in after it.
     */
    it("waits for the model before the entrance, and keeps the entrance's action id", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [PUPPET],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });
        const bindings = compiled.actionIdBindings.filter(binding => binding.blockId === "row");
        const wait = bindings.find(binding => (binding.action as unknown as { type: string }).type === "service:action");
        expect(wait).toBeDefined();
        // The entrance's own actions keep the ids they had before the wait existed: the wait is last.
        expect(bindings.indexOf(wait!)).toBe(bindings.length - 1);
        expect(bindings[0].staticId.endsWith(":0")).toBe(true);
        expect((bindings[0].action as unknown as { type: string }).type).not.toBe("service:action");

        const puppet = compiled.sceneElements?.["scene-1"]?.puppets.get("char-doll") as unknown as { _setStatus(status: string): void };
        puppet._setStatus("loading");
        const fakeGameState = {
            game: { getLiveGame: () => ({ getStorable: () => ({ getNamespace: () => ({}) }) }) },
            logger: { warn: () => undefined },
            events: { on: () => ({ cancel: () => undefined }) },
        };
        const awaitable = (wait!.action as unknown as { executeAction(...args: unknown[]): { isSettled(): boolean } })
            .executeAction(fakeGameState, {});
        await new Promise(resolve => setTimeout(resolve, 20));
        expect(awaitable.isSettled()).toBe(false);
        puppet._setStatus("ready");
        await new Promise(resolve => setTimeout(resolve, 0));
        expect(awaitable.isSettled()).toBe(true);
    });

    it("resolves an entry override against the bundle the asset resolved to", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [{ ...PUPPET, appearance: { ...PUPPET.appearance, entry: "alt/other.json" } as typeof PUPPET.appearance }],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });

        expect(puppetConfig(compiled, "char-doll")).toMatchObject({ src: "nlr://bundle/asset-model/alt/other.json" });
    });

    it("resolves an entry the way the engine resolves a sibling", () => {
        const entry = "nlr://bundle/a/model.json";
        expect(resolveBundleEntry(entry, "atlas.txt")).toBe("nlr://bundle/a/atlas.txt");
        expect(resolveBundleEntry(entry, "textures/page.png")).toBe("nlr://bundle/a/textures/page.png");
        expect(resolveBundleEntry(entry, "../shared/eyes.png")).toBe("nlr://bundle/shared/eyes.png");
        expect(resolveBundleEntry(entry, "windows\\path.json")).toBe("nlr://bundle/a/windows/path.json");
        // Absolute wins outright, and an empty override is not an override.
        expect(resolveBundleEntry(entry, "https://cdn/x.json")).toBe("https://cdn/x.json");
        expect(resolveBundleEntry(entry, "   ")).toBe(entry);
    });

    it("reuses one element across the rows that move it, because a puppet cannot be re-sourced", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                ...characterBlock("enter"),
                exit: {
                    id: "exit",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "character", operation: "exit", characterId: "char-doll" },
                },
            }, ["row", "exit"]),
            sceneId: "scene-1",
            characters: [PUPPET],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });

        expect(compiled.sceneElements?.["scene-1"]?.puppets.size).toBe(1);
    });

    it("reports a puppet with no model rather than emitting a sourceless element", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [{ ...PUPPET, appearance: { ...PUPPET.appearance, assetId: null } as typeof PUPPET.appearance }],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.sceneElements?.["scene-1"]?.puppets.size).toBe(0);
        expect(compiled.diagnostics.some(entry => /has no model\./.test(entry.message))).toBe(true);
    });

    it("reports a puppet that names no runtime", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [{ ...PUPPET, appearance: { ...PUPPET.appearance, backend: "" } as typeof PUPPET.appearance }],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.sceneElements?.["scene-1"]?.puppets.size).toBe(0);
        expect(compiled.diagnostics.some(entry => /names no runtime/.test(entry.message))).toBe(true);
    });

    /**
     * The three state channels reach the engine's own puppet actions, carrying the author's name
     * through untouched - Studio never looks up, validates or rewrites it, because the vocabulary
     * belongs to the model.
     */
    it("compiles the three state channels onto the same element the stage rows use", async () => {
        const stateRow = (id: string, operation: "expression" | "setMotion" | "setSkin", puppetName?: string): StoryBlock => ({
            id,
            kind: "action",
            parentId: null,
            childrenIds: [],
            payload: { action: "character", operation, characterId: "char-doll", ...(puppetName !== undefined ? { puppetName } : {}) },
        });
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                ...characterBlock("enter"),
                motion: stateRow("motion", "setMotion", "run"),
                face: stateRow("face", "expression", "smile"),
                skin: stateRow("skin", "setSkin", "winter"),
                rest: stateRow("rest", "setMotion"),
            }, ["row", "motion", "face", "skin", "rest"]),
            sceneId: "scene-1",
            characters: [PUPPET],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });

        const actionsOf = (blockId: string) => compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story));
        const one = (blockId: string, type: string) => actionsOf(blockId).find(action => action?.type === type);

        expect(compiled.diagnostics).toEqual([]);
        expect(one("motion", "puppet:setMotion")?.contentNode?.getContent?.()).toEqual(["run"]);
        expect(one("face", "puppet:setExpression")?.contentNode?.getContent?.()).toEqual(["smile"]);
        expect(one("skin", "puppet:setSkin")?.contentNode?.getContent?.()).toEqual(["winter"]);
        // Naming nothing is the engine's `null` - "no request", which visibly clears the channel.
        expect(one("rest", "puppet:setMotion")?.contentNode?.getContent?.()).toEqual([null]);
        // All of it lands on the ONE element the enter row created: a puppet cannot be re-sourced.
        expect(compiled.sceneElements?.["scene-1"]?.puppets.size).toBe(1);
        expect(one("motion", "puppet:setMotion")?.callee).toBe(compiled.sceneElements?.["scene-1"]?.puppets.get("char-doll"));
    });

    /**
     * A parameter row is a map, and `Puppet.setParam` merges - so the row becomes one call per entry.
     * That is what makes "turn the head" (three parameters) one row instead of three.
     */
    it("compiles a parameter row into one setParam per entry", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                ...characterBlock("enter"),
                params: {
                    id: "params",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: {
                        action: "character",
                        operation: "setParams",
                        characterId: "char-doll",
                        // A blank id and a non-finite value are both dropped rather than forwarded: the
                        // engine would take them as real requests against ids no model has.
                        params: { ParamAngleX: 12, ParamAngleY: -7.5, "": 1, ParamBad: Number.NaN },
                    },
                },
                empty: {
                    id: "empty",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "character", operation: "setParams", characterId: "char-doll", params: {} },
                },
            }, ["row", "params", "empty"]),
            sceneId: "scene-1",
            characters: [PUPPET],
            resolveAssetUrl: async assetId => `nlr://bundle/${assetId}/model.json`,
        });

        const setParams = compiled.actionIdBindings
            .filter(binding => binding.blockId === "params")
            .flatMap(binding => collectActionTree(binding.action, compiled.story))
            .filter(action => action?.type === "puppet:setParam");

        expect(compiled.diagnostics).toEqual([]);
        expect(setParams.map(action => action?.contentNode?.getContent?.())).toEqual([["ParamAngleX", 12], ["ParamAngleY", -7.5]]);
        // A row asking for nothing compiles to nothing, rather than to a statement the timeline draws.
        expect(compiled.actionIdBindings.filter(binding => binding.blockId === "empty")).toEqual([]);
    });

    it("refuses a state channel on a character Studio draws itself", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                row: {
                    id: "row",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "character", operation: "setMotion", characterId: "char-alice", puppetName: "run" },
                },
            }, ["row"]),
            sceneId: "scene-1",
            characters: [{ id: "char-alice", name: "Alice", appearance: EMPTY_APPEARANCE }],
        });

        expect(compiled.diagnostics.some(entry => /not drawn by a runtime/.test(entry.message))).toBe(true);
    });

    it("gives a puppet speaker the character-level dialog avatar", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(characterBlock("enter"), ["row"]),
            sceneId: "scene-1",
            characters: [{ ...PUPPET, defaultAvatarAssetId: "asset-avatar" }],
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // A puppet has no portrait to read a differential off, so the default is set directly.
        expect([...compiled.avatarAssetIdByUrl]).toContainEqual(["nlr://asset-avatar", "asset-avatar"]);
    });
});

/**
 * Audio: the scene's own track, and the in/out points an author marked on the asset.
 *
 * The markers only reach playback through the `audioClips` table, so "the marker did nothing" is the
 * failure these guard - and it is the failure that shipped before this table existed.
 */
describe("story audio", () => {
    function bgmRow(id: string, assetId: string, extra: Record<string, unknown> = {}): Record<string, StoryBlock> {
        return {
            [id]: {
                id,
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "audio", operation: "setBgm", assetId, ...extra } as StoryActionPayload,
            },
        };
    }

    it("plays the scene's configured music from its own init, with the marked loop region", async () => {
        const document = baseDocument({ say: narrationBlock("say", "text-say", "Quiet.") }, ["say"]);
        document.scenes["scene-1"].bgm = { assetId: "asset-theme", volume: 0.5, fadeMs: 1500 };
        const calls: string[] = [];

        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            audioClips: { "asset-theme": { inMs: 4200, outMs: 92500 } },
            resolveAssetUrl: async (assetId, assetType) => {
                calls.push(`${assetType}:${assetId}`);
                return `nlr://${assetId}`;
            },
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(calls).toEqual(["audio:asset-theme"]);
        // Scene *config*, not a leading statement: the engine plays it during the scene's init, so it
        // is already going when the first row runs and it survives a load into mid-scene.
        const music = (compiled.scene as any).state.backgroundMusic;
        expect(music.config.src).toBe("nlr://asset-theme");
        expect(music.config.seek).toBe(4.2);
        expect(music.config.endTime).toBe(92.5);
        // Loop defaults on, which is also what makes the region a loop region rather than a hard stop.
        expect(music.config.loop).toBe(true);
        expect(music.state.volume).toBe(0.5);
        expect((compiled.scene as any).config.backgroundMusicFade).toBe(1500);
    });

    it("leaves a scene with no configured music alone", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ say: narrationBlock("say", "text-say", "Quiet.") }, ["say"]),
            sceneId: "scene-1",
        });

        // Absent means "keep whatever is playing", which is how a story that switches music with
        // /bgm rows has always behaved.
        expect((compiled.scene as any).state.backgroundMusic).toBeNull();
    });

    it("folds the marked region into a /bgm row", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(bgmRow("music", "asset-theme", { fadeMs: 800 }), ["music"]),
            sceneId: "scene-1",
            audioClips: { "asset-theme": { inMs: 1000, outMs: 60000 } },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        const sound = compiled.sceneElements?.["scene-1"].sounds.get("bgm");
        expect((sound as any)?.config.seek).toBe(1);
        expect((sound as any)?.config.endTime).toBe(60);
    });

    /**
     * A gain set in the audio preview balances a clip against the project's others. The engine keeps
     * one volume per sound, so the gain has to be in every volume the compiler writes: the one the
     * clip starts with, and the one a later `/vol` replaces it with.
     */
    describe("clip gain", () => {
        const minusSix = Math.pow(10, -6 / 20);

        function soundRows(extra: Record<string, unknown> = {}): Record<string, StoryBlock> {
            return {
                se: {
                    id: "se",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "playSound", objectName: "piano", assetId: "asset-piano", volume: 0.8, ...extra } as StoryActionPayload,
                },
                vol: {
                    id: "vol",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "setVolume", objectName: "piano", volume: 0.4 } as StoryActionPayload,
                },
            };
        }

        function actionContent(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>, type: string): unknown[] | undefined {
            const action = compiled.actionIdBindings
                .map(binding => binding.action as unknown as { type: string; contentNode?: { getContent(): unknown[] } })
                .find(candidate => candidate.type === type);
            return action?.contentNode?.getContent();
        }

        it("starts a sound at its row's volume times the clip's gain, and keeps the gain through /vol", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(soundRows(), ["se", "vol"]),
                sceneId: "scene-1",
                audioClips: { "asset-piano": { gainDb: -6 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const play = actionContent(compiled, "sound:play")?.[0] as { end: number };
            expect(play.end).toBeCloseTo(0.8 * minusSix, 6);
            const [volume] = actionContent(compiled, "sound:setVolume") as [number, number];
            expect(volume).toBeCloseTo(0.4 * minusSix, 6);
            // A gain alone is not a region: the clip still plays whole.
            const sound = compiled.sceneElements?.["scene-1"].sounds.get("piano") as any;
            expect(sound.config.seek).toBe(0);
            expect(sound.config.endTime).toBeUndefined();
        });

        it("leaves the volumes alone for a clip with no gain", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(soundRows(), ["se", "vol"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect((actionContent(compiled, "sound:play")?.[0] as { end: number }).end).toBe(0.8);
            expect((actionContent(compiled, "sound:setVolume") as [number])[0]).toBe(0.4);
        });

        it("applies to the scene's own music and to a /vol on it", async () => {
            const document = baseDocument({
                quieter: {
                    id: "quieter",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "setVolume", objectName: "bgm", volume: 0.3 },
                },
            }, ["quieter"]);
            document.scenes["scene-1"].bgm = { assetId: "asset-theme", volume: 0.5 };

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                audioClips: { "asset-theme": { gainDb: -6 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect((compiled.scene as any).state.backgroundMusic.state.volume).toBeCloseTo(0.5 * minusSix, 6);
            expect((actionContent(compiled, "sound:setVolume") as [number])[0]).toBeCloseTo(0.3 * minusSix, 6);
        });

        it("applies to a /bgm row", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(bgmRow("music", "asset-theme", { volume: 0.6 }), ["music"]),
                sceneId: "scene-1",
                audioClips: { "asset-theme": { gainDb: -6 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const sound = compiled.sceneElements?.["scene-1"].sounds.get("bgm") as any;
            expect(sound.state.volume).toBeCloseTo(0.6 * minusSix, 6);
        });
    });

    /**
     * An in or loop point with no out point ends at the end of the file. The engine drops a loop
     * point with no end time beside it and streams the clip through an element that loops from 0:00,
     * so a looping clip carries an end time past the end of any file, which the buffer source clamps
     * to the file's own end. Nothing about the file is needed - the markers alone decide it, whether
     * or not the clip's preview was ever opened.
     */
    describe("a looping region with no out point", () => {
        it("turns a /bgm row around at the end of the file", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument(bgmRow("music", "asset-theme"), ["music"]),
                sceneId: "scene-1",
                audioClips: { "asset-theme": { inMs: 1000, loopStartMs: 5000 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const sound = compiled.sceneElements?.["scene-1"].sounds.get("bgm") as any;
            expect(sound.config.loop).toBe(true);
            expect(sound.config.seek).toBe(1);
            expect(sound.config.loopStart).toBe(5);
            expect(sound.config.endTime).toBe(LOOP_TO_END_OF_FILE_SECONDS);
        });

        it("turns the scene's own music around at the end of the file", async () => {
            const document = baseDocument({}, []);
            document.scenes["scene-1"].bgm = { assetId: "asset-theme" };

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                audioClips: { "asset-theme": { inMs: 2000 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const music = (compiled.scene as any).state.backgroundMusic;
            expect(music.config.seek).toBe(2);
            expect(music.config.endTime).toBe(LOOP_TO_END_OF_FILE_SECONDS);
        });

        it("gives a clip that plays once no end time, so it runs to the end of the file", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    se: {
                        id: "se",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "playSound", objectName: "sting", assetId: "asset-sting", loop: false },
                    },
                }, ["se"]),
                sceneId: "scene-1",
                audioClips: { "asset-sting": { inMs: 250, loopStartMs: 900 } },
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const sound = compiled.sceneElements?.["scene-1"].sounds.get("sting") as any;
            expect(sound.config.seek).toBe(0.25);
            expect(sound.config.endTime).toBeUndefined();
        });
    });

    it("plays an unmarked clip whole", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument(bgmRow("music", "asset-theme"), ["music"]),
            sceneId: "scene-1",
            audioClips: { "asset-other": { inMs: 1000, outMs: 60000 } },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        const sound = compiled.sceneElements?.["scene-1"].sounds.get("bgm");
        expect((sound as any)?.config.seek).toBe(0);
        // Present-but-undefined would read as "there is an out point here" to the engine's region check.
        expect((sound as any)?.config.endTime).toBeUndefined();
    });

    it("trims a sound effect with the same markers", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                se: {
                    id: "se",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "playSound", objectName: "impact", assetId: "asset-hit" },
                },
            }, ["se"]),
            sceneId: "scene-1",
            audioClips: { "asset-hit": { inMs: 120, outMs: 500 } },
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // One region per asset, applied wherever the asset is played - asking the author to mark it
        // again per row would be a second source of truth.
        const sound = compiled.sceneElements?.["scene-1"].sounds.get("impact");
        expect((sound as any)?.config.seek).toBe(0.12);
        expect((sound as any)?.config.endTime).toBe(0.5);
    });

    /**
     * A sound effect is written between two lines, not as a wait. Before the flag existed every
     * `/sound` row held the script for the whole length of the clip, so a seven-second chime placed
     * before a scene's first line stopped it for seven seconds with the stage already finished.
     */
    it("plays a sound effect without holding the script, unless the row asked to wait", async () => {
        const playOptions = async (extra: Record<string, unknown>) => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    se: {
                        id: "se",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "playSound", objectName: "impact", assetId: "asset-hit", ...extra } as StoryActionPayload,
                    },
                }, ["se"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });
            const play = compiled.actionIdBindings
                .map(binding => binding.action as unknown as { type: string; contentNode?: { getContent(): unknown[] } })
                .find(action => action.type === "sound:play");
            return play?.contentNode?.getContent()[0] as { waitForEnd?: boolean } | undefined;
        };

        expect((await playOptions({}))?.waitForEnd).toBe(false);
        expect((await playOptions({ waitForEnd: false }))?.waitForEnd).toBe(false);
        expect((await playOptions({ waitForEnd: true }))?.waitForEnd).toBe(true);
    });

    it("lets the sound-control family address a scene's own music", async () => {
        const document = baseDocument({
            quieter: {
                id: "quieter",
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "audio", operation: "setVolume", objectName: "bgm", volume: 0.3, fadeMs: 500 },
            },
        }, ["quieter"]);
        document.scenes["scene-1"].bgm = { assetId: "asset-theme" };

        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        // The reserved name has to be pre-registered, or `/vol 0.5` answers "no background music is
        // set" on the one scene that definitely has some - the whole point of configuring it.
        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.sceneElements?.["scene-1"].sounds.get("bgm")).toBe(
            (compiled.scene as any).state.backgroundMusic,
        );
    });

    /**
     * What the play head can say about a clip.
     *
     * A host that follows what the player is hearing (a music EXTRA that collects itself) has only
     * these two routes: an action binding for the rows that start a clip, and the per-scene table
     * for music that starts with the mount and never reaches the play head at all. Neither is
     * visible in the compiled story, so nothing else would catch them going missing.
     */
    describe("audio asset attribution", () => {
        function audioBindings(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>) {
            return compiled.actionIdBindings
                .filter(binding => binding.audioAssetId)
                .map(binding => [binding.blockId, binding.audioAssetId] as const);
        }

        it("names the asset a /bgm and a /sound row start", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    ...bgmRow("music", "asset-theme"),
                    se: {
                        id: "se",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "playSound", objectName: "impact", assetId: "asset-hit" },
                    },
                }, ["music", "se"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(audioBindings(compiled)).toEqual([["music", "asset-theme"], ["se", "asset-hit"]]);
        });

        it("names nothing for the rows that only address a clip already playing", async () => {
            // Stopping, re-levelling or seeking is not the player hearing something, and reporting
            // it as a start would collect a track the player only turned down.
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    ...bgmRow("music", "asset-theme"),
                    quieter: {
                        id: "quieter",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "setVolume", objectName: "bgm", volume: 0.3 },
                    },
                    off: {
                        id: "off",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "stopSound", objectName: "bgm" },
                    },
                }, ["music", "quieter", "off"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(audioBindings(compiled)).toEqual([["music", "asset-theme"]]);
        });

        it("reads the asset back off the handle when a replay row names no file", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    first: {
                        id: "first",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "playSound", objectName: "piano", assetId: "asset-piano" },
                    },
                    again: {
                        id: "again",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "playSound", objectName: "piano" },
                    },
                }, ["first", "again"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(audioBindings(compiled)).toEqual([["first", "asset-piano"], ["again", "asset-piano"]]);
        });

        it("publishes the music each scene configures, which no action carries", async () => {
            const document = baseDocument({ say: narrationBlock("say", "text-say", "Quiet.") }, ["say"]);
            document.scenes["scene-1"].bgm = { assetId: "asset-theme" };

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.sceneBackgroundMusicAssetIds).toEqual({ "scene-1": "asset-theme" });
            // Scene config, not a row: the play head has nothing to report for it.
            expect(audioBindings(compiled)).toEqual([]);
        });
    });

    it("still warns when a control row addresses music no scene or row set", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                quieter: {
                    id: "quieter",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "setVolume", objectName: "bgm", volume: 0.3 },
                },
            }, ["quieter"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics.some(entry => /No background music is set/.test(entry.message))).toBe(true);
    });

    /**
     * Audio buses: which bus a row's clip is routed to, and what the clip carries with it.
     *
     * The failure these guard is the one the bus tree exists to end - a track that was an
     * authoring-time multiplier folded into the clip, so the *player* could never move it. A track
     * is a bus now: its id travels on `Sound.config.type`, the clip carries the author's own volume
     * and nothing else, and every gain between the clip and the master output is applied live by the
     * engine's gain graph. So "0.8 stays 0.8" is the assertion, and the 0.6 the bus holds is
     * deliberately nowhere in the compiled output.
     */
    describe("audio buses", () => {
        const AMBIENCE = { id: "t_amb", name: "Ambience", parentId: "bgm", volume: 0.6, loop: true };
        // A root of the author's own, under none of the three seeded buses - the case that decides
        // which factory (and therefore which engine slot check) a bus with no seeded root answers to.
        const FIELD = { id: "t_field", name: "Field", parentId: null, volume: 0.8, loop: false };
        const TRACKS = [...BUILTIN_AUDIO_TRACKS, AMBIENCE, FIELD];

        function soundRow(id: string, name: string, assetId: string, extra: Record<string, unknown> = {}): StoryBlock {
            return {
                id,
                kind: "action",
                parentId: null,
                childrenIds: [],
                payload: { action: "audio", operation: "playSound", objectName: name, assetId, ...extra } as StoryActionPayload,
            };
        }

        it("a track routes an ordinary sound row to its own bus and leaves the volume alone", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    rain: soundRow("rain", "rain", "asset-rain", { audioTrackId: "t_amb", volume: 0.8 }),
                }, ["rain"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const sound = compiled.sceneElements?.["scene-1"].sounds.get("rain") as any;
            // The track's id IS the bus id - not the seeded bus it hangs under. Assert the id, not
            // "bgm": collapsing to the root is what would take the player's Ambience slider away.
            expect(sound.config.type).toBe("t_amb");
            // 0.8, not 0.48. The bus's own 0.6 is applied live by the gain graph, so pre-multiplying
            // it here would apply it twice AND freeze it where no slider can reach.
            expect(sound.state.volume).toBeCloseTo(0.8, 5);
            // Loop comes from the track when the row does not say - Ambience loops, SFX does not.
            expect(sound.config.loop).toBe(true);
        });

        it("with no audioTracks at all, every row compiles exactly as it did before tracks existed", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    ...bgmRow("music", "asset-theme"),
                    hit: soundRow("hit", "impact", "asset-hit"),
                }, ["music", "hit"]),
                sceneId: "scene-1",
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            expect(compiled.diagnostics).toEqual([]);
            const elements = compiled.sceneElements?.["scene-1"];
            expect((elements?.sounds.get("bgm") as any).config.type).toBe("bgm");
            expect((elements?.sounds.get("bgm") as any).config.loop).toBe(true);
            expect((elements?.sounds.get("impact") as any).config.type).toBe("sound");
            expect((elements?.sounds.get("impact") as any).config.loop).toBe(false);
        });

        it("a dangling track id falls back to the built-in for the operation's own bus", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    hit: soundRow("hit", "impact", "asset-hit", { audioTrackId: "deleted-track" }),
                }, ["hit"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            // Deleting a track must not break a story that pointed at it - references are NOT
            // rewritten, they resolve to the bus's built-in and go on making a sound.
            expect(compiled.diagnostics).toEqual([]);
            expect((compiled.sceneElements?.["scene-1"].sounds.get("impact") as any).config.type).toBe("sound");
        });

        it("a bus under a root of the author's own still carries its own id", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    wind: soundRow("wind", "wind", "asset-wind", { audioTrackId: "t_field" }),
                }, ["wind"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            // `t_field` hangs off master directly, so its chain passes through none of the three
            // seeded buses. The clip is still routed to it - only the *factory* falls back, which
            // decides nothing but which engine slot the resulting Sound may occupy.
            expect(compiled.diagnostics).toEqual([]);
            expect((compiled.sceneElements?.["scene-1"].sounds.get("wind") as any).config.type).toBe("t_field");
        });

        it("reports a second row that names a different track for a handle that already has one", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    first: soundRow("first", "rain", "asset-rain", { audioTrackId: "t_amb" }),
                    second: soundRow("second", "rain", "asset-rain", { audioTrackId: "sfx" }),
                }, ["first", "second"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            // The handle is created once and holds the first row's bus, so the second row's track
            // cannot be honoured. Two intents, one outcome - said out loud rather than dropped.
            expect(compiled.diagnostics.some(entry => /already playing on the track “Ambience”/.test(entry.message))).toBe(true);
            expect((compiled.sceneElements?.["scene-1"].sounds.get("rain") as any).config.type).toBe("t_amb");
        });

        it("a control row inherits the creating row's track rather than the fallback", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    rain: soundRow("rain", "rain", "asset-rain", { audioTrackId: "t_amb" }),
                    quieter: {
                        id: "quieter",
                        kind: "action",
                        parentId: null,
                        childrenIds: [],
                        payload: { action: "audio", operation: "setVolume", objectName: "rain", volume: 0.5 } as StoryActionPayload,
                    },
                }, ["rain", "quieter"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            // No conflict: the row names no track, it inherits one. Complaining here would mark every
            // /vol line in the story.
            expect(compiled.diagnostics).toEqual([]);
        });

        it("a second /bgm answers from its own row, never from the music it replaces", async () => {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({
                    ...bgmRow("first", "asset-theme", { audioTrackId: "t_amb" }),
                    ...bgmRow("second", "asset-other"),
                }, ["first", "second"]),
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            // `setBgm` builds a NEW handle each time, so inheriting would make the second row mean
            // something different from an identical row written into an empty scene - invisibly.
            expect(compiled.diagnostics).toEqual([]);
            const sound = compiled.sceneElements?.["scene-1"].sounds.get("bgm") as any;
            expect(sound.config.src).toBe("nlr://asset-other");
            expect(sound.state.volume).toBe(1);
        });

        it("the scene's own music takes its bus and loop from its track, and its fade from itself", async () => {
            const document = baseDocument({ say: narrationBlock("say", "text-say", "Quiet.") }, ["say"]);
            document.scenes["scene-1"].bgm = { assetId: "asset-theme", audioTrackId: "t_amb", volume: 0.5 };

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                audioTracks: TRACKS,
                resolveAssetUrl: async assetId => `nlr://${assetId}`,
            });

            const music = (compiled.scene as any).state.backgroundMusic;
            expect(music.config.type).toBe("t_amb");
            expect(music.state.volume).toBeCloseTo(0.5, 5);
            expect(music.config.loop).toBe(true);
            // A fade belongs to the moment. The scene names none, so the music cuts in - which is
            // what it did before a track could carry one to fill the field in unasked.
            expect((compiled.scene as any).config.backgroundMusicFade).toBe(0);
        });

        /**
         * Per-character voice: the case the bus tree exists for.
         *
         * A player turning Alice down has to reach a bus that only Alice's lines are on, so what is
         * asserted here is the routing - `type`, on both voice paths the compiler has.
         */
        describe("per-character voice", () => {
            const ALICE_BUS = { id: "t_alice", name: "Alice", parentId: "voice", volume: 1, loop: false };
            const VOICE_TRACKS = [...BUILTIN_AUDIO_TRACKS, ALICE_BUS];

            function speaker(voiceTrackId?: string): DevModeCharacterSummary {
                return {
                    id: "char-alice",
                    name: "Alice",
                    appearance: { kind: "preset", poses: [], defaultPoseId: null },
                    ...(voiceTrackId ? { voiceTrackId } : {}),
                };
            }

            function voiceLine(voiceAssetId?: string): Record<string, StoryBlock> {
                return {
                    say: {
                        id: "say",
                        kind: "nodeAction",
                        parentId: null,
                        childrenIds: [],
                        payload: {
                            action: "dialogue",
                            characterId: "char-alice",
                            text: { textId: "text-say", value: "Hello.", role: "dialogue" },
                            ...(voiceAssetId ? { voiceAssetId } : {}),
                        },
                    } as StoryBlock,
                };
            }

            const VOICE_BUNDLE = {
                voicedLocales: [{ code: "ja", displayName: "日本語" }],
                tables: { ja: { "text-say": "asset-ja-say" } },
                getVoiceLocale: () => "ja",
            };

            /** The compiled say's inline voice `Sound`; its `config.type` is the bus it was routed to. */
            function inlineVoice(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>): any {
                const binding = compiled.actionIdBindings.find(entry => entry.blockId === "say");
                const content = (binding!.action as any).contentNode?.getContent?.();
                const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
                return sentence?.config?.voice;
            }

            it("routes an inline per-line take to the speaker's own bus", async () => {
                const compiled = await compileStudioStoryToNlr({
                    document: baseDocument(voiceLine("asset-voice"), ["say"]),
                    sceneId: "scene-1",
                    characters: [speaker("t_alice")],
                    audioTracks: VOICE_TRACKS,
                    resolveAssetUrl: async assetId => `nlr://${assetId}`,
                });

                expect(inlineVoice(compiled)?.config?.type).toBe("t_alice");
            });

            it("routes the voice module's id-keyed take to the same bus", async () => {
                const compiled = await compileStudioStoryToNlr({
                    document: baseDocument(voiceLine(), ["say"]),
                    sceneId: "scene-1",
                    characters: [speaker("t_alice")],
                    audioTracks: VOICE_TRACKS,
                    voice: VOICE_BUNDLE,
                    resolveAssetUrl: async assetId => `nlr://${assetId}`,
                });

                // The voice module is the pipeline a voiced game actually ships, so routing that
                // only reached the inline fallback above would be a feature nobody could use.
                const take = (compiled.scenes["scene-1"] as any).config?.voices?.["text-say"];
                expect(take?.config?.type).toBe("t_alice");
            });

            it("an unset character stays on `voice`, and the voice map stays a bare URL", async () => {
                const compiled = await compileStudioStoryToNlr({
                    document: baseDocument(voiceLine("asset-voice"), ["say"]),
                    sceneId: "scene-1",
                    characters: [speaker()],
                    audioTracks: VOICE_TRACKS,
                    voice: VOICE_BUNDLE,
                    resolveAssetUrl: async assetId => `nlr://${assetId}`,
                });

                expect(inlineVoice(compiled)?.config?.type).toBe("voice");
                // A string, byte-identical to the table this compiler produced before buses existed.
                expect((compiled.scenes["scene-1"] as any).config?.voices?.["text-say"]).toBe("nlr://asset-ja-say");
            });

            it("a character pointed at a deleted bus falls back to `voice` rather than going silent", async () => {
                const compiled = await compileStudioStoryToNlr({
                    document: baseDocument(voiceLine("asset-voice"), ["say"]),
                    sceneId: "scene-1",
                    characters: [speaker("t_gone")],
                    audioTracks: VOICE_TRACKS,
                    resolveAssetUrl: async assetId => `nlr://${assetId}`,
                });

                expect(compiled.diagnostics).toEqual([]);
                expect(inlineVoice(compiled)?.config?.type).toBe("voice");
            });

            it("refuses a bus that is not beneath `voice`, rather than failing the whole compile", async () => {
                // Reachable by re-parenting a bus in Project → Audio after a character was pointed at
                // it; the character editor offers nothing else. It matters because the engine THROWS
                // on a voice clip outside the voice subtree, and it throws while constructing the
                // Scene - so honouring the stale id would take the project down, not one line.
                const strayed = [
                    ...BUILTIN_AUDIO_TRACKS,
                    { id: "t_alice", name: "Alice", parentId: "bgm", volume: 1, loop: false },
                ];
                const compiled = await compileStudioStoryToNlr({
                    document: baseDocument(voiceLine("asset-voice"), ["say"]),
                    sceneId: "scene-1",
                    characters: [speaker("t_alice")],
                    audioTracks: strayed,
                    voice: VOICE_BUNDLE,
                    resolveAssetUrl: async assetId => `nlr://${assetId}`,
                });

                expect(compiled.diagnostics).toEqual([]);
                expect(inlineVoice(compiled)?.config?.type).toBe("voice");
                expect((compiled.scenes["scene-1"] as any).config?.voices?.["text-say"]).toBe("nlr://asset-ja-say");
            });
        });
    });

    it("compiles /seek on a sound as a play-head move in seconds", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                ...bgmRow("music", "asset-theme"),
                jump: {
                    id: "jump",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "audio", operation: "seekSound", objectName: "bgm", timeMs: 30000 },
                },
            }, ["music", "jump"]),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toEqual(["music", "jump"]);
    });
});

/**
 * `/repeat until` — the seam where a Studio word and an engine word mean opposite things.
 *
 * `until` is a STOP condition; `Control.whileLoop` takes a CONTINUE condition. Everything here is
 * about the compiler doing that inversion, and about what happens when the condition never comes
 * true — which, in a language whose conditions cannot have side effects, is a hang with no error.
 */
describe("repeat until", () => {
    afterEach(() => {
        vi.restoreAllMocks();
    });

    /** `gold >= 100` over the scene declaration `baseDocument` already carries. */
    const GOLD_AT_LEAST_100: StoryConditionRef = {
        kind: "expression",
        expression: {
            source: "gold >= 100",
            ast: {
                kind: "binary",
                op: ">=",
                left: { kind: "var", target: { scope: "scene", variableId: "gold" }, name: "gold" },
                right: { kind: "literal", value: 100 },
            },
        },
    };

    /** A ScriptCtx stub whose only job is to answer what `gold` currently is. */
    const ctxWithGold = (gold: number) => ({
        storable: { getNamespace: () => ({ get: () => gold }) },
    }) as never;

    async function compileLoop(until: StoryConditionRef | undefined, extra: Record<string, StoryBlock> = {}) {
        const spy = vi.spyOn(Control, "whileLoop");
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                loop: { id: "loop", kind: "control", parentId: null, childrenIds: ["body"], payload: { control: "repeat", until } },
                body: narrationBlock("body", "text-body", "Again"),
                ...extra,
            }, ["loop"]),
            sceneId: "scene-1",
        });
        return { compiled, spy };
    }

    it("compiles to whileLoop with the condition NEGATED", async () => {
        const { compiled, spy } = await compileLoop(GOLD_AT_LEAST_100);
        expect(compiled.diagnostics).toEqual([]);
        expect(spy).toHaveBeenCalledTimes(1);

        const condition = spy.mock.calls[0][0] as (ctx: never) => boolean;
        // The whole inversion, in two lines: `until` false means keep going, `until` true means stop.
        expect(condition(ctxWithGold(0))).toBe(true);
        expect(condition(ctxWithGold(100))).toBe(false);
    });

    it("stops at the iteration ceiling when the condition never becomes true", async () => {
        const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
        const { spy } = await compileLoop(GOLD_AT_LEAST_100);
        const condition = spy.mock.calls[0][0] as (ctx: never) => boolean;

        // `gold` never reaches 100, so nothing but the ceiling can end this.
        for (let i = 0; i < STORY_WHILE_LOOP_MAX_ITERATIONS; i += 1) {
            expect(condition(ctxWithGold(0))).toBe(true);
        }
        expect(condition(ctxWithGold(0))).toBe(false);
        expect(warn).toHaveBeenCalledTimes(1);

        // The tally resets on exit, not on entry - a loop nested inside another must not spend one
        // shared budget across every outer pass and cut the later ones short.
        expect(condition(ctxWithGold(0))).toBe(true);
    });

    it("refuses a loop whose condition cannot resolve, rather than emitting one that never ends", async () => {
        const { compiled, spy } = await compileLoop({
            kind: "expression",
            // `nope` is not declared anywhere, so the expression is unevaluable. For an `/if` that is
            // a branch that tests false; for a stop condition it is a loop with no way out.
            expression: { source: "nope", ast: { kind: "var", target: { scope: "scene", variableId: "nope" }, name: "nope" } },
        });
        expect(spy).not.toHaveBeenCalled();
        expect(compiled.diagnostics.some(d => d.level === "error" && d.blockId === "loop")).toBe(true);
    });

    it("keeps the counted form on a repeat with no until", async () => {
        const spy = vi.spyOn(Control, "whileLoop");
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                loop: { id: "loop", kind: "control", parentId: null, childrenIds: ["body"], payload: { control: "repeat", times: 3 } },
                body: narrationBlock("body", "text-body", "Again"),
            }, ["loop"]),
            sceneId: "scene-1",
        });
        expect(compiled.diagnostics).toEqual([]);
        expect(spy).not.toHaveBeenCalled();
    });
});

/** `/break` — legal inside a loop, an authoring error outside one. */
describe("break", () => {
    it("emits inside a repeat body and faults outside one", async () => {
        const inside = await compileStudioStoryToNlr({
            document: baseDocument({
                loop: { id: "loop", kind: "control", parentId: null, childrenIds: ["brk"], payload: { control: "repeat", times: 3 } },
                brk: { id: "brk", kind: "control", parentId: "loop", childrenIds: [], payload: { control: "break" } },
            }, ["loop"]),
            sceneId: "scene-1",
        });
        expect(inside.diagnostics).toEqual([]);
        expect(inside.actionIdBindings.map(binding => binding.blockId)).toContain("brk");

        const outside = await compileStudioStoryToNlr({
            document: baseDocument({
                brk: { id: "brk", kind: "control", parentId: null, childrenIds: [], payload: { control: "break" } },
            }, ["brk"]),
            sceneId: "scene-1",
        });
        // An error, not a warning: the engine's own answer to a stray breakLoop arrives at play time,
        // on the player's screen, so the production build has to refuse it here.
        expect(outside.diagnostics).toEqual([
            { level: "error", blockId: "brk", message: "This break is not inside a repeat; there is no loop for it to leave." },
        ]);
    });
});

/**
 * `/cut` — a marker for the build that assembles one variant's package, and nothing at all here.
 *
 * This compiler always plays the story as the author sees it, which is the release edition, and no
 * cut point ends that one. So the row emits nothing, binds no action id, reports nothing, and above
 * all does not truncate: the rows after it are the rest of the scene and must still compile.
 */
describe("cut point", () => {
    it("emits nothing and lets the scene carry on past it", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                cut: { id: "cut", kind: "control", parentId: null, childrenIds: [], payload: { control: "cut", appTagId: "tag-demo" } },
                after: narrationBlock("after", "text-after", "Still here"),
            }, ["cut", "after"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics).toEqual([]);
        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).not.toContain("cut");
        expect(boundBlocks).toContain("after");
    });
});

/**
 * `/ending` — the row that says the story is over.
 *
 * Two things it does and one it deliberately does not. It emits a statement bound to its own block,
 * so a host can be told which ending was reached; it truncates the list that holds it, because the
 * engine has no way to be stopped mid-story and rows after an ending would otherwise play with the
 * stage already on its way out. It does NOT reach past that list: a row after the container the
 * ending sits in depends on which arm ran and stays compiled.
 */
describe("ending", () => {
    function endingBlock(id: string, name: string, page?: StoryEndingPage): StoryBlock {
        return {
            id,
            kind: "control",
            parentId: null,
            childrenIds: [],
            payload: { control: "ending", name, ...(page ? { page } : {}) },
        };
    }

    it("tells the host which ending was reached, with the row's own id and page", async () => {
        const reached: StoryEndingReach[] = [];
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                end: endingBlock("end", "  True End  ", { kind: "surface", surfaceId: "surface-credits" }),
            }, ["end"]),
            sceneId: "scene-1",
            onEndingReached: ending => reached.push(ending),
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("end");
        // Nothing has run yet: the statement carries the call, it does not make it at compile time.
        expect(reached).toEqual([]);
    });

    it("drops the rows after it in the same list", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                end: endingBlock("end", "True End"),
                after: narrationBlock("after", "text-after", "Never played"),
            }, ["end", "after"]),
            sceneId: "scene-1",
            onEndingReached: () => undefined,
        });

        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).toContain("end");
        expect(boundBlocks).not.toContain("after");
    });

    it("keeps a row written after the container the ending sits in", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                group: { id: "group", kind: "control", parentId: null, childrenIds: ["end"], payload: { control: "sequence" } },
                end: { ...endingBlock("end", "True End"), parentId: "group" },
                after: narrationBlock("after", "text-after", "Depends on the arm"),
            }, ["group", "after"]),
            sceneId: "scene-1",
            onEndingReached: () => undefined,
        });

        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).toContain("end");
        expect(boundBlocks).toContain("after");
    });

    it("emits nothing at all for a host that cannot act on an ending", async () => {
        // The build sweeps and the stage preview compile the same document without playing it, so
        // they pass no hook - and a row that reported an ending to nobody would be worse than one
        // that compiled to nothing.
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ end: endingBlock("end", "True End") }, ["end"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).not.toContain("end");
    });

    it("compiles nothing for a disabled ending, and lets the scene carry on past it", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                end: { ...endingBlock("end", "True End"), disabled: true },
                after: narrationBlock("after", "text-after", "Still here"),
            }, ["end", "after"]),
            sceneId: "scene-1",
            onEndingReached: () => undefined,
        });

        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).not.toContain("end");
        expect(boundBlocks).toContain("after");
    });
});

describe("diagnostics carry their origin row", () => {
    it("blames the row for a character whose image cannot be resolved, and names the character not its id", async () => {
        // The case the Dev Mode error banner exists for: a `/show` naming a character the project no
        // longer resolves an image for. The blockId is what turns this into "line N" in the banner,
        // and the message must not carry the id — an author cannot match a UUID to anything they wrote.
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: {
                    id: "show",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: { action: "character", operation: "enter", characterId: "char-ghost" },
                },
            }, ["show"]),
            sceneId: "scene-1",
            characters: [{ id: "char-ghost", name: "Nattou", appearance: EMPTY_APPEARANCE }],
        });

        expect(compiled.diagnostics).toEqual([
            { level: "warning", blockId: "show", message: "“Nattou” has no poses, so nothing is drawn." },
        ]);
    });

    it("falls back to a name the author typed rather than to the character id", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: {
                    id: "show",
                    kind: "action",
                    parentId: null,
                    childrenIds: [],
                    payload: {
                        action: "character",
                        operation: "enter",
                        characterId: "6f1b9d0e-0000-4000-8000-000000000000",
                        objectName: "narrator",
                    },
                },
            }, ["show"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics).toHaveLength(1);
        expect(compiled.diagnostics[0]?.blockId).toBe("show");
        // The character is not in the project at all, which is what the row is told - by no name,
        // since the only one left is the id.
        expect(compiled.diagnostics[0]?.message).toBe("The character of this row is no longer in this project.");
        // The specific regression this guards: the id used to be interpolated straight in.
        expect(compiled.diagnostics[0]?.message).not.toContain("6f1b9d0e");
    });

    it("says a row no list in the scene contains is never compiled", async () => {
        // A parent that no longer lists its child leaves the child in the scene's rows with nothing
        // pointing at it. The compile walks the tree from the roots, so the row and everything under
        // it is left out without a word - the one loss an author cannot see.
        const orphan = narrationBlock("orphan", "text-orphan", "lost");
        orphan.parentId = "say";
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                say: narrationBlock("say", "text-say", "kept"),
                orphan,
            }, ["say"]),
            sceneId: "scene-1",
        });

        expect(compiled.diagnostics).toEqual([
            {
                level: "warning",
                blockId: "orphan",
                message: "This row is in neither the scene's root list nor any row's child list, so it is never compiled. Add it back to the scene or delete it.",
            },
        ]);
    });

    it("compiles an unparseable command to nothing, and says nothing about it", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                bad: {
                    id: "bad",
                    kind: "invalid",
                    parentId: null,
                    childrenIds: [],
                    payload: { source: "/show nobody" },
                } as unknown as StoryBlock,
            }, ["bad"]),
            sceneId: "scene-1",
        });

        // The row is refused by `BuildService`'s own gate and listed by `story/invalid-command`, both
        // of which an author can act on. A compile that repeats it says it again on every reload,
        // about a line they are still typing.
        expect(compiled.diagnostics).toEqual([]);
    });
});

/**
 * Which object a row acts on, once a reference can name the row that declared it.
 *
 * Two halves, and the second is why the first was worth building. A reference resolves through the
 * DECLARING row, so renaming that row carries every reference with it - which is the whole promise.
 * And a reference that resolves to nothing is now reported: `getImage` / `getText` / `getLayer` were
 * get-or-create, so `/show poster` with no `poster` anywhere built a blank Image, showed nothing and
 * said nothing. The name-only binding every older document carries still works untouched, and still
 * reports nothing on its own - the fault is the lookup coming up empty, never the fallback.
 */
describe("stage object references", () => {
    const resolveAssetUrl = async (assetId: string): Promise<string> => `nlr://${assetId}`;

    function actionBlock(id: string, payload: StoryActionPayload): StoryBlock {
        return { id, kind: "action", parentId: null, childrenIds: [], payload };
    }

    /** The rows a compile produced statements for - a row that reported instead produces none. */
    function compiledRows(compiled: { actionIdBindings: { blockId: string }[] }): string[] {
        return [...new Set(compiled.actionIdBindings.map(binding => binding.blockId))];
    }

    it("hits every kind of stage object a create row declares", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                image: actionBlock("image", { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" }),
                swap: actionBlock("swap", {
                    action: "image",
                    operation: "setSource",
                    objectName: "hero",
                    target: { kind: "image", name: "hero", label: "hero", sourceBlockId: "image" },
                    assetId: "asset-hero-night",
                }),
                text: actionBlock("text", { action: "text", operation: "create", objectName: "title", text: "Chapter One" }),
                font: actionBlock("font", {
                    action: "text",
                    operation: "setFontSize",
                    objectName: "title",
                    target: { kind: "text", name: "title", label: "title", sourceBlockId: "text" },
                    fontSize: 24,
                }),
                sound: actionBlock("sound", { action: "audio", operation: "playSound", objectName: "piano", assetId: "asset-piano" }),
                vol: actionBlock("vol", {
                    action: "audio",
                    operation: "setVolume",
                    objectName: "piano",
                    target: { name: "piano", label: "piano", sourceBlockId: "sound" },
                    volume: 0.4,
                }),
            }, ["image", "swap", "text", "font", "sound", "vol"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["swap", "font", "vol"]));
    });

    it("follows a rename of the row that declares the object", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                // The create row has been renamed since the rows below were written: their own
                // `objectName` still spells the old name, and the reference is what carries them over.
                image: actionBlock("image", { action: "image", operation: "create", objectName: "protagonist", assetId: "asset-hero" }),
                swap: actionBlock("swap", {
                    action: "image",
                    operation: "setSource",
                    objectName: "hero",
                    target: { kind: "image", name: "hero", label: "hero", sourceBlockId: "image" },
                    assetId: "asset-hero-night",
                }),
                sound: actionBlock("sound", { action: "audio", operation: "playSound", objectName: "grand-piano", assetId: "asset-piano" }),
                vol: actionBlock("vol", {
                    action: "audio",
                    operation: "setVolume",
                    objectName: "piano",
                    target: { name: "piano", label: "piano", sourceBlockId: "sound" },
                    volume: 0.4,
                }),
            }, ["image", "swap", "sound", "vol"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["swap", "vol"]));
        // The rows landed on the renamed object rather than on one conjured from their stale name.
        expect([...(compiled.sceneElements?.["scene-1"].images.keys() ?? [])]).toEqual(["protagonist"]);
        expect([...(compiled.sceneElements?.["scene-1"].sounds.keys() ?? [])]).toEqual(["grand-piano"]);
    });

    it("reports a reference that resolves to nothing, and builds nothing in its place", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: actionBlock("show", {
                    action: "image",
                    operation: "show",
                    objectName: "poster",
                    target: { kind: "image", name: "poster", label: "poster", sourceBlockId: "deleted" },
                }),
                vol: actionBlock("vol", {
                    action: "audio",
                    operation: "setVolume",
                    objectName: "piano",
                    target: { name: "piano", label: "piano", sourceBlockId: "deleted" },
                    volume: 0.4,
                }),
                fade: actionBlock("fade", {
                    action: "layer",
                    operation: "hide",
                    objectName: "foreground",
                    target: { kind: "custom", name: "foreground", sourceBlockId: "deleted" },
                }),
            }, ["show", "vol", "fade"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([
            { level: "error", blockId: "show", message: "Image “poster” is not on stage; an earlier row has to create it." },
            { level: "error", blockId: "vol", message: "Sound “piano” is not playing; an earlier sound row has to start it." },
            { level: "error", blockId: "fade", message: "This scene has no layer “foreground”." },
        ]);
        // The rows compiled to nothing at all: no statements, and no blank objects left on stage.
        expect(compiledRows(compiled)).toEqual([]);
        expect(compiled.sceneElements?.["scene-1"].images.size).toBe(0);
        expect(compiled.sceneElements?.["scene-1"].layers.size).toBe(0);
        expect(compiled.elementIdBindings).not.toContain("nl:image:scene-1:poster");
    });

    it("keeps a document written before references working, and says nothing about it", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                image: actionBlock("image", { action: "image", operation: "create", objectName: "hero", assetId: "asset-hero" }),
                show: actionBlock("show", { action: "image", operation: "show", objectName: "hero" }),
                text: actionBlock("text", { action: "text", operation: "create", objectName: "title", text: "Chapter One" }),
                retitle: actionBlock("retitle", { action: "text", operation: "setText", objectName: "title", text: "Chapter Two" }),
                sound: actionBlock("sound", { action: "audio", operation: "playSound", objectName: "piano", assetId: "asset-piano" }),
                vol: actionBlock("vol", { action: "audio", operation: "setVolume", objectName: "piano", volume: 0.4 }),
            }, ["image", "show", "text", "retitle", "sound", "vol"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["show", "retitle", "vol"]));
    });

    /**
     * A `show` row that names its own source creates what it reveals, so nothing has to have made it
     * first. The rule above it is unchanged and is what these sit against: a `show` naming a name and
     * no source is still a row addressing something that has to exist.
     */
    it("builds and reveals a picture the row names itself", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: actionBlock("show", { action: "image", operation: "show", objectName: "sunset", assetId: "asset-sunset" }),
            }, ["show"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(["show"]);
        expect([...(compiled.sceneElements?.["scene-1"].images.keys() ?? [])]).toEqual(["sunset"]);
    });

    it("lets a later row address the picture such a show row left on stage", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: actionBlock("show", { action: "image", operation: "show", objectName: "sunset", assetId: "asset-sunset" }),
                hide: actionBlock("hide", {
                    action: "image",
                    operation: "hide",
                    objectName: "sunset",
                    target: { kind: "image", name: "sunset", label: "sunset", sourceBlockId: "show" },
                }),
            }, ["show", "hide"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(["show", "hide"]);
    });

    it("lets a later row address the clip a play defined", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                play: actionBlock("play", { action: "video", operation: "play", objectName: "intro", assetId: "asset-intro", hideOnEnd: false }),
                hide: actionBlock("hide", {
                    action: "video",
                    operation: "hide",
                    objectName: "intro",
                    target: { name: "intro", label: "intro", sourceBlockId: "play" },
                }),
            }, ["play", "hide"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(["play", "hide"]);
    });

    it("still reports a show row that names neither a source nor anything on stage", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                show: actionBlock("show", { action: "image", operation: "show", objectName: "poster" }),
            }, ["show"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([
            { level: "error", blockId: "show", message: "Image “poster” is not on stage; an earlier row has to create it." },
        ]);
        expect(compiledRows(compiled)).toEqual([]);
    });

    it("routes the music channel through its built-in reference without reporting it", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                bgm: actionBlock("bgm", { action: "audio", operation: "setBgm", assetId: "asset-theme" }),
                quieter: actionBlock("quieter", {
                    action: "audio",
                    operation: "setVolume",
                    objectName: "bgm",
                    target: { builtin: "bgm", name: "bgm", label: "Background music" },
                    volume: 0.3,
                }),
            }, ["bgm", "quieter"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["quieter"]));
    });

    /**
     * The music channel outlives the scene that starts it, so a control row this compile cannot
     * account for is not the same fact as a named sound that was never started - it stays the warning
     * it has always been rather than joining the errors above.
     */
    it("leaves music with no /bgm row on its own long-standing warning", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                quieter: actionBlock("quieter", {
                    action: "audio",
                    operation: "setVolume",
                    objectName: "bgm",
                    target: { builtin: "bgm", name: "bgm", label: "Background music" },
                    volume: 0.3,
                }),
            }, ["quieter"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([
            { level: "warning", blockId: "quieter", message: "No background music is set before this row; a BGM row has to run first." },
        ]);
    });

    /**
     * The character, which was the last kind still built by get-or-create - and the most common
     * subject in a script.
     *
     * `/hide Alice` with no `/show Alice` above it conjured a portrait out of nothing and hid it: an
     * asset load, a statement on the timeline, and no scene. Both element classes a character can be
     * are covered here, because they live in different tables and only one lookup reads both.
     */
    describe("belonging to a character", () => {
        const ALICE: DevModeCharacterSummary = {
            id: "char-alice",
            name: "Alice",
            appearance: {
                kind: "preset",
                poses: [{ id: "pose-default", name: "default", assetId: "asset-alice" }],
                defaultPoseId: "pose-default",
            },
        };

        const DOLL: DevModeCharacterSummary = {
            id: "char-doll",
            name: "Doll",
            appearance: {
                kind: "puppet",
                assetId: "asset-model",
                backend: "some-runtime",
                entry: null,
                size: { width: 900, height: 1200 },
                options: {},
            },
        };

        type CharacterOperation = Extract<StoryActionPayload, { action: "character" }>["operation"];

        const characterRow = (id: string, operation: CharacterOperation, characterId: string): StoryBlock =>
            actionBlock(id, { action: "character", operation, characterId });

        async function compile(blocks: Record<string, StoryBlock>, character: DevModeCharacterSummary) {
            return compileStudioStoryToNlr({
                document: baseDocument(blocks, Object.keys(blocks)),
                sceneId: "scene-1",
                characters: [character],
                resolveAssetUrl,
            });
        }

        it("acts on the portrait the entrance put on stage", async () => {
            const compiled = await compile({
                enter: characterRow("enter", "enter", "char-alice"),
                // A `move` with no transform asks for no change and compiles to nothing, so this one
                // carries the pose that makes it a statement worth looking for below.
                move: actionBlock("move", {
                    action: "character",
                    operation: "move",
                    characterId: "char-alice",
                    transform: { to: { opacity: 1 }, durationMs: 100 },
                }),
                face: characterRow("face", "expression", "char-alice"),
                exit: characterRow("exit", "exit", "char-alice"),
            }, ALICE);

            expect(compiled.diagnostics).toEqual([]);
            expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["move", "face", "exit"]));
            // One portrait, the entrance's - not a fresh one per row.
            expect([...(compiled.sceneElements?.["scene-1"].images.keys() ?? [])]).toEqual(["char-alice"]);
        });

        it("reports a row on a character nothing brought on, and leaves no portrait behind", async () => {
            const compiled = await compile({ exit: characterRow("exit", "exit", "char-alice") }, ALICE);

            expect(compiled.diagnostics).toEqual([
                { level: "error", blockId: "exit", message: "Character “Alice” is not on stage; an earlier row has to bring it on stage." },
            ]);
            // The row that used to build a blank portrait and hide it now builds nothing at all.
            expect(compiledRows(compiled)).toEqual([]);
            expect(compiled.sceneElements?.["scene-1"].images.size).toBe(0);
            expect(compiled.elementIdBindings).not.toContain("nl:image:scene-1:char-alice");
        });

        it("reports an expression on a character nothing brought on", async () => {
            const compiled = await compile({ face: characterRow("face", "expression", "char-alice") }, ALICE);

            expect(compiled.diagnostics).toEqual([
                { level: "error", blockId: "face", message: "Character “Alice” is not on stage; an earlier row has to bring it on stage." },
            ]);
            expect(compiled.sceneElements?.["scene-1"].images.size).toBe(0);
        });

        /**
         * The shape that reads as a false alarm and is not one.
         *
         * A character row's `objectName` is the stage key, and a row without one keys on the
         * character's id - so an entrance with no stage name and a later row carrying the cast name
         * address two different objects, however plainly they name the same character. The row
         * compiles to nothing and the appearance change never happens, which is exactly what the
         * diagnostic says, and a reader who mistook this for over-strict analysis would remove the
         * one sentence pointing at the row.
         *
         * The value gets there through an editor, never through a command: nothing an author types
         * writes a character stage name for them.
         */
        it("reports a row naming the cast when the entrance keyed on the character", async () => {
            const compiled = await compile({
                enter: characterRow("enter", "enter", "char-alice"),
                face: actionBlock("face", {
                    action: "character",
                    operation: "expression",
                    characterId: "char-alice",
                    objectName: "Alice",
                }),
            }, ALICE);

            expect(compiled.diagnostics).toEqual([
                { level: "error", blockId: "face", message: "Character “Alice” is not on stage; an earlier row has to bring it on stage." },
            ]);
        });

        it("acts on the portrait when the entrance carries the same stage name", async () => {
            // The other half of the rule: a stage name is fine, it just has to be the same one on
            // both rows. This is what the shape above would have been had anything written it twice.
            const compiled = await compile({
                enter: actionBlock("enter", {
                    action: "character",
                    operation: "enter",
                    characterId: "char-alice",
                    objectName: "Alice",
                }),
                face: actionBlock("face", {
                    action: "character",
                    operation: "expression",
                    characterId: "char-alice",
                    objectName: "Alice",
                }),
            }, ALICE);

            expect(compiled.diagnostics).toEqual([]);
            expect([...(compiled.sceneElements?.["scene-1"].images.keys() ?? [])]).toEqual(["Alice"]);
        });

        /**
         * The trap the split had to avoid: a puppet character is filed in `puppets`, not in `images`,
         * so a lookup that read only the image table would report every row on an entered puppet.
         */
        it("finds an entered puppet character in the table it was filed under", async () => {
            const compiled = await compile({
                enter: characterRow("enter", "enter", "char-doll"),
                face: characterRow("face", "expression", "char-doll"),
                motion: characterRow("motion", "setMotion", "char-doll"),
                exit: characterRow("exit", "exit", "char-doll"),
            }, DOLL);

            expect(compiled.diagnostics).toEqual([]);
            expect(compiledRows(compiled)).toEqual(expect.arrayContaining(["face", "motion", "exit"]));
            expect(compiled.sceneElements?.["scene-1"].puppets.size).toBe(1);
        });

        /**
         * Reaching INSIDE a puppet nothing entered is the same fault, one layer further in: it used to
         * build the box, load the model and set a motion on an element that is never shown.
         */
        it("reports a state channel on a puppet character nothing brought on", async () => {
            const compiled = await compile({ motion: characterRow("motion", "setMotion", "char-doll") }, DOLL);

            expect(compiled.diagnostics).toEqual([
                { level: "error", blockId: "motion", message: "Character “Doll” is not on stage; an earlier row has to bring it on stage." },
            ]);
            expect(compiled.sceneElements?.["scene-1"].puppets.size).toBe(0);
        });

        /**
         * The one place a puppet is on stage with no `enter` row left to compile.
         *
         * A row-precise launch replays a stage snapshot, and the snapshot has no notion of a puppet -
         * it files every character as an image record, so the replay pre-poses this character as a
         * blank `Image` and the box itself is never restored. Reporting the rows that follow would
         * make "play from this row" the one place a puppet character cannot be driven at all.
         */
        it("keeps driving a puppet character a row-precise launch pre-posed", async () => {
            const blocks = {
                enter: characterRow("enter", "enter", "char-doll"),
                motion: characterRow("motion", "setMotion", "char-doll"),
            };
            const document = baseDocument(blocks, Object.keys(blocks));
            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                characters: [DOLL],
                resolveAssetUrl,
                launch: {
                    targetBlockId: "motion",
                    snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "motion" }),
                },
            });

            expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
            expect(compiledRows(compiled)).toContain("motion");
            expect(compiled.sceneElements?.["scene-1"].puppets.size).toBe(1);
        });

        /** The pre-posed stand-in is replaced by the box, not shown beside it. */
        it("leaves no image behind for the puppet a row-precise launch restores", async () => {
            const blocks = {
                enter: characterRow("enter", "enter", "char-doll"),
                motion: characterRow("motion", "setMotion", "char-doll"),
            };
            const document = baseDocument(blocks, Object.keys(blocks));
            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                characters: [DOLL],
                resolveAssetUrl,
                launch: {
                    targetBlockId: "motion",
                    snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "motion" }),
                },
            });

            const launchIds = compiled.elementIdBindings.filter(id => id.startsWith("nl:launch:"));
            expect(launchIds.filter(id => id.includes(":puppet:"))).toHaveLength(1);
            expect(launchIds.filter(id => id.includes(":image:"))).toEqual([]);
        });

        /**
         * `setName` addresses the `Character` record, not the portrait - it is how "？？？" becomes a
         * name mid-scene, and it is meant to work before anyone walks on.
         */
        it("says nothing about a speaker rename before the character is on stage", async () => {
            const compiled = await compile({
                rename: actionBlock("rename", { action: "character", operation: "setName", characterId: "char-alice", displayName: "Alice" }),
            }, ALICE);

            expect(compiled.diagnostics).toEqual([]);
            expect(compiledRows(compiled)).toEqual(["rename"]);
        });
    });
});

/**
 * A layered character on stage when a row-precise launch starts.
 *
 * The snapshot files every character as one image record, and the pre-pose used to build all of them
 * from the single url a preset character resolves to. An Image's src shape is fixed in its
 * constructor, so a layered character came back as a flat image that can never take a tag change -
 * and the engine's answer to a tag change aimed at one is thrown while the story is being
 * CONSTRUCTED, before a single row runs. Launching mid-scene into any scene where a layered
 * character walks on therefore took the whole player down with "Invalid src handler".
 */
describe("a layered character a row-precise launch pre-poses", () => {
    const resolveAssetUrl = async (assetId: string): Promise<string> => `nlr://${assetId}`;

    const BOB: DevModeCharacterSummary = {
        id: "char-bob",
        name: "Bob",
        appearance: {
            kind: "layered",
            canvas: { width: 100, height: 200 },
            axes: [{
                id: "mood",
                name: "Mood",
                tags: [{ id: "happy", name: "Happy" }, { id: "sad", name: "Sad" }],
                defaultTagId: "happy",
            }],
            layers: [{ id: "face", name: "Face", axisId: "mood", options: { happy: "asset-happy", sad: "asset-sad" } }],
        },
    };

    function characterBlock(id: string, payload: Extract<StoryActionPayload, { action: "character" }>): StoryBlock {
        return { id, kind: "action", parentId: null, childrenIds: [], payload };
    }

    /**
     * The stack every portrait a tag row addresses was constructed with, as the engine normalized it.
     *
     * A launch compiles the row twice - once in the pre-posed entry scene and once in the normal
     * scene, which stays in the story for jump-backs - so this reports both, and the pre-posed one is
     * the one that used to come back flat.
     */
    function portraitSrcsFor(
        compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>,
        blockId: string,
    ): ({ defaults?: string[]; slots?: unknown } | null | undefined)[] {
        // Once per action: what a row's own actions contain is bound to the row too, so the same
        // action is reached from more than one binding.
        const actions = new Set(compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .flatMap(binding => collectActionTree(binding.action, compiled.story)));
        return [...actions]
            .filter(action => action?.type === "image:setAppearance")
            .map(action => action.callee?.config?.src);
    }

    const blocks = {
        enter: characterBlock("enter", { action: "character", operation: "enter", characterId: "char-bob", tags: { mood: "happy" } }),
        sad: characterBlock("sad", { action: "character", operation: "expression", characterId: "char-bob", tags: { mood: "sad" } }),
        target: narrationBlock("target", "target-text", "Here"),
        back: characterBlock("back", { action: "character", operation: "expression", characterId: "char-bob", tags: { mood: "happy" } }),
    };

    async function compileLaunch() {
        const document = baseDocument(blocks, Object.keys(blocks));
        return compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            characters: [BOB],
            resolveAssetUrl,
            launch: {
                targetBlockId: "target",
                snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "target" }),
            },
        });
    }

    it("builds it as its whole stack, so the tail's expression rows compile", async () => {
        const compiled = await compileLaunch();

        const srcs = portraitSrcsFor(compiled, "back");
        expect(srcs).toHaveLength(2);
        // Neither portrait is a flat image: both can take the tag change the row asks for.
        expect(srcs.every(src => Boolean(src?.slots))).toBe(true);
        // The pre-posed one opens in the look the character wore at the launch row (`sad`), not in
        // its declared default - the normal scene, played from the top, starts at the default.
        expect(srcs.map(src => src?.defaults)).toEqual(expect.arrayContaining([["sad"], ["happy"]]));
        expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
    });

    it("constructs the story the launch produced", async () => {
        const compiled = await compileLaunch();

        // The engine's own check, and where this used to blow up: registering preloadable sources
        // walks every `setAppearance` and rejects one aimed at an image with no tag groups.
        expect(() => (compiled.story as unknown as { constructStory(): void }).constructStory()).not.toThrow();
    });

    it("reports the row instead of building a story that cannot be constructed", async () => {
        // The mismatch this cannot fix: an `enter` that overrode the portrait with a flat asset. The
        // rows after it ask a single image to change tags, which is exactly what the engine refuses -
        // so the compiler has to refuse it first, by the row, rather than hand over a broken story.
        const document = baseDocument({
            enter: characterBlock("enter", { action: "character", operation: "enter", characterId: "char-bob", assetId: "asset-override" }),
            sad: blocks.sad,
        }, ["enter", "sad"]);
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            characters: [BOB],
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([
            { level: "warning", blockId: "sad", message: "“Bob” is on stage as a single image, so its appearance tags cannot change here." },
        ]);
        expect(() => (compiled.story as unknown as { constructStory(): void }).constructStory()).not.toThrow();
    });
});

/**
 * A row-precise launch into a scene whose stage objects are declared inside branches.
 *
 * The snapshot walk is a RUNTIME state: it follows one path to the target row, so a condition it
 * meets on the way contributes exactly one arm. A compile's element registry is not - it is built by
 * walking every row of the scene, so an `/image create` written inside one arm registers that image
 * for the whole scene and a `/show` inside a different arm three hundred rows later finds it.
 *
 * The launch entry scene used to seed its registry from the snapshot alone, so the tail entered a
 * scene that knew only the objects the ONE path had declared, and every row addressing anything
 * declared on a different arm reported a stage object missing from a story that compiles without a
 * word when played from the top. A CG behind a wardrobe choice is the ordinary shape of it: three
 * arms create three images, and each of the dozen rows that later shows one of the other two errored
 * and compiled to nothing, so the scene played on with an empty stage.
 */
describe("stage objects declared on a branch a row-precise launch did not take", () => {
    const resolveAssetUrl = async (assetId: string): Promise<string> => `nlr://${assetId}`;

    function imageRow(id: string, parentId: string | null, payload: Extract<StoryActionPayload, { action: "image" }>): StoryBlock {
        return { id, kind: "action", parentId, childrenIds: [], payload };
    }

    function conditionBranch(id: string, parentId: string, childrenIds: string[], condition?: StoryConditionRef): StoryBlock {
        return {
            id,
            kind: "control",
            parentId,
            childrenIds,
            payload: condition
                ? { control: "conditionBranch", branch: "if", condition }
                : { control: "conditionBranch", branch: "else" },
        };
    }

    /**
     * `create` in two arms, `show` in two arms, and a launch that starts between them.
     *
     * `started` is false, so both walks take the same arm - the `else` - which is exactly the case
     * that looked fine in the editor and broke in the player: the arm the walk took declares
     * `cg-else`, and nothing at all declares the other one.
     */
    const blocks: Record<string, StoryBlock> = {
        "create-if": imageRow("create-if", "create-branch-if", {
            action: "image", operation: "create", objectName: "cg-if", assetId: "asset-if",
        }),
        "create-else": imageRow("create-else", "create-branch-else", {
            action: "image", operation: "create", objectName: "cg-else", assetId: "asset-else",
        }),
        "create-branch-if": conditionBranch("create-branch-if", "create-condition", ["create-if"], {
            kind: "variable", target: { scope: "scene", variableId: "started" }, operator: "isTrue",
        }),
        "create-branch-else": conditionBranch("create-branch-else", "create-condition", ["create-else"]),
        "create-condition": {
            id: "create-condition",
            kind: "control",
            parentId: null,
            childrenIds: ["create-branch-if", "create-branch-else"],
            payload: { control: "condition" },
        },
        target: narrationBlock("target", "target-text", "Here"),
        "show-if": imageRow("show-if", "show-branch-if", {
            action: "image",
            operation: "show",
            objectName: "cg-if",
            target: { kind: "image", name: "cg-if", sourceBlockId: "create-if" },
        }),
        "show-else": imageRow("show-else", "show-branch-else", {
            action: "image",
            operation: "show",
            objectName: "cg-else",
            target: { kind: "image", name: "cg-else", sourceBlockId: "create-else" },
        }),
        "show-branch-if": conditionBranch("show-branch-if", "show-condition", ["show-if"], {
            kind: "variable", target: { scope: "scene", variableId: "started" }, operator: "isTrue",
        }),
        "show-branch-else": conditionBranch("show-branch-else", "show-condition", ["show-else"]),
        "show-condition": {
            id: "show-condition",
            kind: "control",
            parentId: null,
            childrenIds: ["show-branch-if", "show-branch-else"],
            payload: { control: "condition" },
        },
    };

    const rootBlockIds = ["create-condition", "target", "show-condition"];

    async function compileLaunch(): Promise<Awaited<ReturnType<typeof compileStudioStoryToNlr>>> {
        const document = baseDocument(blocks, rootBlockIds);
        return compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            resolveAssetUrl,
            launch: {
                targetBlockId: "target",
                snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "target" }),
            },
        });
    }

    it("compiles the tail's rows for them instead of reporting them missing", async () => {
        const compiled = await compileLaunch();

        expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
        // Both arms compile: the row is emitted, not dropped for a stage object nothing declared.
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("show-if");
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("show-else");
    });

    /**
     * A declaration carries the source its own row gave it, and arrives hidden.
     *
     * Both halves matter. Without the source the tail's `/show` would reveal a blank element, which
     * is the same empty stage by a different route; with the entrance the launch would open on a CG
     * the player never chose.
     */
    it("carries the declaring row's source and leaves it off the stage", () => {
        const document = baseDocument(blocks, rootBlockIds);
        const snapshot = computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "target" });

        // The arm the walk took is stage state; the other arm's image is a declaration, and hidden.
        expect(snapshot.displayables.map(record => record.objectName)).toEqual(["cg-else"]);
        expect(snapshot.declarations).toEqual([
            expect.objectContaining({
                kind: "image",
                objectName: "cg-if",
                visible: false,
                source: { type: "asset", assetId: "asset-if" },
            }),
        ]);
    });

    it("constructs the story the launch produced", async () => {
        const compiled = await compileLaunch();

        expect(() => (compiled.story as unknown as { constructStory(): void }).constructStory()).not.toThrow();
    });
});

/**
 * The tail of a launch follows its jump, so nothing holds at one.
 *
 * The message belongs to the single-scene preview, which really does stop there. A launch emits the
 * jump and control leaves for the target scene - the run carries on - so the warning marked the last
 * row of every scene a launch played through with a stop that had not happened.
 */
describe("a row-precise launch that reaches a scene jump", () => {
    it("says nothing about a jump it followed", async () => {
        const blocks: Record<string, StoryBlock> = {
            target: narrationBlock("target", "target-text", "Here"),
            leave: { id: "leave", kind: "jump", parentId: null, childrenIds: [], payload: { targetSceneId: "scene-2" } },
        };
        const document = baseDocument(blocks, ["target", "leave"]);
        const compiled = await compileStudioStoryToNlr({
            document,
            sceneId: "scene-1",
            launch: {
                targetBlockId: "target",
                snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "target" }),
            },
        });

        expect(compiled.diagnostics.filter(diagnostic => diagnostic.message.includes("Playback ends here"))).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("leave");
    });
});

/**
 * `/play <clip>` - one row that builds a clip, reveals it and runs it to the end.
 *
 * A `play` used to address only a clip some earlier row declared, so a scene that opened on a
 * cutscene and named its clip on the play row itself compiled to nothing and showed the background.
 * The asset on the row is now what makes it a declaration, on the terms a `/show <clip>` already
 * declares; a `play` with no asset is the transport verb it always was.
 */
describe("a play row", () => {
    const resolveAssetUrl = async (assetId: string): Promise<string> => `nlr://${assetId}`;

    function videoRow(id: string, payload: Extract<StoryActionPayload, { action: "video" }>): StoryBlock {
        return { id, kind: "action", parentId: null, childrenIds: [], payload };
    }

    type Compiled = Awaited<ReturnType<typeof compileStudioStoryToNlr>>;

    /** The engine actions a row compiled to, in the order they were recorded. */
    function actionsOf(compiled: Compiled, blockId: string): any[] {
        return compiled.actionIdBindings
            .filter(binding => binding.blockId === blockId)
            .map(binding => binding.action as any);
    }

    function typesOf(compiled: Compiled, blockId: string): string[] {
        return actionsOf(compiled, blockId).map(action => action.type as string);
    }

    /** Every action the entry scene runs, the launch's pre-pose included. */
    function entrySceneActions(compiled: Compiled): any[] {
        (compiled.story as unknown as { constructStory(): void }).constructStory();
        const scene = compiled.scene as unknown as {
            getAllChildren: (story: unknown, root: unknown, options: { allowFutureScene: boolean }) => any[];
            getSceneRoot: () => unknown;
        };
        return scene.getAllChildren(compiled.story, scene.getSceneRoot(), { allowFutureScene: false });
    }

    const playOwn = videoRow("play", { action: "video", operation: "play", objectName: "festival", assetId: "asset-festival" });
    const leave: StoryBlock = { id: "leave", kind: "jump", parentId: null, childrenIds: [], payload: { targetSceneId: "scene-2" } };

    /** What a row's `video:hide` was asked to do: the fade options it carries, if any. */
    function hideOptionsOf(compiled: Compiled, blockId: string): unknown {
        const hide = actionsOf(compiled, blockId).find(action => action.type === "video:hide");
        return hide?.contentNode.getContent()[0];
    }

    /** The play with some of its payload restated. */
    function playOwnWith(extra: Partial<Extract<StoryActionPayload, { action: "video" }>>): StoryBlock {
        return videoRow("play", { ...(playOwn.payload as Extract<StoryActionPayload, { action: "video" }>), ...extra });
    }

    it("builds the clip, reveals it, runs it and clears it away, as one statement the story waits on", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwn, leave }, ["play", "leave"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        const types = typesOf(compiled, "play");
        // Revealed first: the engine's `play` shows nothing, so a clip played without the reveal is
        // heard and not seen. Hidden after the run: a clip left there holds its last frame over the
        // scene the `/jump` after it goes to. All of it in one `control:do`, the last thing recorded.
        expect(types[0]).toBe("video:show");
        expect(types.indexOf("video:hide")).toBeGreaterThan(types.lastIndexOf("video:play"));
        expect(types[types.length - 1]).toBe("control:do");
        expect(hideOptionsOf(compiled, "play")).toEqual({ duration: 250 });
        const clip = compiled.sceneElements?.["scene-1"]?.videos.get("festival");
        expect(clip).toBeDefined();
        expect(actionsOf(compiled, "play").filter(action => action.type.startsWith("video:")).every(action => action.callee === clip)).toBe(true);
        expect((clip as unknown as { config: { src: string } }).config.src).toBe("nlr://asset-festival");
    });

    it("lets the player end a clip the story waits on, by racing it against a click", async () => {
        // A click or a skip settles `waitForClick`; whichever ends first ends the race, and `stop`
        // then settles the clip's own wait so the hide runs. A click left over from the line before
        // is drained first, and auto-forward plays the clip out (the condition).
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwn }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });
        const types = typesOf(compiled, "play");
        expect(types.filter(type => type === "control:waitForClick")).toHaveLength(2);
        expect(types.filter(type => type === "control:any")).toHaveLength(2);
        expect(types).toContain("video:stop");
        expect(types).toContain("condition:action");
    });

    it("moves on at once when the row does not wait, and still clears the clip away", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwnWith({ waitForEnd: false }) }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        // Nothing listens for the player: the clicks that advance the lines over the clip are theirs.
        expect(typesOf(compiled, "play")).toEqual(["video:show", "video:play", "video:hide", "control:doAsync"]);
        expect(hideOptionsOf(compiled, "play")).toEqual({ duration: 250 });
    });

    it("keeps the clip on stage when the row says so", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwnWith({ hideOnEnd: false }) }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(typesOf(compiled, "play")).not.toContain("video:hide");
    });

    it("clears the clip away with the fade the row states, and cuts on none", async () => {
        const fade = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwnWith({ durationMs: 1200 }) }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });
        expect(hideOptionsOf(fade, "play")).toEqual({ duration: 1200 });

        const cut = await compileStudioStoryToNlr({
            document: baseDocument({ play: playOwnWith({ durationMs: 0 }) }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });
        expect(typesOf(cut, "play")).toContain("video:hide");
        // No options is the engine's instant hide - the call it has always made.
        expect(hideOptionsOf(cut, "play")).toBeUndefined();
    });

    it("fades a hide row out over the time it states, and cuts without one", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                play: playOwnWith({ hideOnEnd: false }),
                fade: videoRow("fade", { action: "video", operation: "hide", objectName: "festival", durationMs: 400 }),
                cut: videoRow("cut", { action: "video", operation: "hide", objectName: "festival" }),
            }, ["play", "fade", "cut"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(hideOptionsOf(compiled, "fade")).toEqual({ duration: 400 });
        expect(typesOf(compiled, "cut")).toEqual(["video:hide"]);
        expect(hideOptionsOf(compiled, "cut")).toBeUndefined();
    });

    it("plays the clip an earlier play defined again, and builds no second one", async () => {
        // The first play of a name stands: a later play of the same file runs that clip again, and a
        // later play of a different file runs it too - lint's `story/stage-object-duplicate` says so.
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                first: videoRow("first", { action: "video", operation: "play", objectName: "festival", assetId: "asset-first" }),
                again: videoRow("again", { action: "video", operation: "play", objectName: "festival", assetId: "asset-first" }),
                other: videoRow("other", { action: "video", operation: "play", objectName: "festival", assetId: "asset-second" }),
            }, ["first", "again", "other"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        const clip = compiled.sceneElements?.["scene-1"]?.videos.get("festival");
        for (const row of ["again", "other"]) {
            expect(actionsOf(compiled, row).filter(action => action.type.startsWith("video:")).every(action => action.callee === clip)).toBe(true);
        }
        expect((clip as unknown as { config: { src: string } }).config.src).toBe("nlr://asset-first");
        expect(compiled.sceneElements?.["scene-1"]?.videos.size).toBe(1);
    });

    it("reports a play with no file, and compiles it to nothing", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ play: videoRow("play", { action: "video", operation: "play", objectName: "festival" }) }, ["play"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });
        expect(compiled.diagnostics).toEqual([{ level: "warning", blockId: "play", message: "Video “festival” has no asset." }]);
        expect(actionsOf(compiled, "play")).toEqual([]);
    });

    it("lets the rows after a play that moves on pause, stop and hide the clip it defined", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                play: playOwnWith({ waitForEnd: false }),
                pause: videoRow("pause", { action: "video", operation: "pause", objectName: "festival" }),
                stop: videoRow("stop", {
                    action: "video",
                    operation: "stop",
                    objectName: "festival",
                    target: { name: "festival", label: "festival", sourceBlockId: "play" },
                }),
                hide: videoRow("hide", { action: "video", operation: "hide", objectName: "festival" }),
            }, ["play", "pause", "stop", "hide"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        const clip = compiled.sceneElements?.["scene-1"]?.videos.get("festival");
        for (const [row, type] of [["pause", "video:pause"], ["stop", "video:stop"], ["hide", "video:hide"]] as const) {
            expect(typesOf(compiled, row)).toEqual([type]);
            expect(actionsOf(compiled, row)[0].callee).toBe(clip);
        }
    });

    it("is one branch of a parallel group, not one branch per step", async () => {
        // A parallel group hands the engine one branch per statement of its body. Three statements
        // there would reveal, run and hide the clip all at once.
        const group: StoryBlock = {
            id: "group", kind: "control", parentId: null, childrenIds: ["play", "line"],
            payload: { control: "parallel", mode: "all" },
        };
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                group,
                play: { ...playOwn, parentId: "group" },
                line: { ...narrationBlock("line", "line-text", "Meanwhile."), parentId: "group" },
            }, ["group"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        const all = actionsOf(compiled, "group").find(action => action.type === "control:all");
        expect(all.contentNode.getContent()[0]).toHaveLength(2);
    });

    it("hands the warm order the clip it builds, waiting or not, so it buffers from the start of the scene", async () => {
        // The plan names the element, and only the element that buffered can be the one that plays.
        for (const play of [playOwn, playOwnWith({ waitForEnd: false })]) {
            const compiled = await compileStudioStoryToNlr({
                document: baseDocument({ play, leave }, ["play", "leave"]),
                sceneId: "scene-1",
                resolveAssetUrl,
                collectWarmOrder: true,
            });

            expect(compiled.sceneWarmOrder?.["scene-1"]?.byBlock["play"]).toEqual([{
                type: "video",
                url: "nlr://asset-festival",
                assetId: "asset-festival",
                video: compiled.sceneElements?.["scene-1"]?.videos.get("festival"),
            }]);
        }
    });

    describe("in a row-precise launch", () => {
        // The play row keeps its clip here, so the tail's `/hide` has a clip on stage to hide. The
        // default - a play that clears its clip away - is the describe block after this one.
        const blocks: Record<string, StoryBlock> = {
            line: narrationBlock("line", "line-text", "The lights go down."),
            play: playOwnWith({ hideOnEnd: false }),
            after: narrationBlock("after", "after-text", "The lights come up."),
            hide: videoRow("hide", { action: "video", operation: "hide", objectName: "festival" }),
        };
        const rootBlockIds = ["line", "play", "after", "hide"];

        async function compileLaunch(targetBlockId: string): Promise<Compiled> {
            const document = baseDocument(blocks, rootBlockIds);
            return compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                resolveAssetUrl,
                launch: {
                    targetBlockId,
                    snapshot: computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId }),
                },
            });
        }

        it("plays the clip from the play row itself", async () => {
            const compiled = await compileLaunch("play");

            expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
            const types = entrySceneActions(compiled).map(action => action.type);
            expect(types).toEqual(expect.arrayContaining(["video:show", "video:play"]));
            // Nothing staged ahead of the row: the walk stopped before it, so the clip arrives with it.
            expect(types).not.toContain("video:preload");
        });

        it("puts the clip back on stage for a launch after it, so a later hide has something to hide", async () => {
            const compiled = await compileLaunch("after");

            expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
            const actions = entrySceneActions(compiled);
            const preload = actions.find(action => action.type === "video:preload");
            const hide = actions.find(action => action.type === "video:hide");
            expect(preload).toBeDefined();
            expect(hide?.callee).toBe(preload?.callee);
            // It ran to its end before the launch row, a frame the launch cannot reproduce, so it is
            // staged and not revealed.
            expect(actions.filter(action => action.type === "video:show")).toEqual([]);
            expect(() => (compiled.story as unknown as { constructStory(): void }).constructStory()).not.toThrow();
        });

        it("records where the walk left the clip, and registers the ones it never reached", () => {
            const document = baseDocument(blocks, rootBlockIds);
            expect(computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "after" }).videos).toEqual([{
                objectName: "festival",
                sourceBlockId: "play",
                assetId: "asset-festival",
                staged: true,
            }]);
            expect(computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "line" }).videos).toEqual([{
                objectName: "festival",
                sourceBlockId: "play",
                assetId: "asset-festival",
                staged: false,
            }]);
        });
    });

    describe("in a row-precise launch after a play that cleared its clip away", () => {
        it("leaves nothing of the clip on the stage", async () => {
            const document = baseDocument({
                play: playOwn,
                after: narrationBlock("after", "after-text", "The lights come up."),
            }, ["play", "after"]);
            const snapshot = computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "after" });
            expect(snapshot.videos).toEqual([{
                objectName: "festival",
                sourceBlockId: "play",
                assetId: "asset-festival",
                staged: false,
            }]);

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                resolveAssetUrl,
                launch: { targetBlockId: "after", snapshot },
            });
            expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
            const types = entrySceneActions(compiled).map(action => action.type as string);
            expect(types.filter(type => type.startsWith("video:"))).toEqual([]);
        });
    });

    describe("in a row-precise launch after a play that did not wait", () => {
        it("does not put the clip back, even one the play would have kept", async () => {
            // Where the clip stood at the launch row - mid-run, ended, gone - is not something the
            // walk can know, so the launch starts with no clip on the stage at all.
            const document = baseDocument({
                play: playOwnWith({ waitForEnd: false, hideOnEnd: false }),
                after: narrationBlock("after", "after-text", "The lights come up."),
            }, ["play", "after"]);
            const snapshot = computeStoryStageSnapshot({ document, sceneId: "scene-1", targetBlockId: "after" });
            expect(snapshot.videos).toEqual([{
                objectName: "festival",
                sourceBlockId: "play",
                assetId: "asset-festival",
                staged: false,
            }]);

            const compiled = await compileStudioStoryToNlr({
                document,
                sceneId: "scene-1",
                resolveAssetUrl,
                launch: { targetBlockId: "after", snapshot },
            });
            expect(compiled.diagnostics.filter(diagnostic => diagnostic.level === "error")).toEqual([]);
            const types = entrySceneActions(compiled).map(action => action.type as string);
            expect(types.filter(type => type.startsWith("video:"))).toEqual([]);
        });
    });
});

/**
 * `/quit` — the row that says this playthrough is over.
 *
 * The same two acts an `/ending` performs, minus the one that makes an ending an ending: it tells
 * the host where to land the player and truncates the list that holds it, and it records nothing.
 */
describe("quit", () => {
    function quitBlock(id: string, surfaceId: string): StoryBlock {
        return { id, kind: "control", parentId: null, childrenIds: [], payload: { control: "quit", surfaceId } };
    }

    it("tells the host which page to land on", async () => {
        const landed: string[] = [];
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({ leave: quitBlock("leave", "surface-map") }, ["leave"]),
            sceneId: "scene-1",
            onQuitToPage: surfaceId => landed.push(surfaceId),
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(compiled.actionIdBindings.map(binding => binding.blockId)).toContain("leave");
        // Nothing has run yet: the statement carries the call, it does not make it at compile time.
        expect(landed).toEqual([]);
    });

    it("drops the rows after it in the same list", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                leave: quitBlock("leave", "surface-map"),
                after: narrationBlock("after", "text-after", "Never played"),
            }, ["leave", "after"]),
            sceneId: "scene-1",
            onQuitToPage: () => undefined,
        });

        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).toContain("leave");
        expect(boundBlocks).not.toContain("after");
    });

    it("emits nothing for a row with no page, and nothing for a host that cannot land the player", async () => {
        // A quit with nowhere to go would take the story away and leave the player on a frame with
        // nothing to touch; `story/quit-page-missing` is what says so in the editor.
        const unset = await compileStudioStoryToNlr({
            document: baseDocument({ leave: quitBlock("leave", "  ") }, ["leave"]),
            sceneId: "scene-1",
            onQuitToPage: () => undefined,
        });
        expect(unset.actionIdBindings.map(binding => binding.blockId)).not.toContain("leave");

        const noHost = await compileStudioStoryToNlr({
            document: baseDocument({ leave: quitBlock("leave", "surface-map") }, ["leave"]),
            sceneId: "scene-1",
        });
        expect(noHost.diagnostics).toEqual([]);
        expect(noHost.actionIdBindings.map(binding => binding.blockId)).not.toContain("leave");
    });

    it("lets the scene carry on past a disabled one", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: baseDocument({
                leave: { ...quitBlock("leave", "surface-map"), disabled: true },
                after: narrationBlock("after", "text-after", "Still played"),
            }, ["leave", "after"]),
            sceneId: "scene-1",
            onQuitToPage: () => undefined,
        });

        const boundBlocks = compiled.actionIdBindings.map(binding => binding.blockId);
        expect(boundBlocks).not.toContain("leave");
        expect(boundBlocks).toContain("after");
    });
});

/**
 * What the warm order says the stage mounts when a scene starts.
 *
 * The engine initialises every image a scene uses at the top of the scene, hidden, with the source it
 * was built with. Planning a character's look only by the row that first shows it left it to idle
 * time while the page was already fetching it, and a scene entry reported its own characters as
 * shown before they were warmed.
 */
describe("the images a scene mounts on entry", () => {
    const resolveAssetUrl = async (assetId: string): Promise<string> => `nlr://${assetId}`;

    const ANNA: DevModeCharacterSummary = {
        id: "char-anna",
        name: "Anna",
        appearance: {
            kind: "layered",
            canvas: { width: 100, height: 200 },
            axes: [{
                id: "mood",
                name: "Mood",
                tags: [{ id: "calm", name: "Calm" }, { id: "cross", name: "Cross" }],
                defaultTagId: "calm",
            }],
            layers: [
                { id: "body", name: "Body", axisId: null, assetId: "asset-body" },
                { id: "face", name: "Face", axisId: "mood", options: { calm: "asset-calm", cross: "asset-cross" } },
            ],
        },
    };

    /** Thirteen lines of narration, then Anna walks on - far past any look-ahead window. */
    function lateEntrance(): StoryDocument {
        const blocks: Record<string, StoryBlock> = {};
        for (let index = 0; index < 13; index++) {
            blocks[`line-${index}`] = narrationBlock(`line-${index}`, `text-${index}`, `Line ${index}`);
        }
        blocks.enter = {
            id: "enter", kind: "action", parentId: null, childrenIds: [],
            payload: { action: "character", operation: "enter", characterId: "char-anna", tags: { mood: "calm" } },
        };
        return baseDocument(blocks);
    }

    async function compileLateEntrance() {
        return compileStudioStoryToNlr({
            document: lateEntrance(),
            sceneId: "scene-1",
            characters: [ANNA],
            resolveAssetUrl,
            collectWarmOrder: true,
        });
    }

    it("lists the look a late character is built with, and only that look", async () => {
        const order = (await compileLateEntrance()).sceneWarmOrder?.["scene-1"];

        expect(order?.onEntry).toEqual(["nlr://asset-body", "nlr://asset-calm"]);
        // The other expression is what a later row switches to, and it stays with that row.
        expect(order?.onEntry).not.toContain("nlr://asset-cross");
        expect(order?.byBlock.enter?.map(resource => resource.url)).toContain("nlr://asset-cross");
        // Each named by the asset it resolved from - the layer's own option, not the character.
        expect(order?.byBlock.enter?.find(resource => resource.url === "nlr://asset-cross")?.assetId).toBe("asset-cross");
    });

    it("says where the entrance is the way the story editor counts rows", async () => {
        const order = (await compileLateEntrance()).sceneWarmOrder?.["scene-1"];

        // The fixture's scene opens with its declaration rows, which the editor counts like any other.
        const scene = lateEntrance().scenes["scene-1"];
        expect(order?.rows.enter).toBe(scene.rootBlockIds.indexOf("enter") + 1);
        expect(order?.rows.enter).toBeGreaterThan(13);
        expect(order?.sceneName).toBe(scene.name);
    });
});
