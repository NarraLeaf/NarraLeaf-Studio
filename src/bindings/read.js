const path = require("node:path");
const { privateBindingsRoot } = require("./locate");
const {
    ASSET_ARCHIVE_FILENAME,
    ARCHIVE_READER_FILENAME,
    OVERLAY_FILE_EXTENSION,
    OVERLAY_DESCRIPTOR_ENTRY,
    PrivateBindingsUnavailableError,
} = require("./index");

function callReadBinding(name, args) {
    const root = privateBindingsRoot();
    if (!root) {
        throw new PrivateBindingsUnavailableError(`@narraleaf/bindings/read.${name}`);
    }
    const bindings = require(path.join(root, "dist", "read.js"));
    return bindings[name](...args);
}

function isPackedPayload(buffer) { return callReadBinding("isPackedPayload", [buffer]); }
function createAssetReader(binaryPath) { return callReadBinding("createAssetReader", [binaryPath]); }
function openAssetArchive(binaryPath, filePath) {
    return callReadBinding("openAssetArchive", [binaryPath, filePath]);
}
function openAssetOverlay(binaryPath, filePath, options) {
    return callReadBinding("openAssetOverlay", [binaryPath, filePath, options]);
}

module.exports = {
    ASSET_ARCHIVE_FILENAME,
    ARCHIVE_READER_FILENAME,
    OVERLAY_FILE_EXTENSION,
    OVERLAY_DESCRIPTOR_ENTRY,
    isPackedPayload,
    createAssetReader,
    openAssetArchive,
    openAssetOverlay,
};
