"""Unit tests for web/js/model.js water-balance physics and web/data/assumptions.json."""
from pathlib import Path
import json
import subprocess

ROOT = Path(__file__).resolve().parent.parent


def run_node(js_body: str) -> dict:
    wrapper = f"""
import * as fs from 'fs';
import * as m from './web/js/model.js';
const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));
const iv = JSON.parse(fs.readFileSync('web/data/interventions.json', 'utf8'));
const as = JSON.parse(fs.readFileSync('web/data/assumptions.json', 'utf8'));
const graph = m.buildCascadeGraph(casc);
const encroachedReaches = new Set(iv.candidates.filter(c => c.type === 'encroachment_removal').map(c => c.reach));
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


def test_assumptions_schema():
    data = json.loads((ROOT / "web/data/assumptions.json").read_text(encoding="utf-8"))
    items = data.get("items", [])
    assert len(items) >= 25, f"Expected >=25 placeholder items, got {len(items)}"
    for it in items:
        assert {"name", "value", "unit", "note"}.issubset(it.keys()), f"Missing keys in {it}"
        assert "placeholder: replace with BBMP schedule of rates or ward engineer input" in it["note"]


def test_zero_rain_and_monotonicity():
    out = run_node("""
const r0 = m.runWaterBalance(casc, graph, { rainMm: 0, assumptions: as, encroachedReaches });
const r50 = m.runWaterBalance(casc, graph, { rainMm: 50, assumptions: as, encroachedReaches });
const r100 = m.runWaterBalance(casc, graph, { rainMm: 100, assumptions: as, encroachedReaches });
const r150 = m.runWaterBalance(casc, graph, { rainMm: 150, assumptions: as, encroachedReaches });
const maxScore0 = Math.max(...r0.scores.values());
console.log(JSON.stringify({
  r0Runoff: r0.totalRunoffML,
  r0Overflow: r0.totalOverflowML,
  maxScore0,
  runoffs: [r50.totalRunoffML, r100.totalRunoffML, r150.totalRunoffML],
  overflows: [r50.totalOverflowML, r100.totalOverflowML, r150.totalOverflowML],
}));
""")
    assert out["r0Runoff"] == 0 and out["r0Overflow"] == 0 and out["maxScore0"] == 0
    assert out["runoffs"][0] < out["runoffs"][1] < out["runoffs"][2]
    assert out["overflows"][0] < out["overflows"][1] < out["overflows"][2]


def test_interventions_and_blockage_physics():
    out = run_node("""
const base = m.runWaterBalance(casc, graph, { rainMm: 100, assumptions: as, encroachedReaches });
const lakeNode = casc.nodes.find(n => n.lost_lake_ha > 5);
const withLake = m.runWaterBalance(casc, graph, {
  rainMm: 100, assumptions: as, encroachedReaches, restoredIds: new Set([lakeNode.id])
});
const encReach = [...encroachedReaches][0];
const withEnc = m.runWaterBalance(casc, graph, {
  rainMm: 100, assumptions: as, encroachedReaches, encroachClearedIds: new Set([encReach])
});
const bneckNode = casc.nodes.find(n => n.bottlenecks > 0);
const withBneck = m.runWaterBalance(casc, graph, {
  rainMm: 100, assumptions: as, encroachedReaches, clearedIds: new Set([bneckNode.id])
});
const blocked = m.runWaterBalance(casc, graph, {
  rainMm: 100, blockId: bneckNode.id, assumptions: as, encroachedReaches
});

// Check lake never increases downstream overflow
let lakeDownInc = 0;
for (const n of casc.nodes) {
  if (withLake.overflowM3.get(n.id) > base.overflowM3.get(n.id) + 1) lakeDownInc++;
}
console.log(JSON.stringify({
  baseOv: base.totalOverflowML,
  lakeOv: withLake.totalOverflowML,
  lakeStoredDiff: withLake.totalStoredML - base.totalStoredML,
  lakeDownInc,
  encReachOvBefore: base.overflowM3.get(encReach),
  encReachOvAfter: withEnc.overflowM3.get(encReach),
  bneckOvBefore: base.overflowM3.get(bneckNode.id),
  bneckOvAfter: withBneck.overflowM3.get(bneckNode.id),
  blockedCapRatio: blocked.capacityM3.get(bneckNode.id) / base.capacityM3.get(bneckNode.id),
  blockedScore: blocked.scores.get(bneckNode.id),
  baseScore: base.scores.get(bneckNode.id),
}));
""")
    assert out["lakeStoredDiff"] > 0
    assert out["lakeOv"] < out["baseOv"]
    assert out["lakeDownInc"] == 0
    assert out["encReachOvAfter"] <= out["encReachOvBefore"]
    assert out["bneckOvAfter"] <= out["bneckOvBefore"]
    assert out["blockedCapRatio"] < 0.5
    assert out["blockedScore"] >= out["baseScore"]


def test_assumptions_sensitivity():
    out = run_node("""
const aLow = m.runWaterBalance(casc, graph, { rainMm: 100, assumptions: as, encroachedReaches });
const doubled = { ...m.toAssumptionsMap(as), reach_base_capacity_ml_per_km2: 44.0 };
const aHigh = m.runWaterBalance(casc, graph, { rainMm: 100, assumptions: doubled, encroachedReaches });
console.log(JSON.stringify({ lowOv: aLow.totalOverflowML, highOv: aHigh.totalOverflowML }));
""")
    assert out["highOv"] < out["lowOv"]


if __name__ == "__main__":
    tests = [
        test_assumptions_schema,
        test_zero_rain_and_monotonicity,
        test_interventions_and_blockage_physics,
        test_assumptions_sensitivity,
    ]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} model unit tests passed.")
