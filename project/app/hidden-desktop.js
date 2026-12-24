/*
 * Run a command with all of its windows on a desktop nobody is looking at.
 *
 * For automated sessions on a machine somebody is using. A window tag (`--window-tag`) says which
 * windows are theirs, and does nothing about them landing on top of the person's work and taking
 * the keyboard at every launch, rebuild and Dev Mode start.
 *
 * This is a Win32 desktop object, not a virtual desktop from Task View. Task View's desktops are
 * one desktop with windows hidden on it: a window that activates itself on another one takes the
 * person there, and Studio's do - MEASURED, maximizing and un-minimizing both did it. Between
 * desktop objects there is no such path. Focus, foreground and keyboard belong to each one
 * separately, and only an explicit `SwitchDesktop` changes which is on screen. So the app needs no
 * special behaviour here: it may focus and raise its windows as it always does.
 *
 * Everything the command starts inherits the desktop - Dev Mode, previews, test games, native
 * dialogs - so wrapping the outermost command is enough. It also ends with this process, however
 * this process ends: a leftover here would hold its memory and its ports with no window for anybody
 * to close. Sessions with the same `NLS_WINDOW_TAG` share a desktop; others have their own, so two
 * of them do not take focus from each other either.
 *
 * Nothing on it can be seen or clicked by a person. Look through `cdp.js` and `debug.js`; to show
 * somebody a window, launch without this.
 *
 * Usage (`dev-electron.js --window-tag=` does this by itself):
 *   NLS_WINDOW_TAG="jitter fix" node project/app/hidden-desktop.js path/to/game.exe [arguments...]
 *
 * An Electron older than the `NLS_WINDOW_TAG` support in `windowTag.ts` also needs
 * `--disable-features=CalculateNativeWinOcclusion`, or Chromium takes the window for a covered one
 * and stops drawing it.
 *
 * Windows only; elsewhere the command runs as it is.
 */

const path = require('path');
const { spawn } = require('child_process');
const { createRequire } = require('module');

/** Set for everything started here, so a launcher inside does not move itself again. */
const HIDDEN_DESKTOP_ENV_VAR = 'NLS_HIDDEN_DESKTOP';

const GENERIC_ALL = 0x10000000;
const STARTF_USESTDHANDLES = 0x100;
const HANDLE_FLAG_INHERIT = 1;
const CREATE_SUSPENDED = 4;
const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION = 9;
const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE = 0x2000;
const JOB_LIMITS_SIZE = 144;
const INFINITE = 0xffffffff;
const STARTUPINFO_SIZE = 104;
const PROCESS_INFORMATION_SIZE = 24;

/** One argument as `CommandLineToArgvW` and the C runtime read it back. */
function quoteArgument(argument) {
    if (argument !== '' && !/[\s"]/.test(argument)) {
        return argument;
    }
    return `"${argument.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')}"`;
}

/** A desktop's name may hold anything but a backslash. */
function desktopName(tag) {
    return `NarraLeaf ${(tag || 'automation').replace(/[\\\s]+/g, ' ').trim()}`.slice(0, 100);
}

/** koffi from this checkout, or from the one the command is run in when this file was copied out. */
function loadKoffi() {
    try {
        return require('koffi');
    } catch {
        return createRequire(path.join(process.cwd(), 'package.json'))('koffi');
    }
}

function runOnHiddenDesktop(command, args) {
    const koffi = loadKoffi();
    const user32 = koffi.load('user32.dll');
    const kernel32 = koffi.load('kernel32.dll');
    const createDesktop = user32.func('intptr __stdcall CreateDesktopW(str16 name, void *device, void *mode, uint32 flags, uint32 access, void *security)');
    const createProcess = kernel32.func('int __stdcall CreateProcessW(str16 app, void *commandLine, void *processSecurity, void *threadSecurity, int inherit, uint32 flags, void *env, str16 cwd, void *startup, void *info)');
    const getStdHandle = kernel32.func('intptr __stdcall GetStdHandle(int which)');
    const setHandleInformation = kernel32.func('int __stdcall SetHandleInformation(intptr handle, uint32 mask, uint32 flags)');
    const waitForSingleObject = kernel32.func('uint32 __stdcall WaitForSingleObject(intptr handle, uint32 ms)');
    const getExitCodeProcess = kernel32.func('int __stdcall GetExitCodeProcess(intptr handle, _Out_ uint32 *code)');
    const createJob = kernel32.func('intptr __stdcall CreateJobObjectW(void *security, void *name)');
    const setJobInformation = kernel32.func('int __stdcall SetInformationJobObject(intptr job, int kind, void *info, uint32 size)');
    const assignToJob = kernel32.func('int __stdcall AssignProcessToJobObject(intptr job, intptr process)');
    const resumeThread = kernel32.func('uint32 __stdcall ResumeThread(intptr thread)');
    const terminateProcess = kernel32.func('int __stdcall TerminateProcess(intptr process, uint32 code)');
    const getLastError = kernel32.func('uint32 __stdcall GetLastError()');

    const name = desktopName(process.env.NLS_WINDOW_TAG);
    process.env[HIDDEN_DESKTOP_ENV_VAR] = name;
    // Opens the desktop when it is there already.
    if (!createDesktop(name, null, null, 0, GENERIC_ALL, null)) {
        throw new Error(`Could not create the desktop (error ${getLastError()})`);
    }

    // Every string the structure points at has to outlive the call, so each is held here.
    const desktop = Buffer.from(`${name}\0`, 'utf16le');
    const commandLine = Buffer.from(`${[command, ...args].map(quoteArgument).join(' ')}\0`, 'utf16le');
    const startup = Buffer.alloc(STARTUPINFO_SIZE);
    startup.writeUInt32LE(STARTUPINFO_SIZE, 0);
    startup.writeBigUInt64LE(koffi.address(desktop), 16);
    startup.writeUInt32LE(STARTF_USESTDHANDLES, 60);
    [-10, -11, -12].forEach((which, index) => {
        const handle = getStdHandle(which);
        setHandleInformation(handle, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
        startup.writeBigInt64LE(BigInt(handle), 80 + index * 8);
    });

    // The job's only handle is this process's, so the system ends the job when this process goes.
    const job = createJob(null, null);
    const limits = Buffer.alloc(JOB_LIMITS_SIZE);
    limits.writeUInt32LE(JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, 16);
    if (!job || !setJobInformation(job, JOB_OBJECT_EXTENDED_LIMIT_INFORMATION, limits, limits.length)) {
        throw new Error(`Could not create the job (error ${getLastError()})`);
    }

    // Suspended until it is in the job, or what it starts first would be outside.
    const info = Buffer.alloc(PROCESS_INFORMATION_SIZE);
    if (!createProcess(null, commandLine, null, null, 1, CREATE_SUSPENDED, null, null, startup, info)) {
        throw new Error(`Could not start ${command} (error ${getLastError()})`);
    }
    const processHandle = info.readBigInt64LE(0);
    if (!assignToJob(job, processHandle)) {
        const error = getLastError();
        terminateProcess(processHandle, 1);
        throw new Error(`Could not put ${command} in the job (error ${error})`);
    }
    resumeThread(info.readBigInt64LE(8));
    console.log(`[hidden-desktop] pid ${info.readUInt32LE(16)} runs on the desktop "${name}", which is not on screen: ${command}`);

    return new Promise((resolve, reject) => {
        waitForSingleObject.async(processHandle, INFINITE, (error) => {
            if (error) {
                reject(error);
                return;
            }
            const code = [0];
            getExitCodeProcess(processHandle, code);
            resolve(code[0]);
        });
    });
}

function runHere(command, args) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: 'inherit' });
        child.on('error', reject);
        child.on('exit', (code) => resolve(code ?? 1));
    });
}

/** Run a command to its end and answer its exit code. */
function runHidden(command, args) {
    const move = process.platform === 'win32' && !process.env[HIDDEN_DESKTOP_ENV_VAR];
    return (move ? runOnHiddenDesktop : runHere)(command, args);
}

async function main() {
    const [command, ...args] = process.argv.slice(2);
    if (!command) {
        console.error('Usage: node project/app/hidden-desktop.js <command> [arguments...]');
        process.exit(2);
    }
    process.exit(await runHidden(command, args));
}

if (require.main === module) {
    main().catch((error) => {
        console.error(`[hidden-desktop] ${error.message}`);
        process.exit(1);
    });
}

module.exports = { HIDDEN_DESKTOP_ENV_VAR, desktopName, quoteArgument, runHidden };
