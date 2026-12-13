"""Add saved evaluation outcomes using an export_website_stats manifest."""
import argparse
import csv
import json
from pathlib import Path

from build_mutant_data import BENCH, ROOT, stats


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    configurations = json.loads(args.manifest.read_text())["configurations"]
    updates = {}
    for config in configurations:
        slug = config["model"].replace("/", "-") + "_" + config["reasoning"]
        rows = list(csv.DictReader((ROOT / "data" / (slug + ".csv")).open()))
        for index, row in enumerate(rows, 1):
            instance = row["instance_id"]
            folder = BENCH / config["base"] / "testgen"
            if config.get("slug"):
                folder /= config["slug"]
            path = folder / instance / (instance + ".test_eval.json")
            data = stats.compact_result(path)
            if data is None:
                raise FileNotFoundError(path)
            trials = [
                trial for trial in (
                    data["ground_truth_trials"]
                    or [b for b in data["binary_results"] if b["role"] == "ground_truth"]
                ) if not trial.get("error_code") and trial["test_results"]
            ]
            passing = set.intersection(*[
                {t["name"] for t in trial["test_results"] if t["status"] == "passed"}
                for trial in trials
            ]) if trials else set()
            if data.get("error_code") or len(trials) != 3:
                passing = set()
            skipped_path = BENCH / "ground_truth/skipped-mutants" / (instance + ".json")
            skipped = {
                m["id"] for m in json.loads(skipped_path.read_text())["skipped_mutants"]
            } if skipped_path.exists() else set()
            outcomes = {}
            for binary in data["binary_results"]:
                if binary["role"] != "candidate" or binary["binary_id"] in skipped:
                    continue
                statuses = {t["name"]: t["status"] for t in binary["test_results"]}
                outcomes[binary["binary_id"]] = sorted(
                    name for name in passing
                    if stats.matrix_status(statuses, name) in ("failure", "failed", "error")
                ) if not binary.get("error_code") else []
            score = 100 * sum(bool(names) for names in outcomes.values()) / len(outcomes) if outcomes else None
            if score is None or abs(score - float(row["testgen_mutation_score_pct"])) > .0001:
                raise ValueError(f"Score mismatch: {slug} {instance}: {score}")
            updates.setdefault(instance, {})[slug] = outcomes
            if index % 10 == 0 or index == len(rows):
                print(f"{slug}: step {index}/{len(rows)}", flush=True)

    # Validate every evaluation before changing the browser data.
    for instance, runs in updates.items():
        for suffix, summary in [(".json", False), (".results.json", True)]:
            path = ROOT / "static/data/mutants" / (instance + suffix)
            data = json.loads(path.read_bytes())
            ids = {m["id"] for m in data["mutants"]}
            for slug, outcomes in runs.items():
                if not set(outcomes) <= ids:
                    raise ValueError(f"Unknown mutant IDs: {instance} {slug}")
                data["runs"][slug] = {
                    mid: bool(names) if summary else names
                    for mid, names in outcomes.items()
                }
            path.write_text(json.dumps(data, separators=(",", ":")))
    print(f"Imported {len(configurations)} configurations for {len(updates)} instances", flush=True)


if __name__ == "__main__":
    main()
