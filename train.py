"""Train the rent model.

    python train.py [path/to/listings.csv]

Writes rent_model.joblib (a single sklearn Pipeline) and model_metadata.json
(supported cities/locations plus cross-validated metrics). Deterministic.
"""
import json
import sys

import joblib
import numpy as np
import sklearn
from sklearn.metrics import mean_absolute_error, median_absolute_error, r2_score
from sklearn.model_selection import KFold

from rent_model import (FEATURES, METADATA_PATH, MODEL_PATH, build_pipeline,
                        load_training_data)

DATA_PATH = 'final_lkn_out.csv'  # contains both Lucknow and Noida listings


def metrics(y_true, y_pred):
    return {
        'mae': round(float(mean_absolute_error(y_true, y_pred)), 1),
        'median_ae': round(float(median_absolute_error(y_true, y_pred)), 1),
        'r2': round(float(r2_score(y_true, y_pred)), 3),
    }


def cross_validate(data, folds=5):
    """5-fold CV of the model and of a naive baseline.

    Baseline: city median price-per-sqft x area, i.e. what you'd do without ML.
    """
    model_scores, base_scores = [], []
    for train_idx, test_idx in KFold(folds, shuffle=True, random_state=0).split(data):
        train, test = data.iloc[train_idx], data.iloc[test_idx]

        model = build_pipeline(n_estimators=200).fit(train[FEATURES], train['price'])
        model_scores.append(metrics(test['price'], model.predict(test[FEATURES])))

        ppsf = (train['price'] / train['sqft']).groupby(train['city']).median()
        base_pred = test['sqft'] * test['city'].map(ppsf).fillna(ppsf.median())
        base_scores.append(metrics(test['price'], base_pred))

    mean = lambda scores: {k: round(float(np.mean([s[k] for s in scores])), 3) for k in scores[0]}
    return mean(model_scores), mean(base_scores)


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else DATA_PATH
    data = load_training_data(path)
    print(f"Training rows after cleaning/dedup: {len(data)}")
    print(data.groupby('city').size().to_string())

    cv_model, cv_baseline = cross_validate(data)
    print(f"\n5-fold CV   model:    {cv_model}")
    print(f"5-fold CV   baseline: {cv_baseline}  (city median price/sqft x area)")

    final = build_pipeline().fit(data[FEATURES], data['price'])
    joblib.dump(final, MODEL_PATH, compress=3)

    metadata = {
        'sklearn_version': sklearn.__version__,
        'source': path,
        'rows': int(len(data)),
        'cv_model': cv_model,
        'cv_baseline': cv_baseline,
        'locations': {
            city: sorted(group['location'].unique().tolist())
            for city, group in data.groupby('city')
        },
        # Training rows per location; sparse locations get a 'low_confidence' flag at predict time
        'location_rows': {
            city: {loc: int(n) for loc, n in sorted(group['location'].value_counts().items())}
            for city, group in data.groupby('city')
        },
    }
    with open(METADATA_PATH, 'w', encoding='utf-8') as fh:
        json.dump(metadata, fh, indent=2, ensure_ascii=False)
    print(f"\nSaved {MODEL_PATH} and {METADATA_PATH}")


if __name__ == '__main__':
    main()
