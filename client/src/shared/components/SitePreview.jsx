import { Link } from 'react-router-dom';
import { peso } from '../lib/format';
import { apiUrl } from '../lib/api';
import { accessibleColor, readableTextColor } from '../lib/color';
import { colors } from '../theme/tokens';
import Button from './Button';

const DEFAULT_BRAND = {
  name: 'DinkNest',
  meaning: "Dink is pickleball's soft game; nest is a welcoming home for players to connect, play, and grow.",
};
const DEFAULT_COURTS = [
  { id: 'preview-1', name: 'Court 1', court_number: 1, type: 'Indoor', offpeak_rate: 300, peak_rate: 400 },
  { id: 'preview-2', name: 'Court 2', court_number: 2, type: 'Indoor', offpeak_rate: 300, peak_rate: 400 },
];
const PAGE_OF_MENU = { courts: 'courts', schedule: 'schedule', events: 'events', tournaments: 'tournaments', about: 'about' };

/**
 * Renders a site design in the editor preview, the review drawer and the public websites.
 * Uses every colour the club picked (main, highlight, background, text) and the chosen layout:
 * classic (balanced, cards), sporty (bold colour band, centered) or minimal (plain, lots of space).
 */
export default function SitePreview({
  config,
  width = 'desktop',
  courts = [],
  events = [],
  availability,
  onBook,
  isLive = false,
  clubId,
  linkBase = '',
  framed = false, // inside a DevicePreview: fill the device screen; layout follows that screen's width
}) {
  const theme = config.theme || {};
  const template = ['classic', 'sporty', 'minimal'].includes(config.template) ? config.template : 'classic';
  const background = theme.background || colors.offwhite;
  const foreground = theme.text || colors.navy;
  const primary = theme.primary || colors.court;
  const accent = theme.accent || colors.volt;
  const brand = config.brand || DEFAULT_BRAND;
  const pages = config.pages || {};
  const menu = Object.entries(config.menu || {}).filter(([key]) => key !== 'login' && (!PAGE_OF_MENU[key] || pages[PAGE_OF_MENU[key]] !== false));
  const safeCourts = courts.length ? courts : (isLive ? [] : DEFAULT_COURTS);
  const assetUrl = path => path ? apiUrl(`/api/files/${path}${clubId ? `?club_id=${encodeURIComponent(clubId)}` : ''}`) : null;
  const canvasWidth = { mobile: 375, tablet: 768, desktop: '100%' }[width];
  const headingFont = `'${theme.headingFont || 'Poppins'}', Poppins, sans-serif`;
  const link = accessibleColor(primary, background, foreground);
  const ctaStyle = { backgroundColor: accent, color: readableTextColor(accent) };
  const style = {
    '--site-primary': primary,
    '--site-accent': accent,
    '--site-background': background,
    '--site-text': foreground,
    '--site-link-color': link,
    '--site-heading-font': headingFont,
    '--site-body-font': `'${theme.bodyFont || 'Inter'}', Inter, system-ui, sans-serif`,
    width: isLive || framed ? '100%' : canvasWidth,
    maxWidth: isLive || framed ? 'none' : '100%',
    minHeight: framed ? '100%' : undefined,
    backgroundColor: background,
    color: foreground,
    fontFamily: `'${theme.bodyFont || 'Inter'}', Inter, system-ui, sans-serif`,
  };
  const titleSize = framed ? 'clamp(1.9rem, 4.5vw, 3.4rem)' : width === 'mobile' ? '1.9rem' : width === 'tablet' ? '2.4rem' : 'clamp(2.3rem, 4.5vw, 3.4rem)';

  const hero = content => {
    const withImage = !!content.image;
    // sporty: a solid band in the main colour; classic: a soft tint of it; minimal: the page background
    const band = template === 'sporty' ? primary : template === 'classic' ? `color-mix(in srgb, ${primary} 9%, ${background})` : background;
    const bandText = template === 'sporty' ? readableTextColor(primary) : foreground;
    const heroStyle = withImage
      ? { background: `linear-gradient(rgba(15,20,18,.62),rgba(15,20,18,.7)), url(${assetUrl(content.image)}) center/cover`, color: '#FFFFFF' }
      : { background: band, color: bandText };
    const eyebrowColor = withImage ? '#FFFFFF' : template === 'sporty' ? bandText : link;
    const centered = template === 'sporty';
    return <section className={`site-hero site-hero--${template}`} style={heroStyle}>
      <div className={`max-w-page mx-auto px-5 ${template === 'minimal' ? 'py-16 md:py-24' : 'py-12 md:py-20'} ${centered ? 'text-center' : ''}`}>
        <p className="site-eyebrow" style={{ color: eyebrowColor }}>{brand.name}</p>
        <h1 className={`mt-3 font-bold ${centered ? 'mx-auto' : ''} max-w-3xl`} style={{ fontFamily: headingFont, fontSize: titleSize, color: 'inherit' }} aria-label={isLive ? content.title : undefined}>{isLive ? String(content.title || '').split(' ').map((word, i) => <span key={`${word}-${i}`} className="word-reveal" aria-hidden="true" style={{ animationDelay: `${120 + i * 90}ms` }}>{word}{' '}</span>) : content.title}</h1>
        {content.subtitle && <p className={`mt-4 text-lg max-w-xl ${centered ? 'mx-auto' : ''} ${isLive ? 'line-mask' : ''}`} style={{ opacity: 0.85 }}>{content.subtitle}</p>}
        {brand.meaning && template !== 'minimal' && <p className={`mt-3 text-sm max-w-xl ${centered ? 'mx-auto' : ''}`} style={{ opacity: 0.7 }}>{brand.meaning}</p>}
        <div className="mt-7">
          {isLive
            ? <Button variant="book" onClick={onBook} data-magnetic className="min-h-[52px] px-7 text-base" style={ctaStyle}>{content.button || 'Book Now'}</Button>
            : <span className="inline-flex min-h-[44px] items-center rounded-lg px-5 font-semibold" style={ctaStyle}>{content.button || 'Book Now'}</span>}
        </div>
      </div>
    </section>;
  };

  const cardClass = `site-card site-card--${template}`;
  const cardStyle = template === 'sporty' ? { borderTopColor: accent } : undefined;

  return <div
    className={`site-renderer site-renderer--${template} ${isLive ? 'guest-home' : framed ? 'site-renderer--framed' : 'mx-auto overflow-hidden rounded-xl border line'}`}
    style={style}
    data-template={template}
  >
    {config.banner?.enabled && config.banner.text && <div className="text-center text-sm py-2 px-3 font-medium" style={{ background: accent, color: readableTextColor(accent) }}>{config.banner.text}</div>}
    {!isLive && <div className="flex items-center gap-3 px-4 py-3 border-b" style={{ borderColor: `${foreground}1F`, background: template === 'sporty' ? background : undefined }}>
      <strong className="min-w-0 truncate" style={{ color: link, fontFamily: headingFont }}>
        {config.logo ? <img src={assetUrl(config.logo)} alt={`${brand.name} logo`} className="h-8" /> : brand.name}
      </strong>
      <span className="flex-1" />
      {menu.map(([key, label]) => <span key={key} className="hidden text-xs md:inline" style={{ opacity: 0.8 }}>{label}</span>)}
      <span className="rounded-lg px-3 py-1.5 text-sm font-semibold whitespace-nowrap" style={ctaStyle}>Book Now</span>
      <span className="md:hidden text-xl leading-none" aria-hidden="true" style={{ opacity: 0.8 }}>☰</span>
    </div>}

    {config.sections.filter(section => section.visible && (isLive ? section.kind !== 'footer' : true)).map(section => {
      const content = section.content || {};
      if (section.kind === 'hero') return <div key={section.id}>{hero(content)}</div>;

      if (section.kind === 'footer') {
        return <footer key={section.id} className="px-5 py-5 text-sm border-t" style={{ borderColor: `${foreground}1F` }}>
          {content.text}
          <div className="flex flex-wrap gap-3 mt-2">{(content.links || []).map(item => <a key={item.url} href={item.url} style={{ color: link }}>{item.label}</a>)}</div>
        </footer>;
      }

      return <section key={section.id} className={`site-section site-section--${template} mx-auto px-5 ${template === 'minimal' ? 'max-w-4xl py-12 md:py-16' : 'max-w-page py-9 md:py-12'}`}>
        <h2 className={`site-section-title mb-5 ${template === 'sporty' ? 'text-center' : ''}`} style={{ fontFamily: headingFont, '--title-bar': accent }}>{content.title}</h2>
        {section.kind === 'courts_rates' && <>{safeCourts.length
          ? <div className={`grid gap-4 ${template === 'minimal' ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>{safeCourts.map((court, index) => <div key={court.id || court.name || index} className={cardClass} style={cardStyle}>
            <h3>{court.name}</h3>
            <p style={{ opacity: 0.72 }}>Court {court.court_number}, {court.type}</p>
            <p className="mt-2 font-semibold">Off-peak {peso(court.offpeak_rate)} · Peak {peso(court.peak_rate)}</p>
          </div>)}</div>
          : <p style={{ opacity: 0.72 }}>No courts are available yet.</p>}
          {isLive && availability && <><h3 className="mt-8 mb-3">Open times today</h3>{availability}</>}</>}
        {section.kind === 'events' && (events.length
          ? <div className={`grid gap-4 ${template === 'minimal' ? 'sm:grid-cols-2' : 'sm:grid-cols-2 lg:grid-cols-3'}`}>{events.map(event => <div key={event.id} className={cardClass} style={cardStyle}>
            {event.image_path && <img src={assetUrl(event.image_path)} alt="" className="rounded-lg mb-3 w-full h-40 object-cover" loading="lazy" />}
            <h3>{event.title}</h3>
            {event.date_label && <p style={{ opacity: 0.72 }}>{event.date_label}</p>}
            <p className="mt-2 line-clamp-3">{event.body}</p>
          </div>)}</div>
          : <p style={{ opacity: 0.72 }}>No events right now. Check back soon.</p>)}
        {section.kind === 'gallery' && ((content.images || []).length
          ? <div className={`grid gap-3 ${template === 'minimal' ? 'grid-cols-2' : 'grid-cols-2 md:grid-cols-4'}`}>{content.images.map(image => <img key={image} src={assetUrl(image)} alt="Club photo" className="rounded-lg w-full h-40 object-cover" loading="lazy" />)}</div>
          : <p style={{ opacity: 0.72 }}>Pictures will appear here.</p>)}
        {section.kind === 'testimonials' && <div className="grid gap-4 sm:grid-cols-2">{(content.items || []).map((item, index) => <figure key={index} className={cardClass} style={cardStyle}><blockquote>“{item.text}”</blockquote><figcaption className="mt-2 text-sm" style={{ opacity: 0.72 }}>{item.name}</figcaption></figure>)}</div>}
        {section.kind === 'about_contact' && <div className={cardClass} style={cardStyle}>
          <p>{content.text}</p>
          {content.address && <p className="mt-2">{content.address}</p>}
          {content.phone && <p>{content.phone}</p>}
          {content.email && <p>{content.email}</p>}
          {content.mapQuery && (isLive
            ? <div className="mt-3 rounded-lg overflow-hidden"><iframe title="Map" className="w-full h-64 border-0" loading="lazy" src={`https://www.google.com/maps?q=${encodeURIComponent(content.mapQuery)}&output=embed`} /></div>
            : <p className="mt-2" style={{ opacity: 0.72 }}>Map: {content.mapQuery}</p>)}
          {pages.about !== false && <div className="mt-4">{isLive
            ? <Link to={`${linkBase}/about`} className="inline-flex min-h-[44px] items-center rounded-lg px-4 py-2 font-semibold no-underline" style={ctaStyle}>Send us a message</Link>
            : <span className="inline-flex min-h-[44px] items-center rounded-lg px-4 py-2 font-semibold" style={ctaStyle}>Send us a message</span>}</div>}
        </div>}
      </section>;
    })}
  </div>;
}
