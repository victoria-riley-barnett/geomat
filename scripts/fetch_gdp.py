#!/usr/bin/env python3
"""
fetch_gdp.py — long-run GDP per capita for the countries the atlas shows.

Source: Maddison Project Database (2023), via Our World in Data, gdp_per_capita
in 1990 international dollars. These are estimates from a scholarly series, not
observations: no one measured Austrian output in 1700. The layer is labelled
`estimate` for that reason, and each point carries the year its value belongs to,
which is often not the period's year.

One point per country, placed at its capital. Coverage is deliberately coarse:
ten countries, one value each, so every period in the atlas can be compared with
every other on the same series.

    python3 scripts/fetch_gdp.py

Writes public/data/gdp/<period>.geojson
"""
import csv
import io
import json
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SOURCE = (
    "https://ourworldindata.org/grapher/gdp-per-capita-maddison-project-database.csv"
    "?v=1&csvType=full&useColumnShortNames=true"
)
UA = "geomat-atlas/0.1 (historical border atlas; victoria.022@proton.me)"
OUT_DIR = Path(__file__).parent.parent / "public" / "data" / "gdp"

# The atlas argues about Central Europe, so the series is the polities it shows.
# Coordinates are the capital, which is where the value is conventionally plotted.
COUNTRIES = {
    "GBR": ("United Kingdom", "London", -0.1276, 51.5074),
    "FRA": ("France", "Paris", 2.3522, 48.8566),
    "DEU": ("Germany", "Berlin", 13.4050, 52.5200),
    "ITA": ("Italy", "Rome", 12.4964, 41.9028),
    "ESP": ("Spain", "Madrid", -3.7038, 40.4168),
    "NLD": ("Netherlands", "Amsterdam", 4.9041, 52.3676),
    "BEL": ("Belgium", "Brussels", 4.3517, 50.8503),
    "POL": ("Poland", "Warsaw", 21.0122, 52.2297),
    "AUT": ("Austria", "Vienna", 16.3738, 48.2082),
    "HUN": ("Hungary", "Budapest", 19.0402, 47.4979),
    "CZE": ("Czechia", "Prague", 14.4378, 50.0755),
    "SWE": ("Sweden", "Stockholm", 18.0686, 59.3293),
}

PERIODS = [1450, 1550, 1700, 1800, 1870, 1914, 1938, 1980]
# An estimate is only used if it is this close to the period it stands for.
TOLERANCE = 30


def load_series() -> dict[str, dict[int, float]]:
    request = urllib.request.Request(SOURCE, headers={"User-Agent": UA})
    with urllib.request.urlopen(request) as response:
        text = io.TextIOWrapper(response, encoding="utf-8")
        rows = list(csv.DictReader(text))

    series: dict[str, dict[int, float]] = {}
    for row in rows:
        code = row["code"]
        if code not in COUNTRIES or not row["gdp_per_capita"]:
            continue
        series.setdefault(code, {})[int(row["year"])] = float(row["gdp_per_capita"])
    return series


def nearest(series: dict[int, float], year: int) -> tuple[int, float] | None:
    if not series:
        return None
    source_year = min(series, key=lambda y: abs(y - year))
    return (source_year, series[source_year]) if abs(source_year - year) <= TOLERANCE else None


def main() -> int:
    series = load_series()
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    retrieved = datetime.now(timezone.utc).isoformat(timespec="seconds")
    written = []

    for period in PERIODS:
        features = []
        years_used = set()
        for code, (country, capital, lng, lat) in COUNTRIES.items():
            hit = nearest(series.get(code, {}), period)
            if not hit:
                continue
            source_year, value = hit
            years_used.add(source_year)
            features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lng, lat]},
                    "properties": {
                        "name": capital,
                        "country": country,
                        "iso3": code,
                        "gdp_per_capita": round(value, 1),
                        "source_year": source_year,
                        "source": f"Maddison Project Database 2023, {source_year}",
                    },
                }
            )

        path = OUT_DIR / f"{period}.geojson"
        fc = {
            "type": "FeatureCollection",
            "note": (
                "GDP per capita estimates (1990 int$), nearest observation within "
                f"{TOLERANCE} years of {period}. Not an observation of {period}."
            ),
            "retrieved_at": retrieved,
            "features": features,
        }
        path.write_text(json.dumps(fc, indent=1) + "\n")
        written.append((period, len(features), sorted(years_used)))

    for period, count, years in written:
        if years and years[0] == years[-1]:
            span = str(years[0])
        else:
            span = f"{years[0]}–{years[-1]}"
        print(f"fetch-gdp: {period} ← {count} countries, source years {span}")

    print(f"fetch-gdp: wrote {len(written)} files → public/data/gdp/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
