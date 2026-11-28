"""Behaviour added after the security/robustness review."""
import json

import pytest

SPARSE = {'city': 'Lucknow', 'location': 'Aminabad', 'bhk': 2, 'area': 900}  # 1 training row
OK = {'city': 'Lucknow', 'location': 'Aliganj', 'bhk': 2, 'area': 900}


def post(client, payload):
    return client.post('/predict', json=payload)


# ---- /predict input handling -------------------------------------------------
@pytest.mark.parametrize('body', ['[1, 2]', '"text"', '1', 'null', 'not json'])
def test_non_object_json_gets_json_400_not_html_500(client, body):
    resp = client.post('/predict', data=body, content_type='application/json')
    assert resp.status_code == 400
    assert resp.get_json()['success'] is False


@pytest.mark.parametrize('field, value', [
    ('bhk', 21), ('bhk', 10**9), ('bhk', True), ('bhk', 2.5), ('bhk', '2.5'),
    ('area', 49), ('area', 20001), ('area', 1e7), ('area', 1e300), ('area', '1e308'), ('area', True),
])
def test_out_of_range_or_malformed_numbers_are_400(client, field, value):
    resp = post(client, {**OK, field: value})
    assert resp.status_code == 400, resp.get_data(as_text=True)[:200]
    assert resp.get_json()['success'] is False


@pytest.mark.parametrize('field, value', [('bhk', 1), ('bhk', 20), ('bhk', '2.0'), ('area', 50), ('area', 20000)])
def test_boundary_values_accepted(client, field, value):
    assert post(client, {**OK, field: value}).status_code == 200


def test_location_match_is_case_insensitive_and_canonicalised(client):
    body = post(client, {**OK, 'city': 'LUCKNOW', 'location': 'aliganj'}).get_json()
    assert body['details']['city'] == 'Lucknow'
    assert body['details']['location'] == 'Aliganj'


def test_sparse_location_flagged_low_confidence(client):
    body = post(client, SPARSE).get_json()
    assert body['success'] is True and body['low_confidence'] is True and 'note' in body


def test_well_covered_location_not_flagged(client):
    body = post(client, OK).get_json()
    assert body['low_confidence'] is False and 'note' not in body


# ---- /search -------------------------------------------------------------------
@pytest.mark.parametrize('budget', ['nan', 'inf', '-inf', '1e999', '0', '-5', 'abc'])
def test_non_finite_or_invalid_budget_is_400(client, budget):
    assert client.get('/search', query_string={'budget': budget}).status_code == 400


def test_served_listings_are_deduplicated(df):
    cols = [c for c in df.columns if c not in ('id', 'first_image_url') and not c.startswith('_')]
    assert not df.duplicated(subset=cols).any()


# ---- operations ----------------------------------------------------------------
def test_health_is_503_when_data_failed_to_load(client, app_module, monkeypatch):
    import pandas as pd
    monkeypatch.setattr(app_module, 'df', pd.DataFrame())
    resp = client.get('/health')
    assert resp.status_code == 503 and resp.get_json()['status'] == 'unavailable'


def test_oversized_body_rejected(client):
    resp = client.post('/predict', data='x' * (64 * 1024), content_type='application/json')
    assert resp.status_code == 413
    assert resp.get_json()['success'] is False


@pytest.mark.parametrize('hops, expected', [(1, '9.9.9.9'), (2, '5.5.5.5')])
def test_trusted_proxy_hops_pick_the_right_client_address(hops, expected):
    """Chain 'spoofed, real client, proxy edge': trusting N hops must ignore anything left of them."""
    from flask import Flask
    from flask_limiter.util import get_remote_address
    from werkzeug.middleware.proxy_fix import ProxyFix

    probe = Flask('probe')
    probe.wsgi_app = ProxyFix(probe.wsgi_app, x_for=hops)
    probe.add_url_rule('/', 'ip', lambda: get_remote_address())
    xff = '6.6.6.6, 5.5.5.5, 9.9.9.9'  # 6.6.6.6 is client-supplied; 9.9.9.9 is the last proxy
    body = probe.test_client().get('/', headers={'X-Forwarded-For': xff}).get_data(as_text=True)
    assert body == expected


def test_trusted_hops_default_is_one(app_module):
    assert app_module.TRUSTED_PROXY_HOPS == 1


def test_predict_rate_limited(client, app_module):
    limiter = app_module.limiter
    limiter.enabled = True
    limiter.reset()
    try:
        codes = [post(client, OK).status_code for _ in range(35)]
        assert 429 in codes and codes[0] == 200
        # health checks must never be throttled
        assert all(client.get('/health').status_code == 200 for _ in range(150))
    finally:
        limiter.enabled = False
        limiter.reset()


def test_rent_never_falls_as_flat_gets_bigger(app_module):
    import numpy as np
    from rent_model import make_frame
    for city, loc in [('Lucknow', 'Gomti Nagar'), ('Noida', 'Sector 137')]:
        by_area = [app_module.model.predict(make_frame(city, loc, 2, a, 'semi furnished'))[0]
                   for a in range(500, 2501, 25)]
        assert np.all(np.diff(by_area) >= -1e-6), city
        by_bhk = [app_module.model.predict(make_frame(city, loc, b, 1200, 'semi furnished'))[0] for b in range(1, 6)]
        assert np.all(np.diff(by_bhk) >= -1e-6), city


def test_metadata_has_row_counts_for_every_location(app_module):
    meta = json.load(open(app_module.METADATA_PATH, encoding='utf-8'))
    for city, locs in meta['locations'].items():
        assert set(meta['location_rows'][city]) == set(locs)
