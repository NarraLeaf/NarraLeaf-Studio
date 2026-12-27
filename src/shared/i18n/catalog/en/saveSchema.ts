/**
 * `saveSchema` - the project's save fields, edited from a save node's card.
 *
 * The names are the author's own; everything here is chrome around them. There is no explanatory
 * string and no empty state: an empty list with an add button under it is already the whole answer
 * to "what does a slot carry", and a paragraph saying so would be one more thing to read every time.
 */
export const saveSchema = {
    title: "Save fields",
    open: "Save fields",
    field: {
        name: "Name",
        type: "Type",
        default: "Default",
        defaultPlaceholder: "default",
        add: "Add field",
        remove: "Remove field",
        removeArmed: "Click again to remove this field",
        newName: "Field",
    },
} as const;
