"""Audit the requested 40 high-scoring instances using saved evaluations; no executions."""
import collections,csv,json,pathlib,re
import argparse
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--bench',type=pathlib.Path,default=pathlib.Path(__file__).resolve().parents[2]/'testbench')
parser.add_argument('--output',type=pathlib.Path,required=True)
args=parser.parse_args()
ROOT=pathlib.Path(__file__).resolve().parents[1]
BENCH=args.bench.resolve();OUT=args.output.resolve();OUT.mkdir(parents=True,exist_ok=True)
repos='dalance/amber facebookresearch/fasttext nukesor/pueue sigoden/argc multiprocessio/dsq o2sh/onefetch ksxgithub/parallel-disk-usage sayanarijit/xplr abishekvashok/cmatrix pier-cli/pier svenstaro/miniserve cheat/cheat direnv/direnv lh3/seqtk noborus/ov sharkdp/hyperfine trasta298/keifu antonmedv/walk gabotechs/dep-tree jonas/tig blacknon/hwatch jesseduffield/lazygit eradman/entr wintermute-cell/ngrrram yaa110/nomino rs/curlie rochacbruno/marmite go-critic/go-critic chirlu/sox cordx56/rustowl doxygen/doxygen unhappychoice/gittype svenstaro/genact antonmedv/fx burntsushi/xsv elkowar/pipr hairyhenderson/gomplate jarun/nnn nuta/nsh peco/peco'.split()
manifest=json.load(open(BENCH/'output/website_stats_20261207/manifest.json'))
configs={c['model'].replace('/','-')+'_'+c['reasoning']:c for c in manifest['configurations']}
allrows=[];evidence=[]
markers={'resource':['Resource temporarily unavailable','out of pty devices','Too many open files','Cannot fork','cannot fork',"can't start new thread",'failed to create new OS thread'], 'timeout':['TimeoutExpired','TIMEOUT','timed out','TimeoutError'],'nan':['EncounteredNaNError','NaN encountered']}
for idx,repo in enumerate(repos):
 files=list((ROOT/'static/data/mutants').glob(repo.replace('/','__')+'.*.json'));files=[f for f in files if not f.name.endswith('.results.json')];assert len(files)==1,(repo,files)
 f=files[0];data=json.load(open(f));task=f.stem;meta={m['id']:m for m in data['mutants']};stats=[]
 for slug,outcomes in data['runs'].items():
  count=len(outcomes);killed=sum(bool(v) for v in outcomes.values());counter=collections.Counter(t for ts in outcomes.values() for t in ts);top=counter.most_common(1);stats.append((100*killed/count,top[0][1] if top else 0,slug))
 best=max(stats);broad=max(stats,key=lambda x:(x[1]/len(data['runs'][x[2]]),x[0])); selected=[best]+([broad] if best[2]!=broad[2] else [])
 for score,topcount,slug in selected:
  outcomes=data['runs'][slug];counter=collections.Counter(t for ts in outcomes.values() for t in ts);top=counter.most_common(5);names={n for n,_ in top};c=configs[slug];base=pathlib.Path('/local/home/kegashira/project/testbench/output_production/eval')/c['id'] if c['base'].startswith('historical/') else BENCH/c['base'];folder=base/'testgen'
  if c.get('slug'):folder/=c['slug']
  folder/=task; rawpath=folder/(task+'.test_eval.json');d=json.load(open(rawpath));samples={};tags=collections.defaultdict(set);observed_pairs=set()
  for b in d['binary_results']:
   if b['binary_id'] not in outcomes or b.get('error_code'):continue
   killnames=set(outcomes[b['binary_id']])
   for t in b['test_results']:
    if t['name'] not in killnames or t['status'] not in ('failure','failed','error'):continue
    observed_pairs.add((b['binary_id'],t['name']));txt=str(t.get('extra',{}))
    for tag,needles in markers.items():
     if any(x in txt for x in needles):tags[tag].add((b['binary_id'],t['name']))
    if t['name'] in names and t['name'] not in samples:samples[t['name']]={'mutant':b['binary_id'],'target_spec':meta[b['binary_id']].get('target_spec'),'extra':str(t.get('extra',{}))[:6500]}
  expected_pairs={(mid,n)for mid,ns in outcomes.items()for n in ns}
  assert observed_pairs==expected_pairs,(task,slug,'raw evaluation differs from website outcomes')
  def residual(excluded):return sum(any((mid,n) not in excluded for n in ns) for mid,ns in outcomes.items())
  residual_top=sum(any(n!=top[0][0] for n in ns)for ns in outcomes.values()) if top else 0
  covered=set();greedy=[]
  for _ in range(5):
   choices=[(sum(n in ns and mid not in covered for mid,ns in outcomes.items()),n)for n in counter if n not in greedy]
   if not choices:break
   _,name=max(choices);greedy.append(name);covered.update(mid for mid,ns in outcomes.items() if name in ns)
  row=dict(repository=repo,instance=task,selection='best' if slug==best[2] else 'most_concentrated',run=slug,score_pct=score,evaluated=len(outcomes),killed=sum(bool(ns)for ns in outcomes.values()),top_test=top[0][0] if top else '',top_kills=topcount,kills_without_top=residual_top,kills_without_explicit_resources=residual(tags['resource']),kills_without_resources_or_timeouts=residual(tags['resource']|tags['timeout']),top5_union=len(covered),raw_path=str(rawpath))
  allrows.append(row); ev=dict(row,top_tests=top,samples=samples,greedy_tests=greedy,top_target_specs=collections.Counter(meta[mid].get('target_spec','?')for mid,ns in outcomes.items() if top and top[0][0] in ns),functions={n:data['functions'].get(slug,{}).get(re.sub(r'\[.*','',n),'')for n,_ in top},suite_path=str(folder/'tests_untar/eval'));evidence.append(ev)
 print(f'step {idx+1}/{len(repos)} {repo}',flush=True)
 del data,d
with open(OUT/'concentration.csv','w')as f:
 w=csv.DictWriter(f,fieldnames=list(allrows[0]));w.writeheader();w.writerows(allrows)
(OUT/'evidence.json').write_text(json.dumps(evidence,indent=2))
print('DONE',len(allrows),'runs',len(repos),'instances')
