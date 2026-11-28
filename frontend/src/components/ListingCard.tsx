import { useState } from 'react';
import { formatRupees, type Listing } from '../api';

export function ListingCard({ listing, onOpen }: { listing: Listing; onOpen: (l: Listing) => void }) {
  const [imageFailed, setImageFailed] = useState(false);

  return (
    <article className="card">
      <button className="card-button" onClick={() => onOpen(listing)} aria-label={`View details: ${listing.title}`}>
        <div className="card-image">
          {imageFailed || !listing.first_image_url ? (
            <div className="card-image-fallback" aria-hidden="true">🏠</div>
          ) : (
            <img
              src={listing.first_image_url}
              alt=""
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImageFailed(true)}
            />
          )}
          <span className="badge">{listing.city}</span>
        </div>
        <div className="card-body">
          <p className="price">
            {formatRupees(listing.price)}
            <span className="per-month"> / month</span>
          </p>
          <h3 className="card-title">{listing.title}</h3>
          {listing.subtitle && <p className="muted">{listing.subtitle}</p>}
          <p className="card-meta">
            <span>{listing.area}</span>
            <span aria-hidden="true">·</span>
            <span>{listing.property_details}</span>
          </p>
        </div>
      </button>
    </article>
  );
}
