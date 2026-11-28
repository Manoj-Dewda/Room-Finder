import math

import pytest


def search(client, **params):
    resp = client.get('/search', query_string=params)
    return resp


def test_default_pagination(client, df):
    body = search(client).get_json()
    p = body['pagination']
    assert p['total_results'] == len(df)
    assert p['page_size'] == 12
    assert p['current_page'] == 1
    assert p['total_pages'] == math.ceil(len(df) / 12)
    assert len(body['results']) == 12


def test_pagination_math_and_page_offsets(client, df):
    p1 = search(client, limit=10, page=1).get_json()
    p2 = search(client, limit=10, page=2).get_json()
    ids1 = [r['id'] for r in p1['results']]
    ids2 = [r['id'] for r in p2['results']]
    assert ids1 == df['id'].iloc[:10].tolist()
    assert ids2 == df['id'].iloc[10:20].tolist()
    assert p2['pagination']['current_page'] == 2


def test_last_page_is_partial(client, df):
    limit = 50
    pages = math.ceil(len(df) / limit)
    body = search(client, limit=limit, page=pages).get_json()
    assert len(body['results']) == len(df) - (pages - 1) * limit


@pytest.mark.parametrize('limit,expected', [(1000, 50), (51, 50), (0, 1), (-5, 1), (7, 7)])
def test_limit_clamped(client, limit, expected):
    body = search(client, limit=limit).get_json()
    assert body['pagination']['page_size'] == expected
    assert len(body['results']) == expected


@pytest.mark.parametrize('page', [0, -3])
def test_page_below_one_clamps_to_one(client, page):
    assert search(client, page=page).get_json()['pagination']['current_page'] == 1


def test_non_integer_page_and_limit_fall_back_to_defaults(client):
    p = search(client, page='abc', limit='xyz').get_json()['pagination']
    assert (p['current_page'], p['page_size']) == (1, 12)


def test_page_beyond_range_returns_empty(client, df, app_module):
    body = search(client, page=10**6).get_json()
    assert body['results'] == []
    assert body['pagination']['total_results'] == len(df)
    assert body['pagination']['current_page'] == app_module.MAX_PAGE


@pytest.mark.parametrize('city', ['Noida', 'noida', 'NOIDA', '  noida  '])
def test_city_filter_case_insensitive(client, df, city):
    body = search(client, city=city, limit=50).get_json()
    expected = int((df['city'].str.lower() == 'noida').sum())
    assert body['pagination']['total_results'] == expected > 0
    assert {r['city'] for r in body['results']} == {'Noida'}


def test_cities_partition_listings(client, df):
    total = sum(search(client, city=c).get_json()['pagination']['total_results']
                for c in ('Lucknow', 'Noida'))
    assert total == len(df)


def test_unknown_city_is_empty(client):
    body = search(client, city='Atlantis').get_json()
    assert body['results'] == [] and body['pagination']['total_results'] == 0
    assert body['pagination']['total_pages'] == 0


def test_budget_filter_with_ten_percent_buffer(client, df):
    budget = 15000
    body = search(client, budget=budget, limit=50).get_json()
    expected = int((df['price'] <= budget * 1.10).sum())
    assert body['pagination']['total_results'] == expected
    assert all(r['price'] <= budget * 1.10 for r in body['results'])


def test_budget_buffer_includes_listing_just_above_budget(client, df):
    # find a price B' such that some listing sits in (B, 1.1B]
    budget = 10000
    in_buffer = df[(df['price'] > budget) & (df['price'] <= budget * 1.10)]
    assert len(in_buffer) > 0, 'fixture data has no listing in the buffer band'
    strict = int((df['price'] <= budget).sum())
    got = search(client, budget=budget).get_json()['pagination']['total_results']
    assert got == strict + len(in_buffer) > strict
    # and nothing above 1.1x leaks in
    over = df[df['price'] > budget * 1.10].iloc[0]
    body = search(client, budget=budget, limit=50).get_json()
    assert over['id'] not in {r['id'] for r in body['results']}


def test_budget_accepts_float(client, df):
    got = search(client, budget='12000.5').get_json()['pagination']['total_results']
    assert got == int((df['price'] <= 12000.5 * 1.10).sum())


@pytest.mark.parametrize('budget', ['abc', '0', '-100', '-0.5', '1e', '12k'])
def test_invalid_budget_400(client, budget):
    resp = search(client, budget=budget)
    assert resp.status_code == 400
    assert 'budget' in resp.get_json()['error']


def test_blank_budget_is_ignored(client, df):
    body = search(client, budget='  ').get_json()
    assert body['pagination']['total_results'] == len(df)


def test_location_substring_match(client, df):
    body = search(client, location='gomti', limit=50).get_json()
    assert body['pagination']['total_results'] > 0
    for r in body['results']:
        text = f"{r['title']} | {r['subtitle']} | {r['location']}".lower()
        assert 'gomti' in text


def test_location_is_case_and_whitespace_insensitive(client):
    a = search(client, location='gomti nagar').get_json()['pagination']['total_results']
    b = search(client, location='  GOMTI    Nagar ').get_json()['pagination']['total_results']
    assert a == b > 0


@pytest.mark.parametrize('q', ['(', ')', '[', '.*', '+', '?', '\\', '^', '$', '|', '(?P<'])
def test_location_regex_chars_do_not_error(client, df, q):
    resp = search(client, location=q)
    assert resp.status_code == 200
    expected = int(df['_search_text'].str.contains(q.lower(), regex=False).sum())
    assert resp.get_json()['pagination']['total_results'] == expected


def test_dot_star_is_not_a_wildcard(client, df):
    # as a regex '.*' matches everything; literally it matches (almost) nothing
    total = search(client, location='.*').get_json()['pagination']['total_results']
    assert total < len(df)


def test_results_hide_internal_columns_and_include_id(client):
    for params in ({}, {'city': 'Noida'}, {'location': 'gomti'}):
        results = search(client, limit=50, **params).get_json()['results']
        assert results
        for r in results:
            assert '_search_text' not in r and '_city_lower' not in r
            assert r['id'] and len(r['id']) == 5 and r['id'].isdigit()
            for key in ('title', 'price', 'city', 'location', 'first_image_url'):
                assert key in r


def test_ids_unique_across_listings(df):
    assert df['id'].is_unique


def test_combined_filters(client, df):
    body = search(client, city='lucknow', budget=12000, location='gomti', limit=50).get_json()
    mask = ((df['_city_lower'] == 'lucknow') & (df['price'] <= 13200)
            & df['_search_text'].str.contains('gomti', regex=False))
    assert body['pagination']['total_results'] == int(mask.sum())


def test_post_not_allowed(client):
    assert client.post('/search').status_code == 405
