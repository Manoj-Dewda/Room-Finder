"""Interactive command-line rent estimate using the trained pipeline.

    python predict.py
"""
import json

import joblib

from rent_model import (DEFAULT_FURNISHING, FURNISHING_VALUES, METADATA_PATH,
                        MODEL_PATH, make_frame)


def ask(prompt, cast, valid, error):
    while True:
        try:
            value = cast(input(prompt).strip())
            if valid(value):
                return value
        except ValueError:
            pass
        print(error)


def main():
    model = joblib.load(MODEL_PATH)
    with open(METADATA_PATH, encoding='utf-8') as fh:
        locations = json.load(fh)['locations']

    print("Welcome to Rental Price Predictor!")
    while True:
        cities = sorted(locations)
        city = ask(f"City ({'/'.join(cities)}): ", str, lambda v: v in locations,
                   f"Please enter one of: {', '.join(cities)}")
        location = ask("Location (e.g. 'Gomti Nagar' or 'Sector 137'): ", str,
                       lambda v: v in locations[city],
                       f"Unknown location for {city}. Examples: {', '.join(locations[city][:8])}")
        bhk = ask("BHK: ", int, lambda v: v >= 1, "Enter a whole number, 1 or more.")
        area = ask("Area in sq.ft: ", float, lambda v: v > 0, "Enter a number greater than 0.")
        furnishing = ask(f"Furnishing [{DEFAULT_FURNISHING}] ({'/'.join(FURNISHING_VALUES)}): ", str,
                         lambda v: v == '' or v.lower() in FURNISHING_VALUES,
                         f"Enter one of: {', '.join(FURNISHING_VALUES)}").lower() or DEFAULT_FURNISHING

        rent = model.predict(make_frame(city, location, bhk, area, furnishing))[0]
        print(f"\nEstimated rent for {bhk} BHK, {area:g} sq.ft, {furnishing} in {location}, {city}: ₹{rent:,.0f}\n")

        if input("Another prediction? (yes/no): ").strip().lower() != 'yes':
            break


if __name__ == '__main__':
    main()
