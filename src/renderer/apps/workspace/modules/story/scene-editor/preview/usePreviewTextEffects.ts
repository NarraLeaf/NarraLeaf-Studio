import { useEffect } from "react";
import { useInlineTextEffects } from "@/lib/plugins/inlineTextEffectRegistry";
import { registerInlineTextEffectRenderer } from "@/lib/ui-editor/runtime/plugins/inlineTextEffectRenderers";
import type { RuntimeInlineTextEffectDef } from "@/lib/ui-editor/runtime/plugins/runtimePluginApi";
import { SHAKE_EFFECT_ID, ShakeText } from "../../../../../../../builtin-plugins/text-effects/shake";
import textEffectsManifest from "../../../../../../../builtin-plugins/text-effects/manifest.json";

/**
 * The effects of the text effects plugin Studio ships, drawn in the story preview.
 *
 * A game draws an effect through its plugin's runtime entry, which loads in the Dev Mode window and
 * never in this one. For the bundled plugin that left the effect an author had just picked still in
 * the preview beside it, which read as the effect not working. Its renderers are Studio's own code,
 * so the preview can bind them itself; an installed plugin's stay with its runtime entry, and its
 * words are drawn plain here.
 */
const BUNDLED_EFFECTS: readonly RuntimeInlineTextEffectDef[] = [{ id: SHAKE_EFFECT_ID, render: ShakeText }];

/** Draw the bundled effects while the plugin that offers them is on. */
export function usePreviewTextEffects(): void {
    const offered = useInlineTextEffects();
    useEffect(() => {
        const disposers = BUNDLED_EFFECTS
            .filter(effect => offered.some(entry => entry.id === effect.id && entry.ownerPluginId === textEffectsManifest.id))
            .map(effect => registerInlineTextEffectRenderer(textEffectsManifest.id, effect));
        return () => disposers.forEach(dispose => dispose());
    }, [offered]);
}
