import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoundedSlider } from '../src/bounded-slider';

test('renders both controls in rand, not raw cents', () => {
  const html = renderToStaticMarkup(<BoundedSlider label="Maximum per shopper" value={1363344} min={5000} max={1750000} step={100} onChange={() => {}} />);
  assert.match(html, /type="range"[^>]*aria-label="Maximum per shopper"/);
  assert.match(html, /type="text"[^>]*aria-label="Maximum per shopper value in rand"[^>]*value="13633.44"/);
  assert.match(html, /step="any"/);
});

test('renders percent and whole number fields in readable units', () => {
  const percent = renderToStaticMarkup(<BoundedSlider label="Monthly interest" value={235} min={0} max={500} inputUnit="percent" onChange={() => {}} format={n => n/100 + '%'} />);
  assert.match(percent, /aria-label="Monthly interest value in percent"[^>]*value="2.35"/);
  const term = renderToStaticMarkup(<BoundedSlider label="Term" value={6} min={1} max={24} inputUnit="number" format={String} onChange={() => {}} />);
  assert.match(term, /aria-label="Term value"[^>]*value="6"/);
});

test('fixed bounds disable both controls and display the only valid selection', () => {
  const fixed = renderToStaticMarkup(<BoundedSlider label="Limit" value={9000} min={5000} max={5000} onChange={() => {}} />);
  assert.equal((fixed.match(/disabled=""/g) ?? []).length, 2);
  assert.match(fixed, /value="5000"/);
  assert.match(fixed, /value="50"/);
});
