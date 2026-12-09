"""Reporting rules: how a private exact value becomes a public display, and
what interval a reader can infer back from that display."""
from __future__ import annotations

HISTORY_MODES = ("exact", "nearest5", "nearest10", "below")
DRAFT_MODES = ("exact", "nearest5", "nearest10")
STEPS = {"nearest5": 5, "nearest10": 10}
MODE_FINENESS = {"exact": 0, "nearest5": 1, "nearest10": 2}


def round_half_up(x: int, step: int) -> int:
    # Integer-only half-up rounding; never use float round() here.
    return step * ((2 * x + step) // (2 * step))


def publish(mode: str, exact_value: int) -> int:
    if mode == "exact":
        return exact_value
    if mode in STEPS:
        return round_half_up(exact_value, STEPS[mode])
    raise ValueError(f"mode {mode!r} cannot publish a draft")


def band(mode: str, display: int) -> tuple[int, int]:
    """Inclusive [L, U] of true counts consistent with a displayed value."""
    if mode == "exact":
        return display, display
    if mode in STEPS:
        s = STEPS[mode]
        return max(0, display - s // 2), display + (s - 1) // 2
    if mode == "below":
        if display < 1:
            raise ValueError("'below' needs a positive display")
        return 0, display - 1
    raise ValueError(f"unknown mode {mode!r}")


def describe(mode: str, display: int) -> str:
    if mode == "exact":
        return f"exactly {display:,}"
    if mode in STEPS:
        return f"{display:,} rounded to nearest {STEPS[mode]}"
    return f"fewer than {display:,}"
