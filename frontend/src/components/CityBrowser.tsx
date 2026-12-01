import type { City, ModelInfo } from '../api';

const BLURB: Record<City, string> = {
  Lucknow: 'Gomti Nagar, Indira Nagar, Aliganj and the rest of the old capital.',
  Noida: 'The numbered sectors, from the metro corridor out to Greater Noida.',
};

export function CityBrowser({
  info,
  onPick,
}: {
  info: ModelInfo | null;
  onPick: (city: City) => void;
}) {
  const cities: City[] = ['Lucknow', 'Noida'];
  return (
    <section className="cities" aria-labelledby="cities-heading">
      <h2 id="cities-heading">Browse by city</h2>
      <div className="cities-grid">
        {cities.map((c) => {
          const n = info?.locations[c];
          return (
            <button key={c} type="button" className="city-card" onClick={() => onPick(c)}>
              <span className="city-seal" aria-hidden="true">
                {c.slice(0, 2).toUpperCase()}
              </span>
              <span className="city-card-text">
                <span className="city-name">{c}</span>
                <span className="city-blurb">{BLURB[c]}</span>
                <span className="city-count">{n ? `${n.toLocaleString('en-IN')} localities tracked` : 'See listings'}</span>
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
