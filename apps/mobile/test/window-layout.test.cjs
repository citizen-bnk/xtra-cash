const assert = require('node:assert/strict');
const { test } = require('node:test');
const { contentLayout, tabletopInsets } = require('../src/window-layout.ts');

const pair = (width, fold = null, fontScale = 1, x = 0) => contentLayout(x, width, fontScale, 1120, true, fold);
const vertical = (start, size = 0) => ({ axis: 'vertical', start, size });
const horizontal = (start, size = 0) => ({ axis: 'horizontal', start, size });

test('narrow phones, foldable cover displays and split-screen windows stay single column', () => {
  for (const width of [320, 360, 402, 466, 600]) {
    assert.deepEqual(pair(width), { left: 0, width, columns: undefined, gap: 0 });
  }
});

test('an open iPhone Duo and a large Android window have two columns', () => {
  assert.deepEqual(pair(951), { left: 0, width: 951, columns: [465.5, 465.5], gap: 20 });
  assert.deepEqual(pair(1440), { left: 160, width: 1120, columns: [550, 550], gap: 20 });
  assert.deepEqual(pair(711).columns, [345.5, 345.5]);
});

test('a book fold leaves a clear gap even after navigation or safe areas offset the content', () => {
  assert.deepEqual(pair(951, vertical(455.5, 40)), {
    left: 0, width: 951, columns: [443.5, 443.5], gap: 64,
  });
  assert.deepEqual(pair(864, vertical(455.5, 40), 1, 76), {
    left: 0, width: 864, columns: [367.5, 432.5], gap: 64,
  });
});

test('a zero-width crease still has clearance on both sides', () => {
  assert.deepEqual(pair(700, vertical(350)), { left: 0, width: 700, columns: [338, 338], gap: 24 });
});

test('single-column flows use the larger unobstructed pane', () => {
  assert.deepEqual(contentLayout(0, 800, 1, 680, false, vertical(300, 24)), {
    left: 336, width: 464, columns: undefined, gap: 0,
  });
  assert.equal(pair(780, vertical(90, 20)).columns, undefined);
});

test('large text can switch the layout to one column', () => {
  assert.equal(pair(680, null, 1.5).columns, undefined);
  assert.equal(pair(700, vertical(350), 1.5).width, 338);
});

test('tabletop layout keeps interactive screens on the larger clear side', () => {
  assert.deepEqual(tabletopInsets(680, horizontal(330, 20)), { top: 0, bottom: 362 });
  assert.deepEqual(tabletopInsets(680, horizontal(230, 20)), { top: 262, bottom: 0 });
  assert.deepEqual(tabletopInsets(210, horizontal(320, 20)), { top: 0, bottom: 0 });
  assert.deepEqual(tabletopInsets(680, vertical(360)), { top: 0, bottom: 0 });
});
