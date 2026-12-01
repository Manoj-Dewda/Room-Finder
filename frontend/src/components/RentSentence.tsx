import { useEffect, useMemo, useState } from 'react';
import { api, CancelledError, CITIES, FURNISHING, type City, type Furnishing } from '../api';
import { useTween } from '../hooks/useTween';
import { naturalSort, roundRent, rupees } from '../lib/rent';

export interface ListingFilterRequest {
  city: City;
  locality: string;
  bhk: string;
  furnishing: Furnishing;
  /** "min-max" sq ft */
  area: string;
}

const median = (sorted: number[]) => {
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Comparable flats are those within ±20% of the requested size, rounded to 50 sq ft. */
const sizeRange = (area: number): [number, number] => [
  Math.round((area * 0.8) / 50) * 50,
  Math.round((area * 1.2) / 50) * 50,
];

const DEFAULT_LOCALITY: Record<City, string> = { Lucknow: 'Gomti Nagar', Noida: 'Sector 137' };
const FURNISHING_WORDS: Record<Furnishing, string> = {
  'un-furnished': 'unfurnished',
  'semi furnished': 'semi-furnished',
  'fully furnished': 'fully furnished',
};

/** A word in the sentence that opens a native picker. The visible text is the label; the select sits on top. */
function Token<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: { value: T; text: string }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  const text = options.find((o) => o.value === value)?.text ?? value;
  return (
    <span className={`token${disabled ? ' is-disabled' : ''}`}>
      <span className="token-text" aria-hidden="true">
        {text}
        <svg className="token-caret" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <select aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value as T)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.text}
          </option>
        ))}
      </select>
    </span>
  );
}

const COLUMNS = 44;

type Item = { price: number; estimate: number | null; unusual: boolean };

/**
 * Dot histogram of real asking rents. The shaded band is the expected range for the flat
 * described in the sentence, and each dot is coloured by where it falls against that band,
 * so the colours and the band always agree. Ads flagged as probably wrong are grey.
 */
function Strip({ estimate, typicalError, items }: { estimate: number; typicalError: number; items: Item[] }) {
  const prices = items.map((i) => i.price);
  const low = estimate * (1 - typicalError);
  const high = estimate * (1 + typicalError);
  // Keep the scale readable when a listing is wildly priced: clamp to 0.4x-2.2x the estimate
  const lo = Math.max(estimate * 0.4, Math.min(low, ...prices) * 0.95);
  const hi = Math.min(estimate * 2.2, Math.max(high, ...prices) * 1.05);
  const pos = (x: number) => Math.min(100, Math.max(0, ((x - lo) / (hi - lo)) * 100));
  const below = prices.filter((p) => p < lo).length;
  const above = prices.filter((p) => p > hi).length;

  const kindOf = (i: Item) => (i.unusual ? 'unusual' : i.price < low ? 'below' : i.price > high ? 'above' : 'typical');
  const counts = { below: 0, typical: 0, above: 0, unusual: 0 };
  items.forEach((i) => counts[kindOf(i)]++);

  const stacks = new Array(COLUMNS).fill(0);
  const dots = items
    .filter((i) => i.price >= lo && i.price <= hi)
    .map((i) => {
      const col = Math.min(COLUMNS - 1, Math.floor((pos(i.price) / 100) * COLUMNS));
      return { col, row: stacks[col]++, kind: kindOf(i) };
    });
  const tallest = Math.max(1, ...stacks);
  const dot = tallest > 10 ? 6 : 8;
  const step = dot + 2;
  const height = Math.max(56, tallest * step + 12);

  return (
    <figure className="strip">
      <div
        className="strip-plot"
        style={{ height }}
        role="img"
        aria-label={`${prices.length} asking rents against the expected range of ${rupees(roundRent(low))} to ${rupees(roundRent(high))}: ${counts.below} below it, ${counts.typical} within it, ${counts.above} above it.`}
      >
        <span className="strip-band" style={{ left: `${pos(low)}%`, width: `${pos(high) - pos(low)}%` }} />
        {dots.map(({ col, row, kind }, i) => (
          <span
            key={i}
            className={`strip-dot is-${kind}`}
            style={{
              left: `${((col + 0.5) / COLUMNS) * 100}%`,
              bottom: 4 + row * step,
              width: dot,
              height: dot,
              marginLeft: -dot / 2,
              animationDelay: `${Math.min(row * 18, 240)}ms`,
            }}
          />
        ))}
        <span className="strip-estimate" style={{ left: `${pos(estimate)}%` }}>
          <span className="strip-estimate-label">estimate</span>
        </span>
      </div>
      <figcaption>
        <span className="strip-axis">
          <span>
            {below > 0 && <>{below} below · </>}
            {rupees(roundRent(lo))}
          </span>
          <span>
            {rupees(roundRent(hi))}
            {above > 0 && <> · +{above} above</>}
          </span>
        </span>
        <span className="strip-key">
          <span className="dot is-below" /> below the range <span className="dot is-typical" /> within it{' '}
          <span className="dot is-above" /> above it
          {counts.unusual > 0 && (
            <>
              {' '}
              <span className="dot is-unusual" /> ad looks wrong
            </>
          )}
        </span>
      </figcaption>
    </figure>
  );
}

/** A real indexed listing's photo, used to ground the hero banner instead of a stock image. */
function useHeroPhoto(ready: boolean) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!ready) return;
    api
      .search({ sort: 'value', page: 1, limit: 8 }, undefined)
      .then((r) => setUrl(r.results.find((l) => l.first_image_url)?.first_image_url ?? null))
      .catch(() => setUrl(null));
  }, [ready]);
  return url;
}

export function RentSentence({
  ready,
  serverDown,
  locations,
  typicalError,
  listingCount,
  onShowListings,
}: {
  ready: boolean;
  serverDown: boolean;
  locations: Record<City, string[]> | null;
  typicalError: number;
  listingCount: number | null;
  onShowListings: (f: ListingFilterRequest) => void;
}) {
  const heroPhoto = useHeroPhoto(ready);
  const [city, setCity] = useState<City>('Lucknow');
  const [locality, setLocality] = useState(DEFAULT_LOCALITY.Lucknow);
  const [bhk, setBhk] = useState('2');
  const [furnishing, setFurnishing] = useState<Furnishing>('semi furnished');
  const [area, setArea] = useState('1000');
  const [estimate, setEstimate] = useState<number | null>(null);
  const [lowConfidence, setLowConfidence] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [comparables, setComparables] = useState<{ items: Item[]; total: number } | null>(null);
  const [reload, setReload] = useState(0);

  const areaNum = Number(area);
  const areaValid = Number.isFinite(areaNum) && areaNum >= 50 && areaNum <= 20000;
  const bhkFilter = Number(bhk) >= 4 ? '4' : bhk;
  const [minArea, maxArea] = areaValid ? sizeRange(areaNum) : [0, 0];

  // Re-estimate as the sentence changes (debounced)
  useEffect(() => {
    if (!ready || !areaValid || !locality) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api
        .predict({ city, location: locality, bhk: Number(bhk), area: areaNum, furnishing }, ctrl.signal)
        .then((r) => {
          setEstimate(Number(r.prediction.replace(/[^\d.]/g, '')));
          setLowConfidence(r.low_confidence ? r.note || 'Few listings here.' : null);
          setError('');
        })
        .catch((e) => !(e instanceof CancelledError) && setError(e.message));
    }, 300);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [ready, city, locality, bhk, furnishing, areaNum, areaValid, reload]);

  // Every real asking rent for the same locality, BHK and a similar size
  useEffect(() => {
    if (!ready || !locality || !areaValid) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      api
        .comparables(
          { city, locality, bhk: bhkFilter, furnishing, min_area: String(minArea), max_area: String(maxArea) },
          ctrl.signal,
        )
        .then((r) => setComparables({ items: r.items, total: r.count }))
        .catch((e) => !(e instanceof CancelledError) && setComparables(null));
    }, 300);
    return () => {
      ctrl.abort();
      clearTimeout(t);
    };
  }, [ready, city, locality, bhkFilter, furnishing, minArea, maxArea, areaValid, reload]);

  const shown = useTween(estimate === null ? null : roundRent(estimate));

  const localityOptions = useMemo(
    () =>
      (locations?.[city] ?? [locality])
        .filter((l) => l.toLowerCase() !== city.toLowerCase()) // a few ads list the city itself as the locality
        .slice()
        .sort(naturalSort)
        .map((l) => ({ value: l, text: l })),
    [locations, city, locality],
  );

  const changeCity = (c: City) => {
    setCity(c);
    setLocality(DEFAULT_LOCALITY[c]);
  };

  const sizeWord = bhkFilter === '4' ? '4+ BHK' : `${bhk} BHK`;
  const prices = comparables?.items.map((i) => i.price) ?? [];
  const pct = Math.round(typicalError * 100);
  const rangeLine = estimate !== null && (
    <p className="range-line">
      Expected range <strong>{rupees(roundRent(estimate * (1 - typicalError)))}</strong> to{' '}
      <strong>{rupees(roundRent(estimate * (1 + typicalError)))}</strong>.{' '}
      <span className="muted">Half of the model's estimates land within {pct}% of the real rent.</span>
    </p>
  );
  const sqft = (n: number) => n.toLocaleString('en-IN');
  const settled = ready && areaValid && estimate !== null && !error;
  // One announcement per settled answer, instead of every frame of the number animating
  const announcement = settled
    ? `About ${rupees(roundRent(estimate))} a month. Expected range ${rupees(roundRent(estimate * (1 - typicalError)))} to ${rupees(roundRent(estimate * (1 + typicalError)))}.${!comparables ? '' : comparables.total === 0 ? ' No similar flats are listed.' : ` ${comparables.total} similar ${comparables.total === 1 ? 'flat' : 'flats'} listed.`}`
    : '';

  return (
    <section className="hero" aria-labelledby="hero-heading">
      <div className="hero-band">
        {heroPhoto && (
          <div className="hero-band-photo" style={{ backgroundImage: `url(${heroPhoto})` }} aria-hidden="true" />
        )}
        <div className="hero-band-scrim" aria-hidden="true" />
        <div className="wrap hero-main">
        <h1 className="kicker" id="hero-heading">
          Rent check for Lucknow and Noida
          <span className="kicker-meta">
            A model trained on {(listingCount ?? 4196).toLocaleString('en-IN')} real rental listings
          </span>
        </h1>
        <p className="sentence" role="group" aria-labelledby="hero-heading">
          A{' '}
          <Token
            label="Bedrooms"
            value={bhk}
            onChange={setBhk}
            options={['1', '2', '3', '4', '5', '6'].map((n) => ({ value: n, text: `${n} BHK` }))}
          />{' '}
          in{' '}
          <span className="nowrap">
            <Token label="Locality" value={locality} onChange={setLocality} options={localityOptions} disabled={!locations} />,
          </span>{' '}
          <span className="nowrap">
            <Token label="City" value={city} onChange={changeCity} options={CITIES.map((c) => ({ value: c, text: c }))} />,
          </span>{' '}
          <span className="nowrap">
            <Token
              label="Furnishing"
              value={furnishing}
              onChange={setFurnishing}
              options={FURNISHING.map((f) => ({ value: f, text: FURNISHING_WORDS[f] }))}
            />
            ,
          </span>{' '}
          around{' '}
          <span className={`token token-input${areaValid ? '' : ' is-invalid'}`}>
            <input
              aria-label="Area in square feet"
              type="number"
              inputMode="numeric"
              min={50}
              max={20000}
              step={10}
              value={area}
              onChange={(e) => setArea(e.target.value)}
              style={{ width: `${Math.max(area.length, 2) + 0.15}ch` }}
            />
          </span>{' '}
          sq ft, should rent for about{' '}
          <output className="sentence-price">
            {!ready || !areaValid || shown === null ? (
              '…'
            ) : (
              <>
                <span aria-hidden="true">{rupees(roundRent(shown))}</span>
                <span className="visually-hidden">{estimate !== null && rupees(roundRent(estimate))}</span>
              </>
            )}
          </output>{' '}
          a month.
        </p>
        <p className="hint">Change any underlined word to check another flat.</p>
        <p className="visually-hidden" role="status">
          {announcement}
        </p>
        </div>
      </div>

      <div className="wrap">
      <div className="hero-foot">
        {(!ready || (areaValid && !error && (estimate === null || comparables === null))) && (
          <div className="comparables is-placeholder">
            {serverDown ? (
              <p className="status-line is-error">The rent check needs the server, and it isn't responding.</p>
            ) : !ready ? (
              <p className="status-line">
                <span className="pulse" aria-hidden="true" /> Starting the server. Free hosting sleeps when idle, so
                the first answer can take up to a minute.
              </p>
            ) : (
              <p className="status-line">
                <span className="pulse" aria-hidden="true" /> Checking similar flats…
              </p>
            )}
          </div>
        )}
        {ready && !areaValid && <p className="status-line is-error">Enter an area between 50 and 20,000 sq ft.</p>}
        {ready && error && (
          <p className="status-line is-error">
            {error}{' '}
            <button className="text-button" onClick={() => setReload((r) => r + 1)}>
              Try again
            </button>
          </p>
        )}

        {settled && comparables && (
          <>
            {lowConfidence && <p className="note">{lowConfidence}</p>}
            {comparables && comparables.total > 0 ? (
              <div className="comparables">
                {rangeLine}
                <Strip estimate={estimate} typicalError={typicalError} items={comparables.items} />
                <div className="comparables-text">
                  <p>
                    {comparables.total === 1 ? (
                      <>
                        One {FURNISHING_WORDS[furnishing]} {sizeWord} of {sqft(minArea)}–{sqft(maxArea)} sq ft is listed
                        in {locality}, asking <strong>{rupees(prices[0])}</strong>.
                      </>
                    ) : (
                      <>
                        {comparables.total} {FURNISHING_WORDS[furnishing]} {sizeWord}s of {sqft(minArea)}–{sqft(maxArea)}{' '}
                        sq ft are listed in {locality}. Half ask under <strong>{rupees(median(prices))}</strong>.
                      </>
                    )}
                  </p>
                  <button
                    className="button"
                    onClick={() =>
                      onShowListings({ city, locality, bhk: bhkFilter, furnishing, area: `${minArea}-${maxArea}` })
                    }
                  >
                    {comparables.total === 1 ? 'See the listing' : `See these ${comparables.total} flats`}
                  </button>
                </div>
              </div>
            ) : (
              comparables && (
                <div className="comparables">
                  {rangeLine}
                  <p className="muted">
                    No {FURNISHING_WORDS[furnishing]} {sizeWord}s of {sqft(minArea)}–{sqft(maxArea)} sq ft are listed in{' '}
                    {locality}, so there's nothing to compare with. Try another size, furnishing or locality.
                  </p>
                </div>
              )
            )}
          </>
        )}
      </div>
      </div>
    </section>
  );
}
