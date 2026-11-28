# Room Finder

Search rental listings in Lucknow and Noida, and get an estimated monthly rent
for a property. Flask API backed by CSV data and a scikit-learn model.

## Setup

Use Python 3.10 or 3.11 (the pinned `pandas==1.5.3` / `numpy==1.24.3` have no
wheels for newer Pythons).

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python app.py                  # http://127.0.0.1:5000
```

Environment variables: `FLASK_DEBUG=1` (off by default), `HOST` (default
`127.0.0.1`), `PORT` (default `5000`), `CORS_ORIGINS` (comma-separated allowed
frontend origins, default `*`), `WEB_CONCURRENCY` (gunicorn workers, default 1),
`WEB_THREADS` (threads per worker, default 4).
In production the `Procfile` runs `gunicorn app:app --config gunicorn.conf.py`.
`GET /health` is the health-check endpoint (503 if the listing data failed to load).

## Deploy (free) on Render

The API is a long-running Flask process that loads a pandas/scikit-learn model
(~270 MB RAM), so it fits a Render free web service. Vercel and Netlify suit a
static or JS frontend, not this API.

1. Push this repo to GitHub.
2. On [render.com](https://render.com): **New → Blueprint**, pick the repo.
   `render.yaml` supplies the build/start commands, Python 3.11 and the
   `/health` check. (Or **New → Web Service** with build
   `pip install -r requirements.txt` and start
   `gunicorn app:app --config gunicorn.conf.py`.)
3. When your frontend has a URL, set `CORS_ORIGINS` to it in the Render
   dashboard and point the frontend at `https://<service>.onrender.com`.

Free-tier caveats (check Render's current limits): the service sleeps after
~15 minutes without traffic and the first request after that takes roughly a
minute to wake it; RAM is 512 MB, so keep to one worker.

## API

| Endpoint | Description |
|---|---|
| `GET /search` | Params: `location` (literal, case-insensitive substring of title/subtitle/location), `city`, `budget` (max rent, 10% buffer; 400 if not a positive finite number), `page`, `limit` (max 50). Every result has an `id`. |
| `GET /property-details?id=<id>` | Full details for a listing, or 404 if none could be matched reliably (about 1% of listings). `first_image_url=` still works but is ambiguous when listings share a photo. |
| `GET /locations` | `{city: [locations]}` the price model supports. |
| `POST /predict` | JSON object or form: `city`, `location` (both case-insensitive), `bhk` (whole number, 1-20), `area` (sq.ft, 50-20000), optional `furnishing` (`un-furnished` / `semi furnished` / `fully furnished`, default semi). 400 for bad input, 422 for an unknown city/location (with suggestions). The response has `low_confidence: true` (plus a `note`) for locations with fewer than 3 training listings, where the estimate is close to a city-wide average. |
| `GET /health` | `{status, listings}`; 503 when no data is loaded. |

Abuse protection: request bodies are capped at 16 KB, and limits are applied
per client IP (120 requests/min overall, 30/min for `/predict`, `/health`
exempt). Limits are held in memory per worker, which is appropriate for the
single-worker deployment below; use a shared store (Redis) if you scale out.

## Price model

`rent_model.py` defines the features and pipeline; `train.py` trains it.

```bash
python train.py     # writes rent_model.joblib and model_metadata.json
python predict.py   # interactive command-line estimate
```

The saved artifact is a single sklearn `Pipeline` (one-hot categoricals,
random forest on log price), so serving applies exactly the training
transformations. Re-train whenever you change `scikit-learn`: the `.joblib`
file only loads reliably on the version that created it
(`model_metadata.json` records it).

Current 5-fold cross-validated accuracy (on ~4,200 de-duplicated listings):

| | MAE | Median abs. error | R² |
|---|---|---|---|
| Model | ~₹6,600 | ~₹3,000 | 0.81 |
| Baseline (city median ₹/sqft × area) | ~₹10,000 | ~₹5,700 | 0.67 |

Treat predictions as rough: expect typical errors of a few thousand rupees,
with larger misses on expensive or unusual properties.

## Tests

```bash
pip install -r requirements-dev.txt
python -m pytest
```

CI (`.github/workflows/ci.yml`) runs the suite on every push and pull request.

## Data

- `final_lkn_out.csv` — search listings (exact duplicates that differ only by photo are dropped on load: 4,766 rows become 4,196). **Despite the name it contains both
  Lucknow and Noida.** `final_lkn_in.csv` holds the matching detail pages.
- `lucknow_out.csv` is an older, partial scrape and is not used by the app.
- `property_images/` (scraped photos) is git-ignored; listings reference their photos by URL.
- Data was scraped from housing.com. Check their terms before deploying publicly.
- The listings file has no listing URL, so details are matched to listings on
  (image, area, BHK). Detail URLs without an area in their slug are matched by
  image only when that image is unique; otherwise the listing simply has no
  details rather than someone else's. Result: 98.8% of listings have details,
  and none of the verifiable matches disagree with their listing.
