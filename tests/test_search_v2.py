"""Search filters/sorting and per-listing estimates used by the redesigned UI."""
import json
import math

import pytest


def get(client, **params):
    return client.get('/search', query_string=params)


def test_every_listing_has_an_out_of_fold_estimate(df):
    assert df['estimate'].notna().mean() > 0.95


def test_estimates_are_out_of_fold_not_memorised(df):
    """In-sample tree predictions sit close to the price; out-of-fold ones don't."""
    d = df.dropna(subset=['estimate'])
    rel = (d['price'] - d['estimate'].astype(float)).abs() / d['price']
    assert 0.08 < rel.median() < 0.2


def test_results_carry_estimate_and_bhk_as_json_numbers(client):
    raw = get(client, limit=50, page=3).get_data(as_text=True)
    assert 'NaN' not in raw
    for r in json.loads(raw)['results']:
        assert r['estimate'] is None or isinstance(r['estimate'], int)
        assert r['bhk'] is None or isinstance(r['bhk'], int)


@pytest.mark.parametrize('bhk', ['1', '2', '3'])
def test_bhk_filter_exact(client, bhk):
    results = get(client, bhk=bhk, limit=50).get_json()['results']
    assert results and all(r['bhk'] == int(bhk) for r in results)


def test_bhk_4_means_four_or_more(client, df):
    body = get(client, bhk='4', limit=50).get_json()
    assert all(r['bhk'] >= 4 for r in body['results'])
    assert body['pagination']['total_results'] == int((df['bhk'].fillna(0) >= 4).sum())


def test_locality_filter_is_exact_and_case_insensitive(client):
    results = get(client, locality='GOMTI NAGAR', limit=50).get_json()['results']
    assert results and all(r['location'] == 'Gomti Nagar' for r in results)  # not "Gomti Nagar Extension"


@pytest.mark.parametrize('sort, key, reverse', [('price_asc', 'price', False), ('price_desc', 'price', True)])
def test_price_sorts(client, sort, key, reverse):
    results = get(client, sort=sort, limit=50, city='Noida').get_json()['results']
    flags = [r['unusual'] for r in results]
    assert flags == sorted(flags)  # probably-wrong ads after the real ones
    real = [r[key] for r in results if not r['unusual']]
    assert real == sorted(real, reverse=reverse)


def test_price_asc_does_not_lead_with_unusual_ads(client):
    results = get(client, sort='price_asc', limit=50).get_json()['results']
    assert results and not any(r['unusual'] for r in results)


def test_value_sort_puts_most_below_estimate_first(client):
    results = get(client, sort='value', limit=50).get_json()['results']
    ratios = [r['price'] / r['estimate'] for r in results if r['estimate']]
    assert ratios == sorted(ratios) and ratios[0] < 1


@pytest.mark.parametrize('params', [{'sort': 'cheapest'}, {'bhk': '0'}, {'bhk': '5'}, {'bhk': 'two'}])
def test_invalid_sort_or_bhk_is_400(client, params):
    assert get(client, **params).status_code == 400


def test_model_info_exposes_typical_error(client):
    pct = client.get('/model-info').get_json()['typical_error_pct']
    assert isinstance(pct, float) and 0 < pct < 0.5 and math.isfinite(pct)


def test_comparables_returns_every_matching_rent_sorted(client, df):
    body = client.get('/comparables', query_string={'city': 'lucknow', 'locality': 'Gomti Nagar', 'bhk': '2'}).get_json()
    expected = df[(df['city'] == 'Lucknow') & (df['location'] == 'Gomti Nagar') & (df['bhk'] == 2)]
    assert body['count'] == len(expected) > 50  # more than one search page: the point of this endpoint
    assert body['prices'] == sorted(int(p) for p in expected['price'])


@pytest.mark.parametrize('params', [{}, {'city': 'Noida'}, {'city': 'Noida', 'locality': 'Sector 137', 'bhk': '7'}])
def test_comparables_validates_input(client, params):
    assert client.get('/comparables', query_string=params).status_code == 400


def test_area_range_filters_search_and_comparables_consistently(client, df):
    params = {'city': 'Lucknow', 'locality': 'Gomti Nagar', 'bhk': '2', 'min_area': '800', 'max_area': '1200'}
    comp = client.get('/comparables', query_string=params).get_json()
    search = client.get('/search', query_string={**params, 'limit': 50}).get_json()
    assert comp['count'] == search['pagination']['total_results'] > 0
    sqft = [float(r['area'].replace(' sq.ft', '')) for r in search['results']]
    assert all(800 <= a <= 1200 for a in sqft)


@pytest.mark.parametrize('params', [{'min_area': 'big'}, {'max_area': '-5'}, {'min_area': '900', 'max_area': '100'}, {'min_area': 'inf'}])
def test_bad_area_range_is_400(client, params):
    assert client.get('/search', query_string=params).status_code == 400
    assert client.get('/comparables', query_string={'city': 'Noida', 'locality': 'Sector 137', **params}).status_code == 400


def test_scraper_placeholder_project_names_are_blank(df):
    assert not (df['subtitle'].str.lower() == 'not found').any()
    assert (df['subtitle'] == '').sum() > 1000  # the placeholder was common


def test_furnishing_filter_matches_between_search_and_comparables(client):
    params = {'city': 'Noida', 'locality': 'Sector 137', 'bhk': '2', 'furnishing': 'Semi Furnished',
              'min_area': '800', 'max_area': '1200'}
    comp = client.get('/comparables', query_string=params).get_json()
    body = client.get('/search', query_string={**params, 'limit': 50}).get_json()
    assert comp['count'] == body['pagination']['total_results'] > 0
    assert {r['property_details'] for r in body['results']} == {'Semi furnished'}
    assert len(comp['items']) == comp['count'] and all('estimate' in i for i in comp['items'])


@pytest.mark.parametrize('path', ['/search', '/comparables'])
def test_unknown_furnishing_is_400(client, path):
    resp = client.get(path, query_string={'city': 'Noida', 'locality': 'Sector 137', 'furnishing': 'luxury'})
    assert resp.status_code == 400


def test_broken_ads_are_flagged_and_never_lead_best_value(client, df):
    ten_bhk = df[(df['bhk'] == 10) & (df['price'] == 13000)]
    assert len(ten_bhk) == 1 and bool(ten_bhk['unusual'].iloc[0])
    assert 0 < df['unusual'].mean() < 0.02
    first = client.get('/search', query_string={'sort': 'value', 'limit': 50}).get_json()['results']
    assert not any(r['unusual'] for r in first)
    assert all(isinstance(r['unusual'], bool) for r in first)
