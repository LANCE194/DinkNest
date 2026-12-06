// The club's design worn inside the app: turns a Site Designer theme (colours, fonts) and its "dashboard look"
// (menu style, corners, spacing) into the CSS variables every screen already uses. Text colours are checked for contrast.
import { accessibleColor, contrastRatio } from './color';

export const DEFAULT_APP = { applyToApp: true, menu: 'dark', corners: 'rounded', density: 'comfortable' };
const RADIUS = { square: '4px', rounded: '12px', soft: '20px' };
const HEX = /^#[0-9a-f]{6}$/i;

const channels = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
const toHex = values => `#${values.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
/** Blend `a` toward `b`; share is how much of `b` (0 to 1). */
export const mix = (a, b, share) => { const x = channels(a); const y = channels(b); return toHex(x.map((v, i) => v + (y[i] - v) * share)); };
const rgba = (hex, alpha) => `rgba(${channels(hex).join(', ')}, ${alpha})`;
const isDark = hex => contrastRatio(hex, '#FFFFFF') > contrastRatio(hex, '#000000');
/** The first colour that reads on `background` (4.5:1), else the most readable of the list. */
const firstReadable = (background, list) => list.find(c => contrastRatio(c, background) >= 4.5) || list.reduce((a, b) => (contrastRatio(b, background) > contrastRatio(a, background) ? b : a));

/** CSS variables for a theme + dashboard look. Returns {} when the theme is incomplete. */
export function appThemeVars(theme, look = {}) {
  if (!theme || !['primary', 'accent', 'background', 'text'].every(k => HEX.test(theme[k] || ''))) return {};
  const app = { ...DEFAULT_APP, ...look };
  const { primary, accent, background, text } = theme;
  const dark = isDark(background);
  const surface = dark ? mix(background, '#FFFFFF', 0.06) : '#FFFFFF';
  const muted = firstReadable(surface, [mix(text, surface, 0.4), mix(text, surface, 0.28), text]);
  const brandText = accessibleColor(primary, surface, text);
  const vars = {
    '--brand': primary, '--accent': accent, '--palette-court-green': primary, '--palette-volt-lime': accent,
    '--brand-text': brandText, '--link-text': brandText, '--palette-deep-navy': text, '--text': text, '--muted': muted,
    '--bg': background, '--surface': surface, '--surface-raised': surface,
    '--surface-muted': dark ? mix(background, '#FFFFFF', 0.1) : mix(background, primary, 0.05),
    '--line': dark ? mix(background, '#FFFFFF', 0.16) : mix(background, text, 0.12),
    '--brand-soft': mix(surface, primary, dark ? 0.24 : 0.12),
    '--card-radius': RADIUS[app.corners] || RADIUS.rounded,
    '--app-heading-font': `'${theme.headingFont || 'Poppins'}', Poppins, system-ui, sans-serif`,
    '--app-body-font': `'${theme.bodyFont || 'Inter'}', Inter, system-ui, sans-serif`,
  };
  let shell;
  if (app.menu === 'light') {
    shell = { bg: surface, text, muted, line: vars['--line'], hover: rgba(text, 0.05), active: vars['--brand-soft'], activeText: brandText };
  } else {
    const bg = app.menu === 'brand' ? primary : mix(primary, '#000000', 0.62); // brand colour, or a deep version of it
    const activeText = firstReadable(bg, [accent, mix(accent, '#FFFFFF', 0.4), '#FFFFFF']);
    shell = { bg, text: '#FFFFFF', muted: firstReadable(bg, [mix('#FFFFFF', bg, 0.28), mix('#FFFFFF', bg, 0.15), '#FFFFFF']), line: 'rgba(255, 255, 255, 0.12)', hover: 'rgba(255, 255, 255, 0.08)', active: rgba(accent, 0.18), activeText };
  }
  Object.assign(vars, { '--shell-bg': shell.bg, '--shell-text': shell.text, '--shell-muted': shell.muted, '--shell-line': shell.line, '--shell-hover': shell.hover, '--shell-active': shell.active, '--shell-active-text': shell.activeText });
  return vars;
}

const fontHref = theme => `https://fonts.googleapis.com/css2?family=${encodeURIComponent(theme.headingFont || 'Poppins')}:wght@500;600;700&family=${encodeURIComponent(theme.bodyFont || 'Inter')}:wght@400;500;600&display=swap`;

/** Puts the club design on the whole page. Returns a function that removes it again (back to DinkNest). */
export function applyClubTheme(look) {
  const vars = appThemeVars(look && look.theme, look && look.app);
  if (!Object.keys(vars).length) return () => {};
  const root = document.documentElement; const app = { ...DEFAULT_APP, ...(look.app || {}) };
  Object.entries(vars).forEach(([k, v]) => root.style.setProperty(k, v));
  root.dataset.clubTheme = app.menu; root.dataset.density = app.density;
  const font = document.createElement('link'); font.rel = 'stylesheet'; font.href = fontHref(look.theme); font.dataset.clubFont = '';
  document.head.appendChild(font);
  return () => {
    Object.keys(vars).forEach(k => root.style.removeProperty(k));
    delete root.dataset.clubTheme; delete root.dataset.density; font.remove();
  };
}
export { fontHref };
