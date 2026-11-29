/**
 * Tag palette keys and labels shared between the frontend and the backend API
 * (docs/specs/active/tag-system.md §4.2, ai-mcp-templates-images-tags.md §4.8).
 *
 * A `tags` row stores a palette key (or empty string for neutral), never a hex
 * value. The frontend pairs these keys with its light/dark fill and ink colours
 * in `frontend/src/utils/tagPalette.js`.
 */

export const NEUTRAL_TAG_COLOR = 'neutral';

/** @type {ReadonlyArray<{ key: string, label: string }>} */
export const TAG_PALETTE_META = Object.freeze([
    Object.freeze({ key: 'neutral', label: 'Neutral' }),
    Object.freeze({ key: 'rose', label: 'Rose' }),
    Object.freeze({ key: 'coral', label: 'Coral' }),
    Object.freeze({ key: 'apricot', label: 'Apricot' }),
    Object.freeze({ key: 'butter', label: 'Butter' }),
    Object.freeze({ key: 'pistachio', label: 'Pistachio' }),
    Object.freeze({ key: 'mint', label: 'Mint' }),
    Object.freeze({ key: 'seafoam', label: 'Seafoam' }),
]);

/** @type {ReadonlyArray<string>} */
export const TAG_PALETTE_KEYS = Object.freeze(TAG_PALETTE_META.map((entry) => entry.key));

const BY_KEY = new Map(TAG_PALETTE_META.map((entry) => [entry.key, entry]));

/**
 * The palette key a stored colour stands for: itself when it is a key, else
 * `neutral` (empty, unknown, or anything another client wrote).
 * @param {unknown} color
 * @returns {string}
 */
export function tagColorKey(color) {
    return typeof color === 'string' && BY_KEY.has(color) ? color : NEUTRAL_TAG_COLOR;
}

/**
 * The display label for a stored colour (Neutral for anything unknown).
 * @param {unknown} color
 * @returns {string}
 */
export function tagColorLabel(color) {
    return BY_KEY.get(tagColorKey(color)).label;
}

/**
 * Whether a value may be written as a tag colour: a palette key, or empty for
 * neutral.
 * @param {unknown} color
 * @returns {boolean}
 */
export function isTagColor(color) {
    return color === '' || (typeof color === 'string' && BY_KEY.has(color));
}
