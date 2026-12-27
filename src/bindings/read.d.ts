export {
    ASSET_ARCHIVE_FILENAME,
    ARCHIVE_READER_FILENAME,
    OVERLAY_FILE_EXTENSION,
    OVERLAY_DESCRIPTOR_ENTRY,
} from "./index";

export interface AssetArchiveReader {
    has(name: string): boolean;
    names(): string[];
    read(name: string): Promise<Buffer>;
    close(): Promise<void>;
}

export interface RuntimeReader {
    isPacked(buffer: Buffer): boolean;
    wrapKey(rawKey: Buffer): string;
    pack(plain: Buffer, obfKey: string): Buffer;
    unpack(envelope: Buffer, obfKey: string): Buffer;
    slice(data: Buffer, obfKey: string, iv: Buffer, streamOffset: number): Buffer;
    sliceWith(data: Buffer, secret: Buffer, nonce: Buffer, streamOffset: number, gate: Buffer): Buffer;
    sliceLocal(data: Buffer, nonce: Buffer, streamOffset: number, gate: Buffer): Buffer;
}

export interface AssetOverlayReader extends AssetArchiveReader {
    proven: boolean;
}

export interface AssetOverlayOpenOptions {
    verificationKey?: string;
}

export declare function isPackedPayload(buffer: Buffer): boolean;
export declare function createAssetReader(binaryPath: string): RuntimeReader;
export declare function openAssetArchive(binaryPath: string, filePath: string): Promise<AssetArchiveReader>;
export declare function openAssetOverlay(
    binaryPath: string,
    filePath: string,
    options?: AssetOverlayOpenOptions,
): Promise<AssetOverlayReader>;
