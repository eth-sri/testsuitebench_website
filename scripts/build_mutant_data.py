"""Export canonical mutant metadata and scored outcomes; run with testbench's venv."""
import ast
import csv
import importlib.util
import json
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BENCH = ROOT.parent / 'testbench'
CACHE = Path.home() / '.cache/huggingface/hub/datasets--eth-sri--tsb-mutants/snapshots'
STORE = CACHE / '5224e73a86c0ab9b17a1190417149687526957dc'
spec = importlib.util.spec_from_file_location('stats', BENCH / 'scripts/eval/export_website_stats.py')
stats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stats)
def top_instance_runs():
    rankings = {}
    for path in sorted((ROOT / 'data').glob('*.csv')):
        for row in csv.DictReader(path.open()):
            rankings.setdefault(row['instance_id'], []).append(
                (float(row['testgen_mutation_score_pct']), path.stem, row['model_label']))
    return {
        instance: [(slug, label) for score, slug, label in
                   sorted(rows, key=lambda row: (-row[0], row[1]))[:3]]
        for instance, rows in rankings.items()
    }

@lru_cache(maxsize=1024)
def reference_functions(path):
    source = path.read_text()
    result = {}
    def visit(nodes, prefix=''):
        for node in nodes:
            if isinstance(node, ast.ClassDef):
                visit(node.body, prefix + node.name + '.')
            elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                start = min([node.lineno] + [d.lineno for d in node.decorator_list])
                result[prefix + node.name] = '\n'.join(source.splitlines()[start-1:node.end_lineno])
    visit(ast.parse(source).body)
    return result


def targeted_test_source(instance, target):
    branch, separator, name = (target or '').partition('/')
    if not separator:
        return ''
    parts = stats.test_function_name(name).split('.')
    root = BENCH / 'extracted-tests' / instance / branch
    roots = [root, root / 'eval'] if parts[0] == 'eval' else [root / 'eval', root]
    for base in roots:
        for index in range(len(parts) - 1, 0, -1):
            path = base.joinpath(*parts[:index]).with_suffix('.py')
            if path.is_file():
                code = reference_functions(path).get('.'.join(parts[index:]), '')
                if code:
                    return code
    return ''


def functions(folder):
    result = {}
    for p in folder.rglob('*.py'):
        try:
            source = p.read_text()
            tree = ast.parse(source)
        except (OSError, SyntaxError, UnicodeError):
            continue
        module = '.'.join(p.relative_to(folder).with_suffix('').parts)
        def visit(nodes, prefix):
            for node in nodes:
                if isinstance(node, ast.ClassDef):
                    visit(node.body, prefix + node.name + '.')
                elif isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                    start = min([node.lineno] + [d.lineno for d in node.decorator_list])
                    code = '\n'.join(source.splitlines()[start-1:node.end_lineno])
                    result[prefix + node.name] = code
                    if prefix.startswith('eval.'):
                        result[prefix[5:] + node.name] = code
        visit(tree.body, module + '.')
    return result


def main():
    top_runs = top_instance_runs()
    configurations = stats.configurations(ROOT.parents[1] / 'testbench/output_production/eval')
    instances = {}
    for index, config in enumerate(configurations):
        print(f'step {index}/{len(configurations)}: {config["model"]} {config["reasoning"]}', flush=True)
        slug = config['model'].replace('/', '-') + '_' + config['reasoning']
        csv_path = ROOT / 'data' / (slug + '.csv')
        if not csv_path.exists():
            continue
        for row in csv.DictReader(csv_path.open()):
            instance = row['instance_id']
            folder = Path(config['base']) / 'testgen'
            if config.get('slug'):
                folder /= config['slug']
            folder /= instance
            path = folder / (instance + '.test_eval.json')
            if not path.exists():
                continue
            d = json.loads(path.read_bytes()) if path.stat().st_size < 100_000_000 else stats.compact_result(path)
            trials = [t for t in (d['ground_truth_trials'] or [b for b in d['binary_results'] if b['role'] == 'ground_truth']) if not t.get('error_code') and t['test_results']]
            passing = set.intersection(*[{t['name'] for t in trial['test_results'] if t['status'] == 'passed'} for trial in trials]) if trials else set()
            if d.get('error_code') or len(trials) != 3:
                passing = set()
            skipped_path = BENCH / 'ground_truth/skipped-mutants' / (instance + '.json')
            skipped = {m['id'] for m in json.loads(skipped_path.read_text())['skipped_mutants']} if skipped_path.exists() else set()
            outcomes = {}
            for b in d['binary_results']:
                if b['role'] != 'candidate' or b['binary_id'] in skipped:
                    continue
                statuses = {t['name']: t['status'] for t in b['test_results']}
                outcomes[b['binary_id']] = sorted(n for n in passing if stats.matrix_status(statuses, n) in ('failure', 'failed', 'error')) if not b.get('error_code') else []
            score = 100 * sum(bool(v) for v in outcomes.values()) / len(outcomes) if outcomes else None
            if score is None or abs(score - float(row['testgen_mutation_score_pct'])) > .0001:
                raise ValueError(f'Score mismatch: {slug} {instance}: {score}')
            item = instances.setdefault(instance, {'runs': {}, 'functions': {}})
            item['runs'][slug] = outcomes
            if slug in dict(top_runs[instance]):
                funcs = functions(folder / 'tests_untar')
                item['functions'][slug] = {stats.test_function_name(name): funcs.get(stats.test_function_name(name), '') for names in outcomes.values() for name in (names or [])}
    out = ROOT / 'static/data/mutants'
    out.mkdir(parents=True, exist_ok=True)
    for instance, item in instances.items():
        item['detail_runs'] = top_runs[instance]
        source = STORE / instance
        manifest = json.loads((source / 'mutants.json').read_text())
        item['mutants'] = manifest['mutants']
        for mutant in item['mutants']:
            mutant['target_test_source'] = targeted_test_source(instance, mutant.get('target_test'))
        item['revision'] = STORE.name
        item['spec'] = (BENCH / 'ground_truth/spec' / instance / 'spec.md').read_text()
        sources = json.loads((source / 'sources.json').read_text()) if (source / 'sources.json').exists() else {}
        item['overlays'] = sources.get('overlays', {})
        item['originals'] = {}
        implementation = BENCH / 'ground_truth/implementation' / instance
        if not implementation.is_dir():
            raise FileNotFoundError(f'Reference implementation unavailable: {implementation}')
        for files in item['overlays'].values():
            for name in files:
                p = implementation / name
                # null explicitly marks a file added by the mutant; an absent
                # key remains an error in the viewer.
                item['originals'][name] = p.read_text(errors='replace') if p.is_file() else None
        (out / (instance + '.json')).write_text(json.dumps(item, separators=(',', ':')))
        summary = {'spec': item['spec'], 'mutants': [{'id': m['id']} for m in item['mutants']],
                   'runs': {slug: {mid: bool(names) for mid, names in outcomes.items()} for slug, outcomes in item['runs'].items()}}
        (out / (instance + '.results.json')).write_text(json.dumps(summary, separators=(',', ':')))
    print(f'Exported {len(instances)} instances')

if __name__ == '__main__':
    main()
