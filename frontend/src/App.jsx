import React, { useState, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, NavLink, useLocation } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Sun, Moon, Sprout, Languages, Home, Leaf, BarChart3, ScanLine, CloudSun,
  IndianRupee, MessageCircle, Brain, LayoutGrid, X, UserRound,
} from 'lucide-react';
import { useI18n } from './i18n';
import CropRecommendation from './pages/CropRecommendation';
import YieldPrediction from './pages/YieldPrediction';
import DiseaseDetection from './pages/DiseaseDetection';
import WeatherAdvisory from './pages/WeatherAdvisory';
import Dashboard from './pages/Dashboard';
import Explainability from './pages/Explainability';
import MandiPrices from './pages/MandiPrices';
import KrishiMitra from './pages/KrishiMitra';
import Profile from './pages/Profile';
import { useProfile } from './profile';
import { OfflineBar, InstallMenuItem } from './components/Offline';
import { useOnline } from './offline';
import './styles/App.css';

const NAV = [
  { to: '/', key: 'home', end: true, Icon: Home },
  { to: '/crop', key: 'crop', Icon: Leaf },
  { to: '/yield', key: 'yield', Icon: BarChart3 },
  { to: '/disease', key: 'disease', Icon: ScanLine },
  { to: '/weather', key: 'weather', Icon: CloudSun },
  { to: '/mandi', key: 'mandi', Icon: IndianRupee },
  { to: '/chat', key: 'chat', Icon: MessageCircle },
  { to: '/explain', key: 'explain', Icon: Brain },
];

// On phones the bottom bar shows the pages farmers use most; the rest sit under "More".
const TABS = ['home', 'disease', 'mandi', 'chat'];
const byKey = Object.fromEntries(NAV.map(n => [n.key, n]));
const PROFILE = { to: '/profile', key: 'profile', Icon: UserRound };
const MORE = [...NAV.filter(n => !TABS.includes(n.key)), PROFILE];

export default function App() {
  const [dark, setDark] = useState(() => {
    const s = localStorage.getItem('theme');
    return s ? s === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  return (
    <Router>
      <Shell dark={dark} setDark={setDark} />
    </Router>
  );
}

function Shell({ dark, setDark }) {
  const { t, lang, setLang } = useI18n();
  const { pathname } = useLocation();
  const [moreOpen, setMoreOpen] = useState(false);
  const profile = useProfile();
  const online = useOnline();

  // Close the "More" sheet after navigating, and start each page at the top.
  useEffect(() => {
    setMoreOpen(false);
    window.scrollTo?.(0, 0);
  }, [pathname]);

  const iconBtn = 'w-[38px] h-[38px] flex items-center justify-center rounded-[10px] border transition-all duration-200 cursor-pointer shrink-0';
  const iconBtnStyle = { background: 'var(--bg-muted)', borderColor: 'var(--border)', color: 'var(--text-2)' };
  const moreActive = MORE.some(n => pathname === n.to);

  return (
    <div className="relative z-10 flex flex-col min-h-screen">

      {/* ── Top bar ── */}
      <nav className="sticky top-0 z-50 flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 h-14 lg:h-16 border-b"
        style={{
          background: 'var(--bg-nav)', borderColor: 'var(--border)',
          backdropFilter: 'blur(20px) saturate(180%)', WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          transition: 'background 0.2s ease'
        }}>

        <NavLink to="/" end
          className="flex items-center gap-2 font-display font-extrabold text-base sm:text-lg no-underline tracking-tight whitespace-nowrap min-w-0"
          style={{ color: 'var(--text-1)', letterSpacing: '-0.02em' }}>
          <Sprout size={18} strokeWidth={2.5} />
          {t('common.appName')}
          <span className={`w-2 h-2 rounded-full ${online ? 'bg-green-500 animate-pulse-dot' : 'bg-amber-500'}`}
            title={online ? undefined : t('offline.noInternet')} />
        </NavLink>

        <div className="flex items-center gap-0.5">
          <div className="hidden lg:flex items-center gap-0.5" data-testid="desktop-nav">
            {NAV.map(l => (
              <NavLink key={l.to} to={l.to} end={l.end}
                className={({ isActive }) =>
                  `nav-link no-underline px-3 py-1.5 rounded-[10px] text-sm font-medium whitespace-nowrap transition-all duration-200 ${isActive ? 'active' : ''}`
                }
                style={({ isActive }) => ({ color: isActive ? undefined : 'var(--text-2)' })}>
                {t(`common.nav.${l.key}`)}
              </NavLink>
            ))}
          </div>
          <NavLink to="/profile" title={t('common.nav.profile')} aria-label={t('common.nav.profile')}
            className={({ isActive }) => `ml-1.5 sm:ml-2 relative no-underline ${iconBtn} ${isActive ? 'nav-link active' : ''}`}
            style={({ isActive }) => (isActive ? undefined : iconBtnStyle)}>
            <UserRound size={16} strokeWidth={2} />
            {!profile && <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-500 border-2" style={{ borderColor: 'var(--bg-nav)' }} />}
          </NavLink>
          <button onClick={() => setLang(lang === 'hi' ? 'en' : 'hi')}
            className="ml-1.5 sm:ml-2 h-[38px] px-2.5 sm:px-3 flex items-center gap-1.5 justify-center rounded-[10px] border transition-all duration-200 cursor-pointer text-sm font-semibold shrink-0"
            style={iconBtnStyle}
            title={t('common.switchLanguage')} aria-label={t('common.switchLanguage')}>
            <Languages size={15} strokeWidth={2} className="hidden sm:block" />
            {lang === 'hi' ? 'EN' : 'हिन्दी'}
          </button>
          <button onClick={() => setDark(d => !d)} className={`ml-1.5 sm:ml-2 ${iconBtn}`} style={iconBtnStyle}
            title={dark ? t('common.lightMode') : t('common.darkMode')}
            aria-label={dark ? t('common.lightMode') : t('common.darkMode')}>
            {dark ? <Sun size={15} strokeWidth={2} /> : <Moon size={15} strokeWidth={2} />}
          </button>
        </div>
      </nav>
      <OfflineBar />

      {/* ── Content ── */}
      <main className="flex-1 w-full max-w-[1240px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 lg:pt-10 pb-28 lg:pb-10">
        <AnimatePresence mode="wait">
          <Routes>
            <Route path="/" element={<PW><Dashboard /></PW>} />
            <Route path="/crop" element={<PW><CropRecommendation /></PW>} />
            <Route path="/yield" element={<PW><YieldPrediction /></PW>} />
            <Route path="/disease" element={<PW><DiseaseDetection /></PW>} />
            <Route path="/weather" element={<PW><WeatherAdvisory /></PW>} />
            <Route path="/mandi" element={<PW><MandiPrices /></PW>} />
            <Route path="/chat" element={<PW><KrishiMitra /></PW>} />
            <Route path="/explain" element={<PW><Explainability /></PW>} />
            <Route path="/profile" element={<PW><Profile /></PW>} />
          </Routes>
        </AnimatePresence>
      </main>

      {/* ── Phone: "More" sheet ── */}
      <AnimatePresence>
        {moreOpen && (
          <>
            <motion.div key="backdrop" className="lg:hidden fixed inset-0 z-[60]"
              style={{ background: 'rgba(0,0,0,0.4)' }}
              initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
              onClick={() => setMoreOpen(false)} />
            <motion.div key="sheet" role="dialog" aria-modal="true" aria-label={t('common.nav.more')}
              className="lg:hidden fixed left-0 right-0 bottom-0 z-[70] rounded-t-3xl border-t px-4 pt-3"
              style={{
                background: 'var(--bg-base)', borderColor: 'var(--border)',
                paddingBottom: 'calc(88px + env(safe-area-inset-bottom))',
              }}
              initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
              transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}>
              <div className="flex items-center justify-between mb-3">
                <span className="font-display font-bold text-base" style={{ color: 'var(--text-1)' }}>
                  {t('common.nav.more')}
                </span>
                <button onClick={() => setMoreOpen(false)} className={iconBtn} style={iconBtnStyle}
                  aria-label={t('common.close')}>
                  <X size={16} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {MORE.map(({ to, key, end, Icon }) => (
                  <NavLink key={to} to={to} end={end}
                    className={({ isActive }) =>
                      `no-underline flex items-center gap-3 px-4 py-3.5 rounded-2xl border text-sm font-semibold ${isActive ? 'nav-link active' : ''}`}
                    style={({ isActive }) => ({
                      borderColor: 'var(--border)', background: isActive ? undefined : 'var(--bg-card)',
                      color: isActive ? undefined : 'var(--text-1)',
                    })}>
                    <Icon size={20} strokeWidth={2} />
                    {t(`common.nav.${key}`)}
                  </NavLink>
                ))}
                <InstallMenuItem />
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* ── Phone: bottom tab bar ── */}
      <nav aria-label={t('common.menu')} data-testid="bottom-nav"
        className="lg:hidden fixed left-0 right-0 bottom-0 z-[80] border-t grid grid-cols-5"
        style={{
          background: 'var(--bg-nav)', borderColor: 'var(--border)',
          backdropFilter: 'blur(20px) saturate(180%)', WebkitBackdropFilter: 'blur(20px) saturate(180%)',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}>
        {TABS.map(k => byKey[k]).map(({ to, key, end, Icon }) => (
          <NavLink key={to} to={to} end={end}
            className="no-underline flex flex-col items-center justify-center gap-1 min-h-[60px] px-1"
            style={({ isActive }) => ({ color: isActive && !moreOpen ? '#16a34a' : 'var(--text-2)' })}>
            {({ isActive }) => (
              <>
                <Icon size={22} strokeWidth={isActive && !moreOpen ? 2.5 : 2} />
                <span className="text-[11px] font-semibold leading-tight text-center">{t(`common.nav.${key}`)}</span>
              </>
            )}
          </NavLink>
        ))}
        <button onClick={() => setMoreOpen(o => !o)} aria-expanded={moreOpen}
          className="flex flex-col items-center justify-center gap-1 min-h-[60px] px-1 bg-transparent border-0 cursor-pointer"
          style={{ color: moreOpen || moreActive ? '#16a34a' : 'var(--text-2)' }}>
          <LayoutGrid size={22} strokeWidth={moreOpen || moreActive ? 2.5 : 2} />
          <span className="text-[11px] font-semibold leading-tight">{t('common.nav.more')}</span>
        </button>
      </nav>
    </div>
  );
}

function PW({ children }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{ duration: 0.22, ease: [0.4, 0, 0.2, 1] }}>
      {children}
    </motion.div>
  );
}
