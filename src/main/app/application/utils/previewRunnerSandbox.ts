import { nodeSandboxProbeHost, probeLinuxSandbox } from "@shared/utils/linuxSandboxProbe";
import { SANDBOX_ENVIRONMENT_VARIABLE } from "@shared/utils/runtimeStartupArguments";

type SandboxCapabilityProbe = (binary: string) => boolean;

/** Probes fork `unshare`, so ask once per runner binary rather than on every launch. */
const capabilityByBinary = new Map<string, boolean>();

function binaryCanSandbox(binary: string): boolean {
    const known = capabilityByBinary.get(binary);
    if (known !== undefined) {
        return known;
    }
    const capable = probeLinuxSandbox(nodeSandboxProbeHost(binary)).capable;
    capabilityByBinary.set(binary, capable);
    return capable;
}

/**
 * Environment for the embedded preview / game-test Electron.
 *
 * Studio itself runs inside an AppImage whose AppRun adds `--no-sandbox` when the machine cannot
 * provide a Chromium sandbox. The embedded runner is spawned straight from the unpacked resources
 * and never passes through AppRun, so without the same fallback Chromium aborts before its main
 * script runs on machines such as Ubuntu 24.04 where unprivileged user namespaces are restricted.
 *
 * The variable is only added when the probe says no sandbox is available: the runtime checks the
 * same fact and refuses it on a machine that could have sandboxed the process.
 */
export function previewRunnerEnv(
    binary: string,
    baseEnv: NodeJS.ProcessEnv = process.env,
    options: { platform?: NodeJS.Platform; probe?: SandboxCapabilityProbe } = {},
): NodeJS.ProcessEnv {
    const platform = options.platform ?? process.platform;
    if (platform !== "linux") {
        return baseEnv;
    }
    const probe = options.probe ?? binaryCanSandbox;
    if (probe(binary)) {
        return baseEnv;
    }
    return { ...baseEnv, [SANDBOX_ENVIRONMENT_VARIABLE]: "1" };
}
