#!/usr/bin/env node
/**
 * Copy one release's files to the same-named release on GitCode.
 *
 *   node .github/scripts/mirror-release-to-gitcode.mjs --tag v1.4.3 --from <dir>
 *
 * GitHub is unreachable or crawls from much of mainland China, and a proxy in front of it does not
 * help: the Cloudflare one the download page used to offer has no node there, so its requests land
 * in Los Angeles and a few hundred megabytes arrive at tens of kilobytes a second. GitCode serves
 * release files from a CDN inside China. Studio's updater and the download page both read the copy
 * this puts there.
 *
 * Only the release's files go to GitCode - the installers, their blockmaps, the `latest*.yml`
 * feeds and the feeds' signatures, exactly what the GitHub release already publishes. Only stable
 * `vX.Y.Z` releases are mirrored: the mirror does not mark prereleases, so a beta here would look
 * latest to stable builds. The GitCode repository holds a README and nothing else; this never
 * pushes code to it. The release is created against that README's branch, so the source archives
 * GitCode attaches to every release contain the README too.
 *
 * The URL layout is GitHub's (`/<owner>/<repo>/releases/download/<tag>/<file>`), which is what lets
 * the download page switch hosts by origin alone and lets the updater's blockmap lookup work
 * unchanged. Two things about GitCode shape the code below: a release file is only reachable by
 * GET (HEAD answers 401), and its listing carries no sizes, so each upload is confirmed by asking
 * for its first byte and reading the total from Content-Range.
 *
 * The feeds are uploaded last. GitCode lists a release as soon as it is created, so between that
 * and the last file the newest release is a partial one; an updater that finds no `latest*.yml`
 * there treats GitCode as not having the version yet, which is true.
 *
 * A feed goes up only with its signature (`latest.yml.sig`, made offline with
 * scripts/sign-update-manifest.mjs and attached to the GitHub release by hand). Studio refuses a
 * feed that has none, so a feed copied without it would turn "GitCode does not have the version
 * yet" into an error on every installed copy that reads GitCode. One whose signature is not on the
 * GitHub release yet is left out with a warning; the next run, once it is, uploads both.
 *
 * The upload crosses from wherever this runs into GitCode's storage in China. In the small hours
 * there a connection from GitHub's runners carries 15 MB/s; the rest of the day it carries tens of
 * kilobytes a second, and the 1.6.1 copy spent four hours on its two installers without finishing
 * the second (mirror-gitcode.yml says when). So the installers go up side by side, each on its own
 * connection; a connection that has carried almost nothing for five minutes is dropped and the
 * file started again on a fresh address; and every minute each upload says how far it has got,
 * because a run that is quiet for an hour cannot be told from one that is stuck.
 *
 * Re-running is safe: a file already there with the same size is skipped. One whose size changed,
 * or whose contents differ when small, is deleted and uploaded again - a rebuild produces different
 * bytes under the same name, and the feeds must not keep pointing at the files they replaced.
 *
 * The token comes from GITCODE_TOKEN, or from --token-file (one line; lines starting with # are
 * ignored). It is sent only to api.gitcode.com and never printed.
 */
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";

const OWNER = "NarraLeaf";
const REPO = "NarraLeaf-Studio";
const API = process.env.GITCODE_API_URL || "https://api.gitcode.com/api/v5";
const SITE = process.env.GITCODE_SITE_URL || "https://gitcode.com";
/** The branch the README-only repository was created with; releases are tagged against it. */
const TARGET_BRANCH = "main";
const GITHUB_RELEASE = `https://github.com/${OWNER}/${REPO}/releases/tag`;
const UPLOAD_ATTEMPTS = 3;
/** Installers uploaded at once. Each is its own connection, which is what a long, thin link rewards. */
const PARALLEL_UPLOADS = 3;
/** An upload slower than this for {@link STALL_WINDOW_MS} is abandoned and started again. */
const STALL_BYTES_PER_SECOND = 10 * 1024;
const STALL_WINDOW_MS = 5 * 60_000;
const PROGRESS_EVERY_MS = 60_000;

/** The set release.yml attaches to the GitHub release, and the feed signatures attached after it. */
const RELEASE_FILE = /\.(exe|dmg|zip|AppImage|blockmap)$|^latest.*\.yml(\.sig)?$/;
/** What a feed's signature is called beside it. */
const SIGNATURE_SUFFIX = ".sig";
/** Files this small are compared byte for byte; an installer is left to its size. */
const SMALL_CONTENT_COMPARE = 1 << 20;

function parseArgs(argv) {
    const args = {};
    for (let index = 0; index < argv.length; index += 1) {
        const key = argv[index];
        if (!key.startsWith("--")) {
            throw new Error(`Unexpected argument ${key}`);
        }
        args[key.slice(2)] = argv[index + 1];
        index += 1;
    }
    return args;
}

function readToken(args) {
    if (args["token-file"]) {
        const lines = fs.readFileSync(args["token-file"], "utf8")
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(line => line && !line.startsWith("#"));
        if (lines.length !== 1) {
            throw new Error(`${args["token-file"]} should hold exactly one token line.`);
        }
        return lines[0];
    }
    if (process.env.GITCODE_TOKEN) {
        return process.env.GITCODE_TOKEN.trim();
    }
    throw new Error("No GitCode token: set GITCODE_TOKEN or pass --token-file.");
}

function api(token) {
    return async (method, route, body) => {
        const response = await fetch(`${API}${route}`, {
            method,
            headers: {
                Authorization: `Bearer ${token}`,
                ...(body ? { "Content-Type": "application/json; charset=utf-8" } : {}),
            },
            body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(60_000),
        });
        const text = await response.text();
        let json = null;
        try {
            json = text ? JSON.parse(text) : null;
        } catch {
            // Reported below with the status.
        }
        return { status: response.status, json, text };
    };
}

/** The total size GitCode serves for a release file, or null when it does not serve it. */
async function servedSize(tag, name) {
    const url = `${SITE}/${OWNER}/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
    try {
        const response = await fetch(url, { headers: { Range: "bytes=0-0" }, signal: AbortSignal.timeout(60_000) });
        await response.body?.cancel();
        if (response.status === 206) {
            const total = /\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
            return total ? Number(total[1]) : null;
        }
        if (response.status === 200) {
            const length = response.headers.get("content-length");
            return length === null ? null : Number(length);
        }
        return null;
    } catch {
        return null;
    }
}

/** The served bytes of a small release file, or null when it cannot be read. */
async function servedBytes(tag, name) {
    const url = `${SITE}/${OWNER}/${REPO}/releases/download/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
    try {
        const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
        if (!response.ok) {
            return null;
        }
        return Buffer.from(await response.arrayBuffer());
    } catch {
        return null;
    }
}

/** `servedSize` a few times over a minute: GitCode lists a file a moment after its upload ends. */
async function settledSize(tag, name, expected) {
    let served = null;
    for (let check = 0; check < 6; check += 1) {
        served = await servedSize(tag, name);
        if (served === expected) {
            return served;
        }
        await new Promise(resolve => setTimeout(resolve, 10_000));
    }
    return served;
}

/**
 * PUT a file to the presigned URL GitCode hands out, streamed from disk with the Content-Length the
 * storage behind it insists on (a streamed fetch body has none, and these files are too large to
 * hold in memory). Counts what it sends, so it can say how far it has got and give up on a
 * connection that has stopped carrying anything.
 */
function putFile(file, url, headers, name) {
    const size = fs.statSync(file).size;
    const target = new URL(url);
    const client = target.protocol === "http:" ? http : https;
    return new Promise(resolve => {
        const started = Date.now();
        let sent = 0;
        let windowStart = started;
        let windowSent = 0;
        let finished = false;
        const finish = result => {
            if (finished) {
                return;
            }
            finished = true;
            clearInterval(watch);
            // An abandoned upload must not go on reading the file into a closed connection.
            body.destroy();
            resolve(result);
        };
        const request = client.request(target, {
            method: "PUT",
            headers: { ...(headers ?? {}), "Content-Length": String(size) },
        }, response => {
            response.resume();
            response.on("end", () => finish({
                ok: response.statusCode >= 200 && response.statusCode < 300,
                status: String(response.statusCode),
                error: "",
            }));
        });
        request.on("error", error => finish({ ok: false, status: "", error: error.message }));
        const body = fs.createReadStream(file);
        body.on("data", chunk => {
            sent += chunk.length;
            windowSent += chunk.length;
        });
        body.pipe(request);

        let lastReport = started;
        const watch = setInterval(() => {
            const now = Date.now();
            if (now - lastReport >= PROGRESS_EVERY_MS) {
                lastReport = now;
                const rate = sent / Math.max((now - started) / 1000, 0.001);
                console.log(`  ${name}: ${formatSize(sent)} of ${formatSize(size)} (${formatSize(rate)}/s)`);
            }
            if (now - windowStart >= STALL_WINDOW_MS) {
                if (windowSent / ((now - windowStart) / 1000) < STALL_BYTES_PER_SECOND && sent < size) {
                    request.destroy(new Error(`under ${formatSize(STALL_BYTES_PER_SECOND)}/s for ${STALL_WINDOW_MS / 60_000} minutes`));
                    return;
                }
                windowStart = now;
                windowSent = 0;
            }
        }, 5_000);
    });
}

/** Run `work` over `items`, at most `limit` at a time; rejects with the first failure once all have ended. */
async function inPool(items, limit, work) {
    const queue = [...items];
    const failures = [];
    const lane = async () => {
        for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
            try {
                await work(item);
            } catch (error) {
                failures.push(error);
            }
        }
    };
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
    if (failures.length > 0) {
        throw failures[0];
    }
}

function formatSize(bytes) {
    return bytes >= 1 << 20 ? `${(bytes / (1 << 20)).toFixed(1)} MB` : `${(bytes / 1024).toFixed(0)} KB`;
}

/**
 * Fail while GitCode's latest release is this pre-release.
 *
 * Studio updates to whatever GitCode calls latest, and marking a release as a pre-release does not
 * always take that away from it. Asked before the feeds go up, because a release without them is one
 * no Studio updates to: an installed stable version stays where it is until this is put right.
 */
async function assertNotLatest(call, tag) {
    const latest = await call("GET", `/repos/${OWNER}/${REPO}/releases/latest`);
    if (latest.status !== 200 || typeof latest.json?.tag_name !== "string") {
        throw new Error(`Reading GitCode's latest release answered ${latest.status}, so ${tag} is left without its latest*.yml. Run this again.`);
    }
    if (latest.json.tag_name === tag) {
        throw new Error(`GitCode calls ${tag} its latest release, and it is a pre-release. It is left without its latest*.yml, so no Studio updates to it. Set the newest finished version as the latest on ${SITE}/${OWNER}/${REPO}/releases, then run this again.`);
    }
}

async function main() {
    const args = parseArgs(process.argv.slice(2));
    const tag = args.tag;
    const from = args.from;
    if (!tag || !/^v\d+\.\d+\.\d+$/.test(tag)) {
        throw new Error(`Only stable vX.Y.Z releases are mirrored to GitCode; refusing tag ${tag || "(missing)"}.`);
    }
    if (!from) {
        throw new Error("Usage: --tag vX.Y.Z --from <directory holding the release's files> [--token-file <file>]");
    }
    const token = readToken(args);
    const call = api(token);

    const files = fs.readdirSync(from, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && RELEASE_FILE.test(entry.name))
        .map(entry => path.join(entry.parentPath ?? entry.path, entry.name));
    const names = files.map(file => path.basename(file));
    const duplicate = names.find((name, index) => names.indexOf(name) !== index);
    if (duplicate) {
        throw new Error(`Two files are called ${duplicate}; a release file is identified by its name.`);
    }
    if (!names.some(name => name.startsWith("latest") && name.endsWith(".yml"))) {
        throw new Error(`No latest*.yml in ${from}: without it the copy is a release no updater can read.`);
    }
    // Feeds last, so a feed never points at a file that is not there yet; the rest smallest first, so
    // a refusal shows up before the installers have spent minutes uploading. A signature is not a
    // feed: it goes up with the rest, and so is there before the feed it signs.
    const isFeed = file => path.basename(file).endsWith(".yml");
    files.sort((a, b) => Number(isFeed(a)) - Number(isFeed(b)) || fs.statSync(a).size - fs.statSync(b).size);
    const unsigned = files.filter(file => isFeed(file) && !names.includes(`${path.basename(file)}${SIGNATURE_SUFFIX}`));
    for (const feed of unsigned) {
        const name = path.basename(feed);
        console.log(`::warning::${name} has no ${name}${SIGNATURE_SUFFIX} on the release yet, so it is not copied. Sign it, attach the signature to the GitHub release, and run this again.`);
    }

    // A version with a suffix (v2.0.0-Beta) is a pre-release, as release.yml marks it on GitHub.
    // Unmarked, it becomes GitCode's latest release, which is the one Studio updates to; whether it did
    // all the same is asked before the feeds go up.
    const prerelease = tag.includes("-");

    let releaseAssets = [];
    let release = await call("GET", `/repos/${OWNER}/${REPO}/releases/tags/${encodeURIComponent(tag)}`);
    if (release.status === 404 || (release.status === 400 && /release/i.test(release.text))) {
        console.log(`Creating the ${tag} release on GitCode.`);
        const created = await call("POST", `/repos/${OWNER}/${REPO}/releases`, {
            tag_name: tag,
            name: tag,
            body: `NarraLeaf Studio ${tag}\n\n与 GitHub 上的同名发行版是同一批文件，供无法顺畅访问 GitHub 时下载。更新说明见 ${GITHUB_RELEASE}/${tag}\n\nThe same files as the GitHub release of the same name. Release notes: ${GITHUB_RELEASE}/${tag}`,
            target_commitish: TARGET_BRANCH,
            ...(prerelease ? { release_status: "pre" } : {}),
        });
        if (created.status < 200 || created.status >= 300) {
            throw new Error(`Creating the release answered ${created.status}: ${created.text.slice(0, 500)}`);
        }
        releaseAssets = Array.isArray(created.json?.assets) ? created.json.assets : [];
    } else if (release.status !== 200) {
        throw new Error(`Reading the release answered ${release.status}: ${release.text.slice(0, 500)}`);
    } else {
        releaseAssets = Array.isArray(release.json?.assets) ? release.json.assets : [];
    }

    const upload = async file => {
        const name = path.basename(file);
        const size = fs.statSync(file).size;
        const already = await servedSize(tag, name);
        let same = already === size;
        if (same && size <= SMALL_CONTENT_COMPARE) {
            const served = await servedBytes(tag, name);
            same = served !== null && served.equals(fs.readFileSync(file));
        }
        if (same) {
            console.log(`= ${name} (${formatSize(size)}) is already there.`);
            return;
        }
        if (already !== null) {
            const id = releaseAssets.find(asset => asset?.type === "attach" && asset.name === name)?.id;
            if (!id) {
                throw new Error(`${name} is already on GitCode at ${already} bytes, not ${size}, and its attachment id is not in the release. Delete it from the release page and run this again.`);
            }
            console.log(`~ ${name} changed (${formatSize(already)} -> ${formatSize(size)}); replacing it.`);
            const removed = await call("DELETE", `/repos/${OWNER}/${REPO}/releases/${encodeURIComponent(tag)}/attach_files/${id}?access_token=${encodeURIComponent(token)}`);
            if (removed.status < 200 || removed.status >= 300) {
                throw new Error(`Deleting the old ${name} answered ${removed.status}: ${removed.text.slice(0, 200)}`);
            }
            releaseAssets = releaseAssets.filter(asset => asset.id !== id);
        }

        let done = false;
        for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS && !done; attempt += 1) {
            const target = await call("GET", `/repos/${OWNER}/${REPO}/releases/${encodeURIComponent(tag)}/upload_url?file_name=${encodeURIComponent(name)}`);
            const url = target.json?.url;
            if (!url) {
                console.log(`  ${name}: no upload address (answered ${target.status}), attempt ${attempt}/${UPLOAD_ATTEMPTS}`);
                continue;
            }
            console.log(`  ${name}: uploading ${formatSize(size)}${attempt > 1 ? `, attempt ${attempt}/${UPLOAD_ATTEMPTS}` : ""}`);
            const started = Date.now();
            const put = await putFile(file, url, target.json.headers, name);
            const seconds = Math.max((Date.now() - started) / 1000, 0.001);
            if (!put.ok) {
                console.log(`  ${name}: upload answered ${put.status || "nothing"} ${put.error}, attempt ${attempt}/${UPLOAD_ATTEMPTS}`);
                continue;
            }
            const served = await settledSize(tag, name, size);
            if (served !== size) {
                console.log(`  ${name}: GitCode serves ${served ?? "nothing"} bytes after the upload, expected ${size}, attempt ${attempt}/${UPLOAD_ATTEMPTS}`);
                continue;
            }
            console.log(`+ ${name} (${formatSize(size)}, ${formatSize(size / seconds)}/s)`);
            done = true;
        }
        if (!done) {
            throw new Error(`${name} did not reach GitCode after ${UPLOAD_ATTEMPTS} attempts.`);
        }
    };

    // Everything but the feeds side by side; the feeds once the rest is there, one at a time.
    await inPool(files.filter(file => !isFeed(file)), PARALLEL_UPLOADS, upload);
    if (prerelease) {
        await assertNotLatest(call, tag);
    }
    for (const feed of files.filter(file => isFeed(file) && !unsigned.includes(file))) {
        await upload(feed);
    }
    if (unsigned.length > 0) {
        console.log(`${tag} is on GitCode without ${unsigned.map(file => path.basename(file)).join(", ")}: ${SITE}/${OWNER}/${REPO}/releases/${tag}`);
        return;
    }
    console.log(`${tag} is on GitCode: ${SITE}/${OWNER}/${REPO}/releases/${tag}`);
}

main().catch(error => {
    console.error(`::error::${error.message}`);
    process.exitCode = 1;
});
