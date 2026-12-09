"""Immutable case templates. Aggregates are computed here from the pinned
official rows (the analyst's side); the solver only ever sees the aggregates."""
from __future__ import annotations

import copy

from .sources import NASA_ACK, load_snapshot

OFFICIAL = "Official observation"
CALC = "Calculated from official observations"
SIM = "Simulated review"
SYN = "Synthetic test"
COMPLETE_NOTE = ("Benchmark label: history is complete only within this explicitly defined observation set. "
                 "It is not a complete investigation of everything a real reader knows.")

DEMO_POLICY = {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]}


def _census(snap):
    return [r for r in snap["census"] if r["kind"] == "area"]


def census_pr(snap):
    areas = _census(snap)
    tot = {r["kind"]: r for r in snap["census"] if r["kind"] != "area"}
    t51, t52 = tot["total_50_dc"], tot["total_with_pr"]
    doc = {
        "version": 1, "title": "Two official totals",
        "scope": {"id": "census2020-t2", "snapshot": "census2020.T2.resident", "universe": "resident_population",
                  "measure": "persons", "unit": "persons", "bins": [r["area"] for r in areas]},
        "revision": 1, "history_complete": True, "policy": {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact"]},
        "targets": [{"id": "Puerto_Rico", "left": 51, "right": 52}],
        "history": [{"id": "US_TOTAL", "scope": "census2020-t2", "left": 0, "right": 51, "mode": "exact", "display": t51["population"]}],
    }
    meta = {
        "template": "census-pr", "kind": "official", "title": "Two official totals",
        "purpose": "Known-answer drill: infer Puerto Rico's row, which the solver is not given, from two genuine published totals in the same spreadsheet.",
        "data_label": OFFICIAL, "benchmark": "census-pr", "notes": COMPLETE_NOTE,
        "row_meta": {
            "US_TOTAL": {"label": OFFICIAL, "locator": f"Census 2020 Table 2, sheet 'Table 2', cell {t51['cell']} ({t51['row_label']})"},
            "US_PR_TOTAL": {"label": OFFICIAL, "locator": f"Census 2020 Table 2, sheet 'Table 2', cell {t52['cell']} ({t52['row_label']})"},
        },
        "drafts": {"default": [{"id": "US_PR_TOTAL", "scope": "census2020-t2", "left": 0, "right": 52, "mode": "exact",
                                "exact_value": t52["population"]}]},
        "held_out": "Puerto_Rico",
    }
    return doc, meta


def pacific(snap):
    pop = {r["area"]: r["population"] for r in _census(snap)}
    v = [pop["California"], pop["Oregon"], pop["Washington"]]
    A, B, C = sum(v), v[1] + v[2], v[0] + v[1]
    doc = {
        "version": 1, "title": "Pacific live review",
        "scope": {"id": "pacific-3", "snapshot": "census2020.T2.resident", "universe": "resident_population",
                  "measure": "persons", "unit": "persons", "bins": ["California", "Oregon", "Washington"]},
        "revision": 1, "history_complete": True, "policy": copy.deepcopy(DEMO_POLICY),
        "targets": [{"id": "Oregon", "left": 1, "right": 2}],
        "history": [{"id": "A", "scope": "pacific-3", "left": 0, "right": 3, "mode": "exact", "display": A}],
    }
    meta = {
        "template": "pacific", "kind": "simulated", "title": "Pacific live review",
        "purpose": "Two reviewers, one ledger. Real Census counts; the release order and policy are a simulated review.",
        "data_label": f"{CALC}; {SIM}", "benchmark": "pacific", "notes": COMPLETE_NOTE,
        "row_meta": {"A": {"label": f"{CALC} ({SIM})", "locator": "Sum of Table 2 cells B9, B42, B52"},
                     "B": {"label": f"{CALC} ({SIM})", "locator": "Sum of Table 2 cells B42, B52"},
                     "C": {"label": f"{CALC} ({SIM})", "locator": "Sum of Table 2 cells B9, B42"}},
        "drafts": {"default": [{"id": "C", "scope": "pacific-3", "left": 0, "right": 2, "mode": "exact", "exact_value": C}],
                   "second_reviewer": [{"id": "B", "scope": "pacific-3", "left": 1, "right": 3, "mode": "exact", "exact_value": B}]},
    }
    return doc, meta


def nasa(snap):
    c = [r["all_eclipses"] for r in snap["nasa"]]
    s = lambda i, j: sum(c[i:j])  # noqa: E731
    bins = ["C1501_1600", "C1601_1700", "C1701_1800", "C1801_1900", "C1901_2000"]
    doc = {
        "version": 1, "title": "Five centuries of eclipses",
        "scope": {"id": "se-centuries", "snapshot": "nasa.SEcat5", "universe": "catalogued_solar_eclipses",
                  "measure": "eclipses", "unit": "eclipses", "bins": bins},
        "revision": 1, "history_complete": True, "policy": copy.deepcopy(DEMO_POLICY),
        "targets": [{"id": "C1701_1800", "left": 2, "right": 3}],
        "history": [
            {"id": "R", "scope": "se-centuries", "left": 2, "right": 5, "mode": "exact", "display": s(2, 5)},
            {"id": "T", "scope": "se-centuries", "left": 0, "right": 5, "mode": "exact", "display": s(0, 5)},
            {"id": "F", "scope": "se-centuries", "left": 0, "right": 4, "mode": "exact", "display": s(0, 4)},
        ],
    }
    loc = "Sum of 'All Eclipses' counts, SEcat5 pages " 
    meta = {
        "template": "nasa", "kind": "simulated", "title": "Five centuries of eclipses",
        "purpose": "The same solver on official NASA eclipse counts (not population data). " + NASA_ACK,
        "data_label": f"{CALC}; {SIM}", "benchmark": "nasa", "notes": COMPLETE_NOTE + " " + NASA_ACK,
        "row_meta": {"R": {"label": CALC, "locator": loc + "1701-2000"}, "T": {"label": CALC, "locator": loc + "1501-2000"},
                     "F": {"label": CALC, "locator": loc + "1501-1900"}, "B": {"label": CALC, "locator": loc + "1601-1900"},
                     "C": {"label": CALC, "locator": loc + "1601-1800"}},
        "drafts": {"default": [{"id": "B", "scope": "se-centuries", "left": 1, "right": 4, "mode": "exact", "exact_value": s(1, 4)},
                               {"id": "C", "scope": "se-centuries", "left": 1, "right": 3, "mode": "exact", "exact_value": s(1, 3)}]},
        "second_target": {"id": "C1601_1700", "left": 1, "right": 2},
    }
    return doc, meta


def survey_tutorial(_snap=None):
    doc = {
        "version": 1, "title": "Synthetic survey tutorial",
        "scope": {"id": "survey-3", "snapshot": "S01", "universe": "eligible", "measure": "positive", "unit": "responses",
                  "bins": ["West", "Middle", "East"]},
        "revision": 1, "history_complete": True, "policy": copy.deepcopy(DEMO_POLICY),
        "targets": [{"id": "Middle", "left": 1, "right": 2}],
        "history": [{"id": "A", "scope": "survey-3", "left": 0, "right": 3, "mode": "exact", "display": 42}],
    }
    meta = {
        "template": "survey", "kind": "synthetic", "title": "Synthetic survey tutorial",
        "purpose": "A tiny invented case for learning the workflow and testing two reviewers.",
        "data_label": SYN, "notes": "Synthetic test data. No real people.",
        "row_meta": {k: {"label": SYN, "locator": "Invented fixture"} for k in ("A", "B", "C")},
        "drafts": {"default": [{"id": "C", "scope": "survey-3", "left": 0, "right": 2, "mode": "exact", "exact_value": 19}],
                   "second_reviewer": [{"id": "B", "scope": "survey-3", "left": 1, "right": 3, "mode": "exact", "exact_value": 25}]},
    }
    return doc, meta


def survey_fixture():
    """The fully specified minimal private case from the brief (revision 2)."""
    return {
        "version": 1,
        "scope": {"id": "survey-3", "snapshot": "S01", "universe": "eligible", "measure": "positive", "unit": "responses",
                  "bins": ["West", "Middle", "East"]},
        "revision": 2, "history_complete": True,
        "policy": {"id": "demo-v1", "min_values": 6, "allowed_modes": ["exact", "nearest5", "nearest10"]},
        "targets": [{"id": "Middle", "left": 1, "right": 2}],
        "history": [{"id": "A", "scope": "survey-3", "left": 0, "right": 3, "mode": "exact", "display": 42},
                    {"id": "B", "scope": "survey-3", "left": 1, "right": 3, "mode": "exact", "display": 25}],
        "draft": [{"id": "C", "scope": "survey-3", "left": 0, "right": 2, "mode": "nearest10", "exact_value": 19}],
    }


def five_bin(_snap=None):
    doc = {
        "version": 1, "title": "Five-bin synthetic fixture",
        "scope": {"id": "town-5", "snapshot": "T01", "universe": "households", "measure": "count", "unit": "households",
                  "bins": ["North", "Arc", "Center", "Park", "South"]},
        "revision": 1, "history_complete": True, "policy": copy.deepcopy(DEMO_POLICY),
        "targets": [{"id": "Center", "left": 2, "right": 3}],
        "history": [{"id": "R", "scope": "town-5", "left": 2, "right": 5, "mode": "exact", "display": 16},
                    {"id": "T", "scope": "town-5", "left": 0, "right": 5, "mode": "exact", "display": 27},
                    {"id": "F", "scope": "town-5", "left": 0, "right": 4, "mode": "exact", "display": 22}],
    }
    meta = {
        "template": "five-bin", "kind": "synthetic", "title": "Five-bin synthetic fixture",
        "purpose": "Independent synthetic acceptance fixture with a five-step proof.",
        "data_label": SYN, "notes": "Synthetic test data.",
        "row_meta": {k: {"label": SYN, "locator": "Invented fixture"} for k in ("R", "T", "F", "B", "C")},
        "drafts": {"default": [{"id": "B", "scope": "town-5", "left": 1, "right": 4, "mode": "exact", "exact_value": 18},
                               {"id": "C", "scope": "town-5", "left": 1, "right": 3, "mode": "exact", "exact_value": 11}]},
        "second_target": {"id": "Arc", "left": 1, "right": 2},
    }
    return doc, meta


TEMPLATES = {"census-pr": census_pr, "pacific": pacific, "nasa": nasa, "survey": survey_tutorial, "five-bin": five_bin}
TEMPLATE_ORDER = ["census-pr", "pacific", "nasa", "survey", "five-bin"]


def build(name: str, snap=None):
    if name not in TEMPLATES:
        raise KeyError(name)
    return TEMPLATES[name](snap or load_snapshot())
