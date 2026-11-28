import { useEffect, useState } from 'react';
import { api, CITIES, type Listing, type SearchResponse } from '../api';
import { DetailsModal } from './DetailsModal';
import { ListingCard } from './ListingCard';

const PAGE_SIZE = 12;
const BUDGETS = ['', '10000', '15000', '20000', '30000', '50000', '100000'];

/** Keep filters in the URL so a search can be shared or bookmarked. */
function readQuery() {
  const q = new URLSearchParams(window.location.search);
  return {
    city: q.get('city') || '',
    location: q.get('location') || '',
    budget: q.get('budget') || '',
    page: Math.max(1, Number(q.get('page')) || 1),
  };
}

function writeQuery(f: { city: string; location: string; budget: string; page: number }) {
  const q = new URLSearchParams();
  if (f.city) q.set('city', f.city);
  if (f.location) q.set('location', f.location);
  if (f.budget) q.set('budget', f.budget);
  if (f.page > 1) q.set('page', String(f.page));
  const qs = q.toString();
  window.history.replaceState(null, '', qs ? `?${qs}` : window.location.pathname);
}

export function SearchPanel({ serverReady }: { serverReady: boolean }) {
  const initial = readQuery();
  const [city, setCity] = useState(initial.city);
  const [locationInput, setLocationInput] = useState(initial.location);
  const [location, setLocation] = useState(initial.location);
  const [budget, setBudget] = useState(initial.budget);
  const [page, setPage] = useState(initial.page);
  const [data, setData] = useState<SearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<Listing | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Debounce typing so we don't send a request per keystroke
  useEffect(() => {
    const t = setTimeout(() => {
      setLocation(locationInput.trim());
      setPage(1);
    }, 350);
    return () => clearTimeout(t);
  }, [locationInput]);

  useEffect(() => {
    if (!serverReady) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    writeQuery({ city, location, budget, page });
    api
      .search({ city, location, budget, page, limit: PAGE_SIZE })
      .then((d) => !cancelled && setData(d))
      .catch((e) => !cancelled && setError(e.message))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [serverReady, city, location, budget, page, reloadKey]);

  const goToPage = (p: number) => {
    setPage(p);
    document.getElementById('results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const total = data?.pagination.total_results ?? 0;
  const totalPages = data?.pagination.total_pages ?? 0;

  return (
    <section aria-labelledby="search-heading">
      <h2 id="search-heading" className="visually-hidden">
        Find a room
      </h2>
      <div className="filters">
        <div className="segmented" role="group" aria-label="City">
          {['', ...CITIES].map((c) => (
            <button
              key={c || 'all'}
              className={city === c ? 'active' : ''}
              aria-pressed={city === c}
              onClick={() => {
                setCity(c);
                setPage(1);
              }}
            >
              {c || 'All cities'}
            </button>
          ))}
        </div>
        <label className="field grow">
          <span>Area or project</span>
          <input
            type="search"
            placeholder="e.g. Gomti Nagar, Sector 137"
            value={locationInput}
            onChange={(e) => setLocationInput(e.target.value)}
          />
        </label>
        <label className="field">
          <span>Max budget</span>
          <select
            value={budget}
            onChange={(e) => {
              setBudget(e.target.value);
              setPage(1);
            }}
          >
            {BUDGETS.map((b) => (
              <option key={b || 'any'} value={b}>
                {b ? `₹${Number(b).toLocaleString('en-IN')}` : 'Any'}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div id="results" className="results-header">
        {serverReady && data && !error && (
          <p className="muted">
            {total.toLocaleString('en-IN')} {total === 1 ? 'listing' : 'listings'}
            {loading && ' · updating…'}
          </p>
        )}
      </div>

      {error && (
        <div className="empty">
          <p>{error}</p>
          <button className="button" onClick={() => setReloadKey((k) => k + 1)}>
            Retry
          </button>
        </div>
      )}

      {!error && (!serverReady || (loading && !data)) && (
        <div className="grid" aria-busy="true">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="card skeleton" />
          ))}
        </div>
      )}

      {!error && data && data.results.length === 0 && (
        <div className="empty">
          <p>No listings match these filters.</p>
          <p className="muted">Try a different area or a higher budget.</p>
        </div>
      )}

      {!error && data && data.results.length > 0 && (
        <div className={`grid${loading ? ' dimmed' : ''}`}>
          {data.results.map((l) => (
            <ListingCard key={l.id} listing={l} onOpen={setOpen} />
          ))}
        </div>
      )}

      {totalPages > 1 && !error && (
        <nav className="pagination" aria-label="Pagination">
          <button className="button secondary" disabled={page <= 1 || loading} onClick={() => goToPage(page - 1)}>
            ← Previous
          </button>
          <span className="muted">
            Page {page} of {totalPages.toLocaleString('en-IN')}
          </span>
          <button
            className="button secondary"
            disabled={page >= totalPages || loading}
            onClick={() => goToPage(page + 1)}
          >
            Next →
          </button>
        </nav>
      )}

      {open && <DetailsModal listing={open} onClose={() => setOpen(null)} />}
    </section>
  );
}
