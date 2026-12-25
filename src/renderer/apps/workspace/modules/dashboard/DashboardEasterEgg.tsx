import { useEffect, useRef, useState, type CSSProperties } from "react";
import { isEditableKeyboardTarget } from "@/lib/workspace/services/ui/keyboardEditable";

const TRIGGER = "yanye";
const DURATION_MS = 5000;
const STUDIO_LEAF_ICON = "url(/img/narraleaf-studio/logo-icon-white.png)";

const LEAF_ICON_STYLE: CSSProperties = {
    maskImage: STUDIO_LEAF_ICON,
    WebkitMaskImage: STUDIO_LEAF_ICON,
    maskSize: "contain",
    WebkitMaskSize: "contain",
    maskRepeat: "no-repeat",
    WebkitMaskRepeat: "no-repeat",
    maskPosition: "center",
    WebkitMaskPosition: "center",
};

const SNOWFLAKES = Array.from({ length: 52 }, (_, index) => ({
    left: (index * 37 + 7) % 100,
    size: 2 + (index % 5),
    duration: 3.6 + (index % 7) * 0.38,
    delay: (index * 0.73) % 5.2,
    drift: ((index * 23) % 81) - 40,
    opacity: 0.82 + (index % 3) * 0.09,
}));

const LEAVES = Array.from({ length: 24 }, (_, index) => ({
    left: (index * 47 + 19) % 100,
    size: 18 + (index % 5) * 3,
    duration: 4.1 + (index % 5) * 0.55,
    delay: (index * 0.91) % 6.1,
    drift: ((index * 31) % 105) - 52,
    spin: (index % 2 === 0 ? 1 : -1) * (180 + (index % 5) * 70),
}));

interface DashboardEasterEggProps {
    active: boolean;
}

export function DashboardEasterEgg({ active }: DashboardEasterEggProps) {
    const [celebrationId, setCelebrationId] = useState<number | null>(null);
    const sequenceRef = useRef("");
    const timeoutRef = useRef<number | null>(null);

    useEffect(() => {
        if (!active) {
            sequenceRef.current = "";
            if (timeoutRef.current !== null) {
                window.clearTimeout(timeoutRef.current);
                timeoutRef.current = null;
            }
            setCelebrationId(null);
            return;
        }

        const handleKeyDown = (event: KeyboardEvent) => {
            if (
                event.defaultPrevented ||
                event.repeat ||
                event.isComposing ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                isEditableKeyboardTarget(event.target)
            ) {
                return;
            }

            const key = event.key.toLowerCase();
            if (!/^[a-z]$/.test(key)) {
                sequenceRef.current = "";
                return;
            }

            sequenceRef.current = `${sequenceRef.current}${key}`.slice(-TRIGGER.length);
            if (sequenceRef.current !== TRIGGER) {
                return;
            }

            sequenceRef.current = "";
            setCelebrationId(previous => (previous ?? 0) + 1);
            if (timeoutRef.current !== null) {
                window.clearTimeout(timeoutRef.current);
            }
            timeoutRef.current = window.setTimeout(() => {
                setCelebrationId(null);
                timeoutRef.current = null;
            }, DURATION_MS);
        };

        window.addEventListener("keydown", handleKeyDown);
        return () => {
            window.removeEventListener("keydown", handleKeyDown);
            sequenceRef.current = "";
            if (timeoutRef.current !== null) {
                window.clearTimeout(timeoutRef.current);
                timeoutRef.current = null;
            }
        };
    }, [active]);

    if (celebrationId === null) {
        return null;
    }

    return (
        <div
            key={celebrationId}
            aria-hidden="true"
            className="pointer-events-none fixed inset-0 z-30 select-none overflow-hidden"
            data-dashboard-easter-egg="yanye"
        >
            {SNOWFLAKES.map((flake, index) => (
                <span
                    key={`snow-${index}`}
                    className="nl-egg-snow"
                    style={
                        {
                            left: `${flake.left}%`,
                            width: flake.size,
                            height: flake.size,
                            animationDuration: `${flake.duration}s`,
                            animationDelay: `-${flake.delay}s`,
                            "--nl-egg-drift": `${flake.drift}px`,
                            "--nl-egg-opacity": flake.opacity,
                        } as CSSProperties
                    }
                />
            ))}
            {LEAVES.map((leaf, index) => (
                <span
                    key={`leaf-${index}`}
                    className="nl-egg-leaf"
                    style={
                        {
                            ...LEAF_ICON_STYLE,
                            left: `${leaf.left}%`,
                            width: leaf.size,
                            height: leaf.size,
                            animationDuration: `${leaf.duration}s`,
                            animationDelay: `-${leaf.delay}s`,
                            "--nl-egg-drift": `${leaf.drift}px`,
                            "--nl-egg-drift-mid": `${Math.round(leaf.drift * -0.45)}px`,
                            "--nl-egg-spin": `${leaf.spin}deg`,
                            "--nl-egg-spin-mid": `${Math.round(leaf.spin * 0.55)}deg`,
                        } as CSSProperties
                    }
                />
            ))}
        </div>
    );
}
