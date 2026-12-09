"""The published JSON Schema and the server's strict validator agree on the examples and on common mistakes."""
import copy
import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from tallytale.service import Workspace
from tallytale.validate import ValidationFailure, validate_case

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = json.loads((ROOT / "schema" / "case.schema.json").read_text(encoding="utf-8"))
VALID = sorted(p for p in (ROOT / "examples").glob("*.json") if not p.name.startswith("invalid"))
schema = Draft202012Validator(SCHEMA)


def test_schema_is_valid_draft_2020_12():
    Draft202012Validator.check_schema(SCHEMA)


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_examples_pass_schema_and_validator(path):
    doc = json.loads(path.read_text(encoding="utf-8"))
    assert list(schema.iter_errors(doc)) == []
    validate_case(doc)


def test_invalid_example_fails_both():
    doc = json.loads((ROOT / "examples" / "invalid-case.json").read_text(encoding="utf-8"))
    assert list(schema.iter_errors(doc))
    with pytest.raises(ValidationFailure) as e:
        validate_case(doc)
    paths = {x["path"] for x in e.value.errors}
    assert "/history/0/display" in paths and "/history/1/id" in paths


BASE = json.loads((ROOT / "examples" / "two-bin.json").read_text(encoding="utf-8"))
MUTATIONS = {
    "unknown top-level field": lambda d: d.update(extra=1),
    "version 2": lambda d: d.update(version=2),
    "boolean revision": lambda d: d.update(revision=True),
    "one bin": lambda d: d["scope"].update(bins=["Only"]),
    "duplicate bins": lambda d: d["scope"].update(bins=["A", "A"]),
    "bad identifier": lambda d: d["scope"].update(id="1bad"),
    "floor below 2": lambda d: d["policy"].update(min_values=1),
    "unknown mode": lambda d: d["policy"].update(allowed_modes=["nearest3"]),
    "no targets": lambda d: d.update(targets=[]),
    "negative display": lambda d: d["history"][0].update(display=-1),
    "nearest10 not a multiple": lambda d: d["history"][0].update(mode="nearest10", display=11),
    "below zero": lambda d: d["history"][0].update(mode="below", display=0),
    "draft below mode": lambda d: d["draft"][0].update(mode="below"),
    "draft missing exact value": lambda d: d["draft"][0].pop("exact_value"),
    "count over limit": lambda d: d["draft"][0].update(exact_value=1_000_000_001),
}


@pytest.mark.parametrize("name", MUTATIONS)
def test_structural_mistakes_rejected_by_both(name):
    d = copy.deepcopy(BASE)
    MUTATIONS[name](d)
    assert list(schema.iter_errors(d)), f"schema accepted: {name}"
    with pytest.raises(ValidationFailure):
        validate_case(d)


def test_validator_is_stricter_than_schema_on_decimal_points():
    # JSON Schema counts 11.0 as an integer; the server rejects it so a float never reaches integer arithmetic.
    d = copy.deepcopy(BASE)
    d["history"][0]["display"] = 11.0
    assert list(schema.iter_errors(d)) == []
    with pytest.raises(ValidationFailure):
        validate_case(d)


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.name)
def test_examples_import_into_relate(path, tmp_path):
    ws = Workspace(tmp_path)
    try:
        c = ws.create_case(json.loads(path.read_text(encoding="utf-8")), {})
        r = ws.preview(c["id"], {"base_revision": c["revision"], "draft": c["drafts"]["default"]})
        assert r["result"]["decision"]
    finally:
        ws.close()


def test_two_bin_example_forces_six(tmp_path):
    ws = Workspace(tmp_path)
    try:
        c = ws.create_case(copy.deepcopy(BASE), {})
        r = ws.preview(c["id"], {"base_revision": 1, "draft": c["drafts"]["default"]})
        t = r["result"]["targets"][0]
        assert r["result"]["decision"] == "EXACT" and t["proposed"]["lower"] == t["proposed"]["upper"] == 6
    finally:
        ws.close()
