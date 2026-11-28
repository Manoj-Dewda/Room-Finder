import { useEffect, useState } from 'react';
import { api, formatRupees, type ModelInfo } from '../api';

export function About({ serverReady }: { serverReady: boolean }) {
  const [info, setInfo] = useState<ModelInfo | null>(null);

  useEffect(() => {
    if (serverReady) api.modelInfo().then(setInfo).catch(() => setInfo(null));
  }, [serverReady]);

  return (
    <section className="about" aria-labelledby="about-heading">
      <h2 id="about-heading">How it works</h2>
      <div className="about-grid">
        <div>
          <h3>Data</h3>
          <p className="muted">
            Rental listings for Lucknow and Noida, cleaned and de-duplicated with pandas. The same listing posted
            several times with different photos is kept once.
          </p>
        </div>
        <div>
          <h3>Model</h3>
          <p className="muted">
            A scikit-learn pipeline: one-hot encoded city, locality and furnishing, and a random forest trained on
            log(rent) so a few very expensive listings don't dominate.
          </p>
        </div>
        <div>
          <h3>Stack</h3>
          <p className="muted">
            React + TypeScript (Vite) frontend; Flask API with input validation, rate limiting and a pytest suite
            run in GitHub Actions CI.
          </p>
        </div>
      </div>

      {info && (
        <div className="metrics">
          <p className="muted">
            Accuracy, 5-fold cross-validation on {info.training_rows.toLocaleString('en-IN')} listings:
          </p>
          <table>
            <thead>
              <tr>
                <th scope="col"></th>
                <th scope="col">Avg. error</th>
                <th scope="col">Median error</th>
                <th scope="col">R²</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">This model</th>
                <td>{formatRupees(info.cv_model.mae)}</td>
                <td>{formatRupees(info.cv_model.median_ae)}</td>
                <td>{info.cv_model.r2.toFixed(2)}</td>
              </tr>
              <tr>
                <th scope="row">Baseline ({info.baseline})</th>
                <td>{formatRupees(info.cv_baseline.mae)}</td>
                <td>{formatRupees(info.cv_baseline.median_ae)}</td>
                <td>{info.cv_baseline.r2.toFixed(2)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
