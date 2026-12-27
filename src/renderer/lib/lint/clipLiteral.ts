/** Longest literal carried into the message; past this it is clipped, as a story excerpt is. */
const TEXT_EXCERPT_MAX_CHARS = 48;

export function clipLiteral(text: string): string {
    const flattened = text.replace(/\s+/g, " ").trim();
    return flattened.length > TEXT_EXCERPT_MAX_CHARS
        ? `${flattened.slice(0, TEXT_EXCERPT_MAX_CHARS - 1)}…`
        : flattened;
}
