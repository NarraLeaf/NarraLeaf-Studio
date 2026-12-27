/**
 * Text Effects runtime entry: draws the runs of dialogue the author set one of the plugin's effects
 * on, in every game execution environment (Dev Mode window, Preview, Production).
 *
 * Comments in English per project convention.
 */

import { defineRuntimePlugin } from "narraleaf-studio/runtime";
import { DynamicSizeText, PULSE_EFFECT_ID, PulseText, SIZE_EFFECT_ID, WAVE_EFFECT_ID, WaveText } from "./motion";
import { SHAKE_EFFECT_ID, ShakeText } from "./shake";
import { TIP_EFFECT_ID, TipText } from "./tip";

export default defineRuntimePlugin({
    setup(app) {
        app.game.inlineTextEffects.register({ id: SHAKE_EFFECT_ID, render: ShakeText });
        app.game.inlineTextEffects.register({ id: WAVE_EFFECT_ID, render: WaveText });
        app.game.inlineTextEffects.register({ id: PULSE_EFFECT_ID, render: PulseText });
        app.game.inlineTextEffects.register({ id: SIZE_EFFECT_ID, render: DynamicSizeText });
        app.game.inlineTextEffects.register({ id: TIP_EFFECT_ID, render: TipText, interactive: true });
    },
});
