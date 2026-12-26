import path from "path";
import { describe, expect, it } from "vitest";
import { payloadReaderCopiesRoot, requireOwnFolder, type FolderStats } from "./payloadReaderCopies";

const folder = (overrides: Partial<{ directory: boolean; uid: number; mode: number }> = {}): FolderStats => ({
    isDirectory: () => overrides.directory ?? true,
    uid: overrides.uid ?? 1000,
    mode: overrides.mode ?? 0o40700,
});

describe("payloadReaderCopiesRoot", () => {
    it("is one folder under the temp folder where each account has its own", () => {
        expect(payloadReaderCopiesRoot("/t", null)).toBe(path.join("/t", "narraleaf-payload-readers"));
    });

    it("carries the account's id where the temp folder is one for the machine", () => {
        expect(payloadReaderCopiesRoot("/tmp", 1000)).toBe(path.join("/tmp", "narraleaf-payload-readers-1000"));
        expect(payloadReaderCopiesRoot("/tmp", 1001)).not.toBe(payloadReaderCopiesRoot("/tmp", 1000));
    });
});

describe("requireOwnFolder", () => {
    it("takes a directory this account owns that nobody else may write into", () => {
        expect(() => requireOwnFolder("/tmp/x", folder(), 1000)).not.toThrow();
        expect(() => requireOwnFolder("/tmp/x", folder({ mode: 0o40755 }), 1000)).not.toThrow();
    });

    it("refuses one another account owns", () => {
        expect(() => requireOwnFolder("/tmp/x", folder({ uid: 1001 }), 1000)).toThrow(/\/tmp\/x/);
    });

    it("refuses one group or others may write into", () => {
        expect(() => requireOwnFolder("/tmp/x", folder({ mode: 0o40775 }), 1000)).toThrow();
        expect(() => requireOwnFolder("/tmp/x", folder({ mode: 0o40707 }), 1000)).toThrow();
    });

    it("refuses what is not a real directory", () => {
        expect(() => requireOwnFolder("/tmp/x", folder({ directory: false }), 1000)).toThrow();
    });

    it("checks nothing where the platform has no account id", () => {
        expect(() => requireOwnFolder("/tmp/x", folder({ uid: 1001, mode: 0o40777 }), null)).not.toThrow();
    });
});
