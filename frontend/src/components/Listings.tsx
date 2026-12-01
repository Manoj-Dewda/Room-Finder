import { useCallback, useEffect, useState } from 'react';
import { api, CancelledError, CITIES, FURNISHING, type Listing, type Sort } from '../api';
import { EMPTY_FILTERS, SORTS, splitArea, writeUrl, type Filters } from '../lib/filters';
import { formatFurnishing } from '../lib/rent';
import { ListingCard } from './ListingCard';
import { ListingDrawer } from './ListingDrawer';
import { useFavorites } from '../hooks/useFavorites';

const PAGE_SIZE = 12;
const BUDGETS = ['', '10000', '15000', '20000', '30000', '50000', '100000'];

export function Listings({
  ready,
  typicalError,
  filters,
  setFilters,
}: {
  ready: boolean;
  typicalError: number;
  filters: Filters;
  setFilters: (f: Filters) => void;
}) {
  const { isSaved, toggle } = useFavorites();
  const [query, setQuery] = useState(filters.q);
  const [results, setResults] = useState<Listing[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Listing | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [panelOpen, setPanelOpen] = useState(false);
  const closeDrawer = useCallback(() => setOpen(null), []);

  const update = (patch: Partial<Filters>) => setFilters({ ...filters, page: 1, ...patch });

  // Keep the text box in sync when filters change from outside (the hero's button)
  useEffect(() => setQuery(filters.q), [filters.q]);

  // Debounce typing
  useEffect(() => {
    if (query.trim() === filters.q) return;
    const t = setTimeout(() => setFilters({ ...filters, q: query.trim(), page: 1 }), 350);
    return () => clearTimeout(t);
  }, [query, filters, setFilters]);

  // New filters: start again from the first page
  useEffect(() => {
    writeUrl(filters);
    setPage(1);
  }, [filters]);

  useEffect(() => {
    if (!ready) return;
    const ctrl = new AbortController();
    const [minArea, maxArea] = splitArea(filters.area);
    setLoading(true);
    setError('');
    api
      .search({
        city: filters.city,
        location: filters.q,
        locality: filters.locality,
        bhk: filters.bhk,
        furnishing: filters.furnishing,
        min_area: minArea,
        max_area: maxArea,
        budget: filters.budget,
        sort: filters.sort,
        page,
        limit: PAGE_SIZE,
      }, ctrl.signal)
      .then((d) => {
        setResults((prev) => (page === 1 ? d.results : [...prev, ...d.results]));
        setTotal(d.pagination.total_results);
        setLoading(false);
      })
      .catch((e) => {
        if (e instanceof CancelledError) return;
        setError(e.message);
        setLoading(false);
      });
    return () => ctrl.abort();
  }, [ready, filters, page, reloadKey]);

  const [areaMin, areaMax] = splitArea(filters.area);
  const chips = (
    [
      filters.q && { key: 'q', text: `“${filters.q}”` },
      filters.locality && { key: 'locality', text: filters.locality },
      filters.area && {
        key: 'area',
        text: `${Number(areaMin).toLocaleString('en-IN')}–${Number(areaMax).toLocaleString('en-IN')} sq ft`,
      },
      filters.furnishing && { key: 'furnishing', text: formatFurnishing(filters.furnishing) },
    ] as const
  ).filter(Boolean) as { key: 'q' | 'locality' | 'area' | 'furnishing'; text: string }[];
  const activeCount = chips.length + [filters.city, filters.bhk, filters.budget].filter(Boolean).length;

  const emptyHint = filters.q
    ? `Nothing matches “${filters.q}”. Try a locality or building name, like Gomti Nagar or Sector 137.`
    : activeCount > 0
      ? 'No flats match all of these filters. Remove one to see more.'
      : 'No listings to show.';

  const firstLoad = !ready || (loading && results.length === 0 && !error);

  return (
    <section id="listings" className="listings" aria-labelledby="listings-heading">
      <div className="listings-head">
        <div>
          <h2 id="listings-heading">Listings</h2>
          <p className="muted" aria-live="polite">
            {ready && total !== null && !error
              ? `${total.toLocaleString('en-IN')} ${total === 1 ? 'flat' : 'flats'}`
              : ' '}
          </p>
        </div>
        <div className="listings-tools">
          <button
            className="button button-quiet filters-toggle"
            aria-expanded={panelOpen}
            aria-controls="filter-panel"
            onClick={() => setPanelOpen((o) => !o)}
          >
            Filters{activeCount > 0 && ` (${activeCount})`}
          </button>
          <label className="sort">
            <span className="visually-hidden">Sort by</span>
            <select value={filters.sort} onChange={(e) => update({ sort: e.target.value as Sort })}>
              {SORTS.map((s) => (
                <option key={s.value || 'default'} value={s.value}>
                  {s.text}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div id="filter-panel" className={`toolbar${panelOpen ? ' is-open' : ''}`} role="search">
        <div className="field">
          <span className="field-label" id="city-label">
            City
          </span>
          <div className="seg" role="group" aria-labelledby="city-label">
            {['', ...CITIES].map((c) => (
              <button key={c || 'all'} aria-pressed={filters.city === c} onClick={() => update({ city: c, locality: '' })}>
                {c || 'Both'}
              </button>
            ))}
          </div>
        </div>

        <label className="field field-grow">
          <span className="field-label">Area or building</span>
          <input
            type="search"
            placeholder="Gomti Nagar, Sector 137, Eldeco…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>

        <div className="field">
          <span className="field-label" id="bhk-label">
            Bedrooms
          </span>
          <div className="seg" role="group" aria-labelledby="bhk-label">
            {['', '1', '2', '3', '4'].map((b) => (
              <button key={b || 'any'} aria-pressed={filters.bhk === b} onClick={() => update({ bhk: b })}>
                {b === '' ? 'Any' : b === '4' ? '4+' : b}
              </button>
            ))}
          </div>
        </div>

        <label className="field">
          <span className="field-label">Furnishing</span>
          <select value={filters.furnishing} onChange={(e) => update({ furnishing: e.target.value })}>
            <option value="">Any</option>
            {FURNISHING.map((f) => (
              <option key={f} value={f}>
                {formatFurnishing(f)}
              </option>
            ))}
          </select>
        </label>

        <label className="field">
          <span className="field-label">Max rent</span>
          <select value={filters.budget} onChange={(e) => update({ budget: e.target.value })}>
            {BUDGETS.map((b) => (
              <option key={b || 'any'} value={b}>
                {b ? `₹${Number(b).toLocaleString('en-IN')}` : 'Any'}
              </option>
            ))}
          </select>
        </label>

        <button
          className="button filters-done"
          onClick={() => {
            setPanelOpen(false);
            document.getElementById('listings-heading')?.scrollIntoView({ block: 'start' });
          }}
        >
          {total === null ? 'Show flats' : total === 0 ? 'No flats match' : `Show ${total.toLocaleString('en-IN')} ${total === 1 ? 'flat' : 'flats'}`}
        </button>
      </div>

      {activeCount > 0 && (
        <div className="active-filters">
          {chips.map((c) => (
            <button
              key={c.key}
              className="chip"
              onClick={() => {
                if (c.key === 'q') setQuery('');
                update({ [c.key]: '' });
              }}
            >
              {c.text}
              <span aria-hidden="true"> ×</span>
              <span className="visually-hidden">, remove filter</span>
            </button>
          ))}
          <button
            className="text-button"
            onClick={() => {
              setQuery('');
              setFilters({ ...EMPTY_FILTERS, sort: filters.sort });
            }}
          >
            Clear all
          </button>
        </div>
      )}

      <p className="key" aria-hidden="true">
        <span className="key-marker" /> asking rent
        <span className="key-band" /> expected range for that flat
      </p>

      {error && (
        <div className="empty">
          <p>{error}</p>
          <button className="button" onClick={() => setReloadKey((k) => k + 1)}>
            Try again
          </button>
        </div>
      )}

      {!error && firstLoad && (
        <div className="grid" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card card-placeholder">
              <div className="card-photo" />
              <div className="card-body">
                <span className="bar bar-price" />
                <span className="bar" />
                <span className="bar bar-short" />
                <span className="bar bar-gauge" />
              </div>
            </div>
          ))}
        </div>
      )}

      {!error && !firstLoad && total === 0 && (
        <div className="empty">
          <p>{emptyHint}</p>
          {activeCount > 0 && (
            <button
              className="button button-quiet"
              onClick={() => {
                setQuery('');
                setFilters({ ...EMPTY_FILTERS, sort: filters.sort });
              }}
            >
              Clear all filters
            </button>
          )}
        </div>
      )}

      {!error && results.length > 0 && (
        <div className={`grid${loading && page === 1 ? ' is-loading' : ''}`} aria-busy={loading && page === 1}>
          {results.map((l) => (
            <ListingCard
              key={l.id}
              listing={l}
              typicalError={typicalError}
              onOpen={setOpen}
              isFavorite={isSaved(l.id)}
              onToggleFavorite={toggle}
            />
          ))}
        </div>
      )}

      {!error && total !== null && results.length > 0 && (
        <div className="more">
          <p className="muted">
            Showing {results.length.toLocaleString('en-IN')} of {total.toLocaleString('en-IN')}
          </p>
          {results.length < total && (
            <button className="button button-quiet" disabled={loading} onClick={() => setPage((p) => p + 1)}>
              {loading && page > 1 ? 'Loading…' : `Show ${Math.min(PAGE_SIZE, total - results.length)} more`}
            </button>
          )}
        </div>
      )}

      {open && <ListingDrawer listing={open} typicalError={typicalError} onClose={closeDrawer} />}
    </section>
  );
}
