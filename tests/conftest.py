import os
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
# app.py loads data and the model from the cwd at import time
os.chdir(ROOT)
sys.path.insert(0, str(ROOT))


@pytest.fixture(scope='session')
def app_module():
    import app as app_module
    return app_module


@pytest.fixture(scope='session')
def client(app_module):
    app_module.app.config['TESTING'] = True
    # The suite fires far more requests than the per-IP limits allow; test_hardening re-enables it
    app_module.limiter.enabled = False
    return app_module.app.test_client()


@pytest.fixture(scope='session')
def df(app_module):
    return app_module.df


@pytest.fixture(scope='session')
def known_locations(app_module):
    return app_module.KNOWN_LOCATIONS


VALID = {'city': 'Lucknow', 'location': 'Aliganj', 'bhk': 2, 'area': 900}


@pytest.fixture
def valid_payload():
    return dict(VALID)
