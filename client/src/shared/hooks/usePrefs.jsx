import { createContext, useContext, useEffect, useState } from 'react';
// The app uses the light brand theme; large text and language remain user preferences.
const Ctx = createContext(null);
const FIL = { 'Book this court': 'I-book ang court', 'Home': 'Home', 'Help': 'Tulong', 'Log out': 'Mag-log out', 'You are booked': 'Naka-book ka na', 'Try again': 'Subukan muli', 'Notifications': 'Mga abiso', 'More': 'Higit pa', 'Search': 'Maghanap', 'Cancel': 'Kanselahin', 'Save changes': 'I-save ang mga pagbabago', 'Book Now': 'Mag-book na' };
export function PrefsProvider({ children }) {
  const [large, setLarge] = useState(() => localStorage.getItem('dn_large') === '1');
  const [lang, setLang] = useState(() => localStorage.getItem('dn_lang') || 'en');
  useEffect(() => { document.documentElement.classList.remove('dark'); localStorage.removeItem('dn_dark'); }, []);
  useEffect(() => { document.documentElement.dataset.large = String(large); localStorage.setItem('dn_large', large ? '1' : '0'); }, [large]);
  useEffect(() => { document.documentElement.lang = lang === 'fil' ? 'fil' : 'en'; localStorage.setItem('dn_lang', lang); }, [lang]);
  const t = s => (lang === 'fil' && FIL[s]) || s;
  return <Ctx.Provider value={{ large, setLarge, lang, setLang, t }}>{children}</Ctx.Provider>;
}
export const usePrefs = () => useContext(Ctx);
