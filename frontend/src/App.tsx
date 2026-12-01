import { useCallback, useEffect, useState } from 'react';
import { api, type City, type ModelInfo } from './api';
import { Listings } from './components/Listings';
import { EMPTY_FILTERS, filtersFromUrl, type Filters } from './lib/filters';
import { Method } from './components/Method';
import { RentSentence, type ListingFilterRequest } from './components/RentSentence';
import { useServerStatus } from './hooks/useServerStatus';
import { DEFAULT_TYPICAL_ERROR } from './lib/rent';
import { StatsStrip } from './components/StatsStrip';
import { CityBrowser } from './components/CityBrowser';
import { Favorites } from './components/Favorites';

export default function App() {
  const { status, retry } = useServerStatus();
  const ready = status === 'ready';
  const [filters, setFilters] = useState<Filters>(filtersFromUrl);
  const [locations, setLocations] = useState<Record<City, string[]> | null>(null);
  const [info, setInfo] = useState<ModelInfo | null>(null);

  useEffect(() => {
    if (!ready) return;
    api.locations().then(setLocations).catch(() => setLocations(null));
    api.modelInfo().then(setInfo).catch(() => setInfo(null));
  }, [ready]);

  const typicalError = info?.typical_error_pct ?? DEFAULT_TYPICAL_ERROR;

  const showListings = useCallback((f: ListingFilterRequest) => {
    setFilters({ ...EMPTY_FILTERS, city: f.city, locality: f.locality, bhk: f.bhk, furnishing: f.furnishing, area: f.area, sort: 'value' });
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => document.getElementById('listings')?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }));
  }, []);

  const showCity = useCallback((city: City) => {
    setFilters({ ...EMPTY_FILTERS, city, sort: 'value' });
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    requestAnimationFrame(() => document.getElementById('listings')?.scrollIntoView({ behavior: still ? 'auto' : 'smooth' }));
  }, []);

  return (
    <>
      <a className="skip-link" href="#listings">
        Skip to listings
      </a>
      <header className="masthead">
        <div className="wrap masthead-inner">
          <a className="wordmark" href="/">
            Room Finder
          </a>
          <nav aria-label="Page">
            <a href="#listings">Listings</a>
            <a href="#favourites">Favourites</a>
            <a href="#method">How it works</a>
          </nav>
        </div>
      </header>

      {status === 'down' && (
        <div className="alert" role="alert">
          <div className="wrap">
            The server didn't respond.{' '}
            <button className="text-button" onClick={retry}>
              Try again
            </button>
          </div>
        </div>
      )}

      <RentSentence
        ready={ready}
        serverDown={status === 'down'}
        locations={locations}
        typicalError={typicalError}
        listingCount={info?.training_rows ?? null}
        onShowListings={showListings}
      />

      <StatsStrip info={info} />

      <main className="wrap">
        <CityBrowser info={info} onPick={showCity} />
        <Listings ready={ready} typicalError={typicalError} filters={filters} setFilters={setFilters} />
        <Favorites typicalError={typicalError} />
        <Method info={info} />
      </main>

      <footer className="colophon">
        <div className="wrap colophon-grid">
          <div className="colophon-brand">
            <p className="wordmark">Room Finder</p>
            <p className="muted">
              A rent check and listing search for Lucknow and Noida, built on public rental ads.
            </p>
          </div>
          <div className="colophon-col">
            <h3>Explore</h3>
            <a href="#listings">Listings</a>
            <a href="#favourites">Favourites</a>
            <a href="#method">How the estimate works</a>
          </div>
          <div className="colophon-col">
            <h3>Project</h3>
            <a href="https://github.com/Manoj-Dewda/Room-Finder" target="_blank" rel="noopener noreferrer">
              Source on GitHub
            </a>
            <a href="https://github.com/Manoj-Dewda/Room-Finder/issues" target="_blank" rel="noopener noreferrer">
              Report an issue
            </a>
          </div>
        </div>
        <div className="wrap colophon-legal">
          <p className="muted">
            Built by Manoj Dewda with React, Flask and scikit-learn. Listing data and photos come from public rental
            ads on housing.com.
          </p>
        </div>
      </footer>
    </>
  );
}
