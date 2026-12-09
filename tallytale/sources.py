"""Official source adapters, pinned offline snapshot and opt-in refresh.

Normal launches and tests read only data/official. Network access happens
only through `refresh_sources`, which never overwrites the pinned snapshot."""
from __future__ import annotations

import csv
import hashlib
import io
import json
import re
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from . import PARSER_VERSION

ROOT = Path(__file__).resolve().parent.parent
OFFICIAL = ROOT / "data" / "official"
CENSUS_CSV = "census_2020_table02_resident.csv"
NASA_CSV = "nasa_se_catalog_counts_1501_2000.csv"
MANIFEST = "manifest.json"
NASA_ACK = "Eclipse Predictions by Fred Espenak (NASA's GSFC)"

CENSUS = {
    "publisher": "U.S. Census Bureau",
    "dataset": "2020 Census Apportionment Results",
    "table": "Table 2. Resident Population for the 50 States, the District of Columbia, and Puerto Rico: 2020 Census",
    "canonical_url": "https://www.census.gov/data/tables/2020/dec/2020-apportionment-data.html",
    "direct_url": "https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/apportionment-2020-table02.xlsx",
    "pdf_url": "https://www2.census.gov/programs-surveys/decennial/2020/data/apportionment/apportionment-2020-table02.pdf",
    "observation_date": "2020-04-01",
    "unit": "persons (resident population)",
    "sheet": "Table 2",
    "rights": "Work of the U.S. federal government; generally not subject to U.S. copyright (17 U.S.C. 105). Entrant should confirm before publication.",
    "acknowledgment": "Source: U.S. Census Bureau, 2020 Census Apportionment Results, Table 2. Not endorsed by the Census Bureau.",
}
NASA_PERIODS = ["1501-1600", "1601-1700", "1701-1800", "1801-1900", "1901-2000"]
NASA = {
    "publisher": "NASA Goddard Space Flight Center",
    "dataset": "Five Millennium Catalog of Solar Eclipses",
    "table": "Statistics table on each century page, row 'All Eclipses', column 'Number'",
    "canonical_url": "https://eclipse.gsfc.nasa.gov/SEcat5/SEcatalog.html",
    "unit": "catalogued solar eclipses per century",
    "rights": "NASA content; generally not subject to U.S. copyright. Acknowledgment required by the catalog.",
    "acknowledgment": NASA_ACK,
}

# The 50 states plus DC, in worksheet order (rows 5-55), then Puerto Rico (row 57).
EXPECTED_AREAS = [
    "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware",
    "District of Columbia", "Florida", "Georgia", "Hawaii", "Idaho", "Illinois", "Indiana", "Iowa", "Kansas",
    "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota", "Mississippi",
    "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York",
    "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island",
    "South Carolina", "South Dakota", "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington",
    "West Virginia", "Wisconsin", "Wyoming",
]


class SourceError(Exception):
    pass


def sha256(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def _fetch(url: str, timeout: float = 60) -> tuple[int, str, bytes]:
    req = urllib.request.Request(url, headers={"User-Agent": "tallytale-source-refresh/1.0 (+local)"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.status, r.headers.get("Content-Type", ""), r.read()


def _xlsx_cells(raw: bytes) -> tuple[str, dict[str, str]]:
    ns = {"m": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    tag = "{%s}" % ns["m"]
    z = zipfile.ZipFile(io.BytesIO(raw))
    shared = []
    if "xl/sharedStrings.xml" in z.namelist():
        for si in ET.fromstring(z.read("xl/sharedStrings.xml")).findall("m:si", ns):
            shared.append("".join(t.text or "" for t in si.iter(tag + "t")))
    sheets = [s.attrib["name"] for s in ET.fromstring(z.read("xl/workbook.xml")).iter(tag + "sheet")]
    cells = {}
    for c in ET.fromstring(z.read("xl/worksheets/sheet1.xml")).iter(tag + "c"):
        v = c.find("m:v", ns)
        if c.attrib.get("t") == "s" and v is not None:
            cells[c.attrib["r"]] = shared[int(v.text)]
        elif c.attrib.get("t") == "inlineStr":
            cells[c.attrib["r"]] = "".join(t.text or "" for t in c.iter(tag + "t"))
        elif v is not None:
            cells[c.attrib["r"]] = v.text
    return (sheets[0] if sheets else ""), cells


def _int_cell(cells, ref) -> int:
    v = cells.get(ref)
    if v is None or not re.fullmatch(r"\d+", v.strip()):
        raise SourceError(f"cell {ref} is not a nonnegative integer: {v!r}")
    return int(v)


def parse_census_xlsx(raw: bytes) -> list[dict]:
    sheet, cells = _xlsx_cells(raw)
    if sheet != "Table 2":
        raise SourceError(f"unexpected sheet name {sheet!r}")
    if "AREA" not in (cells.get("A4") or "").upper() or "RESIDENT POPULATION" not in (cells.get("B4") or "").upper():
        raise SourceError("header row 4 does not read AREA / RESIDENT POPULATION")
    rows = []
    for k, name in enumerate(EXPECTED_AREAS):
        r = 5 + k
        if (cells.get(f"A{r}") or "").strip() != name:
            raise SourceError(f"row {r}: expected {name!r}, found {cells.get(f'A{r}')!r}; refusing to shift data")
        rows.append({"area": name.replace(" ", "_"), "row_label": name, "kind": "area", "cell": f"B{r}",
                     "population": _int_cell(cells, f"B{r}")})
    checks = [(56, "TOTAL RESIDENT POPULATION", "total_50_dc", "Total_50_states_and_DC"),
              (57, "Puerto Rico", "area", "Puerto_Rico"),
              (58, "TOTAL RESIDENT POPULATION, INCLUDING PUERTO RICO", "total_with_pr", "Total_including_Puerto_Rico")]
    for r, label, kind, aid in checks:
        found = (cells.get(f"A{r}") or "").strip()
        if not found.upper().startswith(label.upper()):
            raise SourceError(f"row {r}: expected {label!r}, found {found!r}")
        rows.append({"area": aid, "row_label": found, "kind": kind, "cell": f"B{r}", "population": _int_cell(cells, f"B{r}")})
    validate_census(rows)
    return rows


def validate_census(rows: list[dict]) -> None:
    areas = [r for r in rows if r["kind"] == "area"]
    if len(areas) != 52 or len({r["area"] for r in areas}) != 52:
        raise SourceError("expected 52 unique areas")
    if any(not isinstance(r["population"], int) or r["population"] < 0 for r in rows):
        raise SourceError("populations must be nonnegative integers")
    tot = {r["kind"]: r["population"] for r in rows if r["kind"] != "area"}
    s51 = sum(r["population"] for r in areas[:51])
    if s51 != tot.get("total_50_dc"):
        raise SourceError(f"states+DC sum {s51} != published total {tot.get('total_50_dc')}")
    if s51 + areas[51]["population"] != tot.get("total_with_pr"):
        raise SourceError("total including Puerto Rico does not reconcile")


def parse_nasa_html(raw: bytes, period: str) -> int:
    html = raw.decode("latin-1")
    m = re.search(r"<td>\s*All Eclipses\s*</td>\s*<td>[^<]*</td>\s*<td>\s*(\d+)\s*</td>", html)
    if not m:
        raise SourceError(f"{period}: 'All Eclipses' count not found")
    if f"{period.split('-')[0]}" not in html:
        raise SourceError(f"{period}: page does not mention its start year")
    return int(m.group(1))


def nasa_url(period: str) -> str:
    return f"https://eclipse.gsfc.nasa.gov/SEcat5/SE{period}.html"


def _census_csv(rows) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["area", "population", "kind", "cell", "row_label"])
    for r in rows:
        w.writerow([r["area"], r["population"], r["kind"], r["cell"], r["row_label"]])
    return buf.getvalue().encode("utf-8")


def _nasa_csv(rows) -> bytes:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(["period", "all_eclipses", "url", "locator"])
    for r in rows:
        w.writerow([r["period"], r["all_eclipses"], r["url"], r["locator"]])
    return buf.getvalue().encode("utf-8")


def refresh_sources(out_dir: Path | None = None, fetch=_fetch) -> dict:
    """Download, parse and validate both sources into a new folder, then compare
    against the pinned snapshot. Never overwrites data/official."""
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    out = Path(out_dir or OFFICIAL / "refresh" / stamp)
    out.mkdir(parents=True, exist_ok=True)
    accessed = datetime.now(timezone.utc).isoformat(timespec="seconds")
    st, ct, raw = fetch(CENSUS["direct_url"])
    if st != 200 or "spreadsheet" not in ct:
        raise SourceError(f"Census download returned status {st} type {ct!r}")
    crow = parse_census_xlsx(raw)
    ccsv = _census_csv(crow)
    nrows, nraw = [], {}
    for p in NASA_PERIODS:
        st, ct, b = fetch(nasa_url(p))
        if st != 200 or "html" not in ct:
            raise SourceError(f"NASA {p} returned status {st} type {ct!r}")
        nrows.append({"period": p, "all_eclipses": parse_nasa_html(b, p), "url": nasa_url(p),
                      "locator": "Statistics table, row 'All Eclipses', column 'Number'"})
        nraw[p] = sha256(b)
    ncsv = _nasa_csv(nrows)
    (out / CENSUS_CSV).write_bytes(ccsv)
    (out / NASA_CSV).write_bytes(ncsv)
    manifest = {
        "snapshot_version": stamp, "parser_version": PARSER_VERSION,
        "sources": [
            {**CENSUS, "file": CENSUS_CSV, "accessed": accessed, "raw_sha256": sha256(raw), "normalized_sha256": sha256(ccsv),
             "row_count": len(crow), "locator": "sheet 'Table 2', column B, rows 5-58"},
            {**NASA, "file": NASA_CSV, "accessed": accessed, "raw_sha256": nraw, "normalized_sha256": sha256(ncsv),
             "row_count": len(nrows), "pages": {p: nasa_url(p) for p in NASA_PERIODS}},
        ],
    }
    (out / MANIFEST).write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    drift = compare_to_pinned(crow, nrows)
    return {"folder": str(out), "manifest": manifest, "drift": drift}


def compare_to_pinned(census_rows, nasa_rows) -> dict:
    try:
        snap = load_snapshot()
    except SourceError as e:
        return {"pinned": False, "detail": str(e), "differences": []}
    diffs = []
    pc = {r["area"]: r["population"] for r in snap["census"]}
    for r in census_rows:
        if pc.get(r["area"]) != r["population"]:
            diffs.append({"source": "census", "row": r["area"], "pinned": pc.get(r["area"]), "fresh": r["population"]})
    pn = {r["period"]: r["all_eclipses"] for r in snap["nasa"]}
    for r in nasa_rows:
        if pn.get(r["period"]) != r["all_eclipses"]:
            diffs.append({"source": "nasa", "row": r["period"], "pinned": pn.get(r["period"]), "fresh": r["all_eclipses"]})
    return {"pinned": True, "differences": diffs, "matches": not diffs}


def load_snapshot(folder: Path | None = None) -> dict:
    folder = Path(folder or OFFICIAL)
    try:
        manifest = json.loads((folder / MANIFEST).read_text(encoding="utf-8"))
        cb = (folder / CENSUS_CSV).read_bytes()
        nb = (folder / NASA_CSV).read_bytes()
    except FileNotFoundError as e:
        raise SourceError(f"pinned snapshot missing: {e.filename}") from None
    hashes = {s["file"]: s["normalized_sha256"] for s in manifest["sources"]}
    verification = {CENSUS_CSV: sha256(cb) == hashes.get(CENSUS_CSV), NASA_CSV: sha256(nb) == hashes.get(NASA_CSV)}
    census = [{"area": r["area"], "population": int(r["population"]), "kind": r["kind"], "cell": r["cell"], "row_label": r["row_label"]}
              for r in csv.DictReader(io.StringIO(cb.decode("utf-8")))]
    nasa = [{"period": r["period"], "all_eclipses": int(r["all_eclipses"]), "url": r["url"], "locator": r["locator"]}
            for r in csv.DictReader(io.StringIO(nb.decode("utf-8")))]
    validate_census(census)
    if [r["period"] for r in nasa] != NASA_PERIODS or any(r["all_eclipses"] < 0 for r in nasa):
        raise SourceError("NASA snapshot has unexpected periods")
    return {"manifest": manifest, "census": census, "nasa": nasa, "hash_ok": verification}
