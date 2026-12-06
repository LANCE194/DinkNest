import { Outlet, Link } from 'react-router-dom';
// Centered card layout for the login screens. Nothing here links to team or super admin entrances.
export default function AuthLayout() {
  return <div className="min-h-screen flex flex-col"><header className="auth-topbar px-4 py-3"><Link to="/" className="inline-block no-underline" aria-label="DinkNest home"><img src="/brand/dinknest-wordmark-light.png" alt="DinkNest" className="brand-logo" /></Link></header>
    <main className="flex-1 flex items-start md:items-center justify-center px-4 pt-8 pb-10"><Outlet /></main></div>;
}
