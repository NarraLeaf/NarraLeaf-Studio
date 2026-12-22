import type { TranslationKey } from "@shared/i18n/catalog";
import type { BlueprintGraphIr, BlueprintGraphNode } from "@shared/types/blueprint/document";
import {
    BLUEPRINT_NODE_TYPE_FN_HEAD,
    BLUEPRINT_NODE_TYPE_FUNCTION_ENTRY,
    BLUEPRINT_NODE_TYPE_GAME_IS_DLC_INSTALLED,
    BLUEPRINT_NODE_TYPE_GAME_SAVE_WRITE,
    BLUEPRINT_NODE_TYPE_GAME_START_STORY,
    BLUEPRINT_NODE_PARAM_FIELD,
    BLUEPRINT_NODE_TYPE_FRAME_GET_PARAM,
    BLUEPRINT_NODE_TYPE_LIST_GET_ITEM_FIELD,
    isBlueprintEventDispatchHeadType,
    isStoryActionCallHeadType,
    BLUEPRINT_NODE_TYPE_LITERAL,
    BLUEPRINT_NODE_TYPE_LITERAL_STRING,
    BLUEPRINT_NODE_TYPE_DATA_MEMO,
    BLUEPRINT_NODE_TYPE_DATA_JSON_MAKE_ARRAY,
    BLUEPRINT_NODE_TYPE_DATA_RETURN_VALUE,
    BLUEPRINT_NODE_TYPE_STRING_CONCAT,
    BLUEPRINT_NODE_TYPE_STRING_FORMAT,
    BLUEPRINT_NODE_TYPE_STRING_TO_STRING,
    BLUEPRINT_NODE_TYPE_STRING_INSERT,
    BLUEPRINT_NODE_TYPE_STRING_TRIM,
    BLUEPRINT_NODE_TYPE_STRING_TRIM_START,
    BLUEPRINT_NODE_TYPE_STRING_TRIM_END,
} from "@shared/types/blueprint/graph";
import type { BlueprintNodeEditorCatalogEntry } from "../../ui-editor/blueprint-nodes/types";
import { blueprintNodeRegistry } from "../../ui-editor/blueprint-nodes/BlueprintNodeRegistry";
import { registerCoreBlueprintNodes } from "../../ui-editor/blueprint-nodes/registerCoreBlueprintNodes";
import {
    collectProjectElementIds,
    listBlueprintElementRefSites,
} from "../../workspace/services/ui-editor/blueprint/elementRefSites";
import {
    collectExecReachableNodeIds,
    listBlueprintFnCallSites,
    resolveBlueprintFnCallTarget,
} from "../../workspace/services/ui-editor/blueprint/fnCatalog";
import { listStoryEndings } from "@shared/types/story";
import { getActiveSaveSchemaFields } from "@shared/saves/saveSchemaRegistry";
import { saveSchemaPinId } from "../../ui-editor/blueprint-nodes/effectivePins";
import {
    blueprintNodeDisplayName,
    listUnwiredRequiredInputPins,
} from "../../ui-editor/blueprint-nodes/requiredInputPins";
import {
    collectLiveBlueprintGraphNodeIds,
    // The same set the graph editor uses to decide whether a graph has a head at all: two answers
    // to "where does this graph start" would put a warning on graphs the editor calls complete.
    isBlueprintGraphEntryNode,
} from "../../workspace/services/ui-editor/blueprint/graphLiveness";
import { blueprintGraphJumpTarget, blueprintNodeJumpTarget, listBlueprintGraphSites, type BlueprintGraphSite } from "../blueprintSites";
import { createAssetNameDescriber } from "../../workspace/services/references/assetNameCatalog";
import { extractStoryVariableWrites, findAssetNameGaps } from "../../workspace/services/references/assetNameGaps";
import { assetNameGapMessage } from "../../workspace/services/references/assetNameGapText";
import { assetNameGapTarget } from "../../workspace/services/references/referenceModel";
import {
    analyzeBlueprintStructTypes,
    buildBlueprintStructTypeContext,
    pageSurfaceIdOf,
    type BlueprintNodeStructTypes,
} from "../../workspace/services/ui-editor/blueprint/graphStructTypeInference";
import { getUIPageParams } from "@shared/types/ui-editor/pageParams";
import { blueprintStructNameParam } from "../../ui-editor/blueprint-nodes/structTypeLabels";
import { blueprintLabelKey, blueprintNodeTitleKey } from "@/apps/workspace/modules/blueprint-lite/blueprintNodeI18n";
import { anchorComponentId, anchorElementId } from "@shared/blueprint/ownerShape";
import { UI_TEXT_SITES, uiTextHasWords } from "@shared/types/ui-editor/textSource";
import { clipLiteral } from "../clipLiteral";
import type { LintContext } from "../context";
import type { LintFinding, LintLocation, LintRule } from "../types";

/**
 * `blueprint` - graphs that cannot do what they say.
 *
 * The graph editor already validates the blueprint it has open, thoroughly
 * (`graphValidation.ts`, some twenty checks). What it cannot do is answer a question about the
 * *project*: an author who deletes a page never opens the four graphs that navigate to it, so a
 * dead `Go Page` is invisible in the editor, absent from the lint report, waved through by the
 * build, and finally found by a player pressing the button.
 *
 * These rules are that sweep. They are deliberately **not** a project-wide re-run of the editor's
 * validator: that validator renders its messages with `translate()` at the point it finds a
 * problem, and a lint rule may not build prose (see `LintFinding.messageKey` - the locale belongs
 * to whoever renders the report, not to a rule running inside a build). It also needs state only an
 * open editor has - the widget element behind a `widgetMain` blueprint, the runtime event catalogue,
 * the variable registry - and run without those it would report a healthy project by the dozen. The
 * two therefore overlap in spirit and not in code, and this file stays narrow on purpose: only
 * defects that (a) the editor cannot see because they are about something outside the blueprint, or
 * (b) are worth finding without opening every graph one at a time.
 *
 * Where a rule here asks a question the validator also asks, it calls **the same function the
 * validator calls** rather than the validator (`blueprint/fn-target-missing` and
 * `resolveBlueprintFnCallTarget` are the case to copy). Sharing the judgement and not the prose is
 * the only arrangement in which the canvas and the report cannot disagree about one node.
 *
 * Three facts every rule here obeys:
 *
 *  - **The corpus is `listBlueprintGraphSites`**, shared with `network/fetch-disallowed` and
 *    through it with the build's network gate. A blueprint no owner record points at is dead data
 *    and is not swept; see that module for why.
 *  - **A param is only read when nothing is wired to the pin of the same name.** Half of these
 *    dropdowns sit on nodes that also expose the value as a data input (`Get Text` has both a `key`
 *    param and a `key` pin), and when the pin is connected the param is not what runs. Reporting it
 *    would be a false positive on a graph that is entirely correct.
 *  - **A rule reports the head of a broken chain, not every node in it.** An abandoned twelve-node
 *    draft is one problem; twelve warnings for it is how a lint report stops being read.
 */

// ---------------------------------------------------------------------------
// blueprint/reference-missing
// ---------------------------------------------------------------------------

/** What kind of thing a dangling id was supposed to name; picks the sentence. */
type BlueprintReferenceKind =
    | "surface" | "story" | "scene" | "choice" | "ending" | "character" | "textKey" | "dlc"
    | "inputAction";

/**
 * Select params whose options are project entities, keyed by the `dynamicOptionsSource` the node
 * card fills them from. The source id is the node's own declaration of "these options come from the
 * project", so reading it is how this rule covers a node nobody thought about when writing it.
 */
export const REFERENCE_KIND_BY_OPTIONS_SOURCE: Readonly<Record<string, BlueprintReferenceKind>> = {
    surfaces: "surface",
    // Page targets for a Frame: the same surface ids, filtered by what the frame may show. Lint
    // only asks whether the surface still exists - "exists but is not a legal frame target" is a
    // different fault and the graph editor already reports it.
    frameTargetSurfaces: "surface",
    stories: "story",
    storyScenes: "scene",
    storyChoiceOptions: "choice",
    storyEndings: "ending",
    characters: "character",
    localizationKeys: "textKey",
    // A DLC an author deleted leaves every `Is DLC Installed` that named it answering false
    // forever, so the entrance behind it is never drawn again and nothing else says why.
    dlc: "dlc",
    // The action vocabulary is one table for the whole project, so this is checkable here in a way
    // the surface-scoped and list-scoped sources below are not. An `On Action` head naming a
    // deleted action is silent twice over: nothing raises that name any more, and the head looks
    // exactly like one that is simply waiting for its gesture.
    inputActions: "inputAction",
};

/**
 * Option sources this rule knowingly does not check, each for a reason.
 *
 * Exported and asserted against the built-in node catalogue by `blueprint.test.ts`: a node added
 * later with a source that is in neither table fails that test rather than being silently skipped.
 * A reference check that quietly covers less than it looks like it covers is the worst outcome
 * available here - it reports zero findings and reads as a clean project.
 */
export const UNCHECKED_OPTIONS_SOURCES: ReadonlySet<string> = new Set([
    // Not checked *by this rule*: resolving a fn ref takes the calling blueprint's owner, which the
    // option-source sweep above does not have, and the answer is not a set membership test.
    // `blueprint/fn-target-missing` below asks it properly, through the same resolver the graph
    // editor uses for `fn.call_target_not_found`.
    "callableFns",
    // Scoped to the component that owns the blueprint, not to the project.
    "componentParams",
    // Scoped to one surface's element tree, not to the project - so the option list a node is
    // filled from cannot answer whether a value in it is still good. `blueprint/element-ref-missing`
    // below asks the question the other way round, against every element the project has, which is
    // the only form of it that does not report a graph binding to a widget on another page.
    "elements",
    // `AudioTrackService.resolveTrack` falls back to a channel, so a stale track id moves a sound
    // onto another bus rather than breaking it. That is a quieter problem than this rule's other
    // members and does not belong at their severity.
    "audioTracks",
    // The same tracks, for `Play Sound`; the same reasoning.
    "soundTracks",
    // And for `Play Page Music`, whose empty choice is the Music track.
    "musicTracks",
    // Scoped to whichever list the node targets, not to the project: a field id is only meaningful
    // against one shape, and the set of all shapes would call every id in the project valid.
    // `ui/list-item-field-missing` asks the question against the right shape.
    "listItemFields",
    // The same, for Get Field: its fields are those of the one struct it reads, and
    // `blueprint/field-missing` asks against that struct.
    "structFields",
    // Scoped to the page that owns the blueprint; `blueprint/page-param-missing` asks against it.
    "pageParams",
]);

const REFERENCE_MESSAGE_KEY: Readonly<Record<BlueprintReferenceKind, TranslationKey>> = {
    surface: "lint.rule.blueprintReferenceMissing.messageSurface" as TranslationKey,
    story: "lint.rule.blueprintReferenceMissing.messageStory" as TranslationKey,
    scene: "lint.rule.blueprintReferenceMissing.messageScene" as TranslationKey,
    choice: "lint.rule.blueprintReferenceMissing.messageChoice" as TranslationKey,
    ending: "lint.rule.blueprintReferenceMissing.messageEnding" as TranslationKey,
    character: "lint.rule.blueprintReferenceMissing.messageCharacter" as TranslationKey,
    textKey: "lint.rule.blueprintReferenceMissing.messageTextKey" as TranslationKey,
    dlc: "lint.rule.blueprintReferenceMissing.messageDlc" as TranslationKey,
    inputAction: "lint.rule.blueprintReferenceMissing.messageInputAction" as TranslationKey,
};

/**
 * The ids a reference of each kind may resolve against.
 *
 * A kind is **absent** rather than empty when the project could not be read for it: an empty set
 * would make every reference of that kind dangling, which is how a rule turns one unreadable
 * document into a hundred findings against graphs that are fine. `storiesComplete` carries the same
 * distinction for stories that `assetIndex.complete` carries for assets, and for the same reason.
 */
type BlueprintReferenceUniverse = Partial<Record<BlueprintReferenceKind, ReadonlySet<string>>>;

function buildReferenceUniverse(ctx: LintContext): BlueprintReferenceUniverse {
    const universe: BlueprintReferenceUniverse = {
        character: new Set(ctx.characters.map(character => character.id)),
        // Always present, unlike the documents below: the registry is absent-is-empty by
        // construction, so "this project ships no DLC" and "the list could not be read" are not two
        // states this can be in.
        dlc: new Set(ctx.dlcs.map(dlc => dlc.id)),
    };
    if (ctx.uiDocument) {
        universe.surface = new Set(
            ctx.uiDocument.surfaces.filter(surface => surface.kind === "appSurface").map(surface => surface.id),
        );
        // Keyed by the table's key, which is the identity a graph stores - the same reading
        // `normalizeUIInputActionLibrary` takes.
        universe.inputAction = new Set(Object.keys(ctx.uiDocument.actions ?? {}));
    }
    if (ctx.storiesComplete) {
        const stories = new Set<string>();
        const scenes = new Set<string>();
        const choices = new Set<string>();
        const endings = new Set<string>();
        for (const entry of ctx.stories) {
            stories.add(entry.id);
            for (const scene of Object.values(entry.document.scenes)) {
                if (!scene) {
                    continue;
                }
                scenes.add(scene.id);
                for (const block of Object.values(scene.blocks)) {
                    // The same identity the Story -> Scene -> Option picker writes: an option's row
                    // id, so rewriting the option's text does not unpoint a graph.
                    if (block?.kind === "nodeAction" && block.payload.action === "choiceOption") {
                        choices.add(block.id);
                    }
                }
            }
            // Through the scan rather than the block table, so an ending inside a disabled container
            // is absent here exactly as it is absent from the build - a node pointing at one asks a
            // question no playthrough can ever answer yes to.
            for (const ending of listStoryEndings(entry.document)) {
                endings.add(ending.endingId);
            }
        }
        universe.story = stories;
        universe.scene = scenes;
        universe.choice = choices;
        universe.ending = endings;
    }
    if (ctx.localizationKeys) {
        // Only the names here: this rule asks whether a key exists, never what it says.
        universe.textKey = new Set(ctx.localizationKeys.keys());
    }
    return universe;
}

/** Ports on each node that an edge terminates at - a wired pin overrides the param beside it. */
function collectWiredInputPorts(ir: BlueprintGraphIr): ReadonlyMap<string, ReadonlySet<string>> {
    const wired = new Map<string, Set<string>>();
    for (const edge of ir.edges ?? []) {
        const ports = wired.get(edge.to.nodeId) ?? new Set<string>();
        ports.add(edge.to.port);
        wired.set(edge.to.nodeId, ports);
    }
    return wired;
}

function catalogEntry(node: BlueprintGraphNode): BlueprintNodeEditorCatalogEntry {
    return blueprintNodeRegistry.resolveCatalogEntryForNode(node.type, node.params);
}

function blueprintLocation(site: BlueprintGraphSite, nodeId: string): LintLocation {
    return {
        kind: "blueprint",
        blueprintId: site.blueprintId,
        blueprintName: site.blueprintName,
        graphId: site.graphId,
        nodeId,
    };
}

function runReferenceMissing(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const universe = buildReferenceUniverse(ctx);
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const wired = collectWiredInputPorts(site.ir);
        for (const node of Object.values(site.ir.nodes ?? {})) {
            for (const param of catalogEntry(node).inspectorParams ?? []) {
                const source = param.dynamicOptionsSource;
                const kind = source ? REFERENCE_KIND_BY_OPTIONS_SOURCE[source] : undefined;
                const known = kind ? universe[kind] : undefined;
                if (!kind || !known || wired.get(node.id)?.has(param.key)) {
                    continue;
                }
                // An unset dropdown is an unfinished node, not a broken reference: it is visible in
                // the editor as an empty select, and the node reports it at run time in its own
                // words. Only a value that names something is judged against what exists.
                const value = String(node.params?.[param.key] ?? "").trim();
                if (!value || known.has(value)) {
                    continue;
                }
                findings.push({
                    ruleId: "blueprint/reference-missing",
                    messageKey: REFERENCE_MESSAGE_KEY[kind],
                    location: blueprintLocation(site, node.id),
                    target: blueprintNodeJumpTarget(site, node.id),
                });
            }
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/element-ref-missing
// ---------------------------------------------------------------------------

/**
 * A graph bound to a widget the project does not have.
 *
 * Three node types write a widget down: the element literal and the two element event heads. A
 * binding whose element is gone does nothing at all and says nothing about it - an `On Element
 * Click` head that will never fire, a `Get Element` that throws the first time it runs - and the
 * canvas draws the graph exactly as it draws a working one.
 *
 * It arises two ways and the report is the same for both: a widget deleted while graphs still named
 * it, and a fragment copied out of another project, where every element id is a UUID that project
 * minted (`graphForeignPaste`). The id is kept rather than blanked, so the author is left with the
 * one fact that fixes it.
 *
 * **The universe is every element the project has, not the ones on any single page.** A widget id is
 * unique across the document, and the two narrower questions are both wrong here: the option list a
 * node's picker is filled from holds one surface's elements, so a graph legitimately naming a widget
 * on another page would be reported, and a set built from `document.elements` alone omits every
 * component definition's own tree, so every binding inside a component's blueprint would be. Both
 * are rules that fire on correct graphs, which is worse than not asking.
 *
 * Which surface a reference names is not judged either. An element that exists under a surface id
 * that has since changed is a stale wire rather than a missing widget - a different sentence, and
 * one that would send the author looking for a widget still visible on the page.
 */
function runElementRefMissing(ctx: LintContext): LintFinding[] {
    const document = ctx.uiDocument;
    if (!document) {
        return [];
    }
    const known = collectProjectElementIds(document);
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        for (const { nodeId, ref } of listBlueprintElementRefSites(site.ir)) {
            if (known.has(ref.elementId)) {
                continue;
            }
            findings.push({
                ruleId: "blueprint/element-ref-missing",
                messageKey: "lint.rule.blueprintElementRefMissing.message" as TranslationKey,
                location: blueprintLocation(site, nodeId),
                target: blueprintNodeJumpTarget(site, nodeId),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/fn-target-missing
// ---------------------------------------------------------------------------

/**
 * A `Call Fn` whose function is not there.
 *
 * A call stores its target as `fn:<blueprintId>:<headNodeId>` and nothing else, so it survives the
 * disappearance of what it names perfectly intact: the card still draws, still carries its pins,
 * still sits in the middle of a working chain. What it does at run time is nothing. It arises the
 * two ways every dangling reference does - a function deleted while calls still named it, and a
 * fragment pasted from another project, where both halves of the ref are ids that project minted
 * (`graphForeignPaste` counts exactly these on the way in).
 *
 * **The judgement is `resolveBlueprintFnCallTarget`, which is also what the graph editor calls.**
 * That matters more here than in the sibling rules, because "resolvable" is not a set membership
 * test: a fn is visible to a caller according to the *calling* blueprint's owner, so the same ref
 * is good on one surface and dead on the next. Asking the shared resolver is what keeps this report
 * and the editor's `fn.call_target_not_found` from disagreeing about one node - the whole reason
 * the rule exists is that until now only the editor asked at all, and only for the graph it had
 * open.
 *
 * Only event graphs are swept, and nothing is lost by it: `Call Fn` declares `graphKinds:
 * ["event"]`, so an event graph is the only place one can be placed and the only place the editor
 * judges one. A call found anywhere else is a node in a context that forbids it, which is a
 * different sentence the editor already says.
 *
 * A call with no target picked is not reported. That is an unfinished node - an empty select the
 * author can see - and the editor says so in those words; this rule is about a call that names
 * something.
 */
function runFnTargetMissing(ctx: LintContext): LintFinding[] {
    const document = ctx.blueprintDocument;
    if (!document) {
        return [];
    }
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(document)) {
        if (site.graphKind !== "event") {
            continue;
        }
        for (const call of listBlueprintFnCallSites(site.ir)) {
            if (resolveBlueprintFnCallTarget(document, call.fnRef, site.owner)) {
                continue;
            }
            // The name the card prints, never the ref: a ref is two ids, and an id in a report is a
            // word nobody can search a project for. A call stored without a snapshot has no name at
            // all, and the sentence that omits it says more than one that prints a UUID.
            findings.push({
                ruleId: "blueprint/fn-target-missing",
                messageKey: (call.name
                    ? "lint.rule.blueprintFnTargetMissing.messageNamed"
                    : "lint.rule.blueprintFnTargetMissing.message") as TranslationKey,
                ...(call.name ? { messageParams: { name: call.name } } : {}),
                location: blueprintLocation(site, call.nodeId),
                target: blueprintNodeJumpTarget(site, call.nodeId),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/unreachable-node and blueprint/empty-event
// ---------------------------------------------------------------------------

function execPortIds(entry: BlueprintNodeEditorCatalogEntry, kind: "input" | "output"): ReadonlySet<string> {
    return new Set(entry.pins.filter(pin => pin.kind === kind && pin.semantic === "exec").map(pin => pin.id));
}

function hasOutgoingExecEdge(ir: BlueprintGraphIr, node: BlueprintGraphNode): boolean {
    const outputs = execPortIds(catalogEntry(node), "output");
    return (ir.edges ?? []).some(edge => edge.from.nodeId === node.id && outputs.has(edge.from.port));
}

/**
 * Nodes that never run: no entry point in their own graph reaches them along exec edges.
 *
 * Only nodes with an exec input are candidates. A pure data node is not supposed to be exec-reachable
 * - it is pulled by whoever reads its output - so treating one as unreachable would report every
 * literal and every getter in the project.
 *
 * Only the head of an unreachable chain is reported: a node with an incoming exec edge from another
 * unreachable node is a consequence of that one, not a separate problem. A closed cycle of
 * unreachable nodes therefore reports nothing, which is a deliberate trade - it takes a loop wired
 * back into itself with no way in, and the alternative is a rule that reports the same abandoned
 * draft a dozen times.
 */
function runUnreachableNode(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        // Macros have no defined entry point (nothing populates the record yet, and whoever makes
        // them real decides what starts one), so "unreachable" has no meaning in one.
        if (site.graphKind === "macro") {
            continue;
        }
        const nodes = site.ir.nodes ?? {};
        const entries = Object.values(nodes).filter(isBlueprintGraphEntryNode);
        // A graph with no entry point at all does not run *anything*; calling each of its nodes
        // unreachable would say the one problem once per node. The graph editor reports the graph.
        if (entries.length === 0) {
            continue;
        }
        const reachable = new Set<string>();
        for (const entry of entries) {
            for (const nodeId of collectExecReachableNodeIds(site.ir, entry.id)) {
                reachable.add(nodeId);
            }
        }
        for (const node of Object.values(nodes)) {
            if (reachable.has(node.id)) {
                continue;
            }
            const entry = catalogEntry(node);
            if (entry.role === "comment") {
                continue;
            }
            const execInputs = execPortIds(entry, "input");
            if (execInputs.size === 0) {
                continue;
            }
            const fedByAnotherUnreachableNode = (site.ir.edges ?? []).some(
                edge =>
                    edge.to.nodeId === node.id &&
                    execInputs.has(edge.to.port) &&
                    nodes[edge.from.nodeId] !== undefined &&
                    !reachable.has(edge.from.nodeId),
            );
            if (fedByAnotherUnreachableNode) {
                continue;
            }
            findings.push({
                ruleId: "blueprint/unreachable-node",
                messageKey: "lint.rule.blueprintUnreachableNode.message" as TranslationKey,
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

/**
 * An event layer that exists and does nothing - no nodes, or a head with nothing wired to its exec
 * output.
 *
 * Event layers are not created for you: a new blueprint has none, and one exists because an author
 * made it. That is what keeps this from firing across a healthy project, and it is why the finding
 * is worth an `info` - somebody wired a button to a handler and then left the handler empty.
 *
 * A graph with nodes but no head is left alone. It is a different sentence ("nothing can start
 * this") and the graph editor already says it in those words.
 */
function runEmptyEvent(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        if (site.graphKind !== "event") {
            continue;
        }
        const nodes = Object.values(site.ir.nodes ?? {});
        const entries = nodes.filter(isBlueprintGraphEntryNode);
        const runsNothing =
            nodes.length === 0 ||
            (entries.length > 0 && !entries.some(entry => hasOutgoingExecEdge(site.ir, entry)));
        if (!runsNothing) {
            continue;
        }
        findings.push({
            ruleId: "blueprint/empty-event",
            messageKey: "lint.rule.blueprintEmptyEvent.message" as TranslationKey,
            location: {
                kind: "blueprint",
                blueprintId: site.blueprintId,
                blueprintName: site.blueprintName,
                graphId: site.graphId,
            },
            // The head that runs nothing, or - a layer with no nodes at all - the layer itself.
            target: entries[0] ? blueprintNodeJumpTarget(site, entries[0].id) : blueprintGraphJumpTarget(site),
        });
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/dlc-entrance-unguarded
// ---------------------------------------------------------------------------

/**
 * A `Start Story` into a DLC's story, in a graph that never asks whether the DLC is here.
 *
 * The base build does not carry a DLC's story, so the entrance is a button that fails when a player
 * who has not bought it presses it - and the author cannot see that on their own machine, because
 * Dev Mode carries every story the project has. This is the one fault in the DLC seam that is
 * invisible from the inside.
 *
 * **Per graph, and a warning.** Guarding it somewhere else is legitimate - a menu can hide the whole
 * row before this graph ever runs - so a rule that could only see one graph must not refuse a build
 * over what it cannot see. What it can say is that nothing in reach asks the question.
 *
 * The guard is `Is DLC Installed` and deliberately not the Steam plugin's `Owns DLC`: ownership can
 * only be asked of a storefront that is running, and content gated on it disappears for an offline
 * player. See the node's own comment.
 */
function runDlcEntranceUnguarded(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const dlcByStory = new Map<string, string>();
    for (const story of ctx.stories) {
        if (story.dlcId) {
            dlcByStory.set(story.id, story.dlcId);
        }
    }
    if (dlcByStory.size === 0) {
        return [];
    }

    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const nodes = Object.values(site.ir.nodes ?? {});
        const wired = collectWiredInputPorts(site.ir);
        const guarded = new Set(
            nodes
                .filter(node => node.type === BLUEPRINT_NODE_TYPE_GAME_IS_DLC_INSTALLED)
                .map(node => String(node.params?.dlcId ?? "").trim()),
        );
        for (const node of nodes) {
            if (node.type !== BLUEPRINT_NODE_TYPE_GAME_START_STORY || wired.get(node.id)?.has("storyId")) {
                continue;
            }
            // The picked value only. A wired Story Id pin is a story this rule cannot name, and
            // guessing would report a graph that is fine - the same reading `planSceneDrop` takes.
            const storyId = String(node.params?.storyId ?? "").trim();
            const dlcId = storyId ? dlcByStory.get(storyId) : undefined;
            if (!dlcId || guarded.has(dlcId)) {
                continue;
            }
            findings.push({
                ruleId: "blueprint/dlc-entrance-unguarded",
                messageKey: "lint.rule.blueprintDlcEntranceUnguarded.message" as TranslationKey,
                location: {
                    kind: "blueprint",
                    blueprintId: site.blueprintId,
                    blueprintName: site.blueprintName,
                    graphId: site.graphId,
                    nodeId: node.id,
                },
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/save-field-empty
// ---------------------------------------------------------------------------

/**
 * A `Save Game` that will run with a declared save field left empty.
 *
 * The read side is what makes this an error rather than a hint. `Get Save Metadata` publishes every
 * declared field as an output that always has a value, and a save screen is built on that promise.
 * A write that skipped a pin does not break at the write - it breaks weeks later, on a player's
 * machine, as a slot whose chapter name is the default instead of the chapter they were in. Nothing
 * at runtime can tell that apart from a save legitimately written before the field existed.
 *
 * A pin counts as filled when an edge feeds it or the card carries a value for it. An empty inline
 * literal counts: an author who typed nothing into a string field chose the empty string, and a rule
 * that argued with that would fire on a save slot deliberately left unnamed.
 *
 * Only nodes that will actually run are reported. In a graph with entry points that means
 * exec-reachable; in one without - a macro, whose entry is whoever invokes it - it means something
 * is wired into its exec input. An abandoned draft with nothing leading to it is already
 * `blueprint/unreachable-node`, and saying it twice helps nobody.
 */
function runSaveFieldEmpty(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const fields = getActiveSaveSchemaFields();
    if (fields.length === 0) {
        return [];
    }
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const nodes = site.ir.nodes ?? {};
        const saveNodes = Object.values(nodes).filter(node => node.type === BLUEPRINT_NODE_TYPE_GAME_SAVE_WRITE);
        if (saveNodes.length === 0) {
            continue;
        }
        const entries = Object.values(nodes).filter(isBlueprintGraphEntryNode);
        const reachable = new Set<string>();
        for (const entry of entries) {
            for (const nodeId of collectExecReachableNodeIds(site.ir, entry.id)) {
                reachable.add(nodeId);
            }
        }
        for (const node of saveNodes) {
            const willRun = entries.length > 0
                ? reachable.has(node.id)
                : (site.ir.edges ?? []).some(edge => edge.to.nodeId === node.id && edge.to.port === "in");
            if (!willRun) {
                continue;
            }
            const params = node.params ?? {};
            for (const field of fields) {
                const pinId = saveSchemaPinId(field.id);
                const wired = (site.ir.edges ?? []).some(
                    edge => edge.to.nodeId === node.id && edge.to.port === pinId,
                );
                if (wired || Object.prototype.hasOwnProperty.call(params, pinId)) {
                    continue;
                }
                findings.push({
                    ruleId: "blueprint/save-field-empty",
                    messageKey: "lint.rule.blueprintSaveFieldEmpty.message" as TranslationKey,
                    messageParams: { field: field.name },
                    location: blueprintLocation(site, node.id),
                    target: blueprintNodeJumpTarget(site, node.id),
                });
            }
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/start-scene-foreign
// ---------------------------------------------------------------------------

/**
 * A `Start Game` whose scene belongs to a story other than the one it names.
 *
 * The two dropdowns are filled from different lists - every story, and every scene in the project -
 * so a pair that does not go together is one click away and looks exactly like a pair that does.
 * Scene names repeat across stories by design ("Prologue", "The corridor"), which is precisely when
 * the wrong one gets picked.
 *
 * Nothing catches it anywhere else. Both ids exist, so `blueprint/reference-missing` is satisfied;
 * the graph validator only sees two strings. What happens instead is at run time, in the shipped
 * game, when the player presses the button: the launch cannot find that scene in that story and
 * throws, and the game stops on a crash screen. An error, therefore - it is a control that is
 * guaranteed to break the game, and a build must refuse it.
 *
 * A wired pin is not judged: a story id computed at run time can legitimately name any scene, and a
 * rule that argued with that would fire on a working title screen. Nor is a pair where either id
 * names nothing at all - that is `blueprint/reference-missing`'s finding, and saying it twice sends
 * the author to the same node with two different explanations.
 */
function runStartSceneForeign(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    if (!ctx.storiesComplete) {
        return [];
    }
    /** Which story holds each scene, so "in another story" can be said as a name. */
    const storyBySceneId = new Map<string, { id: string; name: string }>();
    const storyById = new Map<string, { id: string; name: string }>();
    for (const entry of ctx.stories) {
        const story = { id: entry.id, name: entry.name || entry.id };
        storyById.set(entry.id, story);
        for (const scene of Object.values(entry.document.scenes)) {
            if (scene) {
                storyBySceneId.set(scene.id, story);
            }
        }
    }
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const wired = collectWiredInputPorts(site.ir);
        for (const node of Object.values(site.ir.nodes ?? {})) {
            if (node.type !== BLUEPRINT_NODE_TYPE_GAME_START_STORY) {
                continue;
            }
            const ports = wired.get(node.id);
            if (ports?.has("storyId") || ports?.has("sceneId")) {
                continue;
            }
            const storyId = String(node.params?.storyId ?? "").trim();
            const sceneId = String(node.params?.sceneId ?? "").trim();
            if (!storyId || !sceneId) {
                continue;
            }
            const named = storyById.get(storyId);
            const owner = storyBySceneId.get(sceneId);
            // Either id naming nothing is a dangling reference, which has its own rule.
            if (!named || !owner || owner.id === storyId) {
                continue;
            }
            findings.push({
                ruleId: "blueprint/start-scene-foreign",
                messageKey: "lint.rule.blueprintStartSceneForeign.message" as TranslationKey,
                messageParams: { story: named.name, owner: owner.name },
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/assembled-asset-name
// ---------------------------------------------------------------------------

/**
 * An asset picked by a name the game puts together while it runs.
 *
 * A package carries every library asset whose name is written down somewhere in the project, so an
 * asset named only by a string assembled at run time - a Concat, a Format, what the player typed -
 * is missing from it, and what should show it shows nothing. The build refuses such a project; this
 * is the same judgement, reported where the author can see it without starting a build.
 *
 * The judgement is `findAssetNameGaps`, the one the reference index, the canvas and the build read,
 * and the sentence is the one they print (`assetNameGapMessage`). It follows a value through the
 * whole project - variables a story row writes, list rows another graph sets - so it reads the
 * interface and the stories as well as the graphs.
 *
 * An error, because what ships is not what the author sees in Dev Mode, which carries the whole
 * library - so there the picture shows.
 */
function runAssembledAssetName(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    const gaps = findAssetNameGaps({
        blueprintDocument: ctx.blueprintDocument,
        uiDocument: ctx.uiDocument,
        storyWrites: ctx.stories.flatMap(story => extractStoryVariableWrites(story.document, story.name)),
    }, createAssetNameDescriber(blueprintNodeRegistry));
    for (const gap of gaps) {
        const message = assetNameGapMessage(gap);
        const sink = gap.sink;
        const location: LintLocation = sink.kind === "pin"
            ? {
                kind: "blueprint",
                blueprintId: sink.blueprintId,
                blueprintName: sink.blueprintName,
                graphId: sink.graphId,
                nodeId: sink.nodeId,
            }
            : sink.surfaceId && sink.surfaceName
                ? { kind: "surface", surfaceId: sink.surfaceId, surfaceName: sink.surfaceName, elementId: sink.elementId, elementName: sink.elementName }
                : sink.componentId && sink.componentName
                    ? { kind: "component", componentId: sink.componentId, componentName: sink.componentName, elementId: sink.elementId, elementName: sink.elementName }
                    : { kind: "project" };
        const target = assetNameGapTarget(gap);
        findings.push({
            ruleId: "blueprint/assembled-asset-name",
            messageKey: message.key,
            messageParams: message.params,
            messageParamKeys: message.paramKeys,
            location,
            ...(target ? { target } : {}),
        });
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/value-text-untranslated
// ---------------------------------------------------------------------------

/** The props a value blueprint gives words to: a text's own words, a button's label. */
const VALUE_TEXT_PROPS: ReadonlySet<string> = new Set(
    UI_TEXT_SITES.filter(site => site.valueBinding === "offered").map(site => site.textProp),
);

/** The nodes whose output is made of the words typed into them, or wired to them. */
const WORD_CARRYING_NODE_TYPES: ReadonlySet<string> = new Set([
    BLUEPRINT_NODE_TYPE_LITERAL,
    BLUEPRINT_NODE_TYPE_LITERAL_STRING,
    BLUEPRINT_NODE_TYPE_DATA_MEMO,
    BLUEPRINT_NODE_TYPE_DATA_JSON_MAKE_ARRAY,
    BLUEPRINT_NODE_TYPE_STRING_CONCAT,
    BLUEPRINT_NODE_TYPE_STRING_FORMAT,
    BLUEPRINT_NODE_TYPE_STRING_TO_STRING,
    BLUEPRINT_NODE_TYPE_STRING_INSERT,
    BLUEPRINT_NODE_TYPE_STRING_TRIM,
    BLUEPRINT_NODE_TYPE_STRING_TRIM_START,
    BLUEPRINT_NODE_TYPE_STRING_TRIM_END,
]);

/**
 * The first words typed into a graph that reach what it returns, and the node they are typed on.
 *
 * Walked back from each Return Value that will run, and only through nodes that hand their words on:
 * a string compared with a variable, or naming a key to look up, is not something the player reads.
 */
function firstReturnedWords(site: BlueprintGraphSite): { nodeId: string; words: string } | null {
    const nodes = site.ir.nodes ?? {};
    const live = collectLiveBlueprintGraphNodeIds(site.ir);
    const seen = new Set<string>();
    const queue: { nodeId: string; port?: string }[] = Object.values(nodes)
        .filter(node => node.type === BLUEPRINT_NODE_TYPE_DATA_RETURN_VALUE && live.has(node.id))
        .map(node => ({ nodeId: node.id, port: "value" }));
    for (let head = 0; head < queue.length; head += 1) {
        const { nodeId, port } = queue[head];
        const node = nodes[nodeId];
        const incoming = (site.ir.edges ?? []).filter(edge => edge.to.nodeId === nodeId);
        const wired = new Set(incoming.map(edge => edge.to.port));
        for (const [name, value] of Object.entries(node?.params ?? {})) {
            if ((port === undefined || name === port) && !wired.has(name) && typeof value === "string" && uiTextHasWords(value)) {
                return { nodeId, words: value };
            }
        }
        for (const edge of incoming) {
            const from = nodes[edge.from.nodeId];
            if (from && !seen.has(from.id) && WORD_CARRYING_NODE_TYPES.has(from.type) && (port === undefined || edge.to.port === port)) {
                seen.add(from.id);
                queue.push({ nodeId: from.id });
            }
        }
    }
    return null;
}

/**
 * Words typed into the graph that gives a widget its text, in a project that has a second language.
 *
 * The widget's own words have a row in the translation table; words inside a value blueprint have
 * none, so they read the same in every language and nothing on the way there says so. Information,
 * once per blueprint, and silent with one language, as `ui/list-text-untranslated` is about a list's
 * own rows: the words are shown as written, which is what the author wrote.
 */
function runValueTextUntranslated(ctx: LintContext): LintFinding[] {
    const localization = ctx.localization;
    if (!localization?.targetLocales.some(locale => locale && locale !== localization.sourceLocale)) {
        return [];
    }
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        if (site.owner?.kind !== "widgetValue" || !VALUE_TEXT_PROPS.has(site.owner.propPath)) {
            continue;
        }
        const found = firstReturnedWords(site);
        if (found) {
            findings.push({
                ruleId: "blueprint/value-text-untranslated",
                messageKey: "lint.rule.blueprintValueTextUntranslated.message" as TranslationKey,
                messageParams: { text: clipLiteral(found.words) },
                location: blueprintLocation(site, found.nodeId),
                target: blueprintNodeJumpTarget(site, found.nodeId),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/required-input-unwired
// ---------------------------------------------------------------------------

/**
 * A node that will run with one of its required inputs left empty.
 *
 * The commonest form of "my button does nothing". `Set Text` with no Element still runs: the pin
 * resolves to `undefined`, the node writes to nothing, and no error is raised anywhere. Nothing in
 * the project could see it before this - the graph editor only checked an unwired Return Value, and
 * the shipped game said nothing at all.
 *
 * Which pins count is `listUnwiredRequiredInputPins`' answer, the same one the graph editor's
 * validator and the running game ask, so the canvas marker, this row and the Dev Mode issue cannot
 * disagree about which pin is missing. It reads the node's own definition: a pin that legitimately
 * runs without a value is declared `optional` there.
 *
 * A warning rather than an error. The node runs and the game keeps going - what is lost is the one
 * effect this node was placed for - so it is not the "the build ships something other than what was
 * written" standing that `blueprint/unknown-node` and the dangling references have.
 *
 * Only nodes something will actually ask to work, for the reason `blueprint/save-field-empty`
 * restricts itself the same way: an unfinished draft is already `blueprint/unreachable-node`.
 *
 * The node and pin are named by the catalogue keys the canvas draws them with. A rule may not build
 * prose, so it hands the keys on to whoever renders the finding.
 */
function runRequiredInputUnwired(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const wired = collectWiredInputPorts(site.ir);
        const live = collectLiveBlueprintGraphNodeIds(site.ir);
        for (const node of Object.values(site.ir.nodes ?? {})) {
            if (!live.has(node.id)) {
                continue;
            }
            const ports = wired.get(node.id);
            const titleKey = blueprintNodeTitleKey(blueprintNodeDisplayName(node.type));
            for (const pin of listUnwiredRequiredInputPins(node.type, node.params, pinId => ports?.has(pinId) === true)) {
                const pinKey = blueprintLabelKey(pin.label);
                findings.push({
                    ruleId: "blueprint/required-input-unwired",
                    messageKey: "lint.rule.blueprintRequiredInputUnwired.message" as TranslationKey,
                    messageParams: { node: blueprintNodeDisplayName(node.type), pin: pin.label },
                    messageParamKeys: {
                        ...(titleKey ? { node: titleKey } : {}),
                        ...(pinKey ? { pin: pinKey } : {}),
                    },
                    location: blueprintLocation(site, node.id),
                    target: blueprintNodeJumpTarget(site, node.id),
                });
            }
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/field-missing
// ---------------------------------------------------------------------------

/**
 * A node that names a field the value it reads does not have.
 *
 * Two nodes name fields: Get Field, by the field's id, and the array nodes keyed by a field, by its
 * key. Either reads nothing when the name is not in the shape - an empty value, an empty filter - and
 * neither says so at run time. That was the failure an untyped key always had, and what typing these
 * pins makes visible: once the shape is known (`graphStructTypeInference.ts`, the pass the canvas
 * types its pins with), a name outside it is a finding rather than a value that happens to be empty.
 *
 * Only where the shape is known. A key into an array whose items nobody declared is the author's own
 * business, and reporting it would be guessing.
 *
 * A warning: the game runs, and what is lost is the value the node was placed to read.
 */
function runFieldMissing(ctx: LintContext): LintFinding[] {
    const findings: LintFinding[] = [];
    for (const { site, typed, live } of listTypedBlueprintGraphSites(ctx)) {
        for (const [nodeId, info] of typed) {
            const node = site.ir.nodes?.[nodeId];
            if (!node || !live.has(nodeId) || !info.struct) {
                continue;
            }
            const named = missingFieldName(node, info);
            if (!named) {
                continue;
            }
            const titleKey = blueprintNodeTitleKey(blueprintNodeDisplayName(node.type));
            const struct = blueprintStructNameParam(info.structId);
            findings.push({
                ruleId: "blueprint/field-missing",
                messageKey: "lint.rule.blueprintFieldMissing.message" as TranslationKey,
                messageParams: { node: blueprintNodeDisplayName(node.type), struct: struct.value, field: named },
                messageParamKeys: {
                    ...(titleKey ? { node: titleKey } : {}),
                    ...(struct.key ? { struct: struct.key } : {}),
                },
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

/**
 * Every graph with the types the editor works out for it, and the nodes in it that will run.
 *
 * The one pass the struct rules share, so what they report is judged against the pins the canvas
 * draws (`graphStructTypeInference.ts`). Graphs with nothing typed in them are skipped.
 */
function listTypedBlueprintGraphSites(ctx: LintContext): {
    site: ReturnType<typeof listBlueprintGraphSites>[number];
    typed: Map<string, BlueprintNodeStructTypes>;
    live: ReadonlySet<string>;
}[] {
    registerCoreBlueprintNodes();
    const out: ReturnType<typeof listTypedBlueprintGraphSites> = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        // A blueprint document written by hand can carry a graph with no owner; it has no row either.
        const elementId = site.owner ? anchorElementId(site.owner) : null;
        const typed = analyzeBlueprintStructTypes(
            site.ir,
            buildBlueprintStructTypeContext({
                uiDocument: ctx.uiDocument,
                widgetElement: elementId ? ctx.uiDocument?.elements[elementId] : null,
                owner: site.owner,
                isComponentDefinitionGraph: site.owner ? anchorComponentId(site.owner) !== null : false,
            }),
        );
        if (typed.size > 0) {
            out.push({ site, typed, live: collectLiveBlueprintGraphNodeIds(site.ir) });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// blueprint/list-shape-mismatch
// ---------------------------------------------------------------------------

/**
 * A list node handed rows of another shape than the list declares.
 *
 * The list draws every row from its own fields, so saves wired into an ending list draw rows whose
 * names and pictures are empty - with nothing anywhere saying why. Judged by the fields, never by the
 * ids: rows that carry every field the list declares, by name and type, are fine however many more
 * they carry, so two lists that agree feed each other and a list showing two of a gallery entry's
 * fields takes gallery entries without a finding.
 *
 * A warning: the game runs, and what is lost is what the rows were meant to show.
 */
function runListShapeMismatch(ctx: LintContext): LintFinding[] {
    const findings: LintFinding[] = [];
    for (const { site, typed, live } of listTypedBlueprintGraphSites(ctx)) {
        for (const [nodeId, info] of typed) {
            const node = site.ir.nodes?.[nodeId];
            if (!node || !live.has(nodeId) || !info.rowMismatch) {
                continue;
            }
            const titleKey = blueprintNodeTitleKey(blueprintNodeDisplayName(node.type));
            const struct = blueprintStructNameParam(info.rowMismatch.givenStructId);
            findings.push({
                ruleId: "blueprint/list-shape-mismatch",
                messageKey: "lint.rule.blueprintListShapeMismatch.message" as TranslationKey,
                messageParams: { node: blueprintNodeDisplayName(node.type), struct: struct.value },
                messageParamKeys: {
                    ...(titleKey ? { node: titleKey } : {}),
                    ...(struct.key ? { struct: struct.key } : {}),
                },
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

// ---------------------------------------------------------------------------
// blueprint/page-param-missing
// ---------------------------------------------------------------------------

/**
 * A `Get Page Param` reading a parameter its page no longer declares.
 *
 * It reads nothing at run time - the parameter has no name to be read by - and the card still shows
 * the dropdown it was set from, so the graph looks finished. It arises from removing the parameter on
 * the page, and from pasting the node into a graph of another page.
 *
 * Only in a graph that belongs to a page, the only place the node is offered and the only place a
 * declaration can be asked. A warning: the page runs, and what is lost is the value it was meant to
 * read.
 */
function runPageParamMissing(ctx: LintContext): LintFinding[] {
    const document = ctx.uiDocument;
    if (!document) {
        return [];
    }
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        const surfaceId = pageSurfaceIdOf(site.owner);
        if (!surfaceId) {
            continue;
        }
        const declared = getUIPageParams(document.surfaces.find(surface => surface.id === surfaceId));
        let live: ReadonlySet<string> | null = null;
        for (const node of Object.values(site.ir.nodes ?? {})) {
            const paramId = node.type === BLUEPRINT_NODE_TYPE_FRAME_GET_PARAM && typeof node.params?.paramId === "string"
                ? node.params.paramId.trim()
                : "";
            if (!paramId || declared.some(param => param.id === paramId)) {
                continue;
            }
            live ??= collectLiveBlueprintGraphNodeIds(site.ir);
            if (!live.has(node.id)) {
                continue;
            }
            const titleKey = blueprintNodeTitleKey(blueprintNodeDisplayName(node.type));
            findings.push({
                ruleId: "blueprint/page-param-missing",
                messageKey: "lint.rule.blueprintPageParamMissing.message" as TranslationKey,
                messageParams: { node: blueprintNodeDisplayName(node.type) },
                ...(titleKey ? { messageParamKeys: { node: titleKey } } : {}),
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

/** The field this node names and its shape does not have, or null when there is none. */
function missingFieldName(node: BlueprintGraphNode, info: BlueprintNodeStructTypes): string | null {
    if (node.type === BLUEPRINT_NODE_TYPE_LIST_GET_ITEM_FIELD) {
        const fieldId = typeof node.params?.[BLUEPRINT_NODE_PARAM_FIELD] === "string"
            ? String(node.params[BLUEPRINT_NODE_PARAM_FIELD]).trim()
            : "";
        return fieldId && !info.field ? fieldId : null;
    }
    const keyPin = blueprintNodeRegistry.get(node.type)?.elementTypeFlow?.keyPin;
    if (!keyPin || info.keyWired) {
        return null;
    }
    const key = typeof node.params?.[keyPin] === "string" ? String(node.params[keyPin]).trim() : "";
    return key && !info.struct?.fields.some(field => field.key === key) ? key : null;
}

/**
 * A node whose type the project cannot load - the plugin that defined it is uninstalled, disabled,
 * or failed to load. The graph editor already shows the node as unknown; the build has to refuse it,
 * because the node does nothing in the game and what ships is then not what the author wrote. Every
 * graph kind counts - a macro or a function graph carrying one ships the same broken node.
 */
function runUnknownNode(ctx: LintContext): LintFinding[] {
    registerCoreBlueprintNodes();
    const findings: LintFinding[] = [];
    for (const site of listBlueprintGraphSites(ctx.blueprintDocument)) {
        for (const node of Object.values(site.ir.nodes ?? {})) {
            if (blueprintNodeRegistry.get(node.type)) {
                continue;
            }
            findings.push({
                ruleId: "blueprint/unknown-node",
                messageKey: "lint.rule.blueprintUnknownNode.message" as TranslationKey,
                messageParams: { type: node.type },
                location: blueprintLocation(site, node.id),
                target: blueprintNodeJumpTarget(site, node.id),
            });
        }
    }
    return findings;
}

export const BLUEPRINT_LINT_RULES: readonly LintRule[] = [
    {
        id: "blueprint/reference-missing",
        category: "blueprint",
        // The same standing as `story/jump-missing`, and for the same reason: the route named in
        // the graph is not there, so pressing the thing that runs it is a dead end in the shipped
        // game. An error is what makes the build refuse it.
        defaultSeverity: "error",
        slug: "blueprintReferenceMissing",
        run: ctx => runReferenceMissing(ctx),
    },
    {
        id: "blueprint/element-ref-missing",
        category: "blueprint",
        // An error, like every other dangling reference: the graph does nothing where the canvas
        // says it does something, and a build that shipped it would ship a control the player can
        // press to no effect.
        defaultSeverity: "error",
        slug: "blueprintElementRefMissing",
        run: ctx => runElementRefMissing(ctx),
    },
    {
        id: "blueprint/fn-target-missing",
        category: "blueprint",
        // The standing every other dangling reference has here. The graph editor has always called
        // this an error on the canvas; below error the report and the canvas would be saying two
        // different things about one node, and a build would ship a chain that stops halfway.
        defaultSeverity: "error",
        slug: "blueprintFnTargetMissing",
        run: ctx => runFnTargetMissing(ctx),
    },
    {
        id: "blueprint/unreachable-node",
        category: "blueprint",
        defaultSeverity: "warning",
        slug: "blueprintUnreachableNode",
        run: ctx => runUnreachableNode(ctx),
    },
    {
        id: "blueprint/empty-event",
        category: "blueprint",
        defaultSeverity: "info",
        slug: "blueprintEmptyEvent",
        run: ctx => runEmptyEvent(ctx),
    },
    {
        id: "blueprint/unknown-node",
        category: "blueprint",
        // An error: the type is not in the build, so the node runs nothing and the game diverges from
        // what the author sees on the canvas. Blocking the build is the only place that catches it.
        defaultSeverity: "error",
        slug: "blueprintUnknownNode",
        run: ctx => runUnknownNode(ctx),
    },
    {
        id: "blueprint/dlc-entrance-unguarded",
        category: "blueprint",
        // A warning, not an error: the guard may legitimately be somewhere this rule cannot see.
        defaultSeverity: "warning",
        slug: "blueprintDlcEntranceUnguarded",
        run: ctx => runDlcEntranceUnguarded(ctx),
    },
    {
        id: "blueprint/save-field-empty",
        category: "blueprint",
        // An error, and the only severity that makes the read side honest: every declared field is
        // published as an output that always has a value, so a write that skipped one ships a save
        // nothing can tell from a legitimately older one.
        defaultSeverity: "error",
        slug: "blueprintSaveFieldEmpty",
        run: ctx => runSaveFieldEmpty(ctx),
    },
    {
        id: "blueprint/required-input-unwired",
        category: "blueprint",
        // A warning: the game runs, and what is lost is the one effect the node was placed for.
        // Below the standing of a reference that names nothing, above silence - which is what the
        // author had before.
        defaultSeverity: "warning",
        slug: "blueprintRequiredInputUnwired",
        run: ctx => runRequiredInputUnwired(ctx),
    },
    {
        id: "blueprint/field-missing",
        category: "blueprint",
        // A warning, beside the empty input it most resembles: the node runs and reads nothing.
        defaultSeverity: "warning",
        slug: "blueprintFieldMissing",
        run: ctx => runFieldMissing(ctx),
    },
    {
        id: "blueprint/list-shape-mismatch",
        category: "blueprint",
        // A warning, beside a missing field: the list draws, and the fields that differ are empty.
        defaultSeverity: "warning",
        slug: "blueprintListShapeMismatch",
        run: ctx => runListShapeMismatch(ctx),
    },
    {
        id: "blueprint/page-param-missing",
        category: "blueprint",
        // A warning, beside a missing field: the node runs and reads nothing.
        defaultSeverity: "warning",
        slug: "blueprintPageParamMissing",
        run: ctx => runPageParamMissing(ctx),
    },
    {
        id: "blueprint/assembled-asset-name",
        category: "blueprint",
        // An error: the package leaves the asset out, so what the author saw in Dev Mode is not what
        // ships. The build refuses it outright whatever this is set to.
        defaultSeverity: "error",
        slug: "blueprintAssembledAssetName",
        run: ctx => runAssembledAssetName(ctx),
    },
    {
        id: "blueprint/value-text-untranslated",
        category: "blueprint",
        // Information, beside a list's own rows: the words show as written.
        defaultSeverity: "info",
        slug: "blueprintValueTextUntranslated",
        run: ctx => runValueTextUntranslated(ctx),
    },
    {
        id: "blueprint/start-scene-foreign",
        category: "blueprint",
        // The standing of every other dangling route: the control runs, the launch throws, and the
        // player gets the crash screen. An error is what keeps it out of a build.
        defaultSeverity: "error",
        slug: "blueprintStartSceneForeign",
        run: ctx => runStartSceneForeign(ctx),
    },
];
