import {
    GAME_BUILD_FORMATS_BY_PLATFORM,
    isAndroidProjectFormat,
    isDesktopBuildPlatform,
    isMobileBuildPlatform,
    type GameBuildDesktopPlatform,
    type GameBuildMobilePlatform,
    type GameBuildTarget,
} from "@shared/types/gameBuild";

export type GameBuildDesktopTarget = GameBuildTarget & { platform: GameBuildDesktopPlatform };
export type GameBuildMobileTarget = GameBuildTarget & { platform: GameBuildMobilePlatform };

export function isDesktopTarget(target: GameBuildTarget): target is GameBuildDesktopTarget {
    return isDesktopBuildPlatform(target.platform);
}
export function isMobileTarget(target: GameBuildTarget): target is GameBuildMobileTarget {
    return isMobileBuildPlatform(target.platform);
}

/** One interpretation of a selection, shared by preflight and execution. */
export function resolveBuildTargets(selection: readonly GameBuildTarget[] | undefined) {
    const selected: readonly GameBuildTarget[] = Array.isArray(selection) ? selection : [];
    const targets: GameBuildTarget[] = selected.map(target => ({
        platform: target.platform,
        formats: [...new Set(target.formats)],
        ...(target.arch ? { arch: target.arch } : {}),
    })).filter(target => target.formats.length > 0);
    const desktopTargets = targets.filter(isDesktopTarget);
    const mobileTargets = targets.filter(isMobileTarget);
    // The editable Android project is not an install package: it needs neither
    // the shell template nor signing nor the private payload codec.
    const mobilePackageTargets = mobileTargets
        .map(target => ({ ...target, formats: target.formats.filter(format => !isAndroidProjectFormat(format)) }))
        .filter(target => target.formats.length > 0);
    const androidProjectTarget = targets.find(target => target.platform === "android" && target.formats.some(isAndroidProjectFormat));
    const packagingTargets = targets
        .map(target => ({ ...target, formats: target.formats.filter(format => !isAndroidProjectFormat(format)) }))
        .filter(target => target.formats.length > 0);
    const webTarget = targets.find(target => target.platform === "web");
    const webFormats = webTarget?.formats.filter(format => GAME_BUILD_FORMATS_BY_PLATFORM.web.includes(format)) ?? [];
    const playerTarget = targets.find(target => target.platform === "player");
    const playerFormats = playerTarget?.formats.filter(format =>
        GAME_BUILD_FORMATS_BY_PLATFORM.player.includes(format)) ?? [];
    const unknownTargets = targets.filter(target =>
        !isDesktopTarget(target) && !isMobileTarget(target)
        && target.platform !== "web" && target.platform !== "player",
    );
    return {
        targets,
        desktopTargets,
        mobileTargets,
        mobilePackageTargets,
        androidProjectTarget,
        packagingTargets,
        webTarget,
        webFormats,
        playerTarget,
        playerFormats,
        unknownTargets,
    };
}
