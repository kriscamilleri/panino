// Markdown image reference scanner and rewriter for replace_image
// (docs/specs/proposed/ai-mcp-templates-images-tags.md §4.5).
//
// Preview (get_image_usage with for_replacement) and write (replace_image) call
// the exact same parser and byte ranges so they never disagree.
import { parseInternalImageLink } from '../../imageLinks.js';

const MAX_LABEL_LENGTH = 1000;

function normalizeReferenceLabel(value) {
    return String(value).trim().replace(/\s+/g, ' ').toLowerCase();
}

function lineOffsets(text) {
    const lines = [];
    let offset = 0;
    for (const value of text.split(/(?<=\n)/)) {
        lines.push({ value, offset });
        offset += value.length;
    }
    if (text.length === 0) lines.push({ value: '', offset: 0 });
    return lines;
}

/**
 * Code blocks, code spans, HTML comments and HTML blocks whose contents are
 * not Markdown image syntax. Tracks list continuations (so 4-space indented
 * images inside list items are NOT treated as indented code blocks) and
 * blockquoted code fences (so fences inside `> ` ARE excluded).
 */
function scanMarkdownStructure(markdown) {
    const codeAndCommentRanges = [];
    const excludedRanges = [];
    let fence = null;
    let htmlBlockTag = null;
    let htmlComment = false;
    let prevWasBlankOrStart = true;
    let prevWasIndentedCode = false;
    let inList = false;

    for (const line of lineOffsets(markdown)) {
        const body = line.value.replace(/\r?\n$/, '');
        const strippedQuote = body.replace(/^(?: {0,3}> ?)+/, '');
        const fenceMatch = /^ {0,3}(`{3,}|~{3,})/.exec(strippedQuote);

        if (fence) {
            codeAndCommentRanges.push([line.offset, line.offset + line.value.length]);
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            if (new RegExp(`^ {0,3}${fence.char}{${fence.length},}\\s*$`).test(strippedQuote)) {
                fence = null;
                prevWasBlankOrStart = false;
                prevWasIndentedCode = false;
            }
            continue;
        }
        if (htmlComment) {
            codeAndCommentRanges.push([line.offset, line.offset + line.value.length]);
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            if (body.includes('-->')) htmlComment = false;
            prevWasBlankOrStart = false;
            prevWasIndentedCode = false;
            continue;
        }
        if (htmlBlockTag) {
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            if (!body.trim() || new RegExp(`</${htmlBlockTag}\\s*>`, 'i').test(body)) htmlBlockTag = null;
            prevWasBlankOrStart = !body.trim();
            prevWasIndentedCode = false;
            continue;
        }
        if (/^ {0,3}<!--/.test(body)) {
            codeAndCommentRanges.push([line.offset, line.offset + line.value.length]);
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            htmlComment = !body.includes('-->');
            prevWasBlankOrStart = false;
            prevWasIndentedCode = false;
            continue;
        }
        const htmlStart = /^ {0,3}<(address|article|aside|base|basefont|blockquote|body|caption|center|col|colgroup|dd|details|dialog|dir|div|dl|dt|fieldset|figcaption|figure|footer|form|frame|frameset|h[1-6]|head|header|hr|html|iframe|legend|li|link|main|menu|menuitem|nav|noframes|ol|optgroup|option|p|param|search|section|summary|table|tbody|td|tfoot|th|thead|title|tr|track|ul)(?:\s|>|\/)/i.exec(body);
        if (htmlStart) {
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            if (!new RegExp(`</${htmlStart[1]}\\s*>`, 'i').test(body) && !/\/>\s*$/.test(body)) {
                htmlBlockTag = htmlStart[1];
            }
            prevWasBlankOrStart = false;
            prevWasIndentedCode = false;
            continue;
        }
        if (fenceMatch) {
            fence = { char: fenceMatch[1][0], length: fenceMatch[1].length };
            codeAndCommentRanges.push([line.offset, line.offset + line.value.length]);
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            prevWasBlankOrStart = false;
            prevWasIndentedCode = false;
            continue;
        }

        if (!body.trim()) {
            prevWasBlankOrStart = true;
            prevWasIndentedCode = false;
            continue;
        }

        // Indented code block: 4 spaces or tab, only when NOT inside a list continuation
        // and preceded by a blank line / start / another indented code line.
        if (/^(?: {4}|\t)/.test(body) && !inList && (prevWasBlankOrStart || prevWasIndentedCode)) {
            codeAndCommentRanges.push([line.offset, line.offset + line.value.length]);
            excludedRanges.push([line.offset, line.offset + line.value.length]);
            prevWasBlankOrStart = false;
            prevWasIndentedCode = true;
            continue;
        }

        // Track whether we are inside a list (for 4-space indented list continuations).
        if (/^ {0,3}(?:[-+*]|\d{1,9}[.)])(?: |\t|$)/.test(strippedQuote)) {
            inList = true;
        } else if (!/^(?: {2,}|\t)/.test(body)) {
            inList = false;
        }
        prevWasBlankOrStart = false;
        prevWasIndentedCode = false;

        // Inline code spans.
        for (let cursor = 0; cursor < body.length;) {
            if (body[cursor] !== '`') {
                cursor += 1;
                continue;
            }
            let length = 1;
            while (body[cursor + length] === '`') length += 1;
            const close = body.indexOf('`'.repeat(length), cursor + length);
            if (close < 0) break;
            codeAndCommentRanges.push([line.offset + cursor, line.offset + close + length]);
            excludedRanges.push([line.offset + cursor, line.offset + close + length]);
            cursor = close + length;
        }

        // Inline HTML tags (excluded from Markdown syntax).
        for (const match of body.matchAll(/<[^>\n]*>/g)) {
            excludedRanges.push([line.offset + match.index, line.offset + match.index + match[0].length]);
        }
    }

    return {
        excluded: mergeRanges(excludedRanges),
        codeAndComments: mergeRanges(codeAndCommentRanges),
    };
}

function mergeRanges(ranges) {
    ranges.sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const range of ranges) {
        const last = merged[merged.length - 1];
        if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push([range[0], range[1]]);
    }
    return merged;
}

function isInRanges(index, ranges) {
    let low = 0;
    let high = ranges.length - 1;
    while (low <= high) {
        const mid = (low + high) >> 1;
        if (index < ranges[mid][0]) high = mid - 1;
        else if (index >= ranges[mid][1]) low = mid + 1;
        else return true;
    }
    return false;
}

function isEscaped(text, index) {
    let slashes = 0;
    for (let cursor = index - 1; cursor >= 0 && text[cursor] === '\\'; cursor -= 1) slashes += 1;
    return slashes % 2 === 1;
}

function unwrapDestination(raw) {
    return raw.startsWith('<') && raw.endsWith('>') ? raw.slice(1, -1) : raw;
}

function matchesTargetImage(rawDestination, imageId, spaceId) {
    const link = parseInternalImageLink(unwrapDestination(rawDestination));
    if (!link) return null;
    if (link.imageId !== imageId.toLowerCase()) return null;
    const expectedSpace = spaceId ? spaceId.toLowerCase() : null;
    // Absent space qualifier uses the source database; explicit qualifier must match.
    if (link.spaceId !== null && link.spaceId !== expectedSpace) return null;
    return link;
}

/**
 * Find reference labels used by images and by ordinary (non-image) links.
 * Covers full (`[text][label]`), collapsed (`[label][]`) and shortcut (`[label]`)
 * reference forms.
 */
function collectReferenceUsage(markdown, excluded, definedLabels) {
    const imageLabels = new Set();
    const linkLabels = new Set();
    if (definedLabels.size === 0) return { imageLabels, linkLabels };

    // Full and collapsed reference links/images: (!)?[text][label] (allows multiline text without blank lines)
    const fullOrCollapsed = new RegExp(
        `(!?)\\[([^\\]]{0,${MAX_LABEL_LENGTH}})\\]\\[([^\\]\\n]{0,${MAX_LABEL_LENGTH}})\\]`,
        'g',
    );
    const consumedStarts = new Set();
    for (const match of markdown.matchAll(fullOrCollapsed)) {
        if (/\r?\n\s*\r?\n/.test(match[2])) continue;
        if (isInRanges(match.index, excluded) || isEscaped(markdown, match.index)) continue;
        const isImage = match[1] === '!';
        const label = normalizeReferenceLabel(match[3] || match[2]);
        if (!label || !definedLabels.has(label)) continue;
        consumedStarts.add(match.index);
        if (isImage) imageLabels.add(label);
        else linkLabels.add(label);
    }

    // Shortcut reference links/images: (!)?[label] not followed by (, [, or :
    const shortcut = new RegExp(`(!?)\\[([^\\]]{1,${MAX_LABEL_LENGTH}})\\](?![(\\[\\:])`, 'g');
    for (const match of markdown.matchAll(shortcut)) {
        if (/\r?\n\s*\r?\n/.test(match[2])) continue;
        if (consumedStarts.has(match.index)) continue;
        if (isInRanges(match.index, excluded) || isEscaped(markdown, match.index)) continue;
        // Skip if preceded by ']' (the second bracket of a full reference).
        if (match.index > 0 && markdown[match.index - 1] === ']') continue;
        const isImage = match[1] === '!';
        const label = normalizeReferenceLabel(match[2]);
        if (!label || !definedLabels.has(label)) continue;
        if (isImage) imageLabels.add(label);
        else linkLabels.add(label);
    }

    return { imageLabels, linkLabels };
}

/**
 * Inspect Markdown for references to `imageId` in the database `spaceId` (null for personal).
 * Returns exact destination byte spans that can be rewritten, plus `unsupported` when a
 * rendered local reference cannot be safely rewritten (such as a reference definition
 * shared with an ordinary link, or a raw HTML `<img>` pointing at the image).
 *
 * @param {string} markdown
 * @param {string} imageId
 * @param {string|null} spaceId
 * @returns {{ spans: Array<{ start: number, end: number }>, unsupported: boolean }}
 */
export function analyzeImageReferences(markdown, imageId, spaceId) {
    const text = typeof markdown === 'string' ? markdown : '';
    const targetId = String(imageId || '').toLowerCase();
    if (!text || !targetId) return { spans: [], unsupported: false };

    const { excluded, codeAndComments } = scanMarkdownStructure(text);
    const spans = [];
    let unsupported = false;

    // 1. Inline image destinations: ![alt](dest "optional title")
    const inline = new RegExp(
        `!\\[[^\\]\\n]{0,${MAX_LABEL_LENGTH}}\\]\\(\\s*(<[^>\\n]+>|[^\\s)\\n]+)(?=\\s*(?:["'][^"'\\n]*["']|\\([^\\n)]*\\))?\\s*\\))`,
        'g',
    );
    for (const match of text.matchAll(inline)) {
        if (isInRanges(match.index, excluded) || isEscaped(text, match.index)) continue;
        if (!matchesTargetImage(match[1], targetId, spaceId)) continue;
        // Search after `](` so an identical URL inside the alt text is never matched.
        const destStartHint = match[0].indexOf('](') + 2;
        const relative = match[0].indexOf(match[1], destStartHint);
        spans.push({ start: match.index + relative, end: match.index + relative + match[1].length });
    }

    // 2. Reference definitions: [label]: dest
    const definitions = [];
    const definedLabels = new Set();
    const defPattern = /^ {0,3}\[([^\]\n]+)\]:\s*(<[^>\n]+>|\S+)/gm;
    for (const match of text.matchAll(defPattern)) {
        if (isInRanges(match.index, excluded)) continue;
        const label = normalizeReferenceLabel(match[1]);
        if (!label) continue;
        definedLabels.add(label);
        if (!matchesTargetImage(match[2], targetId, spaceId)) continue;
        const relative = match[0].lastIndexOf(match[2]);
        definitions.push({
            label,
            start: match.index + relative,
            end: match.index + relative + match[2].length,
        });
    }

    if (definitions.length > 0) {
        const { imageLabels, linkLabels } = collectReferenceUsage(text, excluded, definedLabels);
        for (const def of definitions) {
            const usedAsImage = imageLabels.has(def.label);
            const usedAsLink = linkLabels.has(def.label);
            if (usedAsImage && usedAsLink) {
                unsupported = true;
            } else if (usedAsImage) {
                spans.push({ start: def.start, end: def.end });
            }
        }
    }

    // 3. Raw HTML <img src="..."> pointing at the target image (outside code/comments).
    const imgTag = /<img\b[^>]*\bsrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi;
    for (const match of text.matchAll(imgTag)) {
        if (isInRanges(match.index, codeAndComments)) continue;
        const src = match[1] ?? match[2] ?? match[3] ?? '';
        if (matchesTargetImage(src, targetId, spaceId)) {
            unsupported = true;
        }
    }

    spans.sort((a, b) => a.start - b.start);
    return { spans, unsupported };
}

/**
 * Rewrite every safe Markdown image reference to `oldImageId` in `markdown` to
 * `newImageId`, preserving surrounding bytes, alt text, URL prefix and query string.
 *
 * @param {string} markdown
 * @param {{ oldImageId: string, newImageId: string, spaceId: string|null }} options
 * @returns {{ content: string, replacedCount: number, unsupported: boolean }}
 */
export function rewriteImageReferences(markdown, { oldImageId, newImageId, spaceId }) {
    const text = typeof markdown === 'string' ? markdown : '';
    const { spans, unsupported } = analyzeImageReferences(text, oldImageId, spaceId);
    if (spans.length === 0) return { content: text, replacedCount: 0, unsupported };

    const idPattern = new RegExp(`(/images/)${oldImageId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i');
    let content = text;
    for (let i = spans.length - 1; i >= 0; i -= 1) {
        const { start, end } = spans[i];
        const raw = content.slice(start, end);
        const updated = raw.replace(idPattern, `$1${newImageId}`);
        content = `${content.slice(0, start)}${updated}${content.slice(end)}`;
    }
    return { content, replacedCount: spans.length, unsupported };
}
