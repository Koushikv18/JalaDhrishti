"""Stage 4 verification tests: obstruction candidates schema, data gaps, and model penalty."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def run_node_json(expr: str) -> dict:
    script = (
        "import * as m from './web/js/model.js';\n"
        "import fs from 'fs';\n"
        "const casc = JSON.parse(fs.readFileSync('./web/data/cascade.json', 'utf8'));\n"
        "const assump = JSON.parse(fs.readFileSync('./web/data/assumptions.json', 'utf8'));\n"
        "const cap = JSON.parse(fs.readFileSync('./web/data/drain_capacity.geojson', 'utf8'));\n"
        "const g = m.buildCascadeGraph(casc);\n"
        + expr
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def test_obstruction_candidates_schema_and_assumptions() -> None:
    obs_path = DATA / "obstruction_candidates.geojson"
    assert obs_path.exists(), "obstruction_candidates.geojson missing"
    gj = json.loads(obs_path.read_text(encoding="utf-8"))
    feats = gj.get("features", [])
    meta = gj.get("metadata", {})
    assert len(feats) > 50, f"Expected substantial candidates, got {len(feats)}"

    ids = set()
    structures = set()
    flag_types = set()
    for f in feats:
        p = f["properties"]
        assert p["id"] not in ids, f"Duplicate candidate ID: {p['id']}"
        ids.add(p["id"])
        assert p["status"] == "needs field verification"
        assert p["reason"] and isinstance(p["reason"], str)
        assert isinstance(p["evidence"], dict) and len(p["evidence"]) >= 3
        assert p["flag_count"] >= 1 and len(p["flags"]) == p["flag_count"]
        assert "inlet adequacy" in p.get("checklist_gaps", []), "Missing inlet adequacy checklist gap"
        assert p["structure_type"] in ("bridge", "culvert", "crossing, structure unknown", "covered_centreline")
        structures.add(p["structure_type"])
        for fl in p["flags"]:
            flag_types.add(fl)

    assert "crossing, structure unknown" in structures
    assert "bridge" in structures
    assert "within_30m_audited_culvert" in flag_types
    assert "built_up_on_centreline" in flag_types
    assert "on_capacity_deficit_segment" in flag_types
    assert any("inlet adequacy" in s.lower() for s in meta.get("uncomputed_data_gaps", []))

    assump = json.loads((DATA / "assumptions.json").read_text(encoding="utf-8"))
    a_ids = {it["id"]: it for it in assump["items"]}
    for req in (
        "crossing_cluster_radius_m",
        "culvert_audit_radius_m",
        "covered_centreline_min_built_frac",
        "confirmed_obstruction_penalty_pct",
    ):
        assert req in a_ids, f"Missing Stage 4 placeholder {req}"
        assert "placeholder" in a_ids[req]["note"].lower()
    print("PASS: test_obstruction_candidates_schema_and_assumptions")


def test_confirmed_obstruction_model_penalty() -> None:
    obs_gj = json.loads((DATA / "obstruction_candidates.geojson").read_text(encoding="utf-8"))
    sample_reach = next(f["properties"]["reach_id"] for f in obs_gj["features"] if f["properties"].get("reach_id"))

    res = run_node_json(f"""
const base = m.runWaterBalance(casc, g, {{ rainMm: 90, assumptions: assump, drainCapacityData: cap }});
const emptyObs = m.runWaterBalance(casc, g, {{ rainMm: 90, assumptions: assump, drainCapacityData: cap, confirmedObstructionsByReach: {{}} }});
const withObs1 = m.runWaterBalance(casc, g, {{ rainMm: 90, assumptions: assump, drainCapacityData: cap, confirmedObstructionsByReach: {{ "{sample_reach}": 1 }} }});
const withObs3 = m.runWaterBalance(casc, g, {{ rainMm: 90, assumptions: assump, drainCapacityData: cap, confirmedObstructionsByReach: {{ "{sample_reach}": 3 }} }});
console.log(JSON.stringify({{
  baseCap: base.capacityM3.get({sample_reach}),
  emptyCap: emptyObs.capacityM3.get({sample_reach}),
  obs1Cap: withObs1.capacityM3.get({sample_reach}),
  obs3Cap: withObs3.capacityM3.get({sample_reach}),
  baseOv: base.totalOverflowML,
  obs1Ov: withObs1.totalOverflowML,
  obs3Ov: withObs3.totalOverflowML
}}));
""")
    assert abs(res["baseCap"] - res["emptyCap"]) < 1e-9
    assert res["obs1Cap"] < res["baseCap"], f"Expected 1 confirmed obstruction to reduce capacity: {res}"
    assert res["obs3Cap"] <= res["obs1Cap"], f"Expected 3 confirmed obstructions <= 1 capacity: {res}"
    assert res["obs1Ov"] >= res["baseOv"], "Overflow must not decrease when confirmed obstruction is applied"
    assert res["obs3Ov"] >= res["obs1Ov"], "Overflow must stay monotonic with confirmed obstruction count"
    print("PASS: test_confirmed_obstruction_model_penalty")


if __name__ == "__main__":
    test_obstruction_candidates_schema_and_assumptions()
    test_confirmed_obstruction_model_penalty()
    print("\nAll 2/2 Stage 4 obstruction tests passed.")
