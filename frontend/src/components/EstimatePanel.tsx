import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError, CITIES, FURNISHING, type City, type Furnishing, type Prediction } from '../api';

export function EstimatePanel({ serverReady }: { serverReady: boolean }) {
  const [locations, setLocations] = useState<Record<City, string[]> | null>(null);
  const [city, setCity] = useState<City>('Lucknow');
  const [location, setLocation] = useState('');
  const [bhk, setBhk] = useState('2');
  const [area, setArea] = useState('1000');
  const [furnishing, setFurnishing] = useState<Furnishing>('semi furnished');
  const [result, setResult] = useState<Prediction | null>(null);
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!serverReady) return;
    api
      .locations()
      .then(setLocations)
      .catch((e) => setError(e.message));
  }, [serverReady]);

  const options = locations?.[city] ?? [];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSuggestions([]);
    setResult(null);
    setLoading(true);
    try {
      setResult(
        await api.predict({ city, location, bhk: Number(bhk), area: Number(area), furnishing }),
      );
    } catch (err) {
      setError((err as Error).message);
      if (err instanceof ApiError) setSuggestions(err.suggestions);
    } finally {
      setLoading(false);
    }
  };

  return (
    <section className="estimate" aria-labelledby="estimate-heading">
      <div className="estimate-intro">
        <h2 id="estimate-heading">Estimate the rent</h2>
        <p className="muted">
          A machine-learning model trained on about 4,200 real listings predicts a fair monthly rent from the
          property's city, area, size and furnishing.
        </p>
      </div>

      <form className="estimate-form" onSubmit={submit}>
        <div className="segmented" role="group" aria-label="City">
          {CITIES.map((c) => (
            <button
              type="button"
              key={c}
              className={city === c ? 'active' : ''}
              aria-pressed={city === c}
              onClick={() => {
                setCity(c);
                setLocation('');
                setResult(null);
              }}
            >
              {c}
            </button>
          ))}
        </div>

        <label className="field">
          <span>Locality</span>
          <select required value={location} onChange={(e) => setLocation(e.target.value)} disabled={!locations}>
            <option value="" disabled>
              {locations ? `Choose one of ${options.length} localities` : 'Loading localities…'}
            </option>
            {options.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>

        <div className="row">
          <label className="field">
            <span>Bedrooms (BHK)</span>
            <select value={bhk} onChange={(e) => setBhk(e.target.value)}>
              {Array.from({ length: 6 }, (_, i) => String(i + 1)).map((n) => (
                <option key={n} value={n}>
                  {n} BHK
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Area (sq.ft)</span>
            <input
              type="number"
              inputMode="numeric"
              min={50}
              max={20000}
              step={10}
              required
              value={area}
              onChange={(e) => setArea(e.target.value)}
            />
          </label>
        </div>

        <label className="field">
          <span>Furnishing</span>
          <select value={furnishing} onChange={(e) => setFurnishing(e.target.value as Furnishing)}>
            {FURNISHING.map((f) => (
              <option key={f} value={f}>
                {f.charAt(0).toUpperCase() + f.slice(1)}
              </option>
            ))}
          </select>
        </label>

        <button className="button" type="submit" disabled={!serverReady || !location || loading}>
          {loading ? 'Estimating…' : 'Estimate rent'}
        </button>
      </form>

      <div className="estimate-result" aria-live="polite">
        {result && (
          <div className="result-card">
            <p className="muted">Estimated monthly rent</p>
            <p className="result-price">{result.prediction.replace(/\.\d+$/, '')}</p>
            <p className="muted">
              {result.details.bhk} BHK · {result.details.area.toLocaleString('en-IN')} sq.ft ·{' '}
              {result.details.furnishing} · {result.details.location}, {result.details.city}
            </p>
            {result.low_confidence && <p className="warning">⚠ {result.note}</p>}
            <p className="fine-print">
              Typical error is a few thousand rupees; treat this as a guide, not a quote.
            </p>
          </div>
        )}
        {error && (
          <div className="result-card error">
            <p>{error}</p>
            {suggestions.length > 0 && <p className="muted">Did you mean: {suggestions.join(', ')}?</p>}
          </div>
        )}
      </div>
    </section>
  );
}
