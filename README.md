# Room Finder

[![CI](https://github.com/Manoj-Dewda/Room-Finder/actions/workflows/ci.yml/badge.svg)](https://github.com/Manoj-Dewda/Room-Finder/actions/workflows/ci.yml)

Is that rent fair? Room Finder estimates what a flat in Lucknow or Noida should
rent for, and marks every one of 4,196 real listings as below, around or above
what similar flats ask.

**Live site:** https://room-finder-ruby.vercel.app ·
**API:** https://room-finder-api.onrender.com

**Stack:** React + TypeScript (Vite) · Flask · scikit-learn · pandas · pytest ·
GitHub Actions · Vercel (frontend) · Render (API)

[![Room Finder rent check](docs/screenshot.png)](https://room-finder-ruby.vercel.app)

## Features

- **Rent check as a sentence.** "A *2 BHK* in *Gomti Nagar*, *Lucknow*,
  *semi-furnished*, around *1000* sq ft, should rent for about ₹13,700 a month."
  Every italic word is a control and the estimate updates live. Below it, a dot
  histogram plots the real asking rents of flats of similar size in that locality
  against the model's typical range.
- **Fair-rent gauge on every listing.** Each asking rent is compared with an
  *out-of-fold* estimate (from a model that never saw that listing) and labelled
  below, typical or above, but only when the gap exceeds the model's own typical
  error.
- **Search that matches how people rent:** city, locality, area or building
  name, BHK, size range, budget, and a "best value first" sort. Filters live in
  the URL, so searches can be shared.
- **Listing details** in a drawer: amenities, deposit, floor, lease type and a
  link to the original ad.
- **Favourites.** Save any listing with a tap and come back to it later — kept
  in the browser's storage, no account needed.
- **Browse by city** and a live stats strip (training rows, typical error,
  cities covered) on the homepage.
- **Built for free hosting:** the site detects a sleeping API and says so
  instead of hanging. Accessible (axe: no WCAG A/AA violations), keyboard
  navigable, responsive, dark mode.

## Architecture

```
React SPA (Vercel)  ──HTTPS/JSON──▶  Flask API (Render, gunicorn)
                                      ├─ listings: pandas DataFrame, loaded once
                                      └─ rent model: sklearn Pipeline (joblib)
```

| Path | What it is |
|---|---|
| `frontend/` | React + TypeScript app (Vite). `src/api.ts` is the typed API client. |
| `app.py` | Flask API: search, details, locations, prediction, health. |
| `rent_model.py` | Feature engineering and model pipeline, shared by training and serving. |
| `train.py` | Trains the model, runs cross-validation, writes the model, metadata and out-of-fold estimates. |
| `tests/` | pytest suite for the API, validation and model code. |

## The model

A scikit-learn `Pipeline`: one-hot encoded city, locality and furnishing, plus
BHK and area, feeding gradient-boosted trees (`HistGradientBoostingRegressor`)
trained on `log(rent)`. The trees are **monotonic** in area and BHK: a bigger
flat can never get a lower estimate. An earlier random forest memorised exact
square-footage values (1,000 → 1,050 → 1,100 sq ft gave ₹12.6k → ₹15.3k →
₹13.5k), which the live estimator made obvious; the constrained model removed
that and was slightly more accurate on average.

Training and serving share one pipeline object, so there is no train/serve
skew. Duplicate listings are removed before the cross-validation split so
near-identical rows can't leak between folds, and the per-listing estimates the
app shows are out-of-fold predictions.

5-fold cross-validated accuracy on 4,196 de-duplicated listings:

| | Mean abs. error | Median abs. error | Median abs. % error | R² |
|---|---|---|---|---|
| Monotonic gradient boosting | ₹6,498 | ₹3,205 | 12.4% | 0.82 |
| Baseline: city median ₹/sq.ft × area | ₹10,009 | ₹5,671 | 22.1% | 0.67 |

`python train.py` retrains deterministically and writes `rent_model.joblib`
(~1 MB), `model_metadata.json` and `listing_estimates.csv`.

## Run locally

Backend (Python 3.11; the pinned pandas/numpy have no wheels for newer versions):

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py                      # http://127.0.0.1:5000
```

Frontend (Node 22):

```bash
cd frontend
npm install
npm run dev                        # http://localhost:5173, uses the local API
```

The frontend reads the API address from `VITE_API_URL`
(`frontend/.env.development` points at the local API; production defaults to
the Render URL).

## Tests and CI

```bash
pip install -r requirements-dev.txt && python -m pytest       # backend
cd frontend && npm run lint && npm run build                  # frontend
```

GitHub Actions runs both on every push and pull request.

## API

| Endpoint | Description |
|---|---|
| `GET /search` | `location` (case-insensitive literal substring), `locality` (exact), `city`, `bhk` (1-3, or 4 for 4+), `min_area`/`max_area`, `budget` (max rent, 10% buffer), `sort` (`price_asc`, `price_desc`, `value`), `page`, `limit` (max 50). Results include the out-of-fold `estimate`. |
| `GET /comparables` | Every asking rent for `city` + `locality` (+ `bhk`, `min_area`, `max_area`), sorted. |
| `GET /property-details?id=<id>` | Details for a listing; 404 if none could be matched reliably (about 1%). |
| `GET /locations` | `{city: [localities]}` the model supports. |
| `POST /predict` | JSON or form: `city`, `location`, `bhk` (1-20), `area` (50-20000 sq.ft), optional `furnishing`. 400 for bad input, 422 for an unknown locality (with suggestions). |
| `GET /model-info` | Cross-validated accuracy and training details. |
| `GET /health` | `{status, listings}`; 503 if the data failed to load. |

Hardening: strict input validation, a 16 KB request-body cap, per-IP rate limits
(120/min overall, 30/min for `/predict`), pinned dependencies, and errors that
never leak internals.

## Deployment

**API on Render (free).** `render.yaml` is a Blueprint: New → Blueprint →
select this repo. It sets the build and start commands, Python 3.11 and the
`/health` check. Runs one gunicorn worker with threads (about 270 MB of RAM).

**Frontend on Vercel (free).** Import the repo, set **Root Directory** to
`frontend` (Vite is auto-detected), and deploy. Then set `CORS_ORIGINS` on
Render to the Vercel URL.

**Keeping it awake.** Render's free tier sleeps after 15 idle minutes and takes
30-60 s to wake. `.github/workflows/keep-warm.yml` pings `/health` every 10
minutes so visitors don't wait; one always-on service fits in Render's 750 free
hours a month. The frontend still shows a "waking up" notice if a ping is missed.

Configuration (environment variables): `CORS_ORIGINS`, `WEB_CONCURRENCY`
(default 1), `WEB_THREADS` (default 4), `TRUSTED_PROXY_HOPS` (default 1),
`FLASK_DEBUG`, `PORT`.

## Data

- `final_lkn_out.csv` holds the listings (despite the name, both Lucknow and
  Noida) and `final_lkn_in.csv` the matching detail pages. Duplicates that differ
  only by photo are dropped on load (4,766 rows become 4,196).
- The listings file has no listing URL, so details are joined on (image, area,
  BHK), falling back to the image only when it is unique. 98.8% of listings get
  details, and none of the matches that can be checked disagree with their listing.
- Data was collected from public rental listings on housing.com for a
  non-commercial portfolio project; photos are loaded from their original URLs.

## Known limitations

- Free hosting sleeps when idle. The keep-warm ping prevents this, but GitHub can
  delay scheduled runs, so an occasional first visit may still be slow.
- Rate limits are kept in memory. On Render they don't reliably identify clients
  behind its CDN yet, so treat them as best-effort.
- The data is a one-time snapshot, so prices are not live.
