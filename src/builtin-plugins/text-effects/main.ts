/**
 * Text Effects studio entry: offers the plugin's effects in the dialogue toolbar's effects panel.
 * The runtime entry (runtime.ts) draws them in the game under the same ids.
 *
 * Comments in English per project convention.
 */

import { definePlugin } from "narraleaf-studio/plugin";
import { TEXT_EFFECTS_MESSAGES } from "./messages";
import { PULSE_EFFECT_ID, PULSE_PARAMS, SIZE_EFFECT_ID, SIZE_PARAMS, WAVE_EFFECT_ID, WAVE_PARAMS } from "./motion";
import { SHAKE_EFFECT_ID, SHAKE_PARAMS } from "./shake";
import { TIP_EFFECT_ID, TIP_PARAMS } from "./tip";

export default definePlugin({
    setup(app) {
        // Labels are getters over one translator, so the panel follows a change of the editor's
        // language without the effect being registered again.
        const tr = app.services.i18n.createTranslator(TEXT_EFFECTS_MESSAGES);
        const registerCountEffect = (
            id: string,
            labelKey: "shake" | "wave" | "pulse",
            params: { intensity: { min: number; max: number; step: number; default: number }; speed: { min: number; max: number; step: number; default: number } },
        ) => {
            app.services.inlineTextEffects.register({
                id,
                get label() {
                    return tr.t(labelKey);
                },
                params: [
                    {
                        key: "intensity",
                        get label() {
                            return tr.t("intensity");
                        },
                        ...params.intensity,
                    },
                    {
                        key: "speed",
                        get label() {
                            return tr.t("speed");
                        },
                        ...params.speed,
                    },
                ],
            });
        };

        registerCountEffect(SHAKE_EFFECT_ID, "shake", SHAKE_PARAMS);
        registerCountEffect(WAVE_EFFECT_ID, "wave", WAVE_PARAMS);
        registerCountEffect(PULSE_EFFECT_ID, "pulse", PULSE_PARAMS);

        app.services.inlineTextEffects.register({
            id: SIZE_EFFECT_ID,
            get label() {
                return tr.t("size");
            },
            params: [
                {
                    key: "amount",
                    get label() {
                        return tr.t("amount");
                    },
                    ...SIZE_PARAMS.amount,
                },
                {
                    key: "speed",
                    get label() {
                        return tr.t("speed");
                    },
                    ...SIZE_PARAMS.speed,
                },
            ],
        });

        app.services.inlineTextEffects.register({
            id: TIP_EFFECT_ID,
            get label() {
                return tr.t("tip");
            },
            params: [
                {
                    key: "title",
                    get label() {
                        return tr.t("title");
                    },
                    ...TIP_PARAMS.title,
                },
                {
                    key: "body",
                    get label() {
                        return tr.t("body");
                    },
                    ...TIP_PARAMS.body,
                },
            ],
        });
    },
});
