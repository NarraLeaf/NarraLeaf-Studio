/**
 * Reading and writing a map of records by a key somebody else chose.
 *
 * A project's documents hold their records in plain objects - scenes by id, blocks by id, assets by
 * id, translation units by id - and an operation names the record it is about by that id. The id
 * arrives from another machine: a teammate's Studio, or the Team server. A plain object answers more
 * names than it holds, and that is the whole hazard:
 *
 *  - `scenes["__proto__"]` is `Object.prototype`. An applier that looked a scene up that way found
 *    one, wrote the operation's fields onto it, and from then on every object in the process had
 *    them - on the server for as long as it runs and again whenever it replays its log, and in every
 *    Studio following the project.
 *  - `records["__proto__"] = record` does not file a record: it replaces the map's prototype, so the
 *    map goes on answering for ids it does not hold, with values the sender chose, while nothing of
 *    it is written to disk.
 *  - `records["constructor"]` and `records["toString"]` are functions every object inherits. They
 *    are truthy, so "is there a record under this id" said yes.
 *
 * So there is one rule, in two halves, and every applier keeps both:
 *
 *  - **A record is looked up with {@link ownEntry}**, which answers only for a key the map itself
 *    holds. An id that names nothing is then simply a record that is not there, and each operation
 *    already says what it does about that.
 *  - **Nothing is filed under a key {@link isForbiddenRecordKey} names.** Each applier refuses such
 *    a record the way it already refuses one it cannot file: a story row as it refuses a row that
 *    is already there, a record in a batch as it leaves out one with no id.
 *
 * No id Studio mints is one of those keys - they are UUIDs, or built from one behind a prefix - so
 * the second half takes nothing away from a project. Two maps are keyed by something Studio does
 * not mint, and neither is held to it:
 *
 *  - **Translation units and voice takes** are keyed by ids that also arrive in a translator's
 *    exchange file, and the editor has always kept every one of them, `__proto__` included, as an
 *    ordinary key. They are filed with {@link defineEntry}, under any id.
 *  - **Named localization keys** are keyed by a name an author types, and `constructor` is a name
 *    an author may give one. They are held to the rule for those names instead - see
 *    `applyLocalizationKeyOpToDocument`.
 *
 * An index this code builds for itself out of a list - records by id, children by parent - is a
 * `Map`, which has neither problem. The rule above is for the maps a document is made of, which are
 * plain objects because they are what is written to disk.
 *
 * Pure, and imported by the kernel the Team server runs: both sides have to refuse the same keys,
 * or one of them holds a record the other does not.
 */

/**
 * The entry a map holds under a key of its own, or undefined.
 *
 * Never an inherited member, whatever the key: this is how a record is looked up by an id that
 * arrived from another machine. A key that is not a string names nothing.
 */
export function ownEntry<T>(map: Readonly<Record<string, T>> | null | undefined, key: unknown): T | undefined {
    if (map === null || map === undefined || typeof key !== "string" || !Object.hasOwn(map, key)) {
        return undefined;
    }
    return map[key];
}

/**
 * Whether nothing may be filed under this key.
 *
 * `__proto__` is the one that is not a key at all - assigning to it replaces the map's prototype.
 * `constructor` and `prototype` are refused with it because they are the two steps from any object
 * to `Object.prototype`, and a reader somewhere that walks a map without {@link ownEntry} must not
 * be handed a record where it expects them. Anything that is not a string is refused as well: a key
 * is coerced on its way into an object, and `["__proto__"]` coerces to the same thing.
 */
export function isForbiddenRecordKey(key: unknown): boolean {
    return typeof key !== "string" || key === "__proto__" || key === "constructor" || key === "prototype";
}

/**
 * File a value under any key at all, as an ordinary key of the map.
 *
 * For a map whose keys are not Studio's to mint (see the top of this file). Assigning would do for
 * every key but one: `map["__proto__"] = value` replaces the map's prototype instead of filing
 * anything, and the value is then missing from the file the map is written to while every lookup
 * that misses finds it. Defining the property files it like any other, and it is written and read
 * back as what it is.
 */
export function defineEntry<T>(map: Record<string, T>, key: string, value: T): void {
    Object.defineProperty(map, key, { value, enumerable: true, configurable: true, writable: true });
}
