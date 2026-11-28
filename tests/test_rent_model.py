import json
import math

import joblib
import numpy as np
import pandas as pd
import pytest

from rent_model import (DEFAULT_FURNISHING, FEATURES, FURNISHING_VALUES, build_pipeline,
                        extract_bhk, load_training_data, make_frame, parse_area)


@pytest.mark.parametrize('title,expected', [
    ('3 BHK Flat for rent in X', 3),
    ('1 RK Studio Apartment for rent', 1),
    ('2BHK house', 2),
    ('4 bhk villa', 4),
    ('Independent House for rent', None),
    ('', None),
    (None, None),
])
def test_extract_bhk(title, expected):
    assert extract_bhk(title) == expected


@pytest.mark.parametrize('value,expected', [
    ('1,425 sq.ft', 1425.0),
    ('1573 sq.ft', 1573.0),
    ('950.5 sqft', 950.5),
    ('Area Not Specified', None),
    ('', None),
    (None, None),
])
def test_parse_area(value, expected):
    assert parse_area(value) == expected


def row(title='2 BHK Flat for rent', price='10000', area='1000 sq.ft', details='Semi furnished',
        city='Lucknow', loc='Aliganj', img='a.jpg', subtitle='S'):
    return {'title': title, 'subtitle': subtitle, 'price': price, 'area': area,
            'property_details': details, 'first_image_url': img, 'city': city, 'Location': loc}


@pytest.fixture
def tiny_csv(tmp_path):
    rows = [
        row(),
        row(img='b.jpg'),                                  # dup of first apart from image -> dropped
        row(title='3 BHK Flat', price='₹15,000', details='Fully furnished', img='c.jpg'),
        row(title='Plot for rent', img='d.jpg'),           # no bhk -> dropped
        row(price='abc', img='e.jpg'),                     # bad price -> dropped
        row(area='n/a', img='f.jpg'),                      # bad area -> dropped
        row(area='10 sq.ft', img='g.jpg'),                 # below sqft bound -> dropped
        row(price='0', img='h.jpg'),                       # non-positive price -> dropped
        row(details='Weird', price='12000', img='i.jpg'),  # unknown furnishing -> default
        row(details=None, price='13000', img='j.jpg'),     # missing furnishing -> default
        row(loc='  ', price='14000', img='k.jpg'),         # blank location -> dropped
    ]
    path = tmp_path / 'tiny.csv'
    pd.DataFrame(rows).to_csv(path, index=False)
    return path


def test_load_training_data(tiny_csv):
    data = load_training_data(tiny_csv)
    assert list(data.columns) == ['price', 'bhk', 'sqft', 'city', 'location', 'furnishing', 'key']
    assert data['key'].is_unique
    assert sorted(data['price']) == [10000, 12000, 13000, 15000]
    assert data['bhk'].tolist().count(3) == 1
    assert data['furnishing'].isin(FURNISHING_VALUES).all()
    by_price = data.set_index('price')['furnishing']
    assert by_price[12000] == DEFAULT_FURNISHING
    assert by_price[13000] == DEFAULT_FURNISHING
    assert by_price[15000] == 'fully furnished'
    assert by_price[10000] == 'semi furnished'
    assert data.index.tolist() == list(range(len(data)))


def synthetic_frame(n=60):
    rng = np.random.default_rng(0)
    frame = pd.DataFrame({
        'bhk': rng.integers(1, 4, n),
        'sqft': rng.integers(400, 2000, n).astype(float),
        'city': ['Lucknow'] * n,
        'location': rng.choice(['A', 'B', 'C'], n),
        'furnishing': rng.choice(FURNISHING_VALUES, n),
    })
    frame['price'] = frame['sqft'] * 10 + frame['bhk'] * 1000
    return frame


def test_build_pipeline_fit_predict_and_unseen_location():
    frame = synthetic_frame()
    model = build_pipeline(max_iter=20).fit(frame[FEATURES], frame['price'])
    preds = model.predict(frame[FEATURES])
    assert preds.shape == (len(frame),) and np.isfinite(preds).all() and (preds > 0).all()
    unseen = model.predict(make_frame('Lucknow', 'Never Seen', 2, 900, 'fully furnished'))
    unseen_city = model.predict(make_frame('Mars', 'Never Seen', 2, 900))
    assert np.isfinite(unseen).all() and unseen[0] > 0
    assert np.isfinite(unseen_city).all()


def test_make_frame_columns_and_defaults():
    f = make_frame('Noida', 'Sector 1', 2, 800)
    assert list(f.columns) == FEATURES
    assert f.loc[0, 'furnishing'] == DEFAULT_FURNISHING
    assert f.loc[0, 'sqft'] == 800


def test_committed_model_loads_and_predicts():
    with open('model_metadata.json', encoding='utf-8') as fh:
        meta = json.load(fh)
    model = joblib.load('rent_model.joblib')
    for city, locs in meta['locations'].items():
        pred = model.predict(make_frame(city, locs[0], 2, 1000))
        assert pred.shape == (1,) and math.isfinite(pred[0]) and pred[0] > 0


def test_metadata_has_metrics_and_sorted_unique_locations():
    with open('model_metadata.json', encoding='utf-8') as fh:
        meta = json.load(fh)
    assert meta['cv_model']['r2'] > meta['cv_baseline']['r2']
    for locs in meta['locations'].values():
        assert len(set(locs)) == len(locs)
