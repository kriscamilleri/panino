/**
 * The YAML-like front matter block at the top of a Document: a `---` line,
 * `key: value` lines, and a closing `---`. Only flat `key: value` pairs are
 * read; nested values (indented lines), list items and comments may sit in the
 * block and are skipped. Shared by the frontend (Preview, templates) and the
 * API (server-side rendering, Document properties), so both read a Document
 * the same way. `readTags` reads the one list the parser skips, `tags`.
 *
 * Every line is read in time linear in its length: a Document can be 2 MiB,
 * and the API reads the front matter of thousands of Documents per query.
 */

const FRONT_MATTER_FENCE = '---';
const LINE_TERMINATOR = /[\r\u2028\u2029]/;

/** The key of a `key: value` line (text before the first colon), or null. */
function lineKey(line) {
    const colon = line.indexOf(':');
    return colon > 0 ? line.slice(0, colon).trim() : null;
}

/**
 * A line that belongs in a YAML block: blank, `key: value`, indented (a nested
 * or continued value), a list item or a comment. Anything else — a sentence, a
 * heading — means the `---` lines around it are thematic breaks in the text.
 */
function isBlockLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return true;
    if (line[0] === ' ' || line[0] === '\t') return true;
    if (trimmed[0] === '#' || trimmed === '-' || trimmed.startsWith('- ')) return true;
    return Boolean(lineKey(line));
}

/**
 * Locate the block. `start` is the index of the opening fence line, `end` the
 * closing one; both are -1 when the Document has no block. A block opens on the
 * first non-blank line, closes at the next `---` line, and holds at least one
 * `key: value` line and only lines that belong in YAML. So a Document that
 * starts with a `---` rule above ordinary text has no front matter, and an
 * unclosed block is ordinary text until it is closed.
 * @param {string[]} lines
 * @returns {{ start: number, end: number }}
 */
export function findFrontMatterBlock(lines) {
    const none = { start: -1, end: -1 };
    let start = 0;
    while (start < lines.length && lines[start].trim() === '') start += 1;
    if (start >= lines.length || lines[start].trim() !== FRONT_MATTER_FENCE) return none;
    let keys = 0;
    for (let end = start + 1; end < lines.length; end += 1) {
        const line = lines[end];
        if (line.trim() === FRONT_MATTER_FENCE) return keys > 0 ? { start, end } : none;
        if (!isBlockLine(line)) return none;
        if (!/^[ \t#-]/.test(line) && lineKey(line)) keys += 1;
    }
    return none;
}

/**
 * Split a Document into its front matter values and the body after the block.
 * Without a block, the metadata is empty and the body is the whole Document.
 * @param {string} markdown
 * @returns {{ metadata: Object<string,string>, body: string }}
 */
export function parseFrontMatter(markdown) {
    if (!markdown) return { metadata: {}, body: '' };
    const lines = markdown.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);
    if (start === -1) return { metadata: {}, body: markdown };

    const metadata = {};
    for (let idx = start + 1; idx < end; idx += 1) {
        const line = lines[idx];
        if (!line.trim()) continue;
        // `key: value`: the key is before the first colon; the value needs at
        // least one character after it, on this line.
        const colon = line.indexOf(':');
        if (colon <= 0) continue;
        const rest = line.slice(colon + 1);
        if (!rest || LINE_TERMINATOR.test(rest)) continue;
        const key = line.slice(0, colon).trim();
        if (key) metadata[key] = rest.trim();
    }

    const body = lines.slice(end + 1).join('\n');
    return { metadata, body };
}

/**
 * A front matter value without the single or double quotes around it.
 * @param {string|undefined} value
 * @returns {string}
 */
export function unquoteValue(value) {
    const text = String(value ?? '').trim();
    const match = text.match(/^(["'])(.*)\1$/);
    return (match ? match[2] : text).trim();
}

/**
 * Set `key: value` lines in the Document's front matter, replacing a line with
 * the same key (compared case-insensitively) or adding one before the closing
 * fence. A Document without a closed block gets a new block at the top. Empty
 * values are skipped.
 * @param {string} markdown
 * @param {Object<string,string|null|undefined>} entries
 * @returns {string}
 */
export function setFrontMatterValues(markdown, entries) {
    const pairs = Object.entries(entries || {})
        .map(([key, value]) => [key, String(value ?? '').trim()])
        .filter(([key, value]) => key && value);
    const source = markdown ?? '';
    if (pairs.length === 0) return source;

    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);

    if (start === -1) {
        const block = [FRONT_MATTER_FENCE, ...pairs.map(([k, v]) => `${k}: ${v}`), FRONT_MATTER_FENCE];
        return source ? `${block.join(newline)}${newline}${newline}${source}` : `${block.join(newline)}${newline}`;
    }

    const inside = lines.slice(start + 1, end);
    const added = [];
    for (const [key, value] of pairs) {
        const wanted = key.toLowerCase();
        const at = inside.findIndex((line) => lineKey(line)?.toLowerCase() === wanted);
        if (at === -1) added.push(`${key}: ${value}`);
        else inside[at] = `${key}: ${value}`;
    }

    return [
        ...lines.slice(0, start + 1),
        ...inside,
        ...added,
        ...lines.slice(end),
    ].join(newline);
}

/**
 * Remove `key: value` lines (keys compared case-insensitively) from the
 * Document's front matter. A block left empty is removed with the blank line
 * that followed it.
 * @param {string} markdown
 * @param {string[]} keys
 * @returns {string}
 */
export function removeFrontMatterKeys(markdown, keys) {
    const source = markdown ?? '';
    const unwanted = new Set((keys || []).map((key) => key.toLowerCase()));
    if (unwanted.size === 0) return source;

    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);
    if (start === -1) return source;

    const inside = lines.slice(start + 1, end).filter((line) => {
        const key = lineKey(line);
        return !(key !== null && unwanted.has(key.toLowerCase()));
    });
    if (inside.length === end - start - 1) return source;

    if (inside.every((line) => line.trim() === '')) {
        let after = end + 1;
        if (after < lines.length && lines[after].trim() === '') after += 1;
        return [...lines.slice(0, start), ...lines.slice(after)].join(newline);
    }
    return [...lines.slice(0, start + 1), ...inside, ...lines.slice(end)].join(newline);
}

/** Longest tag name, in characters, after trimming. Longer names are ignored, never cut. */
export const MAX_TAG_LENGTH = 50;
/** Most tags read from one Document. */
export const MAX_TAGS_PER_DOCUMENT = 100;

const WHITESPACE = new Set([' ', '\t', '\n', '\r', '\f', '\v', ' ']);

/** Collapse runs of white space to one space and trim, without a regular expression. */
function collapseWhitespace(text) {
    let out = '';
    let pendingSpace = false;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (WHITESPACE.has(ch)) {
            pendingSpace = out.length > 0;
            continue;
        }
        if (pendingSpace) out += ' ';
        pendingSpace = false;
        out += ch;
    }
    return out;
}

/**
 * A tag name as written, trimmed and with white space collapsed, or null when
 * it is empty or longer than {@link MAX_TAG_LENGTH}.
 * @param {unknown} value
 * @returns {string|null}
 */
export function tagDisplayName(value) {
    if (typeof value !== 'string') return null;
    // Only a short value can be a name; checking first keeps the work small
    // however long a hostile line is.
    let text = value;
    if (text.length > MAX_TAG_LENGTH * 4) {
        text = text.trim();
        if (text.length > MAX_TAG_LENGTH * 4) return null;
    }
    const label = collapseWhitespace(text);
    if (!label || label.length > MAX_TAG_LENGTH) return null;
    return label;
}

/**
 * The canonical form of a tag name: trimmed, white space runs collapsed to one
 * space, letters lower-cased. The key of a `tags` row, of a tag filter and of
 * a `tag:` search part.
 * @param {unknown} value
 * @returns {string|null} null for an empty name or one over {@link MAX_TAG_LENGTH}
 */
export function canonicalTagName(value) {
    const label = tagDisplayName(value);
    return label === null ? null : label.toLowerCase();
}

/**
 * The end of a quoted scalar that opens at `from` (`text[from]` is the
 * quote): the index just past its closing quote, or -1 when it never closes.
 * Single quotes escape as `''`; double quotes escape with a backslash.
 * @param {string} text
 * @param {number} from
 * @returns {number}
 */
export function quotedScalarEnd(text, from) {
    const quote = text[from];
    for (let i = from + 1; i < text.length; i += 1) {
        const ch = text[i];
        if (quote === '"' && ch === '\\') {
            i += 1;
        } else if (ch === quote) {
            if (quote === "'" && text[i + 1] === "'") {
                i += 1;
                continue;
            }
            return i + 1;
        }
    }
    return -1;
}

/**
 * A value without a trailing YAML comment (` # …` or tab `#`), trimmed. A
 * `#` inside a quoted scalar is text, as in YAML: a quote opens a scalar only
 * at its start (the start of the value, or after `[` or `,`), so an
 * apostrophe inside a plain word is just a letter. Linear in the length.
 * @param {string} value
 * @returns {string}
 */
export function stripYamlComment(value) {
    const text = String(value ?? '');
    let scalarStart = true;
    for (let i = 0; i < text.length; i += 1) {
        const ch = text[i];
        if (scalarStart && (ch === '"' || ch === "'")) {
            const end = quotedScalarEnd(text, i);
            if (end === -1) break; // an unclosed quote runs to the end: no comment
            i = end - 1;
            scalarStart = false;
            continue;
        }
        if (ch === '#' && i > 0 && (text[i - 1] === ' ' || text[i - 1] === '\t')) return text.slice(0, i).trim();
        if (ch === '[' || ch === ',') scalarStart = true;
        else if (ch !== ' ' && ch !== '\t') scalarStart = false;
    }
    return text.trim();
}

const stripComment = stripYamlComment;

/** One scalar: the text between matching quotes (with YAML's escapes undone), or the trimmed text itself. */
function scalarValue(value) {
    const text = value.trim();
    if (text.length >= 2) {
        const quote = text[0];
        if ((quote === '"' || quote === "'") && quotedScalarEnd(text, 0) === text.length) {
            const inner = text.slice(1, -1);
            if (quote === "'") return inner.split("''").join("'");
            let out = '';
            for (let i = 0; i < inner.length; i += 1) {
                if (inner[i] === '\\' && i + 1 < inner.length) {
                    i += 1;
                    out += inner[i] === 'n' ? '\n' : inner[i] === 't' ? '\t' : inner[i];
                } else {
                    out += inner[i];
                }
            }
            return out;
        }
    }
    return text;
}

/**
 * The items of an inline list's inner text (`a, "b, c", 'd'`), split on commas
 * outside quotes. Stops after {@link MAX_TAGS_PER_DOCUMENT} items.
 * @param {string} inner
 * @returns {string[]}
 */
function inlineItems(inner, limit = MAX_TAGS_PER_DOCUMENT) {
    const items = [];
    let from = 0;
    let itemStart = true;
    for (let i = 0; i < inner.length && items.length <= limit; i += 1) {
        const ch = inner[i];
        if (itemStart && (ch === '"' || ch === "'")) {
            const end = quotedScalarEnd(inner, i);
            if (end === -1) break;
            i = end - 1;
            itemStart = false;
        } else if (ch === ',') {
            items.push(inner.slice(from, i));
            from = i + 1;
            itemStart = true;
        } else if (ch !== ' ' && ch !== '\t') {
            itemStart = false;
        }
    }
    if (items.length <= limit) items.push(inner.slice(from));
    return items;
}

/** A line of the block that holds a key at the top level (not indented, not a list item or comment). */
function isTopLevelKeyLine(line) {
    if (!line || line[0] === ' ' || line[0] === '\t' || line[0] === '-' || line[0] === '#') return false;
    return lineKey(line) !== null;
}

/**
 * The raw values a Document's front matter declares under `tags`, in order.
 * @param {string} markdown
 * @param {{ uncapped?: boolean }} [options]
 * @returns {string[]}
 */
function rawTagValues(markdown, { uncapped = false } = {}) {
    if (!markdown || typeof markdown !== 'string') return [];
    const lines = markdown.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);
    if (start === -1) return [];
    const inlineLimit = uncapped ? Number.POSITIVE_INFINITY : MAX_TAGS_PER_DOCUMENT;
    const blockLimit = uncapped ? Number.POSITIVE_INFINITY : MAX_TAGS_PER_DOCUMENT * 2;

    for (let idx = start + 1; idx < end; idx += 1) {
        const line = lines[idx];
        if (!isTopLevelKeyLine(line) || lineKey(line).toLowerCase() !== 'tags') continue;
        const value = stripComment(line.slice(line.indexOf(':') + 1));
        if (value) {
            if (value === '~' || value === 'null') return [];
            if (value[0] === '[') {
                // An unclosed inline list is a typo, not a tag named "[a, b".
                if (value[value.length - 1] !== ']') return [];
                return inlineItems(value.slice(1, -1), inlineLimit).map(scalarValue);
            }
            // `tags: - work` was meant as a list item.
            if (value.startsWith('- ')) return [scalarValue(value.slice(2))];
            return [scalarValue(value)];
        }
        // A block list on the following lines, up to the next key.
        const values = [];
        for (let item = idx + 1; item < end && values.length <= blockLimit; item += 1) {
            const trimmed = lines[item].trim();
            if (!trimmed || trimmed[0] === '#' || trimmed === '-') continue;
            if (!trimmed.startsWith('- ')) break;
            values.push(scalarValue(stripComment(trimmed.slice(2))));
        }
        return values;
    }
    return [];
}

/** Uncapped tag entries for lossless mutation (never silently drops tags past MAX_TAGS_PER_DOCUMENT). */
function readAllTagEntries(markdown) {
    const seen = new Set();
    const entries = [];
    for (const raw of rawTagValues(markdown, { uncapped: true })) {
        const label = tagDisplayName(raw);
        if (label === null) continue;
        const name = label.toLowerCase();
        if (seen.has(name)) continue;
        seen.add(name);
        entries.push({ name, label });
    }
    return entries;
}

/**
 * The tags a Document declares in its front matter, as `{ name, label }`:
 * `name` is the canonical name ({@link canonicalTagName}), `label` the first
 * spelling found. `tags` may be a list on the following lines, a single
 * string or an inline `[a, b]` list; items may be quoted, and a ` # comment`
 * is ignored. Duplicates are dropped, names that are empty or longer than
 * {@link MAX_TAG_LENGTH} are ignored, and at most
 * {@link MAX_TAGS_PER_DOCUMENT} are read. The block rules are
 * {@link findFrontMatterBlock}'s: an unclosed block has no tags. Linear in the
 * length of the text.
 * @param {string} markdown
 * @returns {{ name: string, label: string }[]}
 */
export function readTagEntries(markdown) {
    const seen = new Set();
    const entries = [];
    for (const raw of rawTagValues(markdown)) {
        const label = tagDisplayName(raw);
        if (label === null) continue;
        const name = label.toLowerCase();
        if (seen.has(name)) continue;
        seen.add(name);
        entries.push({ name, label });
        if (entries.length >= MAX_TAGS_PER_DOCUMENT) break;
    }
    return entries;
}

/**
 * The canonical names of the tags a Document declares, in order, without
 * duplicates (see {@link readTagEntries}).
 * @param {string} markdown
 * @returns {string[]}
 */
export function readTags(markdown) {
    return readTagEntries(markdown).map((entry) => entry.name);
}

const YAML_RESERVED_SCALARS = new Set(['~', 'null', 'true', 'false', 'yes', 'no']);

/**
 * Format one tag label as a YAML scalar so {@link readTagEntries} reads back
 * the exact same label (including commas, colons, hashes, quotes and spaces).
 * @param {string} label
 * @returns {string}
 */
function formatYamlTagScalar(label) {
    if (
        !label
        || YAML_RESERVED_SCALARS.has(label.toLowerCase())
        || /[,[\]{}#:"'\\]/.test(label)
        || /^[-?!&*%@`|>]/.test(label)
    ) {
        const escaped = label.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        return `"${escaped}"`;
    }
    return label;
}

/**
 * Locate the existing `tags` key and its style (`flow` or `block`) inside a
 * front matter block's lines.
 */
function locateTagsSection(lines, start, end) {
    for (let idx = start + 1; idx < end; idx += 1) {
        const line = lines[idx];
        if (!isTopLevelKeyLine(line) || lineKey(line).toLowerCase() !== 'tags') continue;
        const keyName = lineKey(line);
        const value = stripComment(line.slice(line.indexOf(':') + 1));
        if (value) {
            if (value[0] === '[' && value[value.length - 1] === ']') {
                return { keyLineIndex: idx, sectionEnd: idx + 1, keyName, style: 'flow', blockIndent: '  ' };
            }
            return { keyLineIndex: idx, sectionEnd: idx + 1, keyName, style: 'flow', blockIndent: '  ' };
        }
        // Empty value after `tags:`: scan following block list items.
        let sectionEnd = idx + 1;
        let blockIndent = '  ';
        let sawBlockItem = false;
        for (let item = idx + 1; item < end; item += 1) {
            const raw = lines[item];
            const trimmed = raw.trim();
            if (!trimmed || trimmed[0] === '#') {
                sectionEnd = item + 1;
                continue;
            }
            if (trimmed === '-' || trimmed.startsWith('- ')) {
                if (!sawBlockItem) {
                    const indentMatch = /^([ \t]*)/.exec(raw);
                    blockIndent = indentMatch ? indentMatch[1] : '  ';
                    sawBlockItem = true;
                }
                sectionEnd = item + 1;
                continue;
            }
            break;
        }
        // Trim trailing blank lines from the section so neighboring keys keep their spacing.
        while (sectionEnd > idx + 1 && !lines[sectionEnd - 1].trim()) sectionEnd -= 1;
        return {
            keyLineIndex: idx,
            sectionEnd,
            keyName,
            style: sawBlockItem ? 'block' : 'flow',
            blockIndent,
        };
    }
    return null;
}

function renderTagsSection(labels, { keyName = 'tags', style = 'flow', blockIndent = '  ' } = {}) {
    if (style === 'block') {
        return [`${keyName}:`, ...labels.map((label) => `${blockIndent}- ${formatYamlTagScalar(label)}`)];
    }
    return [`${keyName}: [${labels.map(formatYamlTagScalar).join(', ')}]`];
}

/**
 * Add tags to a Document's front matter `tags` list.
 *
 * Preserves existing list style (`flow` stays `[a, b]`, `block` stays `- a`; a
 * new list is written as a flow list). Adding only tags already present (in
 * canonical form) leaves the body byte-for-byte unchanged (`changed: false`).
 * Adding tags that would exceed {@link MAX_TAGS_PER_DOCUMENT} refuses without
 * mutating (`limitExceeded: true`).
 *
 * @param {string} markdown
 * @param {string[]} tagsToAdd
 * @returns {{ markdown: string, changed: boolean, tags: string[], limitExceeded: boolean }}
 */
export function addFrontMatterTags(markdown, tagsToAdd) {
    const source = markdown ?? '';
    const existing = readAllTagEntries(source);
    const seen = new Set(existing.map((entry) => entry.name));
    const toAdd = [];

    for (const raw of tagsToAdd || []) {
        const label = tagDisplayName(raw);
        if (!label) continue;
        const name = label.toLowerCase();
        if (seen.has(name)) continue;
        seen.add(name);
        toAdd.push({ name, label });
    }

    if (toAdd.length === 0) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name), limitExceeded: false };
    }
    if (existing.length + toAdd.length > MAX_TAGS_PER_DOCUMENT) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name), limitExceeded: true };
    }

    const nextEntries = [...existing, ...toAdd];
    const nextLabels = nextEntries.map((entry) => entry.label);
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);

    if (start === -1) {
        const rendered = renderTagsSection(nextLabels, { keyName: 'tags', style: 'flow' });
        const block = [FRONT_MATTER_FENCE, ...rendered, FRONT_MATTER_FENCE];
        const nextMarkdown = source
            ? `${block.join(newline)}${newline}${newline}${source}`
            : `${block.join(newline)}${newline}`;
        return { markdown: nextMarkdown, changed: true, tags: nextEntries.map((e) => e.name), limitExceeded: false };
    }

    const section = locateTagsSection(lines, start, end);
    if (!section) {
        const rendered = renderTagsSection(nextLabels, { keyName: 'tags', style: 'flow' });
        const nextLines = [...lines.slice(0, end), ...rendered, ...lines.slice(end)];
        return { markdown: nextLines.join(newline), changed: true, tags: nextEntries.map((e) => e.name), limitExceeded: false };
    }

    const rendered = renderTagsSection(nextLabels, section);
    const nextLines = [...lines.slice(0, section.keyLineIndex), ...rendered, ...lines.slice(section.sectionEnd)];
    return { markdown: nextLines.join(newline), changed: true, tags: nextEntries.map((e) => e.name), limitExceeded: false };
}

/**
 * Remove tags (matched in canonical form) from a Document's front matter `tags`
 * list. Removing only absent tags leaves the body byte-for-byte unchanged
 * (`changed: false`). When the last tag is removed, the `tags` key is removed
 * too (and an empty front matter block is removed with its trailing blank line).
 *
 * @param {string} markdown
 * @param {string[]} tagsToRemove
 * @returns {{ markdown: string, changed: boolean, tags: string[] }}
 */
export function removeFrontMatterTags(markdown, tagsToRemove) {
    const source = markdown ?? '';
    const unwanted = new Set();
    for (const raw of tagsToRemove || []) {
        const name = canonicalTagName(raw);
        if (name) unwanted.add(name);
    }
    const existing = readAllTagEntries(source);
    if (unwanted.size === 0 || existing.length === 0) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name) };
    }

    const kept = existing.filter((entry) => !unwanted.has(entry.name));
    if (kept.length === existing.length) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name) };
    }

    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    const lines = source.split(/\r?\n/);
    const { start, end } = findFrontMatterBlock(lines);
    if (start === -1) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name) };
    }

    const section = locateTagsSection(lines, start, end);
    if (!section) {
        return { markdown: source, changed: false, tags: existing.map((e) => e.name) };
    }

    if (kept.length === 0) {
        const inside = [...lines.slice(start + 1, section.keyLineIndex), ...lines.slice(section.sectionEnd, end)];
        if (inside.every((line) => line.trim() === '')) {
            let after = end + 1;
            if (after < lines.length && lines[after].trim() === '') after += 1;
            return { markdown: [...lines.slice(0, start), ...lines.slice(after)].join(newline), changed: true, tags: [] };
        }
        return {
            markdown: [...lines.slice(0, start + 1), ...inside, ...lines.slice(end)].join(newline),
            changed: true,
            tags: [],
        };
    }

    const rendered = renderTagsSection(kept.map((entry) => entry.label), section);
    const nextLines = [...lines.slice(0, section.keyLineIndex), ...rendered, ...lines.slice(section.sectionEnd)];
    return { markdown: nextLines.join(newline), changed: true, tags: kept.map((e) => e.name) };
}
