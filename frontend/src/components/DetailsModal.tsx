import { useEffect, useRef, useState } from 'react';
import { api, formatRupees, parseJson, type Listing, type ListingDetails } from '../api';

export function DetailsModal({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const [details, setDetails] = useState<ListingDetails | null>(null);
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .details(listing.id)
      .then((d) => !cancelled && setDetails(d))
      .catch((e) =>
        !cancelled && setError(e.status === 404 ? 'No extra details are available for this listing.' : e.message),
      );
    return () => {
      cancelled = true;
    };
  }, [listing.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  const highlights = parseJson<string[]>(details?.highlights ?? null, []);
  const facts = Object.entries(parseJson<Record<string, string>>(details?.table_data ?? null, {})).filter(
    ([, v]) => v && v.trim(),
  );

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
        ref={dialogRef}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close" onClick={onClose} aria-label="Close">
          ×
        </button>
        {listing.first_image_url && (
          <img className="modal-image" src={listing.first_image_url} alt="" referrerPolicy="no-referrer" />
        )}
        <div className="modal-body">
          <p className="price">
            {formatRupees(listing.price)}
            <span className="per-month"> / month</span>
          </p>
          <h2 id="modal-title">{listing.title}</h2>
          <p className="muted">{details?.location || [listing.subtitle, listing.location, listing.city].filter(Boolean).join(', ')}</p>
          <p className="card-meta">
            <span>{listing.area}</span>
            <span aria-hidden="true">·</span>
            <span>{listing.property_details}</span>
          </p>

          {!details && !error && <p className="muted">Loading details…</p>}
          {error && <p className="muted">{error}</p>}

          {highlights.length > 0 && (
            <>
              <h3>Highlights</h3>
              <ul className="chips">
                {highlights.map((h) => (
                  <li key={h}>{h}</li>
                ))}
              </ul>
            </>
          )}

          {facts.length > 0 && (
            <>
              <h3>Property facts</h3>
              <dl className="facts">
                {facts.map(([k, v]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{v.replace('Access Zero Brokerage Properties', '').trim()}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}

          {details?.url && (
            <a className="button" href={details.url} target="_blank" rel="noopener noreferrer">
              View original listing ↗
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
