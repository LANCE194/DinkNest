import { useCallback, useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { motion, useReducedMotion } from 'framer-motion';
import { Icon, HelpCircle, Bell, Menu, MoreHorizontal, ChevronLeft, ChevronRight, Wifi, WifiOff, Languages, Type } from '../lib/icons';
import Button from './Button';
import Drawer from './Drawer';
import { HelpDrawer, NotificationsDrawer, WelcomeTour, ChangePassword, useUnread } from './Overlays';
import { useSession } from '../hooks/useSession';
import { useClock } from '../hooks/useClock';
import { useLiveStatus, useRealtime } from '../hooks/useRealtime';
import { usePrefs } from '../hooks/usePrefs';
import { useToast } from './Toast';
import { playNotificationSound, unlockNotificationSound } from '../lib/notificationSound';
import { useApi } from '../hooks/useApi';
import { apiUrl } from '../lib/api';
import { applyClubTheme } from '../lib/clubTheme';
const ROLE_LABEL = { super_admin: 'Super Admin', admin: 'Admin', staff: 'Staff', coach_referee: 'Coach / Referee', player: 'Player' };
const NOTIFICATION_TARGETS = {
  booking: ['my-schedule', 'bookings', 'book-court'],
  reminder: ['my-schedule', 'bookings'],
  payment: ['payment-queue', 'payments'],
  inquiry: ['inquiries'],
  feature: ['feature-control', 'feature-availability', 'features'],
  site: ['site-designer', 'deployments'],
  chat: ['chat', 'messages'],
  tournament: ['tournaments'],
  openplay: ['find-players'],
  membership: ['membership'],
};
/** Page shell: same header, menu order and title row for every role. Menu items come from the feature manifests (never hard-coded here). */
export default function AppShell({ role, base, items }) {
  const reduceMotion = useReducedMotion();
  const { user, signOut } = useSession(); const nav = useNavigate(); const location = useLocation(); const clock = useClock(); const live = useLiveStatus(); const { large, setLarge, lang, setLang, t } = usePrefs(); const toast = useToast();
  const [help, setHelp] = useState(false), [bell, setBell] = useState(false), [more, setMore] = useState(false), [collapsed, setCollapsed] = useState(false), [soundEnabled, setSoundEnabled] = useState(true); const { unread, clear } = useUnread();
  const soundKey = `dn_notification_sound_${user?.id || 'user'}`;
  // The club's deployed Site Designer look, worn on every screen of this club's portals (the Super Admin keeps DinkNest).
  const clubLook = useApi('/api/site/app-theme', null, { enabled: role !== 'super_admin', events: ['site.deployed'] });
  const look = role !== 'super_admin' && clubLook.data?.active ? clubLook.data : null;
  const lookKey = look ? JSON.stringify(look) : '';
  useEffect(() => (lookKey ? applyClubTheme(JSON.parse(lookKey)) : undefined), [lookKey]); // re-applied only when the design really changes
  const to = i => `${base}${i.path ? '/' + i.path : ''}`.replace(/\/$/, '') || '/';
  useEffect(() => { setSoundEnabled(localStorage.getItem(soundKey) !== 'off'); }, [soundKey]);
  useEffect(() => {
    const unlock = () => unlockNotificationSound();
    window.addEventListener('pointerdown', unlock, { once: true });
    window.addEventListener('keydown', unlock, { once: true });
    return () => { window.removeEventListener('pointerdown', unlock); window.removeEventListener('keydown', unlock); };
  }, []);
  const notificationPath = useCallback(notification => {
    for (const candidate of NOTIFICATION_TARGETS[notification.kind] || []) {
      const item = items.find(i => i.key?.endsWith(`.${candidate}`) || i.path === candidate);
      if (item) return to(item);
    }
    const notifications = items.find(i => i.path === 'notifications');
    return notifications ? to(notifications) : null;
  }, [items, base]);
  const openNotification = useCallback(notification => {
    setBell(false);
    const path = notificationPath(notification);
    if (path) nav(path);
    else setBell(true);
  }, [nav, notificationPath]);
  const onRealtimeNotification = useCallback(message => {
    const notification = message.data;
    if (!notification?.id || notification.kind === 'otp') return;
    if (soundEnabled) playNotificationSound();
    toast.notification(notification, () => openNotification(notification));
  }, [openNotification, soundEnabled, toast]);
  useRealtime(['notification.new'], onRealtimeNotification);
  const onSoundChange = enabled => {
    setSoundEnabled(enabled);
    localStorage.setItem(soundKey, enabled ? 'on' : 'off');
    if (enabled) unlockNotificationSound();
  };
  const tabs = useMemo(() => { const withTab = items.filter(i => i.tab).sort((a, b) => a.tab - b.tab).slice(0, 5); return withTab.length ? withTab : items.slice(0, 4); }, [items]);
  const fullScreenDesigner = ['admin', 'super_admin'].includes(role) && location.pathname === `${base}/site-designer`;
  const rest = items.filter(i => !tabs.includes(i)); const groups = [...new Set(items.map(i => i.menuGroup))];
  const firstName = user?.name?.trim().split(/\s+/)[0] || ROLE_LABEL[role];
  const initials = (user?.name || ROLE_LABEL[role]).trim().split(/\s+/).slice(0, 2).map(part => part[0]).join('').toUpperCase();
  const logout = async () => { await signOut(); nav('/'); };
  const linkCls = ({ isActive }) => `sidebar-link flex items-center gap-3 min-h-tap px-3 rounded-card ${isActive ? 'sidebar-link-active' : ''}`;
  const LiveDot = () => <span className="inline-flex items-center gap-1 text-xs muted" role="status">{live.status === 'live' ? <Wifi className="live-indicator rounded-full" size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}{live.status === 'live' ? 'Live' : live.status === 'polling' ? 'Polling' : 'Reconnecting'}{live.lastAt && <span className="hidden sm:inline"> - Last updated {live.lastAt.toLocaleTimeString('en-PH', { timeZone: 'Asia/Manila', hour12: true })}</span>}</span>;
  return <div className="app-shell min-h-screen flex flex-col">
    <header className="app-topbar sticky top-0 z-40 surface border-b line pt-[env(safe-area-inset-top)]">    <div className="flex flex-wrap items-center gap-2 px-3 py-2 md:flex-nowrap md:px-6 md:py-0 md:min-h-[68px]">
      {look ? <span className="site-brand-lockup club-brand-lockup mr-1">{look.logo && <img src={apiUrl(`/api/files/${look.logo}`)} alt="" className="club-brand-logo" />}<span className="club-brand-name">{look.brand?.name}</span></span>
        : <span className="site-brand-lockup mr-1"><img src="/brand/dinknest-wordmark-light.png" alt="DinkNest" className="brand-logo brand-logo--sm" /></span>}
    <div className="topbar-clock text-[10px] leading-tight sm:text-sm" aria-label="Server time in Manila"><div>{clock.date}</div><div className="font-semibold">{clock.time} {clock.tz}</div></div>
      <div className="hidden flex-1 md:block" />
      <div className="flex w-full items-center gap-2 md:w-auto md:contents">
      <div className="flex min-w-0 max-w-[45%] items-center gap-2 leading-tight md:ml-auto md:max-w-none md:pl-3 md:border-l line" aria-label={`Signed in as ${user?.name}, ${ROLE_LABEL[role]}`}>
        <span className="topbar-avatar" aria-hidden="true">{initials}</span>
        <span className="flex min-w-0 flex-col"><span className="max-w-full truncate text-xs md:text-sm">{user?.name}</span>
        <span className="text-xs text-court">{ROLE_LABEL[role]}</span></span>
        </div>
        <div className="flex-1 md:hidden" />
        <div className="hidden md:block"><LiveDot /></div>
      <button type="button" onClick={() => setBell(true)} className="toolbar-icon-button relative min-h-tap min-w-tap inline-flex items-center justify-center" aria-label={`${t('Notifications')}${unread ? `, ${unread} new` : ''}`}><Bell aria-hidden="true" />{unread > 0 && <span className="badge-pop absolute -right-1 -top-1 min-w-[18px] h-[18px] rounded-full bg-alert text-alert-ink text-xs flex items-center justify-center px-1">{unread}</span>}</button>
      <button type="button" onClick={() => setHelp(true)} className="toolbar-icon-button min-h-tap min-w-tap inline-flex items-center justify-center" aria-label={t('Help')}><HelpCircle aria-hidden="true" /><span className="sr-only">{t('Help')}</span></button>
      </div>
    </div></header>
    {user?.demo && <div className="demo-banner" role="status"><span><strong>Demo account:</strong> changes are not saved.</span><button type="button" className="demo-banner-exit" onClick={logout}>Leave demo</button></div>}
    <div className="flex flex-1">
      <aside className={`app-sidebar hidden md:flex flex-col surface border-r line ${collapsed ? 'w-[72px]' : 'w-64'} transition-all duration-base`} aria-label="Main menu">
      <div className={`sidebar-profile ${collapsed ? 'sidebar-profile--collapsed' : ''}`}>
        <span className="sidebar-avatar" aria-hidden="true">{initials}<i /></span>
        {!collapsed && <div className="min-w-0"><p className="sidebar-greeting">Hi, {firstName} <span className="sidebar-profile-star" aria-hidden="true" /></p><p className="sidebar-role">{ROLE_LABEL[role]} workspace</p></div>}
      </div>
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto">{groups.map(g => <div key={g} className="mb-2">{!collapsed && <p className="px-3 pt-2 text-xs uppercase tracking-wide muted">{g}</p>}{items.filter(i => i.menuGroup === g).map(i => <NavLink key={i.key} to={to(i)} end className={linkCls} title={i.label}>{({ isActive }) => <>{isActive && <motion.span layoutId={`active-sidebar-${role}`} className="sidebar-active-indicator" aria-hidden="true" transition={reduceMotion ? { duration: 0 } : { type: 'spring', stiffness: 380, damping: 34 }} />}<span className="sidebar-icon"><Icon name={i.icon} size={17} /></span>{!collapsed && <span>{i.label}</span>}</>}</NavLink>)}</div>)}</nav>
        <div className="p-2 border-t line space-y-1">
          <Button variant="ghost" full onClick={() => setCollapsed(!collapsed)} icon={collapsed ? ChevronRight : ChevronLeft}>{collapsed ? '' : 'Collapse menu'}</Button>
          {!collapsed && <><Button variant="ghost" full icon={Type} onClick={() => setLarge(!large)}>{large ? 'Normal text' : 'Larger text'}</Button><Button variant="ghost" full icon={Languages} onClick={() => setLang(lang === 'en' ? 'fil' : 'en')}>{lang === 'en' ? 'Filipino' : 'English'}</Button></>}
          <Button variant="secondary" full onClick={logout}>{collapsed ? 'Out' : t('Log out')}</Button>
        </div>
      </aside>
      <main className="flex-1 min-w-0 min-h-0"><div className={`mx-auto px-3 md:px-6 py-3 ${fullScreenDesigner ? 'w-full max-w-none pb-8' : 'max-w-page pb-40 md:pb-8'}`}>{user?.mustChangePassword ? <ChangePassword /> : <div key={location.pathname.split('/').slice(0, 3).join('/')} className="page-enter"><Outlet context={{ onNotificationClick: openNotification }} /></div>}</div></main>
    </div>
    <nav className="app-mobile-nav md:hidden fixed bottom-0 inset-x-0 z-40 surface-card pb-[env(safe-area-inset-bottom)]" aria-label="Main menu"><ul className="flex">
      {tabs.map(i => <li key={i.key} className="flex-1"><NavLink to={to(i)} end className={({ isActive }) => `sidebar-link flex flex-col items-center justify-center min-h-[56px] text-xs gap-0.5 ${isActive ? 'sidebar-link-active font-semibold' : 'muted'}`}><span className="sidebar-icon"><Icon name={i.icon} size={18} /></span><span>{t(i.label.replace('Book Court', 'Book').replace('My Profile and Level', 'Profile').replace('Members and Plans', 'Members'))}</span></NavLink></li>)}
      <li className="flex-1"><button type="button" onClick={() => setMore(true)} className="w-full flex flex-col items-center justify-center min-h-[56px] text-xs gap-0.5 muted"><MoreHorizontal size={22} aria-hidden="true" /><span>{t('More')}</span></button></li></ul></nav>
    <Drawer open={more} onClose={() => setMore(false)} title={t('More')} panelClassName="drawer-dark">
      <ul className="space-y-1">{rest.map(i => <li key={i.key}><NavLink to={to(i)} onClick={() => setMore(false)} className={linkCls}><span className="sidebar-icon"><Icon name={i.icon} size={17} /></span>{i.label}</NavLink></li>)}</ul>
      <div className="mt-4 space-y-2 border-t line pt-4"><div className="md:hidden"><LiveDot /></div><p className="font-medium">{user?.name} <span className="text-xs px-2 rounded-full bg-court/15 text-court">{ROLE_LABEL[role]}</span></p>
        <Button variant="ghost" full icon={Type} onClick={() => setLarge(!large)}>{large ? 'Normal text' : 'Larger text'}</Button><Button variant="ghost" full icon={Languages} onClick={() => setLang(lang === 'en' ? 'fil' : 'en')}>{lang === 'en' ? 'Filipino' : 'English'}</Button><Button variant="secondary" full onClick={logout}>{t('Log out')}</Button></div>
    </Drawer>
    <HelpDrawer open={help} onClose={() => setHelp(false)} role={role} /><NotificationsDrawer open={bell} onClose={() => setBell(false)} onRead={clear} onNotificationClick={openNotification} soundEnabled={soundEnabled} onSoundChange={onSoundChange} /><WelcomeTour role={role} />
  </div>;
}
