"""Refresh killing-test examples for the three best models per instance."""
import argparse
import json
from pathlib import Path

from build_mutant_data import BENCH, ROOT, functions, stats, top_instance_runs


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path, nargs="*")
    args = parser.parse_args()
    configurations = stats.configurations(ROOT.parents[1] / "testbench/output_production/eval")
    for manifest in args.manifest:
        configurations.extend(json.loads(manifest.read_text())["configurations"])
    by_slug = {c["model"].replace("/", "-") + "_" + c["reasoning"]: c for c in configurations}
    rankings = top_instance_runs()
    for index, (instance, selected) in enumerate(rankings.items(), 1):
        path = ROOT / "static/data/mutants" / (instance + ".json")
        data = json.loads(path.read_bytes())
        examples = {}
        for slug, label in selected:
            config = by_slug[slug]
            folder = BENCH / config["base"] / "testgen"
            if config.get("slug"):
                folder /= config["slug"]
            folder = folder / instance / "tests_untar"
            if not folder.is_dir():
                raise FileNotFoundError(folder)
            sources = functions(folder)
            examples[slug] = {
                stats.test_function_name(name): sources.get(stats.test_function_name(name), "")
                for names in data["runs"][slug].values() for name in names
            }
        data["detail_runs"] = selected
        data["functions"] = examples
        path.write_text(json.dumps(data, separators=(",", ":")))
        if index % 10 == 0 or index == len(rankings):
            print(f"step {index}/{len(rankings)}", flush=True)


if __name__ == "__main__":
    main()
