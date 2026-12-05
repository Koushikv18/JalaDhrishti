"""Stage 8 verification tests: Accountability scorecard, Stormwater as a resource, Governance brief, & AI context."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_node(js: str) -> dict:
    script = (
        "import * as fs from 'fs';\n"
        "import * as gov from './web/js/governance.js';\n"
        "import * as adv from './web/js/advisor.js';\n"
        "const registryFC = JSON.parse(fs.readFileSync('web/data/drain_registry.geojson', 'utf8'));\n"
        "const missingDrainsFC = JSON.parse(fs.readFileSync('web/data/missing_roadside_drains.geojson', 'utf8'));\n"
        "const connectivityJson = JSON.parse(fs.readFileSync('web/data/connectivity_audit.json', 'utf8'));\n"
        "const capacityFC = JSON.parse(fs.readFileSync('web/data/drain_capacity.geojson', 'utf8'));\n"
        "const obstructionsFC = JSON.parse(fs.readFileSync('web/data/obstruction_candidates.geojson', 'utf8'));\n"
        "const bufferFC = JSON.parse(fs.readFileSync('web/data/buffer_pressure.geojson', 'utf8'));\n"
        "const retentionFC = JSON.parse(fs.readFileSync('web/data/retention_candidates.geojson', 'utf8'));\n"
        "const bottlenecksFC = JSON.parse(fs.readFileSync('web/data/bottlenecks.geojson', 'utf8'));\n"
        "const wardsFC = JSON.parse(fs.readFileSync('web/data/wards.geojson', 'utf8'));\n"
        + js
    )
    proc = subprocess.run(["node", "--input-type=module", "-e", script], cwd=ROOT, capture_output=True, text=True, check=True)
    return json.loads(proc.stdout.strip())


def test_accountability_scorecard_and_governance_brief() -> None:
    res = run_node("""
const briefEmpty = gov.buildGovernanceBrief({
  registryFC, missingDrainsFC, connectivityJson, capacityFC,
  obstructionsFC, bufferFC, retentionFC, bottlenecksFC, wardsFC,
  maintenanceRecords: [], referenceDate: '2026-12-06'
});
const briefWithLog = gov.buildGovernanceBrief({
  registryFC, missingDrainsFC, connectivityJson, capacityFC,
  obstructionsFC, bufferFC, retentionFC, bottlenecksFC, wardsFC,
  maintenanceRecords: [
    { drain_id: registryFC.features[0].properties.id, date: '2026-11-10', type: 'desilting' },
    { drain_id: registryFC.features[1].properties.id, date: '2024-01-01', type: 'desilting' }, // > 12 months ago!
  ],
  referenceDate: '2026-12-06'
});
const govCtx = adv.buildGovernanceContext(briefEmpty);
const ctxBytes = new TextEncoder().encode(JSON.stringify(govCtx)).length;
console.log(JSON.stringify({
  subbasinRows: briefEmpty.scorecard.rows,
  total: briefEmpty.scorecard.total,
  inspectedAfterLog: briefWithLog.scorecard.total.inspected_12m,
  findings: briefEmpty.findings,
  actionKeys: briefEmpty.recommended_actions.map(a => a.key),
  ctxBytes,
  ctxPoints: govCtx.problem_points.length,
}));
""")
    rows = res["subbasinRows"]
    assert len(rows) == 2
    assert res["total"]["segments"] == 251
    assert res["total"]["owner_assigned_pct"] == 0.0 and "unknown" in res["total"]["owner_status"].lower()
    assert res["total"]["inspected_12m"] == 0 and "unknown" in res["total"]["inspection_status"].lower()
    assert res["inspectedAfterLog"] == 1, "Only the record within the last 12 months should count"

    expected_keys = [
        "stormwater_as_resource",
        "one_asset_database",
        "accountability",
        "inspection_cadence",
        "crossing_design_standards",
        "buffer_enforcement",
    ]
    assert res["actionKeys"] == expected_keys
    assert res["ctxBytes"] <= 6000, f"Governance advisor context exceeds 6 KB: {res['ctxBytes']}"
    assert res["ctxPoints"] == 6
    assert res["findings"]["retention_potential"]["total_storage_ml_placeholder"] > 0
    assert res["findings"]["retention_potential"]["indicative_recharge_ml_yr_placeholder"] > 0
    print("PASS: test_accountability_scorecard_and_governance_brief")


if __name__ == "__main__":
    test_accountability_scorecard_and_governance_brief()
    print("\nAll 1/1 Stage 8 governance tests passed.")
