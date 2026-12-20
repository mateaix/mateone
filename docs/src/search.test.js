import { test } from 'node:test';
import assert from 'node:assert/strict';
import { indexPages, findPages } from './search.js';

const index = indexPages([
  {
    menu: '安装',
    title: 'Install',
    lead: '[Guide](secret-path.md) and Docker',
    sections: [
      { heading: 'Start', body: 'Run **npm** and make start.' },
      { heading: 'Docker', body: 'Docker Compose' },
    ],
  },
]);

test('search includes sections even if the lead matches, prioritizing exact headings', () => {
  assert.deepEqual(
    findPages(index, 'docker').map((x) => x.i),
    [1, ''],
  );
});
test('all terms must match and punctuation stays literal', () => {
  assert.equal(findPages(index, ' MAKE   npm ')[0].i, 0);
  assert.equal(findPages(index, 'npm [').length, 0);
  assert.equal(findPages(index, 'npm docker').length, 0);
});
test('empty searches list pages and localized titles are searchable', () => {
  assert.equal(findPages(index, ' ').length, 1);
  assert.equal(findPages(index, '安装')[0].i, '');
  assert.equal(findPages(index, 'secret-path').length, 0);
});
