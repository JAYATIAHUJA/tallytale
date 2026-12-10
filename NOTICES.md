# Notices

## Data

### U.S. Census Bureau, 2020 Census Apportionment Results, Table 2

- Table: "Resident Population for the 50 States, the District of Columbia, and Puerto Rico: 2020 Census"
- Page: https://www.census.gov/data/tables/2020/dec/2020-apportionment-data.html
- File: https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/apportionment-2020-table02.xlsx (sheet "Table 2", column B, rows 5–58)
- Accessed 2026-12-09T07:20:20Z. Raw SHA-256 `70346bd7bb2019b48e7da57dcfc9ebdcbfcafdbec7650a5dd1d9638b1968a9e9`; normalized CSV in `data/official/census_2020_table02_resident.csv`, hashes in `data/official/manifest.json`.
- Work of the U.S. federal government; generally not subject to U.S. copyright (17 U.S.C. 105).
- Source: U.S. Census Bureau, 2020 Census Apportionment Results, Table 2. The Census Bureau does not endorse this project. The Puerto Rico "reconstruction" in the app is a blind benchmark with deliberately limited inputs; the Census Bureau publishes that value itself.

### NASA Goddard Space Flight Center, Five Millennium Catalog of Solar Eclipses

- Catalog: https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html; century pages SE1501-1600 through SE1901-2000, statistics table, row "All Eclipses".
- Accessed 2026-12-09T07:20:20Z; normalized CSV in `data/official/nasa_se_catalog_counts_1501_2000.csv` with per-page hashes in the manifest.
- **Eclipse Predictions by Fred Espenak (NASA's GSFC)**
- NASA does not endorse this project.

### Synthetic data

The survey, five-bin, two-bin and performance fixtures are invented and labelled "Synthetic test". They describe no real people.

## Third-party software

Runtime (Python, pinned with hashes in `requirements.lock`):

| Package | Version | License |
|---|---|---|
| relate-db | 1.6.0 | Apache-2.0 |
| fastapi | 0.166.0 | MIT |
| starlette | 1.10.0 | BSD-3-Clause |
| uvicorn | 0.56.0 | BSD-3-Clause |
| pydantic / pydantic-core | 2.14.4 / 2.50.5 | MIT |
| httpx / httpcore | 0.29.0 / 1.0.9 | BSD-3-Clause |
| anyio, h11, annotated-doc, annotated-types, typing-extensions, typing-inspection | see lock | MIT / PSF-2.0 |
| idna, click | see lock | BSD-3-Clause |
| certifi | 2026.11.20 | MPL-2.0 |
| opentelemetry-api | 1.46.1 | Apache-2.0 |

Development and test: pytest (MIT), jsonschema (MIT) and their dependencies as listed in `requirements.lock`.

UI (pinned in `web/package-lock.json`): react and react-dom 18.3.1 (MIT), vite 5.4.11 (MIT), @vitejs/plugin-react 4.3.4 (MIT), typescript 5.6.3 (Apache-2.0), @playwright/test 1.65.2 (Apache-2.0). The built UI bundles only React and React DOM. No fonts, icons, analytics or CDN assets are loaded; the wordmark and favicon are original SVG.

Each package's own license file is installed with it (`.venv/Lib/site-packages/*/` and `web/node_modules/*/LICENSE`).
