import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

/**
 * The canvases are too bound to workspace services to mount in a unit test, so read the JSX
 * directly: every React Flow instance on a large or read-only graph must opt into viewport culling.
 */
const CANVASES = [
    ["BlueprintFlowCanvas", "modules/blueprint-lite/flow/BlueprintFlowCanvas.tsx"],
    ["SceneFlowCanvas", "modules/story-flow/SceneFlowCanvas.tsx"],
    ["PageOverviewFlow", "modules/page-overview/PageOverviewFlow.tsx"],
    ["BlueprintTemplatePreview", "modules/blueprint-lite/components/BlueprintTemplatePreview.tsx"],
    ["BlueprintReadonlyGraphView", "../dev-mode/components/debugger/BlueprintReadonlyGraphView.tsx"],
] as const;

function reactFlowAttributeNames(filePath: string): string[][] {
    const source = readFileSync(filePath, "utf8");
    const sourceFile = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const attributes: string[][] = [];
    const visit = (node: ts.Node) => {
        if (
            (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) &&
            node.tagName.getText(sourceFile) === "ReactFlow"
        ) {
            attributes.push(
                node.attributes.properties
                    .filter(ts.isJsxAttribute)
                    .map(attribute => attribute.name.getText(sourceFile)),
            );
        }
        ts.forEachChild(node, visit);
    };
    visit(sourceFile);
    return attributes;
}

describe("large React Flow canvases render only visible elements", () => {
    it.each(CANVASES)("%s passes onlyRenderVisibleElements", (_name, relativePath) => {
        const flows = reactFlowAttributeNames(path.resolve(HERE, relativePath));
        expect(flows.length).toBeGreaterThan(0);
        expect(flows.every(attributes => attributes.includes("onlyRenderVisibleElements"))).toBe(true);
    });
});
