import math

import pytest


def money(resp):
    s = resp.get_json()['prediction']
    assert s.startswith('₹')
    return float(s[1:].replace(',', ''))


def post_json(client, payload):
    return client.post('/predict', json=payload)


def test_predict_json_success(client, valid_payload):
    resp = post_json(client, valid_payload)
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['success'] is True
    assert body['details'] == {'city': 'Lucknow', 'location': 'Aliganj', 'bhk': 2,
                               'area': 900.0, 'furnishing': 'semi furnished'}
    value = money(resp)
    assert math.isfinite(value) and value > 0


def test_predict_form_success(client, valid_payload):
    resp = client.post('/predict', data=valid_payload)
    assert resp.status_code == 200
    assert resp.get_json()['details']['bhk'] == 2
    assert money(resp) > 0


def test_form_and_json_agree(client, valid_payload):
    assert money(client.post('/predict', data=valid_payload)) == money(post_json(client, valid_payload))


def test_noida_prediction(client, known_locations):
    loc = known_locations['Noida'][0]
    resp = post_json(client, {'city': 'Noida', 'location': loc, 'bhk': 3, 'area': 1500})
    assert resp.status_code == 200 and money(resp) > 0


def test_furnishing_case_insensitive_and_echoed_lowercase(client, valid_payload):
    valid_payload['furnishing'] = 'Fully Furnished'
    body = post_json(client, valid_payload).get_json()
    assert body['details']['furnishing'] == 'fully furnished'


def test_fully_furnished_costs_more_than_unfurnished(client, valid_payload):
    # holds for this committed model/input; a retrain that flips it deserves a look
    prices = {}
    for f in ('un-furnished', 'fully furnished'):
        prices[f] = money(post_json(client, {**valid_payload, 'furnishing': f}))
    assert prices['fully furnished'] > prices['un-furnished']


def test_prediction_deterministic(client, valid_payload):
    assert money(post_json(client, valid_payload)) == money(post_json(client, valid_payload))


@pytest.mark.parametrize('missing', [['city'], ['location'], ['bhk'], ['area'], ['city', 'area']])
def test_missing_fields_listed(client, valid_payload, missing):
    for f in missing:
        del valid_payload[f]
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400
    body = resp.get_json()
    assert body['success'] is False
    assert body['missing'] == missing
    for f in missing:
        assert f in body['error']


def test_blank_field_counts_as_missing(client, valid_payload):
    valid_payload['location'] = '   '
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400 and resp.get_json()['missing'] == ['location']


def test_empty_body_lists_all_fields(client):
    resp = client.post('/predict')
    assert resp.status_code == 400
    assert resp.get_json()['missing'] == ['city', 'location', 'bhk', 'area']


@pytest.mark.parametrize('field,value', [('bhk', 'two'), ('area', 'big'), ('bhk', '2.5'), ('area', '1,000')])
def test_non_numeric_400(client, valid_payload, field, value):
    valid_payload[field] = value
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400
    assert 'must be' in resp.get_json()['error']


@pytest.mark.parametrize('bhk', [0, -1])
def test_bhk_below_one(client, valid_payload, bhk):
    valid_payload['bhk'] = bhk
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400 and 'BHK' in resp.get_json()['error']


@pytest.mark.parametrize('area', [0, -10, 'nan', 'inf', '-inf', 'NaN', 'Infinity'])
def test_bad_area(client, valid_payload, area):
    valid_payload['area'] = area
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400
    assert 'area' in resp.get_json()['error'].lower()


def test_invalid_furnishing(client, valid_payload):
    valid_payload['furnishing'] = 'luxury'
    resp = post_json(client, valid_payload)
    assert resp.status_code == 400
    assert 'furnishing' in resp.get_json()['error']


def test_unknown_city_422_with_supported_cities(client, valid_payload):
    valid_payload['city'] = 'Atlantis'
    resp = post_json(client, valid_payload)
    assert resp.status_code == 422
    assert resp.get_json()['supported_cities'] == ['Lucknow', 'Noida']


def test_unknown_location_422_with_suggestions(client, valid_payload):
    valid_payload['location'] = 'Aliganh'
    resp = post_json(client, valid_payload)
    assert resp.status_code == 422
    assert 'Aliganj' in resp.get_json()['suggestions']


def test_unknown_location_without_close_match_has_empty_suggestions(client, valid_payload):
    valid_payload['location'] = 'zzzzzzzz'
    resp = post_json(client, valid_payload)
    assert resp.status_code == 422 and resp.get_json()['suggestions'] == []


def test_wrong_city_location_rejected(client, known_locations):
    only_noida = next(l for l in known_locations['Noida'] if l not in known_locations['Lucknow'])
    resp = post_json(client, {'city': 'Lucknow', 'location': only_noida, 'bhk': 2, 'area': 900})
    assert resp.status_code == 422
    assert only_noida in resp.get_json()['error']


def test_get_not_allowed(client):
    assert client.get('/predict').status_code == 405


# ---- previously-found oddities, now fixed ------------------------------------
def test_predict_city_case_insensitive(client, valid_payload):
    valid_payload['city'] = 'lucknow'
    assert post_json(client, valid_payload).status_code == 200


def test_predict_json_fractional_bhk_rejected(client, valid_payload):
    valid_payload['bhk'] = 2.5
    assert post_json(client, valid_payload).status_code == 400
