"""Stage 6 verification tests: Retention/recharge candidates schema, safety flags, and plan.js integration."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def test_retention_candidates_schema_and_formulas() -> None:
    path = DATA / "retention_candidates.geojson"
    assert path.exists(), "retention_candidates.geojson missing"
    gj = json.loads(path.read_text(encoding="utf-8"))
    feats = gj.get("features", [])
    meta = gj.get("metadata", {})
    assert len(feats) >= 100, f"Expected >=100 retention candidates, got {len(feats)}"

    ids = set()
    land_types = set()
    suggested_types = set()
    for f in feats:
        p = f["properties"]
        assert p["id"] not in ids
        ids.add(p["id"])
        assert p["open_area_ha"] >= 0.25
        assert p["built_up_frac"] < 0.85
        assert p["slope_deg"] <= 5.0
        assert p["dist_to_deficit_m"] <= 500.0
        land_types.add(p["land_type"])
        suggested_types.add(p["suggested_type"])

        # Storage and indicative recharge formula checks
        expected_m3 = round(p["open_area_ha"] * 10000.0 * p["depth_m"], 1)
        assert abs(p["storage_m3"] - expected_m3) <= 1.5, f"Storage mismatch on {p['id']}: {p['storage_m3']} vs {expected_m3}"
        expected_rch = round(p["storage_m3"] * 0.25 * 12.0, 1)
        assert abs(p["indicative_recharge_m3_yr"] - expected_rch) <= 5.0

        flags_txt = " | ".join(p.get("safety_flags", [])).lower()
        assert "clean stormwater" in flags_txt
        assert "hydrogeological check" in flags_txt
        if p.get("may_carry_sewage"):
            assert "water quality unknown" in flags_txt

    assert {"lost_lake_bed", "park", "wc_grassland", "wc_bare", "wc_shrub"}.issubset(land_types)
    assert {"detention or retention pond", "recharge well or trench", "bioswale or porous strip"}.issubset(suggested_types)
    assert meta["total_storage_ml"] > 0 and meta["total_indicative_recharge_ml_yr"] > 0

    assump = json.loads((DATA / "assumptions.json").read_text(encoding="utf-8"))
    a_ids = {it["id"] for it in assump["items"]}
    for k in (
        "retention_min_area_ha",
        "retention_max_slope_deg",
        "retention_max_dist_to_deficit_m",
        "retention_pond_depth_m",
        "retention_infiltration_factor",
        "retention_fills_per_year",
    ):
        assert k in a_ids, f"Missing Stage 6 placeholder {k}"
    print("PASS: test_retention_candidates_schema_and_formulas")


def test_plan_and_model_retention_integration() -> None:
    script = """
import * as fs from 'fs';
import * as m from './web/js/model.js';
import * as p from './web/js/plan.js';
const casc = JSON.parse(fs.readFileSync('web/data/cascade.json', 'utf8'));
const iv = JSON.parse(fs.readFileSync('web/data/interventions.json', 'utf8'));
const as = JSON.parse(fs.readFileSync('web/data/assumptions.json', 'utf8'));
const ret = JSON.parse(fs.readFileSync('web/data/retention_candidates.geojson', 'utf8'));
const cap = JSON.parse(fs.readFileSync('web/data/drain_capacity.geojson', 'utf8'));
const g = m.buildCascadeGraph(casc);
const catWithRet = p.buildInterventionCatalogue(iv, as, ret);
const byType = {};
for (const c of catWithRet) byType[c.type] = (byType[c.type] || 0) + 1;

const site = ret.features[0].properties;
const base = m.runWaterBalance(casc, g, { rainMm: 90, assumptions: as, drainCapacityData: cap });
const withSite = m.runWaterBalance(casc, g, {
  rainMm: 90, assumptions: as, drainCapacityData: cap,
  extraRetentionM3ByReach: { [site.reach_id]: site.storage_m3 }
});
const planRes = p.optimisePlan(casc, g, catWithRet.slice(0, 450), as, { rainMm: 100, budgetLakh: 400, deadlineDays: 60 });
console.log(JSON.stringify({
  totalWithRet: catWithRet.length,
  byType,
  baseOv: base.totalOverflowML,
  siteOv: withSite.totalOverflowML,
  planAvoided: planRes.overflowAvoidedML,
  planActions: planRes.actions.length
}));
"""
    proc = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, text=True, check=True)
    res = json.loads(proc.stdout.strip())
    assert res["totalWithRet"] > 333
    assert res["byType"].get("retention_detention", 0) > 0
    assert res["byType"].get("recharge_structure", 0) > 0
    assert res["byType"].get("bioswale_strip", 0) > 0
    assert res["siteOv"] <= res["baseOv"]
    assert res["planActions"] > 0 and res["planAvoided"] > 0
    print("PASS: test_plan_and_model_retention_integration")


if __name__ == "__main__":
    test_retention_candidates_schema_and_formulas()
    test_plan_and_model_retention_integration()
    print("\nAll 2/2 Stage 6 retention tests passed.")
