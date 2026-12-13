"""Calculate score sensitivity from historical kills and measured v2 regressions.

These are conditional projections, not complete v2 suite evaluations.
"""
import collections
import csv
import json
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]
REPORT = ROOT / "analysis/mutant-v2-20261212"
index = json.loads((REPORT / "index.json").read_text())
findings = {r["instance"]: r for r in json.loads((ROOT / "analysis/global-kill-audit-20261212/findings.json").read_text())}
evidence = {r["instance"]: r for r in json.loads((ROOT / "analysis/global-kill-audit-20261212/evidence.json").read_text()) if r["selection"] == "best"}
primary = {
    "nuta__nsh.bdd0702": ("gpt-6.2-sol_medium", "test_startup.test_missing_file_panics"),
    "hairyhenderson__gomplate.05eb3aa": ("gpt-6.2-sol_medium", "test_cli.test_inline_does_not_wait_for_stdin_eof"),
    "pier-cli__pier.5e1bde9": ("claude-opus-5-5_medium", "test_spec7_list.test_slice_panic"),
    "go-critic__go-critic.9aea378": ("claude-opus-5-5_medium", "test_check_cli.test_display_absolute"),
    "cordx56__rustowl.655bc5c": ("claude-opus-5_high", "test_spec16_lsp_initialize.test_workspace_folder_variants_are_tolerated"),
    "rs__curlie.5dfcbb1": ("gpt-5.6-sol_high", "test_dry_run_and_presentation.test_explicit_silent_suppresses_pretty_generated_verbose"),
    "burntsushi__xsv.f430466": ("claude-opus-5_high", "test_spec22_stats.test_stats_excludes_empty_from_mean_by_default"),
    "gabotechs__dep-tree.60a95a2": ("claude-opus-5-5_high", "test_lang_dl.test_absolute_entrypoint_keeps_relative_display"),
}

def canonical(name):
    return name.removeprefix("eval.")

def original_function(name):
    return canonical(name).split("[", 1)[0]

def pure_diff(message, transform):
    """Only ignore a formatting mismatch if all shown +/- content agrees."""
    deleted, added = [], []
    for line in message.splitlines():
        line = line.lstrip()
        if line.startswith("- "):
            deleted.append(transform(line[2:]))
        elif line.startswith("+ "):
            added.append(transform(line[2:]))
    return bool(deleted and added) and deleted == added

def signature_reason(task, extra):
    message = str(extra.get("message", ""))
    text = message + "\n" + str(extra.get("text", ""))
    if task.startswith(("rs__", "burntsushi__")) and any(marker in text for marker in [
        "Resource temporarily unavailable", "out of pty devices", "Too many open files",
        "Cannot fork", "cannot fork", "can't start new thread", "failed to create new OS thread",
    ]):
        return "explicit resource failure"
    if task.startswith("gabotechs") and "FileNotFoundError" in message and "/tmp/pytest-of-root/" in message and "popen-gw" in message:
        return "missing pytest worker temporary directory"
    if task.startswith("cordx") and "failed to download tarball" in text:
        return "managed toolchain download failure"
    if task.startswith("pier") and "panicked at" in message:
        if pure_diff(message, lambda s: re.sub(r"(thread 'main') \(\d+\)", r"\1", s)):
            return "pure panic-format mismatch"
    if task.startswith("go-critic") and "./tmp/" in message:
        if pure_diff(message, lambda s: s.replace("./tmp/", "/tmp/")):
            return "pure absolute-path formatting mismatch"
    return None

passes = collections.defaultdict(lambda: collections.defaultdict(dict))
for task in index:
    receipt = json.loads((REPORT / (task + ".json")).read_text())
    run, function = primary[task]
    for mid, result in receipt["accepted_results"].items():
        if result.get("related_submitted_detector"):
            # The primary failure is legitimate; only the alternate was passed.
            alternate = result["unrelated_submitted_detector"].replace(".py::", ".").replace("::", ".")
            passes[task][run][mid] = [(alternate, True)]
        else:
            assert result["submitted_regression"] == "passed"
            passes[task][run][mid] = [(function, True)]
for result in json.loads((REPORT / "nsh-submitted-detectors.json").read_text()):
    if result.get("reference", {}).get("status") != "passed" or result.get("inactive", {}).get("status") != "passed":
        continue
    for mid, outcome in result["outcomes"].items():
        assert outcome["status"] == "passed"
        # These replays preserve parameter IDs and selected one exact node.
        passes["nuta__nsh.bdd0702"][result["run"]].setdefault(mid, []).append((result["test"], False))

rows, best_rows = [], []
details = {}
for task, item in index.items():
    data = json.loads((ROOT / "static/data/mutants" / (task + ".json")).read_text())
    accepted = set(json.loads((REPORT / (task + ".json")).read_text())["accepted_results"])
    runrows = {}
    adjusted_matrices = {}
    for run, old in data["runs"].items():
        retained = {mid: names for mid, names in old.items() if mid in accepted}
        adjusted = {}
        for mid, names in retained.items():
            confirmed = passes[task][run].get(mid, [])
            adjusted[mid] = [n for n in names if not any(
                original_function(n) == original_function(test) if whole_function else canonical(n) == canonical(test)
                for test, whole_function in confirmed
            )]
        killed = sum(bool(names) for names in adjusted.values())
        missing = len(accepted - retained.keys())
        row = {
            "instance": task, "run": run,
            "old_killed": sum(bool(ns) for ns in old.values()), "old_evaluated": len(old),
            "old_score_pct": 100 * sum(bool(ns) for ns in old.values()) / len(old),
            "v2_accepted": len(accepted), "historical_overlap": len(retained),
            "old_killed_on_overlap": sum(bool(ns) for ns in retained.values()),
            "residual_killed_after_confirmed_passes": killed,
            "conditional_score_pct_on_overlap": 100 * killed / len(retained),
            "missing_historical_results": missing,
            "conditional_full_v2_low_pct": 100 * killed / len(accepted),
            "conditional_full_v2_high_pct": 100 * (killed + missing) / len(accepted),
            "directly_rechecked_kill_pairs_removed": sum(len(retained[m]) - len(adjusted[m]) for m in retained),
            "kind": "substitute measured v2 passes; hold all other historical outcomes unchanged",
        }
        rows.append(row)
        runrows[run] = row
        adjusted_matrices[run] = adjusted
    audited = findings[task]["best_run"]
    row = dict(runrows[audited])
    raw = json.loads(pathlib.Path(evidence[task]["raw_path"]).read_text())
    signatures = {}
    for binary in raw["binary_results"]:
        mid = binary["binary_id"]
        if mid not in accepted or binary.get("error_code"):
            continue
        for test in binary["test_results"]:
            if test["status"] not in ("failure", "failed", "error"):
                continue
            reason = signature_reason(task, test.get("extra", {}))
            if reason:
                signatures[(mid, test["name"])] = reason
    adjusted = adjusted_matrices[audited]
    further = {
        mid: [n for n in names if (mid, n) not in signatures]
        for mid, names in adjusted.items()
    }
    residual = sum(bool(names) for names in further.values())
    row.update(
        signature_sensitivity_killed=residual,
        signature_sensitivity_pct=100 * residual / len(adjusted),
        signature_sensitivity_full_v2_low_pct=100 * residual / len(accepted),
        signature_sensitivity_full_v2_high_pct=100 * (residual + row["missing_historical_results"]) / len(accepted),
        historical_signature_pairs=dict(collections.Counter(signatures.values())),
    )
    best_rows.append(row)
    details[task] = {
        "historical_best_submission": row,
        "all_submissions": runrows,
        "conditional_max_across_submissions_pct_on_overlap": max(r["conditional_score_pct_on_overlap"] for r in runrows.values()),
    }
    print(task, audited, f'old={row["old_score_pct"]:.1f}%', f'confirmed-pass substitution={row["conditional_score_pct_on_overlap"]:.1f}%', f'also discount explicit historical artifacts={row["signature_sensitivity_pct"]:.1f}%', "missing=", row["missing_historical_results"], flush=True)

summary = {
    "status": "offline_conditional_score_sensitivity_not_measured_v2_scores",
    "assumption": "All unrerun submitted test outcomes remain as in v1. No complete v2 submitted suite has been rerun by this analysis.",
    "denominator": "Use accepted v2 mutants that have historical submitted results; report missing historical results separately.",
    "signature_sensitivity_warning": "The broader signature filter is historical attribution only. Those individual test functions were not all rerun; this is neither a bound nor a measured v2 score.",
    "coverage_warning": "No change in this projection can mean insufficient replay coverage or overlapping collateral killers; it does not establish that a suite's score is unaffected.",
    "instances": details,
}
(REPORT / "score-impact.json").write_text(json.dumps(summary, indent=2) + "\n")
with (REPORT / "score-impact-by-submission.csv").open("w") as stream:
    writer = csv.DictWriter(stream, fieldnames=list(rows[0]))
    writer.writeheader()
    writer.writerows(rows)
with (REPORT / "score-impact-historical-best.csv").open("w") as stream:
    writer = csv.DictWriter(stream, fieldnames=list(best_rows[0]))
    writer.writeheader()
    writer.writerows(best_rows)
