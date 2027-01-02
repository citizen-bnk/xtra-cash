import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampSliderValue, snapSliderValue, parseSliderInput, formatSliderInput } from '../src/bounded-slider-value';

test('rand direct input preserves cents and clamps to current limits', () => {
  assert.equal(parseSliderInput('13633.44', 'money', 5000, 1750000), 1363344);
  assert.equal(parseSliderInput('17500.01', 'money', 5000, 1750000), 1750000);
  assert.equal(parseSliderInput('1', 'money', 5000, 1750000), 5000);
  assert.equal(parseSliderInput('-100', 'money', 5000, 1750000), 5000);
  assert.equal(parseSliderInput('0,29', 'money', 0, 7500), 29);
  assert.equal(formatSliderInput(1363344, 'money'), '13633.44');
  assert.equal(parseSliderInput('99999999999999999999999999', 'money', 0, 1750000), 1750000);
});

test('interest and whole-number fields use human units, not basis points or cents', () => {
  assert.equal(parseSliderInput('2,35', 'percent', 0, 500), 235);
  assert.equal(parseSliderInput('100', 'percent', 0, 500), 500);
  assert.equal(parseSliderInput('-2', 'percent', 0, 500), 0);
  assert.equal(formatSliderInput(235, 'percent'), '2.35');
  assert.equal(parseSliderInput('25', 'number', 1, 24), 24);
  assert.equal(parseSliderInput('0', 'number', 1, 24), 1);
  assert.equal(parseSliderInput('30', 'number', 18, 70), 30);
  assert.equal(parseSliderInput('99', 'number', 18, 70), 70);
});

test('blank or invalid entries never produce a new selection', () => {
  for (const raw of ['', '  ', '-', '.', 'R100', '1e3', '2,4.5', 'NaN']) {
    assert.equal(parseSliderInput(raw, 'money', 5000, 1750000), null);
  }
});

test('slider steps remain bounded and exact endpoints are reachable', () => {
  assert.equal(snapSliderValue(12055, 5000, 1363344, 100), 12100);
  assert.equal(snapSliderValue(1363344, 5000, 1363344, 100), 1363344);
  assert.equal(snapSliderValue(6000, 5000, 5300, 100), 5300);
  assert.equal(clampSliderValue(4000, 5000, 3000), 5000);
  assert.equal(parseSliderInput('77', 'number', 50, 5000, 50), 100);
  assert.equal(parseSliderInput('6000', 'number', 50, 5000, 50), 5000);
  assert.equal(parseSliderInput('1', 'number', 50, 5000, 50), 50);
});
