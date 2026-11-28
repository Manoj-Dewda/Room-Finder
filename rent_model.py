"""Shared feature engineering and model definition for the rent predictor.

Both train.py and app.py/predict.py import from here so training and serving
can never drift apart: the saved artifact is a single sklearn Pipeline that
takes a raw DataFrame with FEATURES columns.
"""
import re

import numpy as np
import pandas as pd
from sklearn.compose import ColumnTransformer, TransformedTargetRegressor
from sklearn.ensemble import RandomForestRegressor
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder

MODEL_PATH = 'rent_model.joblib'
METADATA_PATH = 'model_metadata.json'

NUMERIC = ['bhk', 'sqft']
CATEGORICAL = ['city', 'location', 'furnishing']
FEATURES = NUMERIC + CATEGORICAL

FURNISHING_VALUES = ['un-furnished', 'semi furnished', 'fully furnished']
DEFAULT_FURNISHING = 'semi furnished'  # most common in the data


def extract_bhk(title):
    """'3 BHK Flat for rent in X' -> 3 (RK listings count as 1)."""
    m = re.search(r'(\d+)\s*(?:BHK|RK)', str(title), re.IGNORECASE)
    return int(m.group(1)) if m else None


def parse_area(value):
    """'1,425 sq.ft' -> 1425.0"""
    digits = re.sub(r'[^\d.]', '', str(value))
    return float(digits) if digits else None


def load_training_data(path):
    """Read the listings CSV and return a clean frame of FEATURES + price."""
    raw = pd.read_csv(path)
    raw.columns = raw.columns.str.strip().str.lower()

    # The same listing is often scraped several times with different photos;
    # keeping those would leak near-identical rows across train/test folds.
    raw = raw.drop_duplicates(subset=[c for c in raw.columns if c != 'first_image_url'])

    frame = pd.DataFrame({
        'price': pd.to_numeric(
            raw['price'].astype(str).str.replace(r'[^\d.]', '', regex=True), errors='coerce'),
        'bhk': raw['title'].map(extract_bhk),
        'sqft': raw['area'].map(parse_area),
        'city': raw['city'].astype(str).str.strip(),
        'location': raw['location'].astype(str).str.strip(),
        'furnishing': raw['property_details'].fillna('').astype(str).str.strip().str.lower(),
    })
    frame = frame.dropna(subset=['price', 'bhk', 'sqft'])
    frame = frame[(frame['city'] != '') & (frame['location'] != '')]
    # Sanity bounds only; genuine expensive listings are kept
    frame = frame[(frame['price'] > 0) & frame['sqft'].between(50, 20000) & (frame['bhk'] >= 1)]
    frame.loc[~frame['furnishing'].isin(FURNISHING_VALUES), 'furnishing'] = DEFAULT_FURNISHING
    return frame.reset_index(drop=True)


def build_pipeline(n_estimators=300, random_state=0):
    """One-hot categoricals, log-transformed target, random forest."""
    encode = ColumnTransformer(
        [('categories',
          OneHotEncoder(handle_unknown='infrequent_if_exist', min_frequency=3, sparse_output=False),
          CATEGORICAL)],
        remainder='passthrough',
    )
    forest = RandomForestRegressor(
        n_estimators=n_estimators, min_samples_leaf=2, random_state=random_state, n_jobs=-1)
    # Rents are right-skewed; fitting log(price) stops a few huge listings dominating
    return TransformedTargetRegressor(
        regressor=Pipeline([('encode', encode), ('forest', forest)]),
        func=np.log, inverse_func=np.exp,
    )


def make_frame(city, location, bhk, area, furnishing=DEFAULT_FURNISHING):
    """Build the one-row input the pipeline expects."""
    return pd.DataFrame([{
        'bhk': bhk, 'sqft': area, 'city': city, 'location': location, 'furnishing': furnishing,
    }])[FEATURES]
