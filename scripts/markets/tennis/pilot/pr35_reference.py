"""Exact arithmetic for bounded test fixtures. No pilot or PR #35 imports."""
from fractions import Fraction as F
from pathlib import Path
import json


def mean(rows, field):
    return sum(row["weight"] * row[field] for row in rows)


def quantile(rows, field, target):
    cumulative = F(0)
    for row in sorted(rows, key=lambda x: x[field]):
        cumulative += row["weight"]
        if cumulative >= target:
            return row[field]
    raise AssertionError("probabilities do not sum to one")


def numeric(value):
    if isinstance(value, F):
        return int(value) if value.denominator == 1 else float(value)
    if isinstance(value, dict):
        return {key: numeric(item) for key, item in value.items()}
    if isinstance(value, list):
        return [numeric(item) for item in value]
    return value


def lookup(weight, points, prize, expense, uses, cash_low, unsettled=0):
    return dict(weight=F(weight), points=points, prize=prize, expense=expense,
                uses=uses, cashLow=cash_low, pending=unsettled)


def summarize(rows, budget, reserve, initial_uses):
    assert sum(row["weight"] for row in rows) == 1
    for row in rows:
        assert 0 <= row["uses"] <= initial_uses
        row["net"] = row["prize"] - row["expense"]
        row["cash"] = budget + row["net"] - row["pending"]
        row["belowReserve"] = int(row["cashLow"] < reserve)
    result = {k: mean(rows, k) for k in ("points", "prize", "expense", "uses", "cash", "net", "pending")}
    for field in ("cash", "net"):
        for label, p in (("P10", F(1, 10)), ("P90", F(9, 10))):
            result[field + label] = quantile(rows, field, p)
    result.update(reserveBreach=mean(rows, "belowReserve"),
                  worstCash=min(row["cashLow"] for row in rows),
                  totalMass=1, minRemaining=initial_uses - max(row["uses"] for row in rows))
    return result


def walkthroughs():
    early = [lookup("0.25", 0, 0, 200, 0, 3900), lookup("0.45", 0, 1000, 2400, 1, 1700),
             lookup("0.30", 30, 4000, 2400, 1, 1700)]
    preserve = [lookup("0.60", 0, 400, 900, 0, 3200), lookup("0.08", 12, 1600, 1100, 0, 3200),
                lookup("0.16", 12, 2700, 3100, 1, 2600), lookup("0.16", 52, 6100, 3100, 1, 2600)]
    rows_by_case = [
        ("walkthrough-base", 1500, early, preserve),
        ("walkthrough-tight", 2000, [lookup("1", 0, 0, 0, 0, 4100)], preserve),
    ]
    return [dict(id=case_id, target="walkthrough", input=dict(reserve=reserve),
                 expected={plan: dict(summary=summarize(rows, 4100, reserve, 1), paths=rows,
                                      lateAttempt=F("0.40") if plan == "preserve" else 0)
                           for plan, rows in (("early", e), ("preserve", p))})
            for case_id, reserve, e, p in rows_by_case]


def single_event(case_id, week, fixture_id, policy, scenario, budget, reserve, rank,
                 cutoff, payout, points, costs, lag, admission_factor, deep, route="protected",
                 extra=None):
    # One selectable week. Relative rank margin is measured against the supplied cutoff.
    admission = min(F(1), (F(57, 100) + F(32, 100) * F(cutoff - rank, cutoff)) * F(admission_factor))
    deep = F(deep)
    admitted = int(route == "protected")
    weights = (1 - admission, admission * (1 - deep), admission * deep)
    rows = [lookup(w, pts, prize, c, uses, budget - c, prize if week + lag > 6 else 0)
            for w, pts, prize, c, uses in zip(weights, (0, 0, points), (0, *payout), costs, (0, admitted, admitted))]
    overrides = dict(budget=budget, reserve=reserve, uses=1, rests=[w for w in range(1, 7) if w != week])
    overrides.update(extra or {})
    summary = summarize(rows, budget, reserve, 1)
    weekly = [dict(week=w, cash=budget - summary["expense"] + (summary["prize"] if w >= week + lag else 0)
                   if w >= week else budget, points=summary["points"] if w == week else 0,
                   prize=summary["prize"] if w == week else 0, expense=summary["expense"] if w == week else 0,
                   use=summary["uses"] if w == week else 0, remaining=1-summary["uses"] if w >= week else 1)
              for w in range(1, 7)]
    return dict(id=case_id, target="explorer", input=dict(overrides=overrides, policy=policy, scenario=scenario),
                expected=dict(summary=summary, calendar=weekly, branches=rows, selectedWeek=week,
                              selectedFixture=fixture_id, selectedRoute=route, admission=admission))


base = dict(ranking=245, protectedRank=95, uses=3, start="2027-01-04", expiry="2027-02-14",
            budget=8500, reserve=2400, matches=4, streak=2, travel=8, surface="any",
            region="any", tier="any", rests=[3], roundWin=0.35)
cases = walkthroughs() + [
    single_event("week1-exact-reserve", 1, "demo-2", "immediate", "base", 6025, 2400, 95, 125,
                 (3075, 7500), 30, (290, 2900, 3625), 1, "1", ".35", extra={"expiry":"2027-01-10"}),
    single_event("week1-cost-stress", 1, "demo-2", "immediate", "stress", 6025, 2400, 95, 125,
                 (3075, 7500), 30, (363, 3625, 4531), 2, ".75", ".2275", extra={"expiry":"2027-01-10"}),
    single_event("week1-same-week-payment", 1, "demo-2", "immediate", "favorable", 6025, 2400, 95, 125,
                 (3075, 7500), 30, (261, 2610, 3263), 0, "1.1", ".42", extra={"expiry":"2027-01-10"}),
    single_event("week6-unpaid", 6, "demo-12", "preserve", "base", 8500, 2400, 95, 130,
                 (2952, 7200), 32, (275, 2750, 3438), 1, "1", ".35"),
    single_event("week1-expiry-fallback", 1, "demo-1", "immediate", "base", 6025, 2400, 245, 315,
                 (1025, 2500), 15, (96, 960, 1200), 1, "1", ".35", route="ordinary",
                 extra={"expiry":"2027-01-09"}),
    single_event("week1-budget-fallback", 1, "demo-1", "immediate", "base", 6024, 2400, 245, 315,
                 (1025, 2500), 15, (96, 960, 1200), 1, "1", ".35", route="ordinary"),
]

# One token over two weeks. Week 2 is entered only on the week 1 decline branch.
first = F(6468, 10000)
second = F(57, 100) + F(32, 100) * F(50, 145)
deep = F(35, 100)
two_week_rows = [
    lookup(first * (1-deep), 0, 3075, 2900, 1, 7100),
    lookup(first * deep, 30, 7500, 3625, 1, 6375),
    lookup((1-first) * (1-second), 0, 0, 560, 0, 9440),
    lookup((1-first) * second * (1-deep), 0, 2829, 2990, 1, 7010),
    lookup((1-first) * second * deep, 30, 6900, 3665, 1, 6335),
]
cases.append(dict(id="two-week-single-use", target="policy",
                  input=dict(overrides=dict(budget=10000, ranking=4999, uses=1, rests=[3,4,5,6]),
                             policy="immediate", scenario="base"),
                  expected=dict(summary=summarize(two_week_rows, 10000, 2400, 1),
                                branches=two_week_rows, week2ProtectedAttempt=1-first,
                                week1Uses=first, week2Uses=(1-first)*second)))

for case_id, overrides, policy in (
    ("all-unavailable", {"rests":[1,2,3,4,5,6]}, "immediate"),
    ("travel-cap-hold", {"travel":1}, "immediate"),
    ("match-cap-hold", {"matches":2}, "immediate"),
    ("combined-preference-hold", {"surface":"clay","region":"North"}, "immediate"),
    ("zero-uses-no-ordinary-route", {"ranking":4999,"uses":0}, "immediate"),
    ("preserve-no-early-use", {"ranking":4999,"rests":[2,3,4,5,6]}, "preserve"),
    ("hybrid-keeps-last-use", {"ranking":4999,"uses":1,"rests":[2,3,4,5,6]}, "hybrid"),
):
    cases.append(dict(id=case_id, target="hold", input=dict(overrides=overrides, policy=policy),
                      expected=dict(cash=8500, points=0, prize=0, expense=0, uses=0, weeksHeld=6)))

for case_id, overrides, bad in (
    ("missing-protected-rank", {"protectedRank":None}, "protectedRank"),
    ("invalid-expiry-date", {"expiry":"2027-02-30"}, "protected expiry"),
    ("unknown-round-weight", {"roundWin":None}, "deeper-run probability"),
    ("excess-reserve", {"reserve":8501}, "reserve exceeds starting cash"),
):
    cases.append(dict(id=case_id, target="invalid", input=dict(overrides=overrides),
                      expected=dict(actionable=False, badIncludes=bad, resultsAbsent=True)))

for case_id, overrides in (("intake-complete-unverified", {}), ("intake-missing-rank", {"ranking":None})):
    cases.append(dict(id=case_id, target="intake", input=dict(overrides=overrides),
                      expected=dict(actionable=False, weeksHeld=6, alternatives=None, metrics=None, resultsAbsent=True)))

requirements = []
for id_, missing in (
    ("no-effective-regulations", "applicableRuleVersion"),
    ("no-event-timezone-deadline", "datedEntryAndWithdrawalEvidence"),
    ("unreconciled-use-count", "reconciledProtectedUseLedger"),
    ("unverified-personal-expiry", "officialProtectedWindow"),
    ("missing-official-ranking-snapshot", "datedOfficialRanking"),
    ("unknown-debit-mechanics", "applicableEventDebitRule"),
    ("conflicting-evidence", "unresolvedSourceConflict"),
    ("unknown-enum-rejected", "recognizedPreferenceValues"),
    ("out-of-range-horizon-rejected", "supportedCalendarHorizon"),
):
    requirements.append(dict(id=id_, input=dict(missingOrInvalid=missing),
                             expected=dict(actionable=False, recommendations=[], reasonRequired=True)))

if __name__ == "__main__":
    package = dict(schemaVersion="lanova.pr35.validation.v1", currency="USD", absoluteTolerance=1e-8,
                   modes=["walkthrough", "explorer", "policy", "hold", "invalid", "intake"],
                   explorerBaseline=base, cases=cases, integratedGateContract=requirements)
    output = Path(__file__).with_name("pr35-acceptance.json")
    output.write_text(json.dumps(numeric(package), indent=2, allow_nan=False) + "\n", encoding="utf-8")
