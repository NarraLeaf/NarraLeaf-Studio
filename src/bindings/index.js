const path = require("node:path");
const { privateBindingsRoot } = require("./locate");

const ASSET_ARCHIVE_FILENAME = "assets.bin";
const ARCHIVE_READER_FILENAME = "bindings.node";
const OVERLAY_FILE_EXTENSION = ".assetpatch";
const OVERLAY_DESCRIPTOR_ENTRY = "layer";

class PrivateBindingsUnavailableError extends Error {
    constructor(feature) {
        super(
            `${feature} requires the private @narraleaf/bindings package, which is not installed in this community build. `
            + "Run `yarn install:private` in a checkout with NarraLeaf GitHub Packages access, or disable this feature.",
        );
        this.name = "PrivateBindingsUnavailableError";
        this.code = "NLS_PRIVATE_BINDINGS_UNAVAILABLE";
    }
}

function privateBindingsAvailable() {
    return privateBindingsRoot() !== null;
}

function privateBindingsPackageRoot() {
    const root = privateBindingsRoot();
    if (!root) {
        throw new PrivateBindingsUnavailableError("Loading private bindings files");
    }
    return root;
}

function requirePrivateBindings(feature) {
    if (!privateBindingsRoot()) {
        throw new PrivateBindingsUnavailableError(feature);
    }
}

function callBinding(name, args) {
    const root = privateBindingsRoot();
    if (!root) {
        throw new PrivateBindingsUnavailableError(`@narraleaf/bindings.${name}`);
    }
    const bindings = require(path.join(root, "dist", "index.js"));
    return bindings[name](...args);
}

function wrapPackKey(rawKey) { return callBinding("wrapPackKey", [rawKey]); }
function packBuffer(plain, packKey) { return callBinding("packBuffer", [plain, packKey]); }
function isPackedPayload(buffer) { return callBinding("isPackedPayload", [buffer]); }
function archiveReaderPath() { return callBinding("archiveReaderPath", []); }
function archiveReaderPathFor(target) { return callBinding("archiveReaderPathFor", [target]); }
function createProjectToken() { return callBinding("createProjectToken", []); }
function projectStamp(projectMaterial, titleId) { return callBinding("projectStamp", [projectMaterial, titleId]); }
function prepareArchiveReader(destinations, options, compileFor) {
    return callBinding("prepareArchiveReader", [destinations, options, compileFor]);
}
function createAssetArchive(filePath, destinations, options, compileFor, sealing) {
    return callBinding("createAssetArchive", [filePath, destinations, options, compileFor, sealing]);
}
function createAssetOverlay(filePath, options, compileFor) {
    return callBinding("createAssetOverlay", [filePath, options, compileFor]);
}

module.exports = {
    ASSET_ARCHIVE_FILENAME,
    ARCHIVE_READER_FILENAME,
    OVERLAY_FILE_EXTENSION,
    OVERLAY_DESCRIPTOR_ENTRY,
    PrivateBindingsUnavailableError,
    wrapPackKey,
    packBuffer,
    isPackedPayload,
    archiveReaderPath,
    archiveReaderPathFor,
    createProjectToken,
    projectStamp,
    prepareArchiveReader,
    createAssetArchive,
    createAssetOverlay,
    privateBindingsAvailable,
    privateBindingsPackageRoot,
    requirePrivateBindings,
};
