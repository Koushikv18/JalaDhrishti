"""Stage 5 verification tests: Maintenance priority determinism, criticality monotonicity, and logbook I/O."""
import json
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def run_node_json(body: str) -> dict:
    script = (
        "import * as m from './web/js/model.js';\n"
        "import * as maint from './web/js/maintenance.js';\n"
        "import fs from 'fs';\n"
        "const casc = JSON.parse(fs.readFileSync('./web/data/cascade.json', 'utf8'));\n"
        "const assump = JSON.parse(fs.readFileSync('./web/data/assumptions.json', 'utf8'));\n"
        "const cap = JSON.parse(fs.readFileSync('./web/data/drain_capacity.geojson', 'utf8'));\n"
        "const reg = JSON.parse(fs.readFileSync('./web/data/drain_registry.geojson', 'utf8'));\n"
        "const health = JSON.parse(fs.readFileSync('./web/data/rajakaluve_health.geojson', 'utf8'));\n"
        "const wards = JSON.parse(fs.readFileSync('./web/data/wards.geojson', 'utf8'));\n"
        + body
    )
    proc = subprocess.run(
        ["node", "--input-type=module", "-e", script],
        cwd=ROOT,
        capture_output=True,
        text=True,
        check=True,
    )
    return json.loads(proc.stdout.strip())


def test_priority_determinism_and_criticality_monotonicity() -> None:
    res = run_node_json("""
const g = m.buildCascadeGraph(casc);
const { deltaByReach } = maint.computeReachCriticalityMap(casc, g, { rainMm: 90, assumptions: assump, drainCapacityData: cap });
const hById = new Map(health.features.map(f => [f.properties.id, f.properties]));
const cById = new Map(cap.features.map(f => [f.properties.id, f.properties]));
const segs = reg.features.map(f => ({
  ...f.properties,
  health_index: hById.get(f.properties.id)?.health_index ?? 0,
  bottlenecks_count: hById.get(f.properties.id)?.bottlenecks_count ?? 0,
  reach_id: cById.get(f.properties.id)?.reach_id ?? null,
}));

const r1 = maint.computeInspectionPriority(segs, { criticalityByReach: deltaByReach, wardsFC: wards, records: [], assumptions: assump, referenceDate: '2025-07-01' });
const r2 = maint.computeInspectionPriority(segs, { criticalityByReach: deltaByReach, wardsFC: wards, records: [], assumptions: assump, referenceDate: '2025-07-01' });

const deterministic = JSON.stringify(r1.top20) === JSON.stringify(r2.top20);

// Controlled criticality increase test
const baseSeg = [{ id: 'TEST_A', name: 'Test Drain', health_index: 0.6, bottlenecks_count: 2, ward_complaints: 10, criticality_ml: 120 }];
const higherSeg = [{ id: 'TEST_A', name: 'Test Drain', health_index: 0.6, bottlenecks_count: 2, ward_complaints: 10, criticality_ml: 480 }];
const pLow = maint.computeInspectionPriority(baseSeg, { records: [], assumptions: assump, referenceDate: '2025-07-01' }).ranked[0];
const pHigh = maint.computeInspectionPriority(higherSeg, { records: [], assumptions: assump, referenceDate: '2025-07-01' }).ranked[0];

// Unknown inspection max days & local maintenance record update test
const logged = [{ id: 'M1', drain_id: segs[0].id, ward: segs[0].ward, type: 'desilting', date: '2025-06-15', inspector: 'AE-1', before_condition: 'silted', after_condition: 'clear', monsoon_phase: 'pre-monsoon', notes: 'done' }];
const rLogged = maint.computeInspectionPriority(segs, { criticalityByReach: deltaByReach, wardsFC: wards, records: logged, assumptions: assump, referenceDate: '2025-07-01' });
const loggedEntry = rLogged.ranked.find(x => x.id === segs[0].id);

console.log(JSON.stringify({
  deterministic,
  top20Count: r1.top20.length,
  totalSegs: r1.totalSegments,
  noInspBaseline: r1.noInspectionCount,
  noInspAfterLog: rLogged.noInspectionCount,
  loggedDueFlag: loggedEntry.due_flag,
  loggedDays: loggedEntry.days_since_inspection,
  unknownMaxDays: r1.unknownMaxDays,
  pLowScore: pLow.priority_score,
  pHighScore: pHigh.priority_score,
  reachCritPositiveCount: [...deltaByReach.values()].filter(v => v > 0).length
}));
""")
    assert res["deterministic"], "Inspection priority must be deterministic across identical runs"
    assert res["top20Count"] == 20 and res["totalSegs"] == 251
    assert res["noInspBaseline"] == 251
    assert res["noInspAfterLog"] == 250
    assert res["loggedDueFlag"] == "ok" and res["loggedDays"] == 16
    assert res["pHighScore"] > res["pLowScore"], f"Expected higher criticality -> higher priority: {res}"
    assert res["reachCritPositiveCount"] == 17, "All 17 reaches should have positive blockage delta at 90mm"
    print("PASS: test_priority_determinism_and_criticality_monotonicity")


def test_ward_blockages_csv_json_and_checklists() -> None:
    res = run_node_json("""
const wb = maint.buildWardReportedBlockages(wards);
const sample = [
  { id: 'R1', drain_id: 'P_0001', ward: '19 - Kengeri', type: 'waste removal', date: '2025-05-10', inspector: 'Team B', before_condition: 'choked', after_condition: 'clear', monsoon_phase: 'pre-monsoon', notes: 'removed 2 loads' },
  { id: 'R2', drain_id: 'S_0002', ward: '63 - Rajajinagara', type: 'wall repair', date: '2025-11-05', inspector: 'Team C', before_condition: 'broken', after_condition: 'repaired', monsoon_phase: 'post-monsoon', notes: 'masonry patched' }
];
const csv = maint.maintenanceRecordsToCsv(sample);
const fromCsv = maint.parseMaintenanceImport(csv);
const fromJson = maint.parseMaintenanceImport(JSON.stringify(sample));
console.log(JSON.stringify({
  wardsCount: wb.length,
  firstWard: wb[0],
  csvHeader: csv.split('\\n')[0],
  fromCsvLen: fromCsv.length,
  fromJsonLen: fromJson.length,
  csvNotesMatch: fromCsv[0].notes === sample[0].notes && fromCsv[1].monsoon_phase === 'post-monsoon',
  preChecklistLen: maint.MONSOON_CHECKLIST_TEMPLATES.pre.items.length,
  postChecklistLen: maint.MONSOON_CHECKLIST_TEMPLATES.post.items.length,
  typesCount: maint.MAINTENANCE_TYPES.length
}));
""")
    assert res["wardsCount"] >= 40
    assert res["firstWard"]["complaint_period"] == "Jan-Jun 2025"
    assert res["firstWard"]["water_drain_lake_complaints"] > 0
    assert res["fromCsvLen"] == 2 and res["fromJsonLen"] == 2 and res["csvNotesMatch"]
    assert res["preChecklistLen"] >= 5 and res["postChecklistLen"] >= 5
    assert res["typesCount"] == 4
    print("PASS: test_ward_blockages_csv_json_and_checklists")


if __name__ == "__main__":
    test_priority_determinism_and_criticality_monotonicity()
    test_ward_blockages_csv_json_and_checklists()
    print("\nAll 2/2 Stage 5 maintenance tests passed.")
