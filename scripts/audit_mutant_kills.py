"""Flag broad-killing submitted tests; these are audit leads, not proven defects."""
import argparse
import collections
import json
from pathlib import Path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path(__file__).resolve().parents[1] / "static/data/mutants")
    parser.add_argument("--skipped-tests", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    instances = []
    total_runs = 0
    for source in sorted(args.data.glob("*.json")):
        if source.name.endswith(".results.json"):
            continue
        data = json.loads(source.read_text())
        runs = []
        for slug, outcomes in data["runs"].items():
            total_runs += 1
            # Denominator is evaluated mutants, not the full manifest:
            # some runs omit skipped or unavailable candidates.
            count = len(outcomes)
            kills = collections.Counter(test for tests in outcomes.values() for test in set(tests))
            broad = [
                {"test": test, "kills": n, "evaluated": count, "fraction": n / count}
                for test, n in kills.most_common()
                if count and n >= count / 2
            ]
            if broad:
                runs.append({"run": slug, "tests": broad})
        skipped = []
        if args.skipped_tests:
            path = args.skipped_tests / source.name
            if path.exists():
                skipped = [
                    row["name"] for row in json.loads(path.read_text()).get("skipped_tests", [])
                    if any(reason.get("id") == "our_gt_broad_mutant_kill" for reason in row.get("reasons", []))
                ]
        instances.append({
            "instance": source.stem, "manifest_mutants": len(data["mutants"]),
            "broad_killing_runs": runs, "reference_tests_skipped_for_broad_kills": skipped,
        })
    summary = {
        "instances": len(instances),
        "instance_runs": total_runs,
        "instances_with_test_killing_at_least_half": sum(bool(i["broad_killing_runs"]) for i in instances),
        "instances_with_universal_killer": sum(
            any(t["fraction"] == 1 for r in i["broad_killing_runs"] for t in r["tests"])
            for i in instances
        ),
        "instances_with_broad_kill_reference_skips": sum(bool(i["reference_tests_skipped_for_broad_kills"]) for i in instances),
        "broad_kill_reference_skips": sum(len(i["reference_tests_skipped_for_broad_kills"]) for i in instances),
    }
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps({"summary": summary, "instances": instances}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
