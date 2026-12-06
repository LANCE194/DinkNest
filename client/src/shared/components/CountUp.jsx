import { useEffect, useRef, useState } from 'react';

const reduce = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const NUMBER = /^(\D*?)(-?[\d,]*\.?\d+)(.*)$/s;

/** Counts a dashboard number up from its previous value ("PHP 1,250.00", "75%", "12"). Text without a number is shown as is. */
export default function CountUp({ value, duration = 700 }) {
  const text = value == null ? '0' : String(value);
  const match = NUMBER.exec(text);
  const target = match ? Number(match[2].replace(/,/g, '')) : null;
  const decimals = match && match[2].includes('.') ? match[2].split('.')[1].length : 0;
  const grouped = match ? match[2].includes(',') || Math.abs(target) >= 1000 : false;
  const from = useRef(0); const [shown, setShown] = useState(reduce() || target == null ? target : 0);
  useEffect(() => {
    if (target == null || reduce()) { setShown(target); return undefined; }
    const start = performance.now(); const begin = from.current; let raf;
    const tick = now => { const p = Math.min(1, (now - start) / duration); const eased = 1 - Math.pow(1 - p, 3); setShown(begin + (target - begin) * eased); if (p < 1) raf = requestAnimationFrame(tick); else from.current = target; };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [target, duration]);
  if (target == null) return text;
  const n = Number(shown || 0).toLocaleString('en-PH', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouped });
  return <span aria-label={text}><span aria-hidden="true">{match[1]}{n}{match[3]}</span></span>;
}
