import { useState } from 'react';
import { About } from './components/About';
import { EstimatePanel } from './components/EstimatePanel';
import { SearchPanel } from './components/SearchPanel';
import { ServerBanner } from './components/ServerStatus';
import { useServerStatus } from './hooks/useServerStatus';

type Tab = 'search' | 'estimate';

export default function App() {
  const { status, retry } = useServerStatus();
  const ready = status === 'ready';
  const [tab, setTab] = useState<Tab>(() =>
    new URLSearchParams(window.location.search).get('tab') === 'estimate' ? 'estimate' : 'search',
  );

  const switchTab = (t: Tab) => {
    setTab(t);
    window.history.replaceState(null, '', t === 'estimate' ? '?tab=estimate' : window.location.pathname);
  };

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <a className="logo" href="/" aria-label="Room Finder home">
            <span aria-hidden="true">🏠</span> Room Finder
          </a>
          <nav className="tabs" aria-label="Sections">
            <button className={tab === 'search' ? 'active' : ''} onClick={() => switchTab('search')}>
              Find a room
            </button>
            <button className={tab === 'estimate' ? 'active' : ''} onClick={() => switchTab('estimate')}>
              Estimate rent
            </button>
          </nav>
        </div>
      </header>

      <ServerBanner status={status} retry={retry} />

      <main className="container">
        <div className="hero">
          <h1>{tab === 'search' ? 'Find a rental in Lucknow or Noida' : 'What should this flat rent for?'}</h1>
          <p className="muted">
            {tab === 'search'
              ? 'Search about 4,200 real listings by area, project and budget.'
              : 'Get a data-driven rent estimate before you negotiate.'}
          </p>
        </div>

        {tab === 'search' ? <SearchPanel serverReady={ready} /> : <EstimatePanel serverReady={ready} />}

        <About serverReady={ready} />
      </main>

      <footer className="site-footer">
        <div className="container">
          <p className="muted">
            Built by Manoj Dewda ·{' '}
            <a href="https://github.com/Manoj-Dewda/Room-Finder" target="_blank" rel="noopener noreferrer">
              Source on GitHub
            </a>{' '}
            · Listing data scraped from public rental listings for a portfolio project.
          </p>
        </div>
      </footer>
    </>
  );
}
