# Adding benchmark runs

- Import revision-pinned scores and metadata from the public [Hugging Face index](https://huggingface.co/datasets/Kazuki1450/testsuitebench-trajectories/resolve/main/index.json).
- Follow existing CSV columns and normalize labels to `GPT 6.3 Astra (low)` (upstream may omit parentheses). Run `python3 scripts/build_model_data.py`; update leaderboard rows and ranks using unrounded means.
- Append trajectory metadata; map upstream `testgen_submission_url` to the viewer's `testgen_archive_url`.
- Scores do not populate kill/survive cells. Import saved evaluations with:
  ```bash
  PYTHONPATH=../testbench/src ../testbench/.venv/bin/python -u \
    scripts/import_mutant_outcomes.py ../testbench/output/<export>/manifest.json
  ```
  A full `build_mutant_data.py` rebuild can drop runs absent from its configuration list; reapply the import if needed.
- Refresh example sources with `scripts/refresh_mutant_examples.py` using the same environment and manifest. Examples use the top three models by mutation score for each instance.
- Bump changed data/script cache versions across consuming pages, including mutant JSON's version in `mutantData()`.
- Verify instance coverage, published averages, detailed/summary kill agreement, instance → trace navigation, and kill/survive cells.
