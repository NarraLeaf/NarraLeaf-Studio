import { describe, expect, it, vi } from "vitest";
import { DevTools } from "narraleaf-react";
import { STORY_DOCUMENT_SCHEMA_VERSION, type StoryBlock, type StoryDocument } from "@shared/types/story";
import { STORY_INLINE_IMAGE_WORD_TEXT } from "@shared/utils/storyInlineImage";
import { compileStudioStoryToNlr, isSilentStoryLine } from "./storyCompiler";
import { INLINE_IMAGE_RENDERER_ID, type InlineImageRenderData } from "./inlineImageWord";

function document(blocks: Record<string, StoryBlock>, roots = Object.keys(blocks)): StoryDocument {
    return {
        schemaVersion: STORY_DOCUMENT_SCHEMA_VERSION,
        id: "story-1",
        name: "Story",
        chapters: [{ id: "chapter-1", name: "Chapter", sceneIds: ["scene-1"] }],
        scenes: {
            "scene-1": {
                id: "scene-1",
                name: "Scene 1",
                runtimeName: "Scene 1",
                rootBlockIds: roots,
                blocks,
            },
        },
    } as unknown as StoryDocument;
}

function narration(id: string, text: Record<string, unknown>): StoryBlock {
    return {
        id,
        kind: "nodeAction",
        parentId: null,
        childrenIds: [],
        payload: { action: "narration", text: { textId: `text-${id}`, role: "narration", value: "", ...text } },
    } as unknown as StoryBlock;
}

function sentenceOf(compiled: Awaited<ReturnType<typeof compileStudioStoryToNlr>>, blockId: string): any {
    const binding = compiled.actionIdBindings.find(entry => entry.blockId === blockId);
    expect(binding, `binding for ${blockId}`).toBeTruthy();
    const content = (binding!.action as any).contentNode?.getContent?.();
    const sentence = Array.isArray(content) ? content.find((item: any) => item?.text) : content;
    expect(sentence?.text, `sentence for ${blockId}`).toBeTruthy();
    return sentence;
}

function imageWords(sentence: any): any[] {
    return (sentence.text as any[]).filter(word => word?.config?.render === INLINE_IMAGE_RENDERER_ID);
}

describe("inline image compilation", () => {
    it("compiles an image run into a custom engine word with the resolved URL", async () => {
        const resolveAssetUrl = vi.fn(async (assetId: string) => `nlr://${assetId}`);
        const compiled = await compileStudioStoryToNlr({
            document: document({
                say: narration("say", {
                    value: "AB",
                    rich: [
                        { text: "A" },
                        { image: { assetId: "img-star", alt: "star", heightEm: 1.8 } },
                        { text: "B" },
                    ],
                }),
            }),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        expect(resolveAssetUrl).toHaveBeenCalledWith("img-star", "image");
        const sentence = sentenceOf(compiled, "say");
        const words = imageWords(sentence);
        expect(words).toHaveLength(1);
        expect(words[0].text).toBe(STORY_INLINE_IMAGE_WORD_TEXT);
        expect(words[0].config.data).toEqual({
            src: "nlr://img-star",
            assetId: "img-star",
            alt: "star",
            heightEm: 1.8,
        } satisfies InlineImageRenderData);
        expect(sentence.text.map((word: any) => (typeof word?.text === "string" ? word.text : "")).join(""))
            .toBe(`A${STORY_INLINE_IMAGE_WORD_TEXT}B`);
    });

    it("falls back to the image's alt text and reports a diagnostic when the asset is missing", async () => {
        const compiled = await compileStudioStoryToNlr({
            document: document({
                say: narration("say", {
                    value: "",
                    rich: [{ image: { assetId: "img-missing", alt: "missing star" } }],
                }),
            }),
            sceneId: "scene-1",
            resolveAssetUrl: async () => null,
        });

        expect(compiled.diagnostics.some(diagnostic => diagnostic.blockId === "say")).toBe(true);
        const sentence = sentenceOf(compiled, "say");
        expect(imageWords(sentence)).toHaveLength(0);
        expect(sentence.text.map((word: any) => (typeof word?.text === "string" ? word.text : "")).join(""))
            .toBe("missing star");
    });

    it("does not treat an image-only line as silent", () => {
        expect(isSilentStoryLine({
            textId: "t",
            role: "narration",
            value: "",
            rich: [{ image: { assetId: "img-star" } }],
        })).toBe(false);
        expect(isSilentStoryLine({
            textId: "t",
            role: "narration",
            value: "",
            rich: [{ image: { assetId: "  " } }],
        })).toBe(true);
    });

    it("carries an inline image through a translation that moves its run tag", async () => {
        let locale = "en";
        const compiled = await compileStudioStoryToNlr({
            document: document({
                say: narration("say", {
                    value: "A",
                    rich: [
                        { text: "A" },
                        { image: { assetId: "img-star", alt: "star" } },
                    ],
                }),
            }),
            sceneId: "scene-1",
            resolveAssetUrl: async assetId => `nlr://${assetId}`,
            localization: {
                sourceLocale: "zh-CN",
                locales: [{ code: "zh-CN", displayName: "简体中文" }, { code: "en", displayName: "English" }],
                tables: { en: { "text-say": "‹1/›Moved" } },
                getLocale: () => locale,
            },
        });
        expect(compiled.diagnostics).toEqual([]);
        const sentence = sentenceOf(compiled, "say");
        const parts = (sentence.text as any[])[0].text({}) as any[];
        expect(parts).toHaveLength(2);
        expect(parts[0].config.render).toBe(INLINE_IMAGE_RENDERER_ID);
        expect(parts[0].config.data.src).toBe("nlr://img-star");
        expect(typeof parts[1] === "string" ? parts[1] : parts[1]?.text).toBe("Moved");

        locale = "zh-CN";
        const sourceWords = (sentence.text as any[])[0].text({}) as any[];
        expect(typeof sourceWords[0] === "string" ? sourceWords[0] : sourceWords[0]?.text).toBe("A");
        expect(sourceWords[1].config.render).toBe(INLINE_IMAGE_RENDERER_ID);
    });

    it("compiles images in a choice prompt and choice options", async () => {
        const blocks: Record<string, StoryBlock> = {
            choice: {
                id: "choice",
                kind: "nodeAction",
                parentId: null,
                childrenIds: ["option"],
                payload: {
                    action: "choice",
                    prompt: {
                        textId: "text-prompt",
                        role: "choicePrompt",
                        value: "",
                        rich: [{ image: { assetId: "img-prompt" } }],
                    },
                },
            } as unknown as StoryBlock,
            option: {
                id: "option",
                kind: "nodeAction",
                parentId: "choice",
                childrenIds: [],
                payload: {
                    action: "choiceOption",
                    text: {
                        textId: "text-option",
                        role: "choiceText",
                        value: "",
                        rich: [{ image: { assetId: "img-option" } }],
                    },
                },
            } as unknown as StoryBlock,
        };
        const resolveAssetUrl = vi.fn(async (assetId: string) => `nlr://${assetId}`);
        const compiled = await compileStudioStoryToNlr({
            document: document(blocks, ["choice"]),
            sceneId: "scene-1",
            resolveAssetUrl,
        });

        expect(compiled.diagnostics).toEqual([]);
        const scene = compiled.scene as any;
        const actions = ((scene.actions as unknown[]) ?? []).flatMap(function flatten(statement: any): any[] {
            if (Array.isArray(statement)) {
                return statement.flatMap(flatten);
            }
            if (typeof statement?.getActions === "function") {
                return DevTools.chainToActions(statement).flat(Number.POSITIVE_INFINITY).flatMap(flatten);
            }
            return statement ? [statement] : [];
        });
        const menu = actions.find(action => action?.type === "menu:action")?.contentNode?.getContent?.();
        expect(menu, "menu content on the scene").toBeTruthy();
        expect(resolveAssetUrl).toHaveBeenCalledWith("img-prompt", "image");
        expect(resolveAssetUrl).toHaveBeenCalledWith("img-option", "image");
        expect(imageWords(menu.prompt)[0].config.data).toMatchObject({ src: "nlr://img-prompt" });
        expect(imageWords(menu.choices[0].prompt)[0].config.data).toMatchObject({ src: "nlr://img-option" });
    });
});
