"""Construct a population consistent with every public fact and a pinned target value."""
from __future__ import annotations

from .solver import Edge, potentials


def construct(num_nodes: int, edges: list[Edge], a: int, b: int, k: int) -> list[int] | None:
    pins = [Edge("pin:upper", a, b, k, "pin", "pin"), Edge("pin:lower", b, a, -k, "pin", "pin")]
    p = potentials(num_nodes, list(edges) + pins)
    if p is None:
        return None
    return [p[i + 1] - p[i] for i in range(num_nodes - 1)]
