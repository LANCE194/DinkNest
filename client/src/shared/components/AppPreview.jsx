import { appThemeVars, fontHref, DEFAULT_APP } from '../lib/clubTheme';
import { readableTextColor } from '../lib/color';

// What the club's dashboards look like with this design (owner, front desk, coach and player screens share the frame).
// Sample numbers only. Shown inside DevicePreview, so the layout follows the real device width.
const MENUS = {
  admin: { who: 'Olivia', role: 'Admin', groups: [['Main', ['Dashboard', 'Bookings', 'Payments']], ['Club', ['Courts and Rates', 'Tournaments', 'Events']], ['Website', ['Site Designer']]] },
  staff: { who: 'Sam', role: 'Staff', groups: [['Front desk', ['Dashboard', 'Check-in', 'Payment queue']], ['Club', ['Bookings', 'Players and Members', 'Events']]] },
  player: { who: 'Paolo', role: 'Player', groups: [['Play', ['Home', 'Book a court', 'My schedule']], ['Club', ['Events', 'Tournaments', 'Membership']]] },
};
const METRICS = {
  admin: [['Today\'s bookings', '12'], ['Payments to check', '3'], ['Active members', '148'], ['Revenue today', 'PHP 8,400']],
  staff: [['Arriving next hour', '4'], ['Payments to check', '3'], ['Walk-ins today', '2'], ['Courts free now', '1']],
  player: [['Next game', 'Sat 7:00 AM'], ['My rating', '3.2'], ['Games this month', '6'], ['Member until', 'Jan 30']],
};
const ROWS = [['7:00 AM', 'Court 1', 'Ana Cruz', 'Confirmed'], ['9:00 AM', 'Court 2', 'Miguel Garcia', 'Waiting payment'], ['5:00 PM', 'Court 1', 'Bea Lim', 'Confirmed'], ['7:00 PM', 'Court 3', 'Carlo Mendoza', 'Confirmed']];

export default function AppPreview({ config, role = 'admin' }) {
  const theme = config?.theme; const app = { ...DEFAULT_APP, ...(config?.app || {}) };
  const vars = appThemeVars(theme, app);
  if (!Object.keys(vars).length) return null;
  const menu = MENUS[role] || MENUS.admin; const name = config?.brand?.name || 'Your club';
  const accentInk = readableTextColor(theme.accent);
  return <div className={`app-preview app-preview--${app.density}`} data-menu={app.menu} style={{ ...vars, fontFamily: vars['--app-body-font'] }}>
    <link rel="stylesheet" href={fontHref(theme)} />
    <header className="app-preview-top">
      <span className="app-preview-brand">{name}</span>
      <span className="app-preview-clock">Sat, 6 Dec · 9:41 AM</span>
      <span className="app-preview-grow" />
      <span className="app-preview-user"><span className="app-preview-avatar">{menu.who[0]}</span><span><b>{menu.who}</b><small>{menu.role}</small></span></span>
      <span className="app-preview-bell" aria-hidden="true">🔔</span>
    </header>
    <div className="app-preview-body">
      <aside className="app-preview-side">
        {menu.groups.map(([group, links], gi) => <div key={group}><p className="app-preview-group">{group}</p>
          {links.map((link, li) => <span key={link} className={`app-preview-link ${gi === 0 && li === 0 ? 'is-active' : ''}`}>{link}</span>)}</div>)}
      </aside>
      <main className="app-preview-main">
        <h1>Good morning, {menu.who}</h1>
        <p className="app-preview-muted">Here is {name} today.</p>
        <div className="app-preview-metrics">{(METRICS[role] || METRICS.admin).map(([label, value]) => <div key={label} className="app-preview-card"><small>{label}</small><strong>{value}</strong></div>)}</div>
        <div className="app-preview-card app-preview-table">
          <div className="app-preview-row app-preview-head"><h2>Today&apos;s schedule</h2><span className="app-preview-grow" /><span className="app-preview-btn">New booking</span><span className="app-preview-btn app-preview-btn--accent" style={{ background: theme.accent, color: accentInk }}>Book Now</span></div>
          {ROWS.map(([time, court, player, state]) => <div key={time} className="app-preview-row"><b>{time}</b><span>{court}</span><span className="app-preview-grow">{player}</span><span className={`app-preview-badge ${state === 'Confirmed' ? 'is-ok' : ''}`}>{state}</span></div>)}
        </div>
      </main>
    </div>
    <nav className="app-preview-tabs">{menu.groups[0][1].concat('More').slice(0, 4).map((link, i) => <span key={link} className={i === 0 ? 'is-active' : ''}>{link}</span>)}</nav>
  </div>;
}
