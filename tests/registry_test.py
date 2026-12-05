"""Stage 1 unit tests: drain registry unique IDs, zero dangling refs, acyclic DAG, settlements, and data dictionary."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def test_registry_ids_links_and_cycles():
    reg = json.loads((DATA / "drain_registry.geojson").read_text(encoding="utf-8"))
    feats = reg.get("features", [])
    assert len(feats) >= 200, f"Expected >=200 drain segments, got {len(feats)}"

    ids = [f["properties"]["id"] for f in feats]
    assert len(ids) == len(set(ids)), "Duplicate segment IDs found in drain_registry.geojson"
    id_set = set(ids)
    by_id = {f["properties"]["id"]: f["properties"] for f in feats}

    for p in feats:
        pr = p["properties"]
        assert pr["class"] in {"primary", "secondary", "tertiary_or_roadside"}
        assert pr["owner_agency"] == "unknown - verify"
        assert pr["last_inspected"] is None
        assert pr["data_confidence"] in {"low", "medium", "high"}
        assert isinstance(pr["upstream_ids"], list)
        assert isinstance(pr["connected_lake_ids"], list)

        dn = pr["downstream_id"]
        assert pr.get("next") == dn, "next alias must equal downstream_id"
        if dn is not None:
            assert dn in id_set, f"Dangling downstream_id {dn} on {pr['id']}"
            assert dn != pr["id"], f"Self-loop on {pr['id']}"
            assert pr["id"] in by_id[dn]["upstream_ids"], f"Missing reverse upstream link {pr['id']} on {dn}"

        for u in pr["upstream_ids"]:
            assert u in id_set, f"Dangling upstream_id {u} on {pr['id']}"
            assert by_id[u]["downstream_id"] == pr["id"], f"Upstream {u} does not point back to {pr['id']}"

    # Acyclic check across downstream pointers
    for start in ids:
        cur = start
        seen = set()
        while cur is not None:
            assert cur not in seen, f"Cycle detected reaching {cur}"
            seen.add(cur)
            cur = by_id[cur]["downstream_id"]


def test_settlements_missing_drains_and_dictionary():
    settles = json.loads((DATA / "settlements.geojson").read_text(encoding="utf-8"))["features"]
    assert len(settles) >= 5, f"Expected >=5 WorldCover settlements, got {len(settles)}"
    for s in settles:
        sp = s["properties"]
        assert sp["area_ha"] >= 2.0
        assert "ward" in sp and isinstance(sp["exposure_count"], int)

    miss = json.loads((DATA / "missing_roadside_drains.geojson").read_text(encoding="utf-8"))
    assert miss.get("type") == "FeatureCollection"
    for f in miss.get("features", []):
        assert f["properties"].get("label") == "data gap, verify, not confirmed"

    dd = ROOT / "docs" / "data_dictionary.md"
    assert dd.exists(), "docs/data_dictionary.md must exist"
    txt = dd.read_text(encoding="utf-8")
    assert "drain_registry.geojson" in txt and "settlements.geojson" in txt and "unknown - verify" in txt


if __name__ == "__main__":
    tests = [test_registry_ids_links_and_cycles, test_settlements_missing_drains_and_dictionary]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} registry unit tests passed.")
