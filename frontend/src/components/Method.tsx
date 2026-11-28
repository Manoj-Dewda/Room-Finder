import type { ModelInfo } from '../api';
import { rupees } from '../lib/rent';

export function Method({ info }: { info: ModelInfo | null }) {
  return (
    <section id="method" className="method" aria-labelledby="method-heading">
      <div className="method-text">
        <h2 id="method-heading">How the estimate works</h2>
        <p>
          A gradient-boosted tree model learned rents from{' '}
          {info ? info.training_rows.toLocaleString('en-IN') : 'about 4,200'} listings, using locality, city, size in
          BHK and sq ft, and furnishing. It's constrained so that a bigger flat never gets a lower estimate, and it
          predicts the logarithm of rent, so a handful of luxury flats can't drag every estimate up.
        </p>
        <p>
          Each listing is compared with an estimate from a version of the model that never saw it, so the estimate
          can't just echo the asking rent. The expected range is that estimate plus or minus the model's median
          error. A rent is only stamped under or over when it falls outside that range.
        </p>
        <p className="muted">
          Listings are a one-time snapshot of public rental ads, so prices aren't live. Localities with fewer than three
          listings get a city-wide estimate and are marked as such.
        </p>
      </div>

      {info && (
        <div className="method-table">
          <table>
            <caption>How far off estimates are on listings the model didn't train on (5-fold cross-validation)</caption>
            <thead>
              <tr>
                <th scope="col">Method</th>
                <th scope="col">Median miss</th>
                <th scope="col">Mean miss</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">This model</th>
                <td>{rupees(info.cv_model.median_ae)}</td>
                <td>{rupees(info.cv_model.mae)}</td>
              </tr>
              <tr>
                <th scope="row">City average ₹/sq ft × size</th>
                <td>{rupees(info.cv_baseline.median_ae)}</td>
                <td>{rupees(info.cv_baseline.mae)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
