// Subtle motion for DinkNest: scroll reveal (staggered), ripple click, gentle 3D tilt, magnetic buttons and a small
// confetti burst for real successes. No libraries. Everything is skipped when the person asks for reduced motion.
const reduce = () => typeof window === 'undefined' || !window.matchMedia || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia && window.matchMedia('(hover: hover) and (pointer: fine)').matches;

// Elements that fade and rise into view as they scroll in. Siblings are staggered a little.
const REVEAL = '.site-section, .site-card, [data-reveal], .app-shell main .surface-card:not(.dashboard-metric)';

function setupReveal() {
  if (!('IntersectionObserver' in window)) return;
  const io = new IntersectionObserver(entries => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('is-visible'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -6% 0px', threshold: 0.06 });
  const prepare = el => {
    if (el.dataset.revealReady) return; el.dataset.revealReady = '1';
    const siblings = el.parentElement ? Array.from(el.parentElement.children) : [];
    el.style.setProperty('--reveal-delay', `${Math.min(Math.max(siblings.indexOf(el), 0), 6) * 70}ms`);
    el.classList.add('reveal'); io.observe(el);
  };
  const scan = root => { if (root.matches && root.matches(REVEAL)) prepare(root); if (root.querySelectorAll) root.querySelectorAll(REVEAL).forEach(prepare); };
  scan(document.body);
  new MutationObserver(list => { for (const m of list) m.addedNodes.forEach(n => n.nodeType === 1 && scan(n)); }).observe(document.body, { childList: true, subtree: true });
}

// A soft ripple from where the button was pressed.
function setupRipple() {
  document.addEventListener('pointerdown', e => {
    const btn = e.target.closest && e.target.closest('.button-polish');
    if (!btn || btn.disabled) return;
    const r = btn.getBoundingClientRect(); const size = Math.max(r.width, r.height) * 1.6;
    const dot = document.createElement('span'); dot.className = 'ripple'; dot.setAttribute('aria-hidden', 'true');
    dot.style.width = dot.style.height = `${size}px`; dot.style.left = `${e.clientX - r.left - size / 2}px`; dot.style.top = `${e.clientY - r.top - size / 2}px`;
    btn.appendChild(dot); setTimeout(() => dot.remove(), 600);
  }, { passive: true });
}

// Website cards tilt a few degrees toward the pointer; buttons marked data-magnetic lean toward it.
function setupPointerEffects() {
  if (!finePointer()) return;
  let tilted = null; let pulled = null;
  const resetTilt = () => { if (tilted) { tilted.style.transform = ''; tilted = null; } };
  const resetPull = () => { if (pulled) { pulled.style.translate = ''; pulled = null; } };
  document.addEventListener('pointermove', e => {
    const card = e.target.closest && e.target.closest('.guest-home .site-card, [data-tilt]');
    if (card !== tilted) resetTilt();
    if (card) {
      const r = card.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - 0.5; const y = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = `perspective(900px) rotateX(${(-y * 4).toFixed(2)}deg) rotateY(${(x * 4).toFixed(2)}deg)`; tilted = card;
    }
    const mag = e.target.closest && e.target.closest('[data-magnetic]');
    if (mag !== pulled) resetPull();
    if (mag) {
      const r = mag.getBoundingClientRect(); const x = e.clientX - (r.left + r.width / 2); const y = e.clientY - (r.top + r.height / 2);
      mag.style.translate = `${(x * 0.15).toFixed(1)}px ${(y * 0.2).toFixed(1)}px`; pulled = mag;
    }
  }, { passive: true });
  document.addEventListener('pointerleave', () => { resetTilt(); resetPull(); });
}

let started = false;
export function initMotion() {
  if (started || typeof document === 'undefined') return; started = true;
  if (reduce()) return;
  setupReveal(); setupRipple(); setupPointerEffects();
}

/** A short confetti burst in the brand colours. Used only after a booking or payment really succeeds. */
export function celebrate() {
  if (typeof document === 'undefined' || reduce()) return;
  const canvas = document.createElement('canvas'); canvas.className = 'confetti-canvas'; canvas.setAttribute('aria-hidden', 'true');
  const dpr = window.devicePixelRatio || 1; canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  document.body.appendChild(canvas); const ctx = canvas.getContext('2d'); ctx.scale(dpr, dpr);
  const colours = ['#1A6B5E', '#C8DB6E', '#20A085', '#A8E8D8', '#E3B04B'];
  const parts = Array.from({ length: 90 }, () => ({
    x: innerWidth / 2 + (Math.random() - 0.5) * 120, y: innerHeight * 0.35, vx: (Math.random() - 0.5) * 11, vy: -Math.random() * 11 - 4,
    w: 6 + Math.random() * 5, h: 8 + Math.random() * 6, r: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.3, c: colours[Math.floor(Math.random() * colours.length)],
  }));
  const start = performance.now();
  const frame = now => {
    const t = now - start; ctx.clearRect(0, 0, innerWidth, innerHeight);
    for (const p of parts) { p.vy += 0.32; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.r += p.vr; ctx.save(); ctx.globalAlpha = Math.max(0, 1 - t / 1600); ctx.translate(p.x, p.y); ctx.rotate(p.r); ctx.fillStyle = p.c; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore(); }
    if (t < 1600) requestAnimationFrame(frame); else canvas.remove();
  };
  requestAnimationFrame(frame);
}
