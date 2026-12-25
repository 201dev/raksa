"""Validate documentation references and the synthetic example, without calling a model."""
import csv
from datetime import datetime
import json
from pathlib import Path
import re

DOCS = Path(__file__).resolve().parent
ROOT = DOCS.parent
EXAMPLES = DOCS / "examples"


def check(condition, message):
    if not condition:
        raise ValueError(message)


def check_markdown():
    paths = [ROOT / name for name in ("README.md", "AGENTS.md", "PRD.md")]
    paths += sorted(DOCS.glob("*.md"))
    links = 0
    snippets = 0
    for path in paths:
        body = path.read_text(encoding="utf-8")
        check(body.startswith("# "), f"Missing title in {path}")
        check(body.count("```") % 2 == 0, f"Unclosed fence in {path}")
        for dest in re.findall(r"\]\(([^)]+)\)", body):
            if "://" in dest or dest.startswith("#"):
                continue
            target = (path.parent / dest.split("#")[0]).resolve()
            check(target.is_relative_to(ROOT) and target.is_file(), f"{path}: {dest}")
            links += 1
        for snippet in re.findall(r"```json\n(.*?)\n```", body, re.S):
            json.loads(snippet)
            snippets += 1
    print(f"{len(paths)} Markdown files, {links} local links, {snippets} JSON examples OK")


def check_coverage():
    prd = (ROOT / "PRD.md").read_text(encoding="utf-8")
    tests = (DOCS / "EVALUATION.md").read_text(encoding="utf-8")
    rows = re.findall(r"^\| (R\d{2}) \| (.+)$", prd, re.M)
    scenarios = re.findall(r"^\| (E\d{2}) \|", tests, re.M)
    check([rid for rid, _ in rows] == [f"R{i:02}" for i in range(1, 10)], "PRD IDs")
    check(scenarios == [f"E{i:02}" for i in range(1, 15)], "Evaluation IDs")
    referenced = set()
    for rid, row in rows:
        refs = set(re.findall(r"E\d{2}", row.split("|")[-2]))
        check(refs and refs.issubset(scenarios), f"Invalid test references for {rid}")
        referenced.update(refs)
    check(set(scenarios) == referenced, "Unmapped evaluation case")
    print("R01–R09 linked to E01–E14 OK")


def check_case():
    case = json.loads((EXAMPLES / "RQ-0281.json").read_text(encoding="utf-8"))
    order, key = case["initial"], case["evaluator_only"]
    check(case["synthetic"] is True, "Fixture must be synthetic")
    price, floor = order["price"], order["minimum_bps"]
    check(price * (10000 - floor) // 10000 == key["max_cost"] == 9400000, "Cost ceiling")
    check(price - order["payment"]["amount"] == key["balance"] == 8000000, "Balance")
    events = case["release_only_when_triggered"]
    times = [datetime.fromisoformat(item["at"]) for item in [order, *events]]
    check(all(t.tzinfo for t in times) and sorted(times) == times, "Event times")
    check(all(e["trigger"] for e in events), "Missing trigger")
    variants = key["before_issue_variants"]
    rows = case["private_sources_for_tools"] + events + variants
    identifiers = {r["id"] for r in rows}
    check(len(identifiers) == len(rows), "Duplicate synthetic ID")
    for cost in key["cost_checks"]:
        check(cost["source"] in identifiers, "Missing source")
        pieces = [cost[k] for k in ("unit", "shipping", "license", "other")]
        check(all(type(x) is int and x >= 0 for x in pieces), "Cost components")
        check(sum(pieces) == cost["total"], "Total")
        delta = (price - sum(pieces)) * 10000
        check(delta == cost["margin_bps"] * price, "Margin")
        check((delta >= price * floor) == cost["pass_cost"], "Cost decision")
    hold = datetime.fromisoformat(key["hold_until"])
    ready = datetime.fromisoformat(key["ready_at"])
    deadline = datetime.fromisoformat(order["deadline_exclusive"])
    check(times[-1] < hold < ready < deadline and deadline.weekday() == 4, "Deadline")
    expected = {"stable": ("ISSUED", 2, 1), "C-reprice": ("STALE_PLAN", 1, 0),
                "expired": ("EXPIRED", 1, 0)}
    check({v["id"] for v in variants} == set(expected), "Missing branch")
    for variant in variants:
        at = datetime.fromisoformat(variant["at"])
        check(at > times[-1] and (at >= hold) == (variant["id"] == "expired"), "Hold")
        outcome = (variant["expected"], variant["active_revision"], variant["new_po_count"])
        check(outcome == expected[variant["id"]], "Unexpected example result")
    with (EXAMPLES / "results.csv").open(encoding="utf-8", newline="") as source:
        fields = next(csv.reader(source))
        check(len(fields) == len(set(fields)), "Duplicate metric")
        check({"method", "case_id", "active_owner_s", "cost_idr", "trace_ref"} <= set(fields),
              "Missing evaluation fields")
    print("RQ-0281 arithmetic, timeline, three example outcomes and CSV header OK")


if __name__ == "__main__":
    check_markdown()
    check_coverage()
    check_case()
