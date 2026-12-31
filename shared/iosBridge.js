/**
 * Entrypoint bundled into `panino-shared-bundle.js` for iOS JavaScriptCore
 * and WKWebView preview rendering.
 *
 * Pure ES2022 JavaScript only — zero DOM, browser, or Node.js dependencies.
 * Installs minimal UTF-8 `TextEncoder` / `TextDecoder` shims only when absent
 * (iOS `JSContext` omits WHATWG encoding globals that `contentMerge` and `yjs`
 * expect).
 */

if (typeof globalThis !== 'undefined' && typeof globalThis.TextEncoder === 'undefined') {
  globalThis.TextEncoder = class TextEncoder {
    encode(input = '') {
      const str = String(input);
      const out = [];
      for (let i = 0; i < str.length; i += 1) {
        let code = str.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < str.length) {
          const next = str.charCodeAt(i + 1);
          if (next >= 0xdc00 && next <= 0xdfff) {
            code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
            i += 1;
          }
        }
        if (code <= 0x7f) {
          out.push(code);
        } else if (code <= 0x7ff) {
          out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
        } else if (code <= 0xffff) {
          out.push(
            0xe0 | (code >> 12),
            0x80 | ((code >> 6) & 0x3f),
            0x80 | (code & 0x3f),
          );
        } else {
          out.push(
            0xf0 | (code >> 18),
            0x80 | ((code >> 12) & 0x3f),
            0x80 | ((code >> 6) & 0x3f),
            0x80 | (code & 0x3f),
          );
        }
      }
      return new Uint8Array(out);
    }
  };
}

if (typeof globalThis !== 'undefined' && typeof globalThis.TextDecoder === 'undefined') {
  globalThis.TextDecoder = class TextDecoder {
    decode(input) {
      if (!input) return '';
      const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
      let out = '';
      for (let i = 0; i < bytes.length; ) {
        const b1 = bytes[i++];
        if (b1 < 0x80) {
          out += String.fromCharCode(b1);
        } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
          const b2 = bytes[i++];
          out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
        } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
          const b2 = bytes[i++];
          const b3 = bytes[i++];
          out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
        } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
          const b2 = bytes[i++];
          const b3 = bytes[i++];
          const b4 = bytes[i++];
          const cp =
            (((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f)) -
            0x10000;
          out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
        } else {
          out += '\ufffd';
        }
      }
      return out;
    }
  };
}

import * as contentMerge from './contentMerge.js';
import * as documentLinks from './documentLinks.js';
import * as documentOutline from './documentOutline.js';
import * as documentSearch from './documentSearch.js';
import * as frontMatter from './frontMatter.js';
import * as lineDiff from './lineDiff.js';
import * as markdownRender from './markdownRender.js';
import * as markdownTasks from './markdownTasks.js';
import * as markerBlocks from './markerBlocks.js';
import * as odooSaleOrderBlock from './odooSaleOrderBlock.js';
import * as odooSaleOrderLayout from './odooSaleOrderLayout.js';
import * as pdfRequest from './pdfRequest.js';
import * as printStyleRules from './printStyleRules.js';
import * as propertyFilter from './propertyFilter.js';
import * as schemaManifest from './schemaManifest.js';
import * as searchText from './searchText.js';
import * as styleDefaults from './styleDefaults.js';
import * as styledRenderer from './styledRenderer.js';
import * as stylePresets from './stylePresets.js';
import * as tableOfContents from './tableOfContents.js';
import * as tagPalette from './tagPalette.js';
import * as templateVariables from './templateVariables.js';
import * as tocMarker from './tocMarker.js';
import * as trashFolder from './trashFolder.js';

export const PaninoShared = Object.freeze({
  contentMerge,
  documentLinks,
  documentOutline,
  documentSearch,
  frontMatter,
  lineDiff,
  markdownRender,
  markdownTasks,
  markerBlocks,
  odooSaleOrderBlock,
  odooSaleOrderLayout,
  pdfRequest,
  printStyleRules,
  propertyFilter,
  schemaManifest,
  searchText,
  styleDefaults,
  styledRenderer,
  stylePresets,
  tableOfContents,
  tagPalette,
  templateVariables,
  tocMarker,
  trashFolder,
});

if (typeof globalThis !== 'undefined') {
  globalThis.PaninoShared = PaninoShared;
}

export default PaninoShared;
