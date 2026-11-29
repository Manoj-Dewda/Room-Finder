import { useEffect, useRef, useState } from 'react';
import { api, CancelledError, parseJson, type Listing, type ListingDetails } from '../api';
import { formatArea, formatFurnishing, rupees, shortTitle, verdict } from '../lib/rent';
import { Gauge, Stamp } from './Gauge';

const HIDDEN_FACTS = new Set(['Project Name', 'Built up area', 'Furnishing']); // already shown above
const MONEY_FACTS = new Set(['Security', 'Brokerage', 'Maintenance']);

/** Values the source site uses for "not given": skip them rather than print "null year" */
const isBlank = (v: string) => !v.trim() || /^(-+|n\/?a|na|none)$/i.test(v.trim()) || /\bnull\b/i.test(v);

const formatFact = (key: string, value: string) => {
  const v = value.replace('Access Zero Brokerage Properties', '').trim();
  if (MONEY_FACTS.has(key) && /^[\d,]+$/.test(v)) return `₹${v}`;
  if (/sq\.?\s?ft/i.test(v)) return formatArea(v);
  return v;
};

export function ListingDrawer({
  listing,
  typicalError,
  onClose,
}: {
  listing: Listing;
  typicalError: number;
  onClose: () => void;
}) {
  const [details, setDetails] = useState<ListingDetails | null>(null);
  const [error, setError] = useState('');
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const ctrl = new AbortController();
    setDetails(null);
    setError('');
    api
      .details(listing.id, ctrl.signal)
      .then(setDetails)
      .catch((e) => {
        if (e instanceof CancelledError) return;
        setError(e.status === 404 ? 'More details aren’t available for this listing.' : e.message);
      });
    return () => ctrl.abort();
  }, [listing.id]);

  // Modal behaviour: Escape closes, focus moves in and stays in, the page behind is inert and doesn't scroll
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const behind = Array.from(
      document.querySelectorAll<HTMLElement>('#root > :not(main), main > :not(#listings), #listings > :not(.drawer-backdrop)'),
    );
    behind.forEach((el) => (el.inert = true));
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = panelRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        );
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      behind.forEach((el) => (el.inert = false));
      previous?.focus();
    };
  }, [onClose]);

  const highlights = parseJson<string[]>(details?.highlights ?? null, []);
  const facts = Object.entries(parseJson<Record<string, string>>(details?.table_data ?? null, {}))
    .filter(([k, v]) => v && !isBlank(v) && !HIDDEN_FACTS.has(k))
    .map(([k, v]) => [k, formatFact(k, v)] as const);
  const place = [listing.location, listing.city].filter(Boolean).join(', ');
  const name = listing.subtitle || `${shortTitle(listing.title)} in ${listing.location}`;
  const v = listing.estimate ? verdict(listing.price, listing.estimate, typicalError, listing.unusual) : null;

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div
        className="drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="drawer-title"
        ref={panelRef}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="drawer-bar">
          <span className="drawer-bar-title">{shortTitle(listing.title)}</span>
          <button className="icon-button" onClick={onClose} ref={closeRef} aria-label="Close details">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
              <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        {listing.first_image_url && (
          <img
            className="drawer-photo"
            src={listing.first_image_url}
            alt={`Photo from the ad for ${name}`}
            width={720}
            height={450}
            decoding="async"
            referrerPolicy="no-referrer"
          />
        )}

        <div className="drawer-body">
          <h2 id="drawer-title" className="drawer-title">
            {name}
          </h2>
          <p className="muted">{place}</p>
          <p className="drawer-price">
            {rupees(listing.price)}
            <span> a month</span>
          </p>
          <p className="card-specs">
            {[shortTitle(listing.title), formatArea(listing.area), formatFurnishing(listing.property_details)].join(' · ')}
          </p>

          {listing.estimate && v && (
            <div className="drawer-section">
              <h3>Is the rent fair?</h3>
              <p className="drawer-answer">
                <Stamp kind={v.kind}>{v.stamp}</Stamp> {v.answer}
              </p>
              <Gauge
                price={listing.price}
                estimate={listing.estimate}
                typicalError={typicalError}
                unusual={listing.unusual}
                size="lg"
              />
              <p className="fine-print">
                The estimate comes from a version of the model that never saw this listing, so it can't simply echo
                the asking rent back.
              </p>
            </div>
          )}

          {!details && !error && <p className="muted drawer-section">Loading details…</p>}
          {error && <p className="muted drawer-section">{error}</p>}

          {facts.length > 0 && (
            <div className="drawer-section">
              <h3>Details</h3>
              <dl className="facts">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}

          {highlights.length > 0 && (
            <div className="drawer-section">
              <h3>Nearby and on site</h3>
              <ul className="tags">
                {highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </div>
          )}

          {details?.url && (
            <a className="button button-block" href={details.url} target="_blank" rel="noopener noreferrer">
              Open the original listing
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
