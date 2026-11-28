# Room Finder

Search about 4,200 real rental listings in Lucknow and Noida, and get a
machine-learning estimate of what a flat should rent for.

**Live API:** https://room-finder-api.onrender.com
(free hosting: the first request after an idle spell takes up to a minute)

**Stack:** React + TypeScript (Vite) · Flask · scikit-learn · pandas · pytest ·
GitHub Actions · Vercel (frontend) · Render (API)

## Features

- **Search listings:** filter by city, area or project name and budget, with
  pagination, photo cards and a details view (amenities, deposit, floor and
  furnishing, link to the original listing). Filters live in the URL, so
  searches can be shared.
- **Rent estimate:** pick a locality, size and furnishing and get a predicted
  monthly rent. Localities with too little data are flagged as low-confidence
  instead of returning a falsely precise number.
- **Honest accuracy:** the site shows the model's cross-validated error next to
  a simple baseline.
- **Built for free hosting:** the frontend detects a sleeping API and shows a
  "waking up" banner instead of hanging.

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
| `train.py` | Trains the model, runs cross-validation, writes `rent_model.joblib` + `model_metadata.json`. |
| `tests/` | pytest suite for the API, validation and model code. |

## The model

A scikit-learn `Pipeline`: one-hot encoded city, locality and furnishing plus
BHK and area, feeding a random forest trained on `log(rent)` (rents are
right-skewed). Training and serving share one pipeline object, so there is no
train/serve skew. Duplicate listings are removed before the cross-validation
split, so near-identical rows can't leak between folds.

5-fold cross-validated accuracy on 4,196 de-duplicated listings:

| | Mean abs. error | Median abs. error | R² |
|---|---|---|---|
| Random forest pipeline | ₹6,591 | ₹3,036 | 0.81 |
| Baseline: city median ₹/sq.ft × area | ₹10,009 | ₹5,671 | 0.67 |

Retrain with `python train.py`; it is deterministic.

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
| `GET /search` | `location` (case-insensitive literal substring), `city`, `budget` (max rent, 10% buffer), `page`, `limit` (max 50). |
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

- Free hosting sleeps when idle, so the first visit can be slow.
- Rate limits are kept in memory. On Render they don't reliably identify clients
  behind its CDN yet, so treat them as best-effort.
- The data is a one-time snapshot, so prices are not live.
