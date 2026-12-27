/**
 * The native library loader, asked for only when a call needs it.
 *
 * koffi is a CommonJS module and every main bundle leaves it external, so a dynamic `import()` of it
 * answers with a namespace that has the module under `default` and none of its functions beside it.
 * The declared types say otherwise, so calling `load` on the namespace compiles and fails when run.
 */
export async function loadKoffi(): Promise<typeof import("koffi")> {
    const loaded = await import("koffi");
    return (loaded as unknown as { default?: typeof import("koffi") }).default ?? loaded;
}
