"""Synthetic employee-survey dataset for the guard demo. Names and scores are invented."""
from __future__ import annotations

from pathlib import Path

from . import guard
from .validate import ValidationFailure

LEDGER = "survey-demo"
MIN_GROUP = 5
OFFICES = ["Paris", "Berlin", "Remote"]
TEAMS = ["Engineering", "Sales", "Support", "Design"]
TENURES = ["Under 1 year", "1-3 years", "3+ years"]

_NAMES = {
    "Paris": ["Marie", "Lucas", "Chloe", "Hugo", "Emma", "Louis", "Lea", "Jules", "Manon", "Arthur", "Ines", "Gabriel"],
    "Berlin": ["Anna", "Felix", "Mia", "Jonas", "Lena", "Paul", "Sofia", "Elias", "Hannah", "Noah", "Clara", "Leon"],
    "Remote": ["Priya", "Sam", "Aiko", "Diego", "Zara", "Omar", "Nina", "Kofi", "Lin", "Mateo", "Ava", "Ravi"],
}


def _people() -> list[dict]:
    out = []
    for oi, office in enumerate(OFFICES):
        for i, name in enumerate(_NAMES[office]):
            team = TEAMS[(i + oi) % 4]
            if office == "Paris":
                tenure = "Under 1 year" if i == 0 else TENURES[1 + i % 2]
            else:
                tenure = TENURES[i % 3]
            score = 1 + (i * 7 + oi * 3) % 5
            if office == "Paris" and i == 0:
                score = 1
            out.append({"id": f"e{oi * 12 + i + 1:02d}", "name": name, "office": office, "team": team, "tenure": tenure, "score": score})
    return out


PEOPLE = _people()
BY_ID = {p["id"]: p for p in PEOPLE}
TENURE_FILTERS = ["Any", "Under 1 year", "1 year or more", "1-3 years", "3+ years"]


def reset(wdir: Path) -> dict:
    guard.create_ledger(wdir, {"id": LEDGER, "min_group": MIN_GROUP, "title": "Engagement survey dashboard (synthetic)", "replace": True})
    return info()


def info() -> dict:
    return {"ledger": LEDGER, "min_group": MIN_GROUP, "people": len(PEOPLE), "offices": ["Any"] + OFFICES, "teams": ["Any"] + TEAMS,
            "tenures": TENURE_FILTERS, "question": "I feel safe raising concerns with my manager (1-5)"}


def _select(office: str, team: str, tenure: str) -> list[dict]:
    def ok(p):
        if office != "Any" and p["office"] != office:
            return False
        if team != "Any" and p["team"] != team:
            return False
        if tenure == "1 year or more":
            return p["tenure"] != "Under 1 year"
        return tenure == "Any" or p["tenure"] == tenure
    return [p for p in PEOPLE if ok(p)]


def _alternatives(wdir: Path, office: str, team: str, tenure: str) -> list[dict]:
    """Broader views (one filter relaxed) that would be allowed right now. Dry runs: nothing is recorded."""
    tries = []
    if tenure != "Any":
        tries.append((office, team, "Any"))
    if team != "Any":
        tries.append((office, "Any", tenure))
    if office != "Any":
        tries.append(("Any", team, tenure))
    out = []
    shown = set(guard._read(Path(wdir) / "guard" / f"{LEDGER}.rl")["groups"])
    for o, t, n in tries:
        group = _select(o, t, n)
        if len(group) < MIN_GROUP or frozenset(p["id"] for p in group) in shown:
            continue
        r = guard.check(wdir, LEDGER, {"members": [p["id"] for p in group], "commit": False})
        if r["allowed"]:
            parts = [x for x in (o if o != "Any" else "", t if t != "Any" else "", n if n != "Any" else "") if x]
            out.append({"office": o, "team": t, "tenure": n, "label": ", ".join(parts) or "Everyone", "size": len(group)})
    return out


def ask(wdir: Path, doc) -> dict:
    if not isinstance(doc, dict):
        raise ValidationFailure("INVALID", [{"path": "/", "message": "must be an object"}])
    office, team, tenure = doc.get("office", "Any"), doc.get("team", "Any"), doc.get("tenure", "Any")
    if office not in ["Any"] + OFFICES or team not in ["Any"] + TEAMS or tenure not in TENURE_FILTERS:
        raise ValidationFailure("INVALID", [{"path": "/", "message": "unknown filter value"}])
    if not (Path(wdir) / "guard" / f"{LEDGER}.rl").exists():
        reset(wdir)
    group = _select(office, team, tenure)
    parts = [x for x in (office if office != "Any" else "", team if team != "Any" else "", tenure if tenure != "Any" else "") if x]
    label = ", ".join(parts) or "Everyone"
    res = guard.check(wdir, LEDGER, {"members": [p["id"] for p in group], "label": label, "commit": True})
    # A per-view threshold alone would show this answer whenever the group has at least MIN_GROUP people.
    res["naive_threshold_would_show"] = len(group) >= MIN_GROUP
    if res["allowed"] and group:
        res["average"] = round(sum(p["score"] for p in group) / len(group), 2)
    res["suggestions"] = [] if res["allowed"] else _alternatives(wdir, office, team, tenure)
    for f in res["exposed"]:
        f["names"] = [BY_ID[m]["name"] + f" ({BY_ID[m]['office']}, {BY_ID[m]['team']}, {BY_ID[m]['tenure']})" if m in BY_ID else m for m in f["members"]]
    return res
