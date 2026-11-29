import { useState } from 'react';
import type { Listing } from '../api';
import { formatArea, formatFurnishing, rupees, shortTitle } from '../lib/rent';
import { Gauge } from './Gauge';

export function ListingCard({
  listing,
  typicalError,
  onOpen,
}: {
  listing: Listing;
  typicalError: number;
  onOpen: (l: Listing) => void;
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
