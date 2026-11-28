import json


def test_property_details_by_id(client):
    listing = client.get('/search?limit=1').get_json()['results'][0]
    resp = client.get('/property-details', query_string={'id': listing['id']})
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['id'] == listing['id']
    assert body['first_image_url'] == listing['first_image_url']
    assert body['url']


def test_property_details_empty_strings_become_null(client, app_module):
    for lid, rec in app_module.DETAILS.items():
        if any(v == '' for k, v in rec.items() if k != 'error'):
            body = client.get('/property-details', query_string={'id': lid}).get_json()
            assert all(v != '' for v in body.values())
            assert any(v is None for v in body.values())
            return


def test_property_details_unknown_id_404(client):
    resp = client.get('/property-details?id=99999')
    assert resp.status_code == 404
    assert 'error' in resp.get_json()


def test_property_details_missing_params_400(client):
    resp = client.get('/property-details')
    assert resp.status_code == 400
    assert 'id' in resp.get_json()['error']


def test_property_details_legacy_image_fallback(client, app_module):
    url, expected_id = next(iter(app_module.IMAGE_TO_ID.items()))
    resp = client.get('/property-details', query_string={'first_image_url': url})
    assert resp.status_code == 200
    body = resp.get_json()
    assert body['id'] == expected_id
    assert body['first_image_url'] == url


def test_property_details_unknown_image_404(client):
    assert client.get('/property-details?first_image_url=http://x/none.jpg').status_code == 404


def test_id_takes_precedence_over_image(client, app_module):
    ids = list(app_module.DETAILS)
    other_url = app_module.DETAILS[ids[1]]['first_image_url']
    body = client.get('/property-details',
                      query_string={'id': ids[0], 'first_image_url': other_url}).get_json()
    assert body['id'] == ids[0]


def test_every_searched_id_resolves(client, app_module):
    for page in (1, 2, 40):
        results = client.get('/search', query_string={'limit': 50, 'page': page}).get_json()['results']
        assert results
        for r in results:
            resp = client.get('/property-details', query_string={'id': r['id']})
            # Listings that could not be matched unambiguously have no details (404), never a wrong one
            assert resp.status_code == (200 if r['id'] in app_module.DETAILS else 404), r['id']
            if resp.status_code == 200:
                assert resp.get_json()['id'] == r['id']


def test_details_cover_nearly_all_listings(app_module, df):
    assert set(app_module.DETAILS) <= set(df['id'])
    assert len(app_module.DETAILS) / len(df) > 0.95


def test_matched_details_agree_with_their_listing(app_module, df):
    """Wherever the detail URL states area/BHK, it must match the listing (no wrong joins)."""
    import re
    checked = 0
    for row in df.itertuples():
        detail = app_module.DETAILS.get(row.id)
        m = detail and re.search(r'/rent/\d+-(\d+)-sqft-(\d+)-', detail['url'])
        if m:
            checked += 1
            assert m.group(1) == app_module._digits(row.area), row.id
            assert m.group(2) == app_module._bhk_from_title(row.title), row.id
    assert checked > 3000


def test_details_hide_internal_error_column(client, app_module):
    lid = next(iter(app_module.DETAILS))
    assert 'error' not in client.get('/property-details', query_string={'id': lid}).get_json()


def test_locations_shape(client):
    body = client.get('/locations').get_json()
    assert set(body) == {'Lucknow', 'Noida'}
    for city, locs in body.items():
        assert isinstance(locs, list) and len(locs) > 10
        assert all(isinstance(x, str) and x for x in locs)
        assert len(set(locs)) == len(locs)


def test_health_shape(client, df):
    resp = client.get('/health')
    assert resp.status_code == 200
    assert resp.get_json() == {'status': 'ok', 'listings': len(df)}


def test_metadata_locations_match_app(client, known_locations):
    with open('model_metadata.json', encoding='utf-8') as fh:
        meta = json.load(fh)
    assert client.get('/locations').get_json() == meta['locations'] == known_locations


def test_listings_cities_covered_by_model(df, known_locations):
    assert set(df['city']) <= set(known_locations)


def test_root_serves_html_to_browsers(client):
    resp = client.get('/', headers={'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8'})
    assert resp.status_code == 200 and resp.mimetype == 'text/html'
    body = resp.get_data(as_text=True)
    assert '/search?city=Noida' in body and 'POST /predict' in body


def test_root_serves_json_to_api_clients(client):
    for headers in ({}, {'Accept': 'application/json'}, {'Accept': '*/*'}):
        resp = client.get('/', headers=headers)
        assert resp.status_code == 200 and resp.is_json, headers
        assert 'POST /predict' in resp.get_json()['endpoints']


def test_favicon_is_not_a_404(client):
    assert client.get('/favicon.ico').status_code == 204


def test_model_info_reports_cv_metrics(client):
    body = client.get('/model-info').get_json()
    assert body['training_rows'] > 4000
    assert body['cv_model']['mae'] < body['cv_baseline']['mae']
    assert set(body['locations']) == {'Lucknow', 'Noida'}
