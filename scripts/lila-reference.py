#!/usr/bin/env python3
"""
Independent reference for the Lichess accuracy numbers pinned in
src/lib/analysis/lichess-parity.test.ts.

This is a literal, line-by-line port of lila's Scala source, NOT of this app's
TypeScript, so a slip in the port (a wrong sign, a dropped "+1", a mis-built
window, a mis-chosen slice) shows up as a number that disagrees:

  scalachess  core/src/main/scala/eval.scala      Cp.ceiled, WinPercent.fromCentiPawns, winningChances
  scalachess  core/src/main/scala/model.scala     Ply.turn
  scalalib    lila/src/main/scala/Maths.scala     mean, harmonicMean, weightedMean, standardDeviation
  lila        modules/analyse/src/main/AccuracyPercent.scala
                                                  fromWinPercents, gameAccuracy, phaseAccuracies
  lila        modules/analyse/src/test/AccuracyPercentTest.scala
                                                  "phase accuracy uses previous phase eval"

(read at lila master 2f7b7f5 of 2026-12-03.)

Run it to print the PHASE_CASES table that the test file embeds:

    python3 scripts/lila-reference.py

Nothing here is imported by the app or by `npm test`; it only exists so that the
expected numbers in the tests can be re-derived without trusting the TypeScript.
"""

import math

CEILING = 1000  # Cp.CEILING


# -- scalachess: eval.scala ---------------------------------------------------

def ceiled(cp):
    if cp > CEILING:
        return CEILING
    if cp < -CEILING:
        return -CEILING
    return cp


def winning_chances(cp):
    multiplier = -0.00368208
    value = 2 / (1 + math.exp(multiplier * cp)) - 1
    return min(1.0, max(-1.0, value))


def win_percent_from_centipawns(cp):
    return 50 + 50 * winning_chances(ceiled(cp))


# -- scalalib: Maths.scala (plain left folds, like Scala's foldLeft) ----------

def mean(a):
    if not a:
        return None
    total = 0.0
    for x in a:
        total += x
    return total / len(a)


def harmonic_mean(a):
    if not a:
        return None
    acc = 0.0
    for v in a:
        acc += 1 / max(1, v)
    return len(a) / acc


def weighted_mean(a):
    if not a:
        return None
    av = aw = 0.0
    for v, w in a:
        av += v * w
        aw += w
    return av / aw if aw != 0 else None


def standard_deviation(a):
    m = mean(a)
    if m is None:
        return None
    total = 0.0
    for x in a:
        total += math.pow(x - m, 2)
    return math.sqrt(total / len(a))


def squeeze(x, bottom, top):
    return max(min(x, top), bottom)


# -- lila: AccuracyPercent.scala ----------------------------------------------

def accuracy_from_win_percents(before, after):
    if after >= before:
        return 100.0
    win_diff = before - after
    raw = 103.1668100711649 * math.exp(-0.04354415386753951 * win_diff) + -3.166924740191411
    return min(100.0, max(0.0, raw + 1))  # +1: uncertainty bonus


def scala_div(a, b):
    """Int division truncating toward zero, as Scala's `/` on Ints does."""
    q = abs(a) // abs(b)
    return q if (a >= 0) == (b > 0) else -q


def sliding(xs, size):
    """Scala's List.sliding: a short list gives one (short) window, an empty one none."""
    if not xs:
        return []
    if len(xs) <= size:
        return [list(xs)]
    return [xs[i : i + size] for i in range(len(xs) - size + 1)]


def game_accuracy(start_white, cps):
    """`gameAccuracy(startColor, cps)`: None unless BOTH colours have at least one move."""
    all_win_percents = [None if cp is None else win_percent_from_centipawns(cp) for cp in cps]
    window_size = squeeze(scala_div(len(cps) - 1, 10), 2, 8)

    padding = max(0, min(window_size, len(all_win_percents)) - 2)  # List.fill(n <= 0) is empty
    windows = [all_win_percents[:window_size] for _ in range(padding)] + sliding(all_win_percents, window_size)

    def weight_of(window):
        if any(wp is None for wp in window):  # `.sequence`
            return None
        deviation = standard_deviation(window)
        return 0.0 if deviation is None else squeeze(deviation, 0.5, 12)

    weights = [weight_of(w) for w in windows]

    weighted_accuracies = []  # (Option[(accuracy, weight)], colour is white)
    for i, (pair, weight) in enumerate(zip(sliding(all_win_percents, 2), weights)):
        if len(pair) != 2:  # `case ((List(prev, next), weight), i)`
            continue
        white = (i % 2 == 0) == start_white
        prev, nxt = pair
        if prev is None or nxt is None or weight is None:
            weighted = None
        else:
            accuracy = accuracy_from_win_percents(prev, nxt) if white else accuracy_from_win_percents(nxt, prev)
            weighted = (accuracy, weight)
        weighted_accuracies.append((weighted, white))

    def color_accuracy(white):
        own = [w for w, c in weighted_accuracies if w is not None and c == white]
        weighted = weighted_mean(own)
        if weighted is None:
            return None
        harmonic = harmonic_mean([accuracy for accuracy, _ in own])
        if harmonic is None:
            return None
        return (weighted + harmonic) / 2

    white_accuracy, black_accuracy = color_accuracy(True), color_accuracy(False)
    if white_accuracy is None or black_accuracy is None:
        return None
    return white_accuracy, black_accuracy


PHASE_NAMES = ["opening", "middlegame", "endgame"]


def phase_accuracies(middle, end, infos):
    """
    `phaseAccuracies(div, analysis)`. `infos` is `analysis.infosWithInitial` as (ply, cp) pairs,
    the start position first. Returns {phase: (white, black)} for the phases Lichess has a value for.
    """
    if middle is None:  # div.middle.so
        return {}

    def phase_of(ply):
        if ply < middle:
            return "opening"
        if end is not None and end <= ply:
            return "endgame"
        return "middlegame"

    result = {}
    for phase in PHASE_NAMES:
        slice_ = [(ply, cp) for ply, cp in infos if phase_of(ply) == phase or phase_of(ply + 1) == phase]
        if not slice_:  # slice.headOption.so
            continue
        before_ply = slice_[0][0]
        start_white = before_ply % 2 == 0  # Ply.turn
        accuracy = game_accuracy(start_white, [cp for _, cp in slice_])
        if accuracy is not None:
            result[phase] = accuracy
    return result


# -- test cases ---------------------------------------------------------------

def minstd(seed):
    """A tiny seeded generator (x -> 48271 * x mod 2^31 - 1), exact in doubles."""
    x = seed
    while True:
        x = (x * 48271) % 2147483647
        yield x


def random_game(seed, moves, blunder_every=9, start=15, drift_from=None, drift=0, cap=1500):
    """White's-perspective centipawns of every position (start first): quiet wobble plus periodic blunders."""
    rng = minstd(seed)
    cps = [start]
    for k in range(moves):
        step = (next(rng) % 121) - 60
        if drift_from is not None and k >= drift_from:
            step += drift
        if (k + 1) % blunder_every == 0:
            swing = 150 + (next(rng) % 450)
            step = -swing if k % 2 == 0 else swing  # against whoever is moving: White moves on even k
        cps.append(max(-cap, min(cap, cps[-1] + step)))
    return cps


CASES = [
    # (name, white-POV cps of every position, start ply, middle, end)
    # lila's own test: scores after the moves [15, 900, 0, 0] behind the legacy +15 start.
    ("lila test: phase accuracy uses previous phase eval", [15, 15, 900, 0, 0], 0, 3, None),
    ("nine moves, three short phases", random_game(11, 9, blunder_every=4), 0, 3, 7),
    ("a hundred moves, three phases", random_game(23, 100, drift_from=55, drift=35), 0, 24, 70),
    ("a long game, windows capped at 8", random_game(37, 190, blunder_every=11, drift_from=100, drift=-20), 0, 40, 95),
    ("sixty moves, no endgame", random_game(41, 60), 0, 18, None),
    ("an endgame of a single ply, scores past the cap", random_game(53, 44, blunder_every=6), 0, 10, 44),
    ("an endgame of just two plies", random_game(59, 30, blunder_every=10), 0, 9, 29),
    ("only one move in the opening", random_game(61, 30), 0, 2, 20),
    ("a game that never leaves the opening", random_game(67, 40), 0, None, None),
    ("an endgame mark without a middlegame", random_game(71, 40), 0, None, 25),
    ("middlegame from the first position", random_game(73, 40), 0, 0, 30),
]


def main():
    print("// Generated by scripts/lila-reference.py (a literal port of lila's Scala): do not edit by hand.")
    print("const PHASE_CASES: PhaseCase[] = [")
    for name, cps, start_ply, middle, end in CASES:
        infos = [(start_ply + i, cp) for i, cp in enumerate(cps)]
        got = phase_accuracies(middle, end, infos)
        print("  {")
        print(f'    name: "{name}",')
        print(f"    cps: [{', '.join(str(c) for c in cps)}],")
        print(f"    middle: {'null' if middle is None else middle},")
        print(f"    end: {'null' if end is None else end},")
        print("    expected: {")
        for phase in PHASE_NAMES:
            if phase in got:
                white, black = got[phase]
                print(f"      {phase}: {{ white: {white!r}, black: {black!r} }},")
            else:
                print(f"      {phase}: null,")
        print("    },")
        print("  },")
    print("];")


if __name__ == "__main__":
    main()
