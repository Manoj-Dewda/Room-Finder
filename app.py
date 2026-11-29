import difflib
import json
import logging
import math
import os
import re
from collections import defaultdict

import joblib
import pandas as pd
from flask import Flask, jsonify, request
from flask_cors import CORS
from flask_limiter import Limiter
from flask_limiter.util import get_remote_address
from werkzeug.middleware.proxy_fix import ProxyFix

from rent_model import (DEFAULT_FURNISHING, ESTIMATES_PATH, FURNISHING_VALUES,
                        METADATA_PATH, MODEL_PATH, extract_bhk, listing_keys,
                        make_frame)

app = Flask(__name__)
# Comma-separated list of allowed frontend origins; defaults to any origin for local dev.
# In production set e.g. CORS_ORIGINS=https://your-frontend.example.com
_origins = [o.strip() for o in os.environ.get('CORS_ORIGINS', '*').split(',') if o.strip()]
CORS(app, origins=_origins)
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024  # request bodies here are tiny
# Behind proxies the client IP is in X-Forwarded-For, which rate limiting needs. Trust exactly as
# many proxy hops as sit in front of the app: more than that lets clients spoof the header, fewer
# keys the limiter on a proxy address that is shared (or rotates). Render fronted by Cloudflare is
# believed to be 2; verify with the probe in the README before relying on it.
TRUSTED_PROXY_HOPS = int(os.environ.get('TRUSTED_PROXY_HOPS', '1'))
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=TRUSTED_PROXY_HOPS)
# In-memory limits are per worker, which is fine for the single-worker free tier
limiter = Limiter(get_remote_address, app=app, default_limits=['120 per minute'],
                  storage_uri='memory://')
logging.basicConfig(level=logging.INFO)
log = app.logger

# NOTE: despite the name, these two files cover BOTH Lucknow and Noida.
LISTINGS_CSV = 'final_lkn_out.csv'
DETAILS_CSV = 'final_lkn_in.csv'
MAX_PAGE_SIZE = 50
SORTS = ('', 'price_asc', 'price_desc', 'value')
MAX_COMPARABLES = 1000
# Asking rents this far from the estimate are almost always a broken ad (e.g. a "10 BHK,
# 5,000 sq ft" flat at 13,000): flag them instead of calling them bargains or rip-offs.
UNUSUAL_BELOW, UNUSUAL_ABOVE = 0.4, 2.5
MAX_PAGE = 100_000
MAX_BHK = 20
MIN_AREA, MAX_AREA = 50, 20000  # same sanity bounds the model was trained on
LOW_CONFIDENCE_ROWS = 3  # locations with fewer training rows fall back to a city-level estimate


# --------------------------------------------------------------------------
# Data loading
# --------------------------------------------------------------------------
def _digits(value):
    return re.sub(r'[^\d]', '', str(value))


def _bhk_from_title(title):
    m = re.search(r'(\d+)\s*(?:BHK|RK)', str(title), re.IGNORECASE)
    return m.group(1) if m else '1'


def load_listings(path):
    """Load search listings; one row per property, with a stable `id`."""
    frame = pd.read_csv(path)
    # CSV schemas differ in case (Location vs location)
    frame.columns = frame.columns.str.strip().str.lower()
    # Identity shared with train.py, computed before cleaning so both sides agree
    frame['_key'] = listing_keys(frame)

    frame['price'] = pd.to_numeric(
        frame['price'].astype(str).str.replace('₹', '', regex=False).str.replace(',', '', regex=False).str.strip(),
        errors='coerce',
    )
    dropped = int(frame['price'].isna().sum())
    frame = frame.dropna(subset=['price']).reset_index(drop=True)

    defaults = {
        'subtitle': '', 'title': 'No Title', 'area': 'Area Not Specified',
        'property_details': 'No Details Available', 'city': 'Lucknow', 'location': '',
    }
    for col, default in defaults.items():
        if col in frame.columns:
            frame[col] = frame[col].fillna(default).astype(str).str.strip()
    # About a third of listings carry the scraper's placeholder "Not Found" as the project name
    frame.loc[frame['subtitle'].str.lower() == 'not found', 'subtitle'] = ''

    # The same listing is scraped several times with different photos; serve (and train on) each once
    before = len(frame)
    frame = frame.drop_duplicates(subset=[c for c in frame.columns if c != 'first_image_url'])
    frame = frame.reset_index(drop=True)

    # Stable id = position in the de-duplicated file (changes only if the CSV changes)
    frame.insert(0, 'id', [f'{i:05d}' for i in range(len(frame))])
    # Precomputed lowercase text so each search avoids re-lowercasing 3 columns
    frame['_search_text'] = (
        frame['title'] + ' | ' + frame['subtitle'] + ' | ' + frame['location']
    ).str.lower()
    frame['_city_lower'] = frame['city'].str.lower()
    frame['_locality_lower'] = frame['location'].str.lower()
    frame['bhk'] = frame['title'].map(extract_bhk).astype('Int64')
    frame['_furnishing'] = frame['property_details'].str.strip().str.lower()
    frame['_sqft'] = pd.to_numeric(frame['area'].str.replace(r'[^\d.]', '', regex=True), errors='coerce')

    # Out-of-fold model estimate per listing (from train.py): what a model that never
    # saw this listing predicts for it. Lets the UI say whether the asking rent is typical.
    try:
        estimates = pd.read_csv(ESTIMATES_PATH).set_index('key')['estimate']
        frame['estimate'] = frame['_key'].map(estimates).astype('Int64')
    except FileNotFoundError:
        frame['estimate'] = pd.array([pd.NA] * len(frame), dtype='Int64')
    frame['_value'] = frame['price'] / frame['estimate'].astype('float')
    frame['unusual'] = (frame['_value'] < UNUSUAL_BELOW) | (frame['_value'] > UNUSUAL_ABOVE)
    # Best-value sort must not surface broken ads first
    frame.loc[frame['unusual'], '_value'] = float('nan')

    log.info("Loaded %d listings from %s (dropped %d invalid price, %d duplicates, %d with estimates)",
             len(frame), path, dropped, before - len(frame), int(frame['estimate'].notna().sum()))
    return frame


def build_details(listings, path):
    """Attach a detail record from the detail CSV to each listing id.

    The detail CSV has the listing URL but the listings CSV does not, and the two
    are in a different order. first_image_url alone is NOT unique, so rows are
    matched on (image, area, bhk), each detail row being used at most once.

    Some detail URLs carry no area/BHK in their slug. Those can only be matched by
    image, which is done ONLY when that image belongs to exactly one listing and one
    detail row. Anything else is left without details rather than guessed (a wrong
    listing's price/URL is worse than none).
    """
    detail_rows = pd.read_csv(path).fillna('').to_dict(orient='records')

    by_full = defaultdict(list)
    by_image = defaultdict(list)
    for row in detail_rows:
        m = re.search(r'/rent/\d+-(\d+)-sqft-(\d+)-(?:bhk|rk)', row['url'])
        if m:
            by_full[(row['first_image_url'], m.group(1), m.group(2))].append(row)
        else:
            by_image[row['first_image_url']].append(row)  # slug-less rows

    listings_per_image = listings['first_image_url'].value_counts()
    used = set()
    details = {}
    exact = by_image_only = 0
    for rec in listings[['id', 'first_image_url', 'area', 'title']].itertuples(index=False):
        key = (rec.first_image_url, _digits(rec.area), _bhk_from_title(rec.title))
        row = None
        queue = by_full.get(key, [])
        while queue and row is None:
            candidate = queue.pop(0)
            if candidate['url'] not in used:
                row = candidate
        if row is not None:
            exact += 1
        else:
            unnamed = by_image.get(rec.first_image_url, [])
            if len(unnamed) == 1 and listings_per_image[rec.first_image_url] == 1 \
                    and unnamed[0]['url'] not in used:
                row = unnamed[0]
                by_image_only += 1
        if row is not None:
            used.add(row['url'])
            details[rec.id] = row

    log.info("Details: %d exact + %d unambiguous-image matches of %d listings",
             exact, by_image_only, len(listings))
    return details


try:
    df = load_listings(LISTINGS_CSV)
    DETAILS = build_details(df, DETAILS_CSV)
except (FileNotFoundError, KeyError, pd.errors.ParserError) as exc:
    log.error("Critical error loading data: %s", exc)
    df, DETAILS = pd.DataFrame(), {}

IMAGE_TO_ID = {}
for _id, _row in DETAILS.items():
    IMAGE_TO_ID.setdefault(_row['first_image_url'], _id)

# Single sklearn Pipeline + the cities/locations it was trained on (see train.py)
model = joblib.load(MODEL_PATH)
with open(METADATA_PATH, encoding='utf-8') as _fh:
    _meta = json.load(_fh)
KNOWN_LOCATIONS = _meta['locations']
LOCATION_ROWS = _meta.get('location_rows', {})  # {city: {location: training rows}}
# Lowercase -> canonical spelling, so /predict is case-insensitive like /search
_CITY_CANON = {c.lower(): c for c in KNOWN_LOCATIONS}
_LOC_CANON = {c: {loc.lower(): loc for loc in locs} for c, locs in KNOWN_LOCATIONS.items()}


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
API_INDEX = {
    'name': 'Room Finder API',
    'description': 'Rental listings search and rent price estimates for Lucknow and Noida.',
    'endpoints': {
        'GET /health': 'service status',
        'GET /search': 'params: location, locality, city, bhk, furnishing, min_area, max_area, budget, sort, page, limit (max 50)',
        'GET /property-details': 'param: id (from /search results)',
        'GET /comparables': 'asking rents (+ estimates) for city + locality (+ bhk, furnishing, min_area, max_area)',
        'GET /locations': 'cities and locations supported by the price model',
        'GET /model-info': 'model accuracy (cross-validated) and training details',
        'POST /predict': 'JSON or form: city, location, bhk, area, optional furnishing',
    },
    'examples': ['/search?city=Noida&limit=5', '/search?city=Lucknow&location=gomti&budget=20000',
                 '/locations'],
}

_INDEX_HTML = """<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Room Finder API</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:42rem;margin:2rem auto;padding:0 1rem;color:#222}
code{background:#f2f2f2;padding:.1em .35em;border-radius:4px}li{margin:.4rem 0}a{color:#0b5fff}</style></head>
<body><h1>Room Finder API</h1>
<p>Rental listings search and rent price estimates for Lucknow and Noida. This is a JSON API; it has no web page of its own.</p>
<h2>Try it</h2><ul>
<li><a href="/search?city=Noida&amp;limit=5">/search?city=Noida&amp;limit=5</a></li>
<li><a href="/search?city=Lucknow&amp;location=gomti&amp;budget=20000">/search?city=Lucknow&amp;location=gomti&amp;budget=20000</a></li>
<li><a href="/locations">/locations</a></li>
<li><a href="/health">/health</a></li></ul>
<h2>All endpoints</h2><ul>
<li><code>GET /search</code> &mdash; <code>location</code>, <code>city</code>, <code>budget</code>, <code>page</code>, <code>limit</code> (max 50)</li>
<li><code>GET /property-details?id=&lt;id&gt;</code> &mdash; id comes from <code>/search</code> results</li>
<li><code>GET /locations</code> &mdash; supported cities and locations</li>
<li><code>POST /predict</code> &mdash; JSON or form: <code>city</code>, <code>location</code>, <code>bhk</code>, <code>area</code>, optional <code>furnishing</code>.
 Needs a POST, so opening it in the address bar shows &ldquo;Method Not Allowed&rdquo;.</li></ul>
</body></html>"""


@app.route('/')
@limiter.exempt
def index():
    """Landing page for browsers, JSON index for API clients."""
    best = request.accept_mimetypes.best_match(['application/json', 'text/html'])
    if best == 'text/html' and request.accept_mimetypes[best] > request.accept_mimetypes['application/json']:
        return _INDEX_HTML
    return jsonify(API_INDEX)


@app.route('/favicon.ico')
@limiter.exempt
def favicon():
    return '', 204


@app.route('/health')
@limiter.exempt
def health():
    """Liveness/readiness probe for load balancers and container platforms."""
    if df.empty:
        return jsonify({'status': 'unavailable', 'listings': 0}), 503
    return jsonify({'status': 'ok', 'listings': len(df)})


@app.route('/model-info')
def model_info():
    """How the price model was trained and how accurate it is (cross-validated)."""
    return jsonify({
        'algorithm': 'Gradient-boosted trees on log(rent), monotonic in sq ft and BHK; '
                     'one-hot city/locality/furnishing',
        'training_rows': _meta.get('rows'),
        'cv_model': _meta.get('cv_model'),
        'cv_baseline': _meta.get('cv_baseline'),
        'baseline': 'city median price per sq.ft x area',
        # Half-width of the "typical range" band the UI draws around an estimate
        'typical_error_pct': (_meta.get('cv_model') or {}).get('median_ape'),
        'locations': {city: len(locs) for city, locs in KNOWN_LOCATIONS.items()},
    })


@app.route('/locations')
def get_locations():
    """Cities and the locations the price model supports."""
    return jsonify(KNOWN_LOCATIONS)


@app.route('/property-details')
def get_property_details():
    listing_id = request.args.get('id')
    image_url = request.args.get('first_image_url')  # legacy lookup, ambiguous
    if not listing_id and not image_url:
        return jsonify({"error": "Missing id parameter"}), 400

    if not listing_id:
        listing_id = IMAGE_TO_ID.get(image_url)

    record = DETAILS.get(listing_id)
    if record is None:
        return jsonify({"error": "Property details not available"}), 404

    cleaned = {k: (v if v != '' else None) for k, v in record.items() if k != 'error'}
    cleaned['id'] = listing_id
    return jsonify(cleaned)


def _area_range():
    """Optional min_area/max_area query params -> (min, max) floats, or an error string."""
    bounds = []
    for name in ('min_area', 'max_area'):
        raw = request.args.get(name, '').strip()
        if not raw:
            bounds.append(None)
            continue
        try:
            value = float(raw)
        except ValueError:
            return None, f'{name} must be a number'
        if not math.isfinite(value) or value < 0:
            return None, f'{name} must be a positive number'
        bounds.append(value)
    if bounds[0] is not None and bounds[1] is not None and bounds[0] > bounds[1]:
        return None, 'min_area must not exceed max_area'
    return tuple(bounds), None


def _area_mask(frame, bounds):
    low, high = bounds
    mask = pd.Series(True, index=frame.index)
    if low is not None:
        mask &= frame['_sqft'] >= low
    if high is not None:
        mask &= frame['_sqft'] <= high
    return mask


@app.route('/comparables')
def comparables():
    """All asking rents for one locality and size, sorted: the hero's strip plot."""
    city = request.args.get('city', '').strip().lower()
    locality = request.args.get('locality', '').strip().lower()
    bhk = request.args.get('bhk', '').strip()
    if not city or not locality:
        return jsonify({'error': 'city and locality are required'}), 400
    if bhk and bhk not in ('1', '2', '3', '4'):
        return jsonify({'error': 'bhk must be 1, 2, 3 or 4 (4 means 4 or more)'}), 400
    furnishing = request.args.get('furnishing', '').strip().lower()
    if furnishing and furnishing not in FURNISHING_VALUES:
        return jsonify({'error': f"furnishing must be one of: {', '.join(FURNISHING_VALUES)}"}), 400
    bounds, error = _area_range()
    if error:
        return jsonify({'error': error}), 400
    if df.empty:
        return jsonify({'count': 0, 'prices': [], 'items': []})
    mask = (df['_city_lower'] == city) & (df['_locality_lower'] == locality)
    if bhk:
        size = df['bhk'].fillna(0)
        mask &= (size >= 4) if bhk == '4' else (size == int(bhk))
    mask &= _area_mask(df, bounds)
    if furnishing:
        mask &= df['_furnishing'] == furnishing
    rows = df.loc[mask, ['price', 'estimate', 'unusual']].sort_values('price', kind='stable').head(MAX_COMPARABLES)
    # Each listing's own out-of-fold estimate lets the UI colour it exactly as its card does
    items = [{'price': int(p), 'estimate': None if pd.isna(e) else int(e), 'unusual': bool(u)}
             for p, e, u in zip(rows['price'], rows['estimate'], rows['unusual'])]
    return jsonify({'count': int(mask.sum()), 'prices': [i['price'] for i in items], 'items': items})


@app.route('/search', methods=['GET'])
def search_rooms():
    """Handle room search requests with filtering and pagination"""
    try:
        params = {
            'location': re.sub(r'\s+', ' ', request.args.get('location', '').strip()).lower(),
            'city': request.args.get('city', '').strip().lower(),
            'budget': request.args.get('budget', '').strip(),
            'page': min(MAX_PAGE, max(1, request.args.get('page', 1, type=int))),
            'limit': min(MAX_PAGE_SIZE, max(1, request.args.get('limit', 12, type=int))),
            'locality': request.args.get('locality', '').strip().lower(),
            'bhk': request.args.get('bhk', '').strip(),
            'sort': request.args.get('sort', '').strip(),
            'furnishing': request.args.get('furnishing', '').strip().lower(),
        }
        if params['furnishing'] and params['furnishing'] not in FURNISHING_VALUES:
            return jsonify({'error': f"furnishing must be one of: {', '.join(FURNISHING_VALUES)}"}), 400
        if params['sort'] not in SORTS:
            return jsonify({'error': f"sort must be one of: {', '.join(s for s in SORTS if s)}"}), 400
        if params['bhk'] and params['bhk'] not in ('1', '2', '3', '4'):
            return jsonify({'error': 'bhk must be 1, 2, 3 or 4 (4 means 4 or more)'}), 400
        area_bounds, area_error = _area_range()
        if area_error:
            return jsonify({'error': area_error}), 400

        if df.empty:
            return jsonify({
                'results': [],
                'pagination': {
                    'total_results': 0, 'total_pages': 0,
                    'current_page': params['page'], 'page_size': params['limit'],
                },
            })

        mask = pd.Series(True, index=df.index)

        if params['city']:
            mask &= df['_city_lower'] == params['city']

        if params['location']:
            mask &= df['_search_text'].str.contains(params['location'], regex=False, na=False)

        if params['locality']:
            mask &= df['_locality_lower'] == params['locality']

        if params['bhk']:
            wanted = int(params['bhk'])
            bhk = df['bhk'].fillna(0)
            mask &= (bhk >= 4) if wanted == 4 else (bhk == wanted)

        mask &= _area_mask(df, area_bounds)

        if params['furnishing']:
            mask &= df['_furnishing'] == params['furnishing']

        if params['budget']:
            try:
                max_budget = float(params['budget'])
                if not math.isfinite(max_budget) or max_budget <= 0:
                    raise ValueError("Budget must be a positive number")
                mask &= df['price'] <= max_budget * 1.10  # 10% upper buffer
            except ValueError:
                return jsonify({'error': 'budget must be a positive number'}), 400

        filtered_df = df[mask]
        # Price sorts put ads flagged as probably wrong (a ₹2,000 "flat") after the real ones
        if params['sort'] == 'price_asc':
            filtered_df = filtered_df.sort_values(['unusual', 'price'], kind='stable')
        elif params['sort'] == 'price_desc':
            filtered_df = filtered_df.sort_values(['unusual', 'price'], ascending=[True, False], kind='stable')
        elif params['sort'] == 'value':
            # Furthest below the model's estimate first; listings without an estimate last
            filtered_df = filtered_df.sort_values('_value', kind='stable', na_position='last')
        total_results = len(filtered_df)
        total_pages = math.ceil(total_results / params['limit'])
        offset = (params['page'] - 1) * params['limit']

        page_df = filtered_df.iloc[offset:offset + params['limit']]
        public = page_df.drop(columns=[c for c in page_df.columns if c.startswith('_')])
        # Nullable ints (bhk, estimate) -> plain ints or None, so the JSON never contains NaN
        results = public.astype(object).where(public.notna(), None).to_dict(orient='records')

        return jsonify({
            'results': results,
            'pagination': {
                'total_results': total_results,
                'total_pages': total_pages,
                'current_page': params['page'],
                'page_size': params['limit'],
            },
        })

    except Exception:
        log.exception("Error processing /search request")
        return jsonify({'error': 'Internal server error'}), 500


@app.errorhandler(413)
def too_large(_):
    return jsonify({'success': False, 'error': 'Request body too large'}), 413


def _error(message, status, **extra):
    return jsonify({'success': False, 'error': message, **extra}), status


def _number(value):
    """Parse a finite number from a JSON/form value; booleans are not numbers."""
    if isinstance(value, bool):
        raise ValueError('boolean is not a number')
    number = float(value)
    if not math.isfinite(number):
        raise ValueError('not finite')
    return number


@app.route('/predict', methods=['POST'])
@limiter.limit('30 per minute')
def predict():
    # Accept a JSON object or form-encoded body (anything else, e.g. a JSON list, is treated as empty)
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        data = request.form

    missing = [f for f in ('city', 'location', 'bhk', 'area') if not str(data.get(f, '')).strip()]
    if missing:
        return _error(f"Missing required field(s): {', '.join(missing)}", 400, missing=missing)

    furnishing = str(data.get('furnishing') or DEFAULT_FURNISHING).strip().lower()
    if furnishing not in FURNISHING_VALUES:
        return _error(f"furnishing must be one of: {', '.join(FURNISHING_VALUES)}", 400)

    try:
        bhk_value = _number(data['bhk'])
        area = _number(data['area'])
    except (TypeError, ValueError):
        return _error('bhk must be a whole number and area must be a number', 400)

    if bhk_value != int(bhk_value):
        return _error('bhk must be a whole number', 400)
    bhk = int(bhk_value)
    if not 1 <= bhk <= MAX_BHK:
        return _error(f'BHK must be between 1 and {MAX_BHK}', 400)
    if not MIN_AREA <= area <= MAX_AREA:
        return _error(f'Area must be between {MIN_AREA} and {MAX_AREA} sq.ft', 400)

    # Case-insensitive match against the exact spellings the model was trained on
    city_in = str(data['city']).strip()
    city = _CITY_CANON.get(city_in.lower())
    if city is None:
        return _error(f"Unsupported city '{city_in}'", 422, supported_cities=sorted(KNOWN_LOCATIONS))

    location_in = str(data['location']).strip()
    location = _LOC_CANON[city].get(location_in.lower())
    if location is None:
        suggestions = difflib.get_close_matches(location_in, KNOWN_LOCATIONS[city], n=5, cutoff=0.5)
        return _error(f"Unknown location '{location_in}' for {city}", 422, suggestions=suggestions)

    try:
        prediction = float(model.predict(make_frame(city, location, bhk, area, furnishing))[0])
    except Exception:
        log.exception("Prediction failed")
        return _error('An error occurred while processing your request', 500)

    rows = LOCATION_ROWS.get(city, {}).get(location)
    low_confidence = rows is not None and rows < LOW_CONFIDENCE_ROWS
    response = {
        'success': True,
        'prediction': f"₹{prediction:,.2f}",
        'details': {'city': city, 'location': location, 'bhk': bhk, 'area': area,
                    'furnishing': furnishing},
        'low_confidence': low_confidence,
    }
    if low_confidence:
        response['note'] = (f"Only {rows} listing(s) in {location}; this is close to a "
                            f"{city}-wide estimate.")
    return jsonify(response)


if __name__ == '__main__':
    app.run(debug=os.environ.get('FLASK_DEBUG') == '1',
            host=os.environ.get('HOST', '127.0.0.1'),
            port=int(os.environ.get('PORT', 5000)))
