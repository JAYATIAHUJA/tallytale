from fractions import Fraction
from math import floor

import pytest

from tallytale.transform import band, publish, round_half_up


def ref_round(x, s):
    return floor(Fraction(x, s) + Fraction(1, 2)) * s


@pytest.mark.parametrize("mode,step", [("nearest5", 5), ("nearest10", 10)])
def test_rounding_0_to_100_and_inverse_bands(mode, step):
    for x in range(0, 101):
        d = publish(mode, x)
        assert d == ref_round(x, step) and d % step == 0
        lo, hi = band(mode, d)
        assert lo <= x <= hi
        # The band is exactly the preimage of the display.
        assert [y for y in range(0, 200) if publish(mode, y) == d] == list(range(lo, hi + 1))


def test_exact_and_ties_and_clipping():
    for x in range(101):
        assert publish("exact", x) == x and band("exact", x) == (x, x)
    assert round_half_up(15, 10) == 20 and round_half_up(14, 10) == 10 and round_half_up(25, 10) == 30
    assert round_half_up(2, 5) == 0 and round_half_up(3, 5) == 5  # 2.5 rounds up from 3
    assert band("nearest10", 0) == (0, 4)  # lower clipped at zero
    assert band("nearest5", 0) == (0, 2)
    assert band("nearest5", 20) == (18, 22) and band("nearest10", 20) == (15, 24)
    assert band("below", 5) == (0, 4)
    assert publish("nearest10", 43775479) == 43775480 and publish("nearest5", 43775479) == 43775480

def test_verifier_rounding_matches_fraction_reference():
    from tallytale.verify import _shown
    xs = list(range(0, 2001)) + [999_999_995, 999_999_999, 1_000_000_000, 43_775_479, 43_775_484, 43_775_485]
    for mode, step in (("nearest5", 5), ("nearest10", 10)):
        for x in xs:
            assert _shown(mode, x) == ref_round(x, step)
