import { useState } from 'react';
import type { Listing } from '../api';
import { formatArea, formatFurnishing, rupees, shortTitle } from '../lib/rent';
import { Gauge } from './Gauge';

export function ListingCard({
  listing,
  typicalError,
  onOpen,
  isFavorite,
  onToggleFavorite,
}: {
  listing: Listing;
  typicalError: number;
  onOpen: (l: Listing) => void;
  isFavorite?: boolean;
  onToggleFavorite?: (l: Listing) => void;
}) {
  const [imageFailed, setImageFailed] = useState(false);
  const name = listing.subtitle || `${shortTitle(listing.title)} in ${listing.location}`;
  const specs = [shortTitle(listing.title), formatArea(listing.area), formatFurnishing(listing.property_details)];

  return (
    <article className="card">
      <div className="card-photo">
        {imageFailed || !listing.first_image_url ? (
          <div className="card-photo-empty">No photo</div>
        ) : (
          <img
            src={listing.first_image_url}
            alt=""
            width={720}
            height={450}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImageFailed(true)}
          />
        )}
        {onToggleFavorite && (
          <button
            type="button"
            className={`card-save${isFavorite ? ' is-saved' : ''}`}
            aria-pressed={!!isFavorite}
            aria-label={isFavorite ? 'Remove from favourites' : 'Save to favourites'}
            onClick={(e) => {
              e.stopPropagation();
              onToggleFavorite(listing);
            }}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M12 20.1 4.9 13.2a4.9 4.9 0 0 1 0-7 4.9 4.9 0 0 1 7 0l.1.1.1-.1a4.9 4.9 0 0 1 7 0 4.9 4.9 0 0 1 0 7Z"
                fill={isFavorite ? 'currentColor' : 'none'}
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        )}
      </div>
      <div className="card-body">
        <p className="card-price">
          {rupees(listing.price)}
          <span> a month</span>
        </p>
        <h3 className="card-title">
          <button className="card-hit" onClick={() => onOpen(listing)}>
            {name}
          </button>
        </h3>
        <p className="card-place">
          {listing.location}, {listing.city}
        </p>
        <p className="card-specs">{specs.join(' · ')}</p>
        {listing.estimate ? (
          <Gauge price={listing.price} estimate={listing.estimate} typicalError={typicalError} unusual={listing.unusual} />
        ) : (
          <p className="card-specs gauge-none">No estimate for this listing</p>
        )}
      </div>
    </article>
  );
}
