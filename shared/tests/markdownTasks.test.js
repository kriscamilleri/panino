import { describe, expect, it } from 'vitest';
import { findTaskLines, isTaskChecked, toggleTaskAt } from '../markdownTasks.js';

describe('markdownTasks', () => {
  it('skips YAML front matter and fenced code blocks when locating task lines', () => {
    const md = [
      '---',
      'title: Checklist',
      '- [ ] not a task',
      '---',
      '# Tasks',
      '- [ ] First',
      '```md',
      '- [ ] Fenced',
      '```',
      '- [x] Second',
    ].join('\n');

    expect(findTaskLines(md)).toEqual([5, 9]);
    expect(isTaskChecked('- [ ] First')).toBe(false);
    expect(isTaskChecked('- [x] Second')).toBe(true);
  });

  it('toggles the Nth task item and checks expectedCount', () => {
    const md = '- [ ] One\n- [x] Two';
    const toggled = toggleTaskAt(md, 0, 2);
    expect(toggled).toEqual({
      text: '- [x] One\n- [x] Two',
      line: 0,
      checked: true,
    });
    expect(toggleTaskAt(md, 0, 5)).toBeNull();
    expect(toggleTaskAt(md, 9)).toBeNull();
  });
});
