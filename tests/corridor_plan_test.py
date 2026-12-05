"""Stage 7 verification tests: Mass balance conservation, roughness travel-time monotonicity, and drain interventions."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_node(js: str) -> dict:
    script = (
        "import * as fs from 'fs';\n"
        "import * as m from './web/js/model.js';\n"
        "import * as p from './web/js/plan.js';\n"
        "const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));\n"
        "const as = JSON.parse(fs.readFileSync('web/data/assumptions.json', 'utf8'));\n"
        "const iv = JSON.parse(fs.readFileSync('web/data/interventions.json', 'utf8'));\n"
        "const cap = JSON.parse(fs.readFileSync('web/data/drain_capacity.geojson', 'utf8'));\n"
        "const health = JSON.parse(fs.readFileSync('web/data/rajakaluve_health.geojson', 'utf8'));\n"
        "const conn = JSON.parse(fs.readFileSync('web/data/connectivity_audit.json', 'utf8'));\n"
        "const obs = JSON.parse(fs.readFileSync('web/data/obstruction_candidates.geojson', 'utf8'));\n"
        "const ret = JSON.parse(fs.readFileSync('web/data/retention_candidates.geojson', 'utf8'));\n"
        "const g = m.buildCascadeGraph(casc);\n"
        + js
    )
    proc = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(proc.stdout.strip())


def test_mass_balance_and_roughness_travel_time() -> None:
    res = run_node("""
const results = [];
for (const rainMm of [0, 40, 90, 180]) {
  const cmp = m.comparePipeVsCorridor(casc, g, { rainMm, assumptions: as, drainCapacityData: cap });
  results.push({
    rainMm,
    pipeOv: cmp.pipe.totalOverflowML,
    corrOv: cmp.corridor.totalOverflowML,
    pipePeak: cmp.pipe.downstreamPeakM3s,
    corrPeak: cmp.corridor.downstreamPeakM3s,
    pipeArr: cmp.pipe.arrivalTimeHours,
    corrArr: cmp.corridor.arrivalTimeHours,
    pipeErr: cmp.pipe.massBalanceErrorML,
    corrErr: cmp.corridor.massBalanceErrorML,
    corrRatioErr: Math.abs(cmp.corridor.sim.massBalance.totalRunoffML - cmp.corridor.sim.massBalance.accountedML),
  });
}

// Roughness monotonicity: increasing n (or de-lining reach) never lowers travel time
const tPipe = m.runWaterBalance(casc, g, { rainMm: 90, corridorMode: 'pipe', assumptions: as }).arrivalTimeHours;
const tMid = m.runWaterBalance(casc, g, { rainMm: 90, roughnessOverride: 0.025, assumptions: as }).arrivalTimeHours;
const tCorr = m.runWaterBalance(casc, g, { rainMm: 90, corridorMode: 'corridor', assumptions: as }).arrivalTimeHours;
const delined = new Set(casc.nodes.map(n => n.id));
const tDelinedPipe = m.runWaterBalance(casc, g, { rainMm: 90, corridorMode: 'pipe', delinedIds: delined, assumptions: as }).arrivalTimeHours;

console.log(JSON.stringify({ results, tPipe, tMid, tCorr, tDelinedPipe }));
""")
    for row in res["results"]:
        assert row["pipeErr"] < 1e-6, f"Mass balance error in pipe mode: {row}"
        assert row["corrErr"] < 1e-6, f"Mass balance error in corridor mode: {row}"
        assert row["corrArr"] >= row["pipeArr"], f"Corridor must not arrive faster than pipe: {row}"
        assert row["pipePeak"] >= row["corrPeak"], f"Corridor must attenuate/not raise peak: {row}"
        assert row["corrOv"] <= row["pipeOv"], f"Corridor overflow must be <= pipe overflow: {row}"
    assert res["tCorr"] > res["tMid"] > res["tPipe"], f"Expected travel time strictly rising with n: {res}"
    assert abs(res["tDelinedPipe"] - res["tCorr"]) < 1e-9, "De-lining lined pipe must restore natural travel time"
    print("PASS: test_mass_balance_and_roughness_travel_time")


def test_drain_level_interventions_and_avoided_share() -> None:
    res = run_node("""
const t0 = Date.now();
const cat = p.buildInterventionCatalogue(iv, as, ret, {
  maxRetentionSites: 80,
  drainBundle: { capacityFC: cap, healthFC: health, connectivityJson: conn, obstructionFC: obs },
  maxPerDrainType: 15,
});
const types = new Set(cat.map(c => c.type));
const plan = p.optimisePlan(casc, g, cat, as, {
  rainMm: 120,
  budgetLakh: 600,
  deadlineDays: 60,
  corridorMode: 'pipe',
  drainCapacityData: cap,
});
console.log(JSON.stringify({
  elapsedMs: Date.now() - t0,
  types: [...types],
  actionsCount: plan.actions.length,
  overflowAvoidedML: plan.overflowAvoidedML,
  avoidedShare: plan.avoidedShare,
  afterBalanceErr: plan.afterSim.massBalance.balanceErrorML,
}));
""")
    req_types = {
        "lake_restoration",
        "drain_desilting",
        "width_restoration",
        "drain_delining",
        "buffer_restoration",
        "link_reconnection",
        "obstruction_removal",
        "retention_detention",
        "recharge_structure",
        "bioswale_strip",
    }
    assert req_types.issubset(set(res["types"])), f"Missing required Stage 7 types: {req_types - set(res['types'])}"
    assert res["overflowAvoidedML"] > 0 and res["actionsCount"] > 0
    sh = res["avoidedShare"]
    pct_sum = round(sh["lakesPct"] + sh["drainsPct"] + sh["retentionPct"], 1)
    assert abs(pct_sum - 100.0) <= 0.3, f"Avoided share percentages must sum to ~100%: {sh}"
    assert res["afterBalanceErr"] < 1e-6, "Mass balance violated after plan interventions"
    print("PASS: test_drain_level_interventions_and_avoided_share")


if __name__ == "__main__":
    test_mass_balance_and_roughness_travel_time()
    test_drain_level_interventions_and_avoided_share()
    print("\nAll 2/2 Stage 7 corridor & drain intervention tests passed.")
