import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accessibleColor, contrastRatio, readableTextColor } from '../lib/color.js';
import { colors, slotColors } from '../theme/tokens.js';

test('shared brand and slot tokens match the approved design palette', () => {
  assert.deepEqual(colors, {
    court: '#1A6B5E',
    volt: '#C8DB6E',
    navy: '#1F2926',
    blue: '#2C6A8A',
    clay: '#A15C2E',
    offwhite: '#F6F8F5',
    slate: '#627069',
    alert: '#B23A3A',
  });
  assert.deepEqual(slotColors, {
    available: colors.blue,
    pending: colors.clay,
    confirmed: '#3B7A57',
    blocked: colors.slate,
    cancelled: colors.alert,
    rejected: colors.alert,
    past: colors.slate,
  });
});

test('site palette text colors keep readable contrast for light and dark accents', () => {
  assert.equal(readableTextColor(colors.volt), colors.navy);
  assert.equal(readableTextColor(colors.court), colors.offwhite);
  assert.ok(contrastRatio(readableTextColor(colors.court), colors.court) >= 4.5);
  assert.equal(accessibleColor(colors.court, colors.offwhite, colors.navy), colors.court);
  assert.equal(accessibleColor(colors.volt, colors.navy, colors.offwhite), colors.volt);
});

test('accessibleColor falls back to readable ink when both supplied colors fail contrast', () => {
  const background = '#DDE6E0';
  const color = accessibleColor(colors.volt, background, colors.volt);
  assert.ok(contrastRatio(color, background) >= 4.5);
});

test('solid brand status colors choose text with WCAG AA contrast', () => {
  for (const background of [...Object.values(slotColors), colors.alert]) {
    assert.ok(contrastRatio(readableTextColor(background), background) >= 4.5, `${background} needs readable text`);
  }
  assert.equal(readableTextColor(colors.alert), colors.offwhite);
  assert.ok(contrastRatio(colors.offwhite, colors.alert) >= 4.5);
});
