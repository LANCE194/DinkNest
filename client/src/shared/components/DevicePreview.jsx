import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Button from './Button';

// Real screen sizes (CSS pixels). The website renders inside an iframe of exactly this size, so its responsive layout
// (phone menu, one-column cards, larger tablet grid) is what visitors on that device really see. The device is then
// scaled down to fit the editor.
export const DEVICES = {
  desktop: { label: 'Desktop', w: 1440, h: 900, bezel: 14, radius: 14, chrome: 'browser', note: '1440 × 900 monitor' },
  laptop: { label: 'Laptop', w: 1280, h: 800, bezel: 12, radius: 14, chrome: 'browser', note: '13–14" laptop' },
  tablet: { label: 'Tablet', w: 820, h: 1180, bezel: 18, radius: 34, chrome: 'status', rotate: true, note: 'iPad-size tablet' },
  phone: { label: 'Phone', w: 390, h: 844, bezel: 12, radius: 48, chrome: 'status', rotate: true, note: 'iPhone-size phone' },
};
const BROWSER_BAR = 38; const STATUS_BAR = 30; const STAND = { desktop: 78, laptop: 22 };

/** Renders children in a same-origin iframe (copies the app's stylesheets in) so media queries use the device width. */
function FrameDocument({ width, height, title, children }) {
  const ref = useRef(null); const [body, setBody] = useState(null);
  useEffect(() => {
    const frame = ref.current; if (!frame) return undefined;
    let observer;
    const setup = () => {
      const doc = frame.contentDocument; if (!doc || !doc.body) return;
      const copyStyles = () => {
        doc.head.querySelectorAll('[data-dn-copied]').forEach(node => node.remove());
        document.head.querySelectorAll('link[rel="stylesheet"], style').forEach(node => { const copy = node.cloneNode(true); copy.setAttribute('data-dn-copied', ''); doc.head.appendChild(copy); });
      };
      if (!doc.querySelector('base')) { const base = doc.createElement('base'); base.href = `${window.location.origin}/`; doc.head.appendChild(base); }
      copyStyles();
      observer = new MutationObserver(copyStyles); observer.observe(document.head, { childList: true }); // keeps styles in step during development
      doc.documentElement.style.cssText = 'height:100%;'; doc.body.style.cssText = 'margin:0;min-height:100%;scrollbar-width:thin;';
      doc.body.className = 'device-frame-body';
      setBody(doc.body);
    };
    if (frame.contentDocument && frame.contentDocument.readyState === 'complete' && frame.contentDocument.body) setup();
    frame.addEventListener('load', setup);
    return () => { frame.removeEventListener('load', setup); if (observer) observer.disconnect(); };
  }, []);
  return <>
    <iframe ref={ref} title={title} srcDoc="<!DOCTYPE html><html><head><meta charset='utf-8'></head><body></body></html>" style={{ width, height, border: 0, display: 'block', background: '#FFFFFF' }} />
    {body && createPortal(children, body)}
  </>;
}

function Chrome({ kind, url, width }) {
  if (kind === 'browser') {
    return <div className="device-browser-bar" style={{ height: BROWSER_BAR, width }} aria-hidden="true">
      <span className="device-dots"><i /><i /><i /></span>
      <span className="device-url">{url || 'your-club.dinknest.app'}</span>
    </div>;
  }
  return <div className="device-status-bar" style={{ height: STATUS_BAR, width }} aria-hidden="true"><span>9:41</span><span className="device-status-icons"><i /><i /><b /></span></div>;
}

/**
 * Device picker + realistic device: desktop monitor, laptop, tablet or phone (portrait or landscape).
 * Controlled with `device`/`onDevice`, or uncontrolled. `children` is the website to show.
 */
export default function DevicePreview({ children, device: deviceProp, onDevice, url, title = 'Website preview', defaultDevice = 'desktop', compact = false }) {
  const [own, setOwn] = useState(defaultDevice); const device = deviceProp || own; const setDevice = onDevice || setOwn;
  const [landscape, setLandscape] = useState(false); const [full, setFull] = useState(false);
  useEffect(() => { if (!full) return undefined; const k = e => e.key === 'Escape' && setFull(false); document.addEventListener('keydown', k); const overflow = document.body.style.overflow; document.body.style.overflow = 'hidden'; return () => { document.removeEventListener('keydown', k); document.body.style.overflow = overflow; }; }, [full]);
  const spec = DEVICES[device] || DEVICES.desktop; const turned = spec.rotate && landscape;
  const screenW = turned ? spec.h : spec.w; const screenH = turned ? spec.w : spec.h;
  const chromeH = spec.chrome === 'browser' ? BROWSER_BAR : STATUS_BAR;
  const viewH = screenH - chromeH;
  const outerW = screenW + spec.bezel * 2 + (device === 'laptop' ? 120 : 0);
  const outerH = screenH + spec.bezel * 2 + (STAND[device] || 0);
  const box = useRef(null); const [scale, setScale] = useState(0.5);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return undefined;
    const fit = () => {
      const rect = el.getBoundingClientRect(); const availW = Math.max(240, rect.width);
      const narrow = window.innerWidth < 1280 && !full && !compact; // phones/tablets: fit the width and let the page scroll
      const availH = Math.max(320, narrow ? window.innerHeight * 0.95 : compact && !full ? window.innerHeight * 0.7 : window.innerHeight - Math.max(rect.top, 0) - (full ? 24 : 70));
      setScale(Math.min(1, availW / outerW, availH / outerH));
    };
    fit(); const ro = new ResizeObserver(fit); ro.observe(el); window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [outerW, outerH, compact, full]);

  const content = <div className={`device-preview ${full ? 'device-preview--full' : ''}`} role={full ? 'dialog' : undefined} aria-modal={full || undefined} aria-label={full ? 'Full-screen preview' : undefined}>
    <div className="device-toolbar" role="group" aria-label="Preview device">
      {Object.entries(DEVICES).map(([key, d]) => <Button key={key} variant={device === key ? 'primary' : 'secondary'} onClick={() => setDevice(key)} aria-pressed={device === key}>{d.label}</Button>)}
      {spec.rotate && <Button variant="ghost" onClick={() => setLandscape(!landscape)} aria-pressed={landscape}>{landscape ? 'Portrait' : 'Landscape'}</Button>}
      <Button variant="ghost" onClick={() => setFull(!full)} aria-pressed={full}>{full ? 'Exit full screen' : 'Full screen'}</Button>
      <span className="device-size muted">{screenW} × {screenH} · {Math.round(scale * 100)}%</span>
    </div>
    <div ref={box} className="device-stage">
      <div style={{ width: outerW * scale, height: outerH * scale, margin: '0 auto', position: 'relative' }}>
        <div className={`device device--${device} ${turned ? 'device--landscape' : ''}`} style={{ width: outerW, height: outerH, transform: `scale(${scale})`, transformOrigin: 'top left', position: 'absolute', left: 0, top: 0 }}>
          <div className="device-body" style={{ width: screenW + spec.bezel * 2, height: screenH + spec.bezel * 2, padding: spec.bezel, borderRadius: spec.radius, margin: device === 'laptop' ? '0 auto' : undefined }}>
            <div className="device-screen" style={{ width: screenW, height: screenH, borderRadius: Math.max(spec.radius - spec.bezel, 4) }}>
              <Chrome kind={spec.chrome} url={url} width={screenW} />
              {device === 'phone' && !turned && <span className="device-island" aria-hidden="true" />}
              <FrameDocument key={`${device}-${turned}`} width={screenW} height={viewH} title={`${title} (${spec.label}${turned ? ', landscape' : ''})`}>{children}</FrameDocument>
            </div>
          </div>
          {device === 'desktop' && <div className="device-stand" aria-hidden="true"><span className="device-neck" /><span className="device-foot" /></div>}
          {device === 'laptop' && <div className="device-keyboard" aria-hidden="true"><span /></div>}
        </div>
      </div>
    </div>
  </div>;
  // Full screen is placed directly in <body> so no page animation or panel can cover or clip it.
  return full ? createPortal(content, document.body) : content;
}
