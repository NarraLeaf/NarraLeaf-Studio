/**
 * Reading files the author picks or pastes into the composer.
 *
 * Images become base64 attachments the provider adapters can send as vision input. Text files are
 * read as UTF-8 and bounded so one message cannot exhaust the context; other binary files are
 * refused with a reason the panel can name. Large raster images are scaled and re-encoded here so
 * they fit both the provider request and this machine's saved conversation.
 *
 * Comments in English per project convention.
 */

import type { SidechatUserAttachment } from "./providers";

export const MAX_MESSAGE_ATTACHMENTS = 6;
export const MAX_MESSAGE_IMAGES = 4;
export const MAX_MESSAGE_TEXT_CHARS = 120_000;

export const MAX_TEXT_FILE_CHARS = 60_000;

const MAX_TEXT_FILE_BYTES = 2 * 1024 * 1024;
const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024;
const KEEP_ORIGINAL_IMAGE_BYTES = 320 * 1024;
const MAX_IMAGE_BASE64_CHARS = 480_000;
const MAX_IMAGE_DIMENSION = 1440;

const IMAGE_MIME_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);
const IMAGE_EXTENSIONS: Record<string, string> = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    gif: "image/gif",
};
const MIME_EXTENSIONS: Record<string, string> = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "image/gif": ".gif",
};
const BINARY_EXTENSIONS = new Set([
    "7z", "avi", "bin", "bmp", "class", "db", "dll", "dmg", "doc", "docx", "eot", "exe", "flac",
    "gz", "ico", "iso", "jar", "m4a", "mkv", "mov", "mp3", "mp4", "ogg", "otf", "pdf", "ppt",
    "pptx", "psd", "rar", "so", "sqlite", "tar", "tif", "tiff", "ttf", "wav", "webm", "woff",
    "woff2", "xls", "xlsx", "zip",
]);

export type AttachmentError = "unsupported" | "too_large" | "unreadable" | "limit" | "image_limit" | "text_limit";

export type ReadAttachmentResult =
    | { ok: true; attachment: SidechatUserAttachment }
    | { ok: false; error: AttachmentError; name: string };

function normalizedMime(file: Pick<File, "name" | "type">): string {
    return (file.type || "").trim().toLowerCase();
}

function extensionOf(name: string): string {
    const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
    return match ? match[1].toLowerCase() : "";
}

function imageMimeOf(file: Pick<File, "name" | "type">): string | null {
    const type = normalizedMime(file);
    if (type === "image/jpg") {
        return "image/jpeg";
    }
    if (IMAGE_MIME_TYPES.has(type)) {
        return type;
    }
    const byExtension = IMAGE_EXTENSIONS[extensionOf(file.name)];
    return byExtension ?? null;
}

function isUnsupportedImage(file: Pick<File, "name" | "type">): boolean {
    const type = normalizedMime(file);
    if (type.startsWith("image/") && type !== "image/svg+xml") {
        return true;
    }
    const extension = extensionOf(file.name);
    return ["bmp", "ico", "tif", "tiff"].includes(extension);
}

export function attachmentDisplayName(file: Pick<File, "name" | "type">, index = 0): string {
    const given = typeof file.name === "string" ? file.name.trim() : "";
    if (given !== "") {
        return given.slice(0, 180);
    }
    const type = normalizedMime(file);
    const extension = MIME_EXTENSIONS[type] ?? (IMAGE_EXTENSIONS[extensionOf(file.name)] ? `.${extensionOf(file.name)}` : "");
    const prefix = type.startsWith("image/") ? "image" : "file";
    return `${prefix}-${index + 1}${extension}`;
}

export function attachmentDataUrl(attachment: Pick<SidechatUserAttachment, "mimeType" | "content">): string {
    return `data:${attachment.mimeType};base64,${attachment.content}`;
}

export function formatAttachmentSize(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) {
        return "0 B";
    }
    if (bytes < 1024) {
        return `${Math.round(bytes)} B`;
    }
    if (bytes < 1024 * 1024) {
        const value = bytes / 1024;
        return `${value < 10 ? value.toFixed(1) : Math.round(value)} KB`;
    }
    const value = bytes / (1024 * 1024);
    return `${value < 10 ? value.toFixed(1) : Math.round(value)} MB`;
}

/** Files carried by a paste event, including a screenshot copied from the clipboard. */
export function clipboardFiles(data: Pick<DataTransfer, "items" | "files"> | null): File[] {
    if (!data) {
        return [];
    }
    const fromItems: File[] = [];
    if (data.items) {
        for (let index = 0; index < data.items.length; index += 1) {
            const item = data.items[index];
            if (item?.kind !== "file") {
                continue;
            }
            const file = item.getAsFile();
            if (file) {
                fromItems.push(file);
            }
        }
    }
    if (fromItems.length > 0) {
        return fromItems;
    }
    const fromFiles: File[] = [];
    if (data.files) {
        for (let index = 0; index < data.files.length; index += 1) {
            const file = data.files[index];
            if (file) {
                fromFiles.push(file);
            }
        }
    }
    return fromFiles;
}

function base64OfBytes(bytes: Uint8Array): string {
    let binary = "";
    const chunk = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunk) {
        binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
    }
    return btoa(binary);
}

async function readBase64(file: Blob): Promise<string> {
    if (typeof FileReader !== "undefined") {
        return await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const result = typeof reader.result === "string" ? reader.result : "";
                const comma = result.indexOf(",");
                if (comma < 0) {
                    reject(new Error("The file reader returned no data."));
                    return;
                }
                resolve(result.slice(comma + 1));
            };
            reader.onerror = () => reject(reader.error ?? new Error("The file could not be read."));
            reader.readAsDataURL(file);
        });
    }
    return base64OfBytes(new Uint8Array(await file.arrayBuffer()));
}

async function loadImageElement(dataUrl: string): Promise<HTMLImageElement> {
    return await new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new Error("The image could not be decoded."));
        image.src = dataUrl;
    });
}

function renderJpeg(source: CanvasImageSource, width: number, height: number, maxDimension: number, quality: number): string {
    const scale = Math.min(1, maxDimension / Math.max(width, height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) {
        throw new Error("The canvas is unavailable.");
    }
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", quality);
}

function base64FromDataUrl(dataUrl: string): string {
    const comma = dataUrl.indexOf(",");
    return comma < 0 ? "" : dataUrl.slice(comma + 1);
}

async function readImageAttachment(file: File, name: string, mimeType: string): Promise<ReadAttachmentResult> {
    if (file.size > MAX_SOURCE_IMAGE_BYTES) {
        return { ok: false, error: "too_large", name };
    }
    const original = await readBase64(file);
    if (mimeType === "image/gif") {
        return original.length <= MAX_IMAGE_BASE64_CHARS
            ? { ok: true, attachment: { kind: "image", name, mimeType, content: original, size: file.size } }
            : { ok: false, error: "too_large", name };
    }
    if (file.size <= KEEP_ORIGINAL_IMAGE_BYTES && original.length <= MAX_IMAGE_BASE64_CHARS) {
        return { ok: true, attachment: { kind: "image", name, mimeType, content: original, size: file.size } };
    }

    let source: CanvasImageSource;
    let width: number;
    let height: number;
    let close: (() => void) | undefined;
    try {
        if (typeof createImageBitmap === "function") {
            const bitmap = await createImageBitmap(file);
            source = bitmap;
            width = bitmap.width;
            height = bitmap.height;
            close = () => bitmap.close();
        } else {
            const image = await loadImageElement(`data:${mimeType};base64,${original}`);
            source = image;
            width = image.naturalWidth || image.width;
            height = image.naturalHeight || image.height;
        }
    } catch {
        return { ok: false, error: "unreadable", name };
    }

    try {
        const attempts: Array<[number, number]> = [
            [MAX_IMAGE_DIMENSION, 0.84],
            [1152, 0.78],
            [920, 0.72],
            [720, 0.66],
            [560, 0.60],
        ];
        for (const [dimension, quality] of attempts) {
            const encoded = base64FromDataUrl(renderJpeg(source, width, height, dimension, quality));
            if (encoded.length <= MAX_IMAGE_BASE64_CHARS) {
                return { ok: true, attachment: { kind: "image", name, mimeType: "image/jpeg", content: encoded, size: file.size } };
            }
        }
        return { ok: false, error: "too_large", name };
    } catch {
        return { ok: false, error: "unreadable", name };
    } finally {
        close?.();
    }
}

async function readTextAttachment(file: File, name: string): Promise<ReadAttachmentResult> {
    if (file.size > MAX_TEXT_FILE_BYTES) {
        return { ok: false, error: "too_large", name };
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.includes(0)) {
        return { ok: false, error: "unsupported", name };
    }
    const decoded = new TextDecoder("utf-8").decode(bytes);
    const replacements = (decoded.match(/\uFFFD/g) ?? []).length;
    if (replacements > Math.max(4, decoded.length * 0.01)) {
        return { ok: false, error: "unsupported", name };
    }
    const text = decoded.charCodeAt(0) === 0xFEFF ? decoded.slice(1) : decoded;
    const truncated = text.length > MAX_TEXT_FILE_CHARS;
    return {
        ok: true,
        attachment: {
            kind: "file",
            name,
            mimeType: normalizedMime(file) || "text/plain",
            content: truncated ? text.slice(0, MAX_TEXT_FILE_CHARS) : text,
            size: file.size,
            ...(truncated ? { truncated: true } : {}),
        },
    };
}

/** Read one picked or pasted file into an attachment, or tell the panel why it cannot be used. */
export async function readAttachmentFile(file: File, index = 0): Promise<ReadAttachmentResult> {
    const name = attachmentDisplayName(file, index);
    try {
        const imageMime = imageMimeOf(file);
        if (imageMime) {
            return await readImageAttachment(file, name, imageMime);
        }
        if (isUnsupportedImage(file)) {
            return { ok: false, error: "unsupported", name };
        }
        const extension = extensionOf(file.name);
        if (extension !== "svg" && BINARY_EXTENSIONS.has(extension)) {
            return { ok: false, error: "unsupported", name };
        }
        return await readTextAttachment(file, name);
    } catch {
        return { ok: false, error: "unreadable", name };
    }
}
