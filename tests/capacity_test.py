"""Stage 3 unit tests: hand-computed Manning & Rational checks, monotonicity, ±30% variants, and model.js integration."""
from pathlib import Path
import json
import subprocess
import sys

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))
from build_drain_capacity import manning_q_m3s, rational_q_m3s  # noqa: E402


def run_node(js_body: str) -> dict:
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", js_body],
        cwd=str(ROOT),
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def test_hand_computed_rational_and_manning_units():
    # Hand calculation 1: Rational Q = 0.00278 * C * i * A
    # A = 50 ha, C = 0.85 -> CA = 42.5 ha; rain = 90 mm, duration = 3 h, peak = 1.6 -> i = 48.0 mm/h
    # Q = 0.00278 * 42.5 * 48.0 = 5.6712 m3/s
    py_rat = rational_q_m3s(ca_ha=42.5, rain_mm=90.0, storm_h=3.0, peak_f=1.6)
    assert abs(py_rat - 5.6712) < 1e-4

    # Hand calculation 2: Manning Q = (1/n) * A * R^(2/3) * S^(1/2)
    # Rectangular b=2.0 m, y=1.0 m, z=0 -> A=2.0 m2, P=4.0 m, R=0.5 m; n=0.020 s/m^(1/3), S=0.01 m/m
    # Q = 50 * 2.0 * (0.5^(2/3)) * 0.1 = 6.299605 m3/s
    py_man = manning_q_m3s(b=2.0, y=1.0, z=0.0, n=0.020, slope=0.01, silt_factor=1.0, sewage_pct=0.0)
    assert abs(py_man - 6.299605) < 1e-4

    # Verify JS implementations in web/js/model.js match Python hand calculations identically
    js_out = run_node("""
import { rationalPeakFlowM3s, manningCapacityM3s } from './web/js/model.js';
console.log(JSON.stringify({
  jsRat: rationalPeakFlowM3s({ caHa: 42.5, rainMm: 90, stormDurationH: 3.0, peakingFactor: 1.6 }),
  jsMan: manningCapacityM3s({ widthM: 2.0, depthM: 1.0, sideSlopeZ: 0.0, n: 0.020, slope: 0.01, siltFactor: 1.0, sewageSharePct: 0 }),
}));
""")
    assert abs(js_out["jsRat"] - 5.6712) < 1e-4
    assert abs(js_out["jsMan"] - 6.299605) < 1e-4


def test_monotonicity_sensitivity_and_model_connection():
    out = run_node("""
import * as fs from 'fs';
import {
  manningCapacityM3s, evaluateDrainDeficits, buildCascadeGraph, runWaterBalance
} from './web/js/model.js';

const capFC = JSON.parse(fs.readFileSync('web/data/drain_capacity.geojson', 'utf8'));
const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));
const assump = JSON.parse(fs.readFileSync('web/data/assumptions.json', 'utf8'));
const graph = buildCascadeGraph(casc);

// Slope and cross-section area increase capacity monotonically
const qLowS = manningCapacityM3s({ widthM: 3, depthM: 1.5, sideSlopeZ: 0.5, n: 0.02, slope: 0.001 });
const qHighS = manningCapacityM3s({ widthM: 3, depthM: 1.5, sideSlopeZ: 0.5, n: 0.02, slope: 0.01 });
const qWide = manningCapacityM3s({ widthM: 6, depthM: 1.5, sideSlopeZ: 0.5, n: 0.02, slope: 0.001 });

// Deficit counts and ratios never drop as rainfall rises (40 -> 90 -> 160 mm)
const e40 = evaluateDrainDeficits(capFC, { rainMm: 40, sewageSharePct: 0, assumptions: assump });
const e90 = evaluateDrainDeficits(capFC, { rainMm: 90, sewageSharePct: 0, assumptions: assump });
const e160 = evaluateDrainDeficits(capFC, { rainMm: 160, sewageSharePct: 0, assumptions: assump });
const e90Sew40 = evaluateDrainDeficits(capFC, { rainMm: 90, sewageSharePct: 40, assumptions: assump });

const cntExc = e => e.segments.filter(s => s.exceeds).length;
const cntRob = e => e.segments.filter(s => s.deficit_label === 'robust').length;
let ratioDrop = 0;
for (let i = 0; i < e40.segments.length; i++) {
  if (e90.segments[i].deficit_ratio < e40.segments[i].deficit_ratio - 0.01) ratioDrop++;
  if (e160.segments[i].deficit_ratio < e90.segments[i].deficit_ratio - 0.01) ratioDrop++;
}

// Model reach capacities differ on mapped reaches when drainCapacityData is linked & respond to sewage share
const wbNoCap = runWaterBalance(casc, graph, { rainMm: 100, assumptions: assump });
const wbWithCap0 = runWaterBalance(casc, graph, { rainMm: 100, assumptions: assump, drainCapacityData: capFC, sewageSharePct: 0 });
const wbWithCap40 = runWaterBalance(casc, graph, { rainMm: 100, assumptions: assump, drainCapacityData: capFC, sewageSharePct: 40 });

const mappedReachId = 41350008;
console.log(JSON.stringify({
  slopeOk: qHighS > qLowS,
  areaOk: qWide > qLowS,
  excCounts: [cntExc(e40), cntExc(e90), cntExc(e160)],
  robCounts: [cntRob(e40), cntRob(e90), cntRob(e160)],
  sew90_0: cntExc(e90),
  sew90_40: cntExc(e90Sew40),
  ratioDrop,
  reachCapUnlinked: wbNoCap.capacityM3.get(mappedReachId),
  reachCapLinked0: wbWithCap0.capacityM3.get(mappedReachId),
  reachCapLinked40: wbWithCap40.capacityM3.get(mappedReachId),
  ovLinked0: wbWithCap0.totalOverflowML,
  ovLinked40: wbWithCap40.totalOverflowML,
}));
""")
    assert out["slopeOk"] and out["areaOk"]
    assert out["excCounts"][0] <= out["excCounts"][1] <= out["excCounts"][2]
    assert out["robCounts"][0] <= out["robCounts"][1] <= out["robCounts"][2]
    assert out["sew90_40"] >= out["sew90_0"]
    assert out["ratioDrop"] == 0
    assert out["reachCapLinked0"] != out["reachCapUnlinked"]
    assert abs(out["reachCapLinked40"] / out["reachCapLinked0"] - 0.6) < 0.01
    assert out["ovLinked40"] >= out["ovLinked0"]


if __name__ == "__main__":
    tests = [test_hand_computed_rational_and_manning_units, test_monotonicity_sensitivity_and_model_connection]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} Stage 3 capacity tests passed.")
