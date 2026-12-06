import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
// Design tokens: brand colours, type, radius and spacing live here (never one-off values inside feature folders).
export default {
  content: [path.join(here, 'index.html'), path.join(here, 'src/**/*.{js,jsx}')],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        court: 'var(--brand, var(--palette-court-green, #1A6B5E))',
        volt: 'var(--accent, var(--palette-volt-lime, #C8DB6E))',
        navy: 'var(--palette-deep-navy, #1F2926)',
        blue: { court: 'var(--palette-court-blue, #2C6A8A)' },
        clay: 'var(--palette-clay-orange, #A15C2E)',
        offwhite: 'var(--palette-off-white, #F6F8F5)',
        slate: { dn: 'var(--palette-slate, #627069)' },
        alert: 'var(--palette-alert-red, #B23A3A)',
        'alert-ink': 'var(--alert-action-text, #F6F8F5)',
      },
      fontFamily: { heading: ['Poppins', 'system-ui', 'sans-serif'], body: ['Inter', 'system-ui', 'sans-serif'] },
      borderRadius: { card: 'var(--card-radius, 12px)' },
      boxShadow: { card: 'var(--shadow-card)', soft: 'var(--shadow-soft)' },
      spacing: { 4.5: '18px', 11: '44px' },
      minHeight: { tap: '44px' }, minWidth: { tap: '44px' },
      maxWidth: { page: '1200px' },
      transitionDuration: { fast: '150ms', base: '200ms' },
    },
  },
  plugins: [],
};
