import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const subMenuBarSource = readFileSync(
    new URL('../../src/components/SubMenuBar.vue', import.meta.url),
    'utf8',
);

describe('SubMenuBar View menu', () => {
    it('renders LayoutMenuButton between Preview and Styles in the View submenu', () => {
        const viewBlock = subMenuBarSource.slice(
            subMenuBarSource.indexOf('v-if="ui.showViewMenu"'),
            subMenuBarSource.indexOf('v-else-if="ui.showActionBar"'),
        );
        expect(viewBlock).toMatch(
            /data-testid="submenu-view-documents"[\s\S]*?data-testid="submenu-view-editor"[\s\S]*?data-testid="submenu-view-preview"[\s\S]*?<div class="separator" \/>[\s\S]*?<LayoutMenuButton \/>[\s\S]*?<div class="separator" \/>[\s\S]*?data-testid="submenu-view-styles"[\s\S]*?data-testid="submenu-view-collapse"/,
        );
    });
});
