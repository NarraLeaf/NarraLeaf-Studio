import { useEffect } from "react";
import { FALLBACK_FONT_PATH } from "@shared/types/typography";
import { FALLBACK_FONT_FAMILY } from "@shared/typography/projectFonts";
import { loadFontFaceFromUrl } from "./fontFaceFromUrl";

// All widgets in a Studio window share one registration, including during a hot reload of the game.
let registration: Promise<void> | undefined;

export function useStudioFallbackFont(enabled: boolean): void {
    useEffect(() => {
        if (!enabled || typeof FontFace === "undefined") {
            return;
        }
        registration ??= loadFontFaceFromUrl(FALLBACK_FONT_FAMILY, `app://windows/${FALLBACK_FONT_PATH}`)
            .then(face => {
                document.fonts.add(face);
            })
            .catch(error => {
                registration = undefined;
                console.warn("[fonts] Could not load the Studio fallback font", error);
            });
    }, [enabled]);
}
