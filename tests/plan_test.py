"""Unit tests for web/js/plan.js constrained Plan Generator."""
from pathlib import Path
import csv
import io
import json
import subprocess

ROOT = Path(__file__).resolve().parent.parent


def run_node(js_body: str) -> dict:
    wrapper = f"""
import * as fs from 'fs';
import * as m from './web/js/model.js';
import * as p from './web/js/plan.js';
const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));
const iv = JSON.parse(fs.readFileSync('web/data/interventions.json', 'utf8'));
const as = JSON.parse(fs.readFileSync('web/data/assumptions.json', 'utf8'));
const graph = m.buildCascadeGraph(casc);
const cat = p.buildInterventionCatalogue(iv, as);
{js_body}
"""
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", wrapper],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def test_catalogue_completeness():
    out = run_node("""
const counts = {};
let missing = 0;
for (const c of cat) {
  counts[c.type] = (counts[c.type] || 0) + 1;
  if (!c.id || !c.name || !Number.isFinite(c.lat) || !Number.isFinite(c.lon) || !c.reach || !c.crew_type || c.cost <= 0 || c.crew_days <= 0) missing++;
}
console.log(JSON.stringify({ total: cat.length, counts, missing }));
""")
    assert out["missing"] == 0
    assert out["counts"]["lake_restoration"] == 41
    assert out["counts"]["bottleneck_clearing"] == 285
    assert out["counts"]["encroachment_removal"] == 7
    assert out["total"] == 333


def test_benchmark_feasibility_and_schedule_invariants():
    out = run_node("""
const t0 = Date.now();
const c = {
  rainMm: 100,
  budgetLakh: 400,
  deadlineDays: 60,
  workDaysPerWeek: 6,
  weatherLossPct: 15,
  crews: { desilting_crew: 2, civil_crew: 2, enforcement_team: 2, lake_contractor: 2 },
};
const plan1 = p.optimisePlan(casc, graph, cat, as, c);
const plan2 = p.optimisePlan(casc, graph, cat, as, c);
const base = p.runBaselines(casc, graph, cat, as, c, { randomRuns: 200, seed: 42 });
const sweep = p.runBudgetSweep(casc, graph, cat, as, c, 10);
const elapsedMs = Date.now() - t0;

const byCrew = {};
for (const a of plan1.actions) {
  byCrew[a.crew] = byCrew[a.crew] || [];
  byCrew[a.crew].push([a.start_day, a.end_day]);
}
let overlapErrors = 0;
for (const list of Object.values(byCrew)) {
  list.sort((x, y) => x[0] - y[0]);
  for (let i = 1; i < list.length; i++) {
    if (list[i][0] < list[i - 1][1]) overlapErrors++;
  }
}

const scheduledById = new Map(plan1.actions.map(a => [a.id, a]));
let leadOrDeadlineViol = 0;
let prereqViol = 0;
for (const a of plan1.actions) {
  const orig = cat.find(x => x.id === a.id);
  if (a.start_day < orig.lead_time_days || a.end_day > 60) leadOrDeadlineViol++;
  if (orig.prerequisite) {
    const pre = scheduledById.get(orig.prerequisite);
    if (!pre || a.start_day < pre.end_day) prereqViol++;
  }
}

console.log(JSON.stringify({
  elapsedMs,
  actionsCount: plan1.actions.length,
  cost: plan1.totalCostLakh,
  avoided1: plan1.overflowAvoidedML,
  avoided2: plan2.overflowAvoidedML,
  sameActions: JSON.stringify(plan1.actions) === JSON.stringify(plan2.actions),
  overlapErrors,
  leadOrDeadlineViol,
  prereqViol,
  botBaseline: base.bottlenecksFirstAvoidedML,
  randBaseline: base.randomMeanAvoidedML,
  sweepLen: sweep.length,
  sweepAvoided: sweep.map(s => s.overflowAvoidedML),
  bindingFactor: plan1.bindingConstraint.factor,
  csv: p.planToCsv(plan1),
}));
""")
    assert out["elapsedMs"] < 3000, f"Too slow: {out['elapsedMs']} ms"
    assert out["actionsCount"] >= 5
    assert 0 < out["cost"] <= 400.0
    assert out["sameActions"] is True and out["avoided1"] == out["avoided2"]
    assert out["overlapErrors"] == 0
    assert out["leadOrDeadlineViol"] == 0
    assert out["prereqViol"] == 0
    assert out["avoided1"] > out["botBaseline"], "Optimiser must beat bottlenecks-first baseline"
    assert out["avoided1"] > out["randBaseline"], "Optimiser must beat mean of 200 random feasible plans"
    assert out["sweepLen"] == 10
    assert out["sweepAvoided"][0] == 0 and out["sweepAvoided"][-1] >= out["avoided1"]

    # Validate CSV exact header & row count
    reader = list(csv.reader(io.StringIO(out["csv"])))
    assert reader[0] == ["rank", "type", "name", "lat", "lon", "reach", "cost", "crew", "start_day", "end_day", "overflow_avoided_ML"]
    assert len(reader) == 1 + out["actionsCount"]


def test_edge_constraints_pin_exclude_and_zero_limits():
    out = run_node("""
const zeroBudget = p.optimisePlan(casc, graph, cat, as, { rainMm: 100, budgetLakh: 0, deadlineDays: 60 });
const zeroLakes = p.optimisePlan(casc, graph, cat, as, {
  rainMm: 100, budgetLakh: 400, deadlineDays: 60,
  crews: { desilting_crew: 2, civil_crew: 2, enforcement_team: 2, lake_contractor: 0 },
});
const basePlan = p.optimisePlan(casc, graph, cat, as, { rainMm: 100, budgetLakh: 400, deadlineDays: 60 });
const exclId = basePlan.actions[0].id;
const afterExcl = p.optimisePlan(casc, graph, cat, as, {
  rainMm: 100, budgetLakh: 400, deadlineDays: 60, excludedIds: [exclId],
});
const smallLake = cat.find(c => c.type === 'lake_restoration' && c.cost < 90 && c.lead_time_days + c.crew_days < 45);
const pinned = p.optimisePlan(casc, graph, cat, as, {
  rainMm: 100, budgetLakh: 400, deadlineDays: 60, pinnedIds: smallLake ? [smallLake.id] : [],
});
const spread = p.optimisePlan(casc, graph, cat, as, {
  rainMm: 100, budgetLakh: 400, deadlineDays: 60, subbasinSpread: true,
});
console.log(JSON.stringify({
  zeroBudgetLen: zeroBudget.actions.length,
  zeroLakesTypes: zeroLakes.actions.filter(a => a.type === 'lake_restoration').length,
  exclStillPresent: afterExcl.actions.some(a => a.id === exclId),
  pinIncluded: smallLake ? pinned.actions.some(a => a.id === smallLake.id) : true,
  spreadSubbasins: Object.values(spread.spendBySubbasin).filter(v => v > 0).length,
}));
""")
    assert out["zeroBudgetLen"] == 0
    assert out["zeroLakesTypes"] == 0
    assert out["exclStillPresent"] is False
    assert out["pinIncluded"] is True
    assert out["spreadSubbasins"] >= 2


if __name__ == "__main__":
    tests = [
        test_catalogue_completeness,
        test_benchmark_feasibility_and_schedule_invariants,
        test_edge_constraints_pin_exclude_and_zero_limits,
    ]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} plan unit tests passed.")
