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

from rent_model import (DEFAULT_FURNISHING, FURNISHING_VALUES, METADATA_PATH,
                        MODEL_PATH, make_frame)

app = Flask(__name__)
# Comma-separated list of allowed frontend origins; defaults to any origin for local dev.
# In production set e.g. CORS_ORIGINS=https://your-frontend.example.com
_origins = [o.strip() for o in os.environ.get('CORS_ORIGINS', '*').split(',') if o.strip()]
CORS(app, origins=_origins)
logging.basicConfig(level=logging.INFO)
log = app.logger

# NOTE: despite the name, these two files cover BOTH Lucknow and Noida.
LISTINGS_CSV = 'final_lkn_out.csv'
DETAILS_CSV = 'final_lkn_in.csv'
MAX_PAGE_SIZE = 50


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

    # Stable id = position in the source file after cleaning
    frame.insert(0, 'id', [f'{i:05d}' for i in range(len(frame))])
    # Precomputed lowercase text so each search avoids re-lowercasing 3 columns
    frame['_search_text'] = (
        frame['title'] + ' | ' + frame['subtitle'] + ' | ' + frame['location']
    ).str.lower()
    frame['_city_lower'] = frame['city'].str.lower()

    log.info("Loaded %d listings from %s (dropped %d with invalid price)", len(frame), path, dropped)
    return frame


def build_details(listings, path):
    """Attach a detail record from the detail CSV to each listing id.

    The detail CSV has the listing URL but the listings CSV does not, and the two
    are in a different order. first_image_url alone is NOT unique (many listings
    share a photo), so rows are matched on (image, area, bhk) and each detail row
    is used at most once, with an image-only fallback.
    """
    detail_rows = pd.read_csv(path).fillna('').to_dict(orient='records')

    by_full = defaultdict(list)
    by_image = defaultdict(list)
    for row in detail_rows:
        m = re.search(r'/rent/\d+-(\d+)-sqft-(\d+)-(?:bhk|rk)', row['url'])
        if m:
            by_full[(row['first_image_url'], m.group(1), m.group(2))].append(row)
        by_image[row['first_image_url']].append(row)

    used = set()

    def take(queue):
        while queue:
            row = queue.pop(0)
            if row['url'] not in used:
                used.add(row['url'])
                return row
        return None

    details = {}
    for rec in listings[['id', 'first_image_url', 'area', 'title']].itertuples(index=False):
        key = (rec.first_image_url, _digits(rec.area), _bhk_from_title(rec.title))
        row = take(by_full.get(key, [])) or take(by_image.get(rec.first_image_url, []))
        if row is not None:
            details[rec.id] = row

    log.info("Matched details for %d of %d listings", len(details), len(listings))
    return details


try:
    df = load_listings(LISTINGS_CSV)
    DETAILS = build_details(df, DETAILS_CSV)
except FileNotFoundError as exc:
    log.error("Critical error: data file not found: %s", exc)
    df, DETAILS = pd.DataFrame(), {}

IMAGE_TO_ID = {}
for _id, _row in DETAILS.items():
    IMAGE_TO_ID.setdefault(_row['first_image_url'], _id)

# Single sklearn Pipeline + the cities/locations it was trained on (see train.py)
model = joblib.load(MODEL_PATH)
with open(METADATA_PATH, encoding='utf-8') as _fh:
    KNOWN_LOCATIONS = json.load(_fh)['locations']


# --------------------------------------------------------------------------
# Routes
# --------------------------------------------------------------------------
@app.route('/health')
def health():
    """Liveness/readiness probe for load balancers and container platforms."""
    return jsonify({'status': 'ok' if not df.empty else 'degraded', 'listings': len(df)})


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
        return jsonify({"error": "Property not found"}), 404

    cleaned = {k: (v if v != '' else None) for k, v in record.items()}
    cleaned['id'] = listing_id
    return jsonify(cleaned)


@app.route('/search', methods=['GET'])
def search_rooms():
    """Handle room search requests with filtering and pagination"""
    try:
        params = {
            'location': re.sub(r'\s+', ' ', request.args.get('location', '').strip()).lower(),
            'city': request.args.get('city', '').strip().lower(),
            'budget': request.args.get('budget', '').strip(),
            'page': max(1, request.args.get('page', 1, type=int)),
            'limit': min(MAX_PAGE_SIZE, max(1, request.args.get('limit', 12, type=int))),
        }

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

        if params['budget']:
            try:
                max_budget = float(params['budget'])
                if max_budget <= 0:
                    raise ValueError("Budget must be greater than 0")
                mask &= df['price'] <= max_budget * 1.10  # 10% upper buffer
            except ValueError:
                return jsonify({'error': 'budget must be a positive number'}), 400

        filtered_df = df[mask]
        total_results = len(filtered_df)
        total_pages = math.ceil(total_results / params['limit'])
        offset = (params['page'] - 1) * params['limit']

        page_df = filtered_df.iloc[offset:offset + params['limit']]
        results = page_df.drop(columns=['_search_text', '_city_lower']).to_dict(orient='records')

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


def _error(message, status, **extra):
    return jsonify({'success': False, 'error': message, **extra}), status


@app.route('/predict', methods=['POST'])
def predict():
    # Accept JSON or form-encoded bodies
    data = request.get_json(silent=True) or request.form

    missing = [f for f in ('city', 'location', 'bhk', 'area') if not str(data.get(f, '')).strip()]
    if missing:
        return _error(f"Missing required field(s): {', '.join(missing)}", 400, missing=missing)

    city = str(data['city']).strip()
    location = str(data['location']).strip()
    furnishing = str(data.get('furnishing') or DEFAULT_FURNISHING).strip().lower()

    try:
        bhk = int(data['bhk'])
        area = float(data['area'])
    except (TypeError, ValueError):
        return _error('bhk must be a whole number and area must be a number', 400)

    if bhk < 1:
        return _error('BHK must be at least 1', 400)
    if not math.isfinite(area) or area <= 0:
        return _error('Area must be greater than 0', 400)
    if furnishing not in FURNISHING_VALUES:
        return _error(f"furnishing must be one of: {', '.join(FURNISHING_VALUES)}", 400)

    if city not in KNOWN_LOCATIONS:
        return _error(f"Unsupported city '{city}'", 422, supported_cities=sorted(KNOWN_LOCATIONS))

    if location not in KNOWN_LOCATIONS[city]:
        suggestions = difflib.get_close_matches(location, KNOWN_LOCATIONS[city], n=5, cutoff=0.5)
        return _error(f"Unknown location '{location}' for {city}", 422, suggestions=suggestions)

    try:
        prediction = float(model.predict(make_frame(city, location, bhk, area, furnishing))[0])
    except Exception:
        log.exception("Prediction failed")
        return _error('An error occurred while processing your request', 500)

    return jsonify({
        'success': True,
        'prediction': f"₹{prediction:,.2f}",
        'details': {'city': city, 'location': location, 'bhk': bhk, 'area': area,
                    'furnishing': furnishing},
    })


if __name__ == '__main__':
    app.run(debug=os.environ.get('FLASK_DEBUG') == '1',
            host=os.environ.get('HOST', '127.0.0.1'),
            port=int(os.environ.get('PORT', 5000)))
