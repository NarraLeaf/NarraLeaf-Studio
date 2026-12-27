export declare const ASSET_ARCHIVE_FILENAME: "assets.bin";
export declare const ARCHIVE_READER_FILENAME: "bindings.node";
export declare const OVERLAY_FILE_EXTENSION: ".assetpatch";
export declare const OVERLAY_DESCRIPTOR_ENTRY: "layer";

export interface AssetArchiveOptions {
    projectMaterial: string;
    titleId: string;
}

export interface ReaderBuildOptions {
    compiler: string;
    archiveDir?: string;
    workDir?: string;
}

export type ArchiveReaderDestinations = string | Record<string, string>;

export interface AssetArchiveWriter {
    add(name: string, data: Buffer): Promise<void>;
    finalize(): Promise<void>;
}

export interface AssetArchiveSealing {
    threads?: number;
}

export interface AssetOverlayOptions extends AssetArchiveOptions {
    proven?: boolean;
}

export declare class PrivateBindingsUnavailableError extends Error {
    constructor(feature: string);
    readonly code: "NLS_PRIVATE_BINDINGS_UNAVAILABLE";
}

export declare function wrapPackKey(rawKey: Buffer): string;
export declare function packBuffer(plain: Buffer, packKey: string): Buffer;
export declare function isPackedPayload(buffer: Buffer): boolean;
export declare function archiveReaderPath(): string;
export declare function archiveReaderPathFor(target: string): string;
export declare function createProjectToken(): string;
export declare function projectStamp(projectMaterial: string, titleId: string): string;
export declare function prepareArchiveReader(
    destinations: ArchiveReaderDestinations,
    options: AssetArchiveOptions,
    compileFor?: ReaderBuildOptions,
): Promise<void>;
export declare function createAssetArchive(
    filePath: string,
    destinations: ArchiveReaderDestinations,
    options?: AssetArchiveOptions,
    compileFor?: ReaderBuildOptions,
    sealing?: AssetArchiveSealing,
): Promise<AssetArchiveWriter>;
export declare function createAssetOverlay(
    filePath: string,
    options: AssetOverlayOptions,
    compileFor?: ReaderBuildOptions,
): Promise<AssetArchiveWriter>;

export declare function privateBindingsAvailable(): boolean;
export declare function privateBindingsPackageRoot(): string;
export declare function requirePrivateBindings(feature: string): void;
