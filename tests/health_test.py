"""Stage 2 unit tests: Rajakaluve Health Index, Connectivity Audit, and Multi-Width Buffer Pressure."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "web" / "data"


def test_health_index_equal_weight_and_bounds():
    health = json.loads((DATA / "rajakaluve_health.geojson").read_text(encoding="utf-8"))["features"]
    reg = json.loads((DATA / "drain_registry.geojson").read_text(encoding="utf-8"))["features"]
    assert len(health) == len(reg) and len(health) > 0

    for f in health:
        p = f["properties"]
        assert 0.0 <= p["encroached_share"] <= 1.0
        assert 0.0 <= p["bottleneck_scaled_01"] <= 1.0
        assert 0.0 <= p["built_up_share"] <= 1.0
        assert 0.0 <= p["stress_index"] <= 1.0
        expected = round((p["encroached_share"] + p["bottleneck_scaled_01"] + p["built_up_share"]) / 3.0, 3)
        assert abs(p["stress_index"] - expected) <= 0.002, f"Mismatch on {p['id']}: {p['stress_index']} vs {expected}"
        assert p["health_tier"] in {"Critical", "High", "Moderate", "Low"}


def test_connectivity_audit_counts_and_examples():
    audit_json = json.loads((DATA / "connectivity_audit.json").read_text(encoding="utf-8"))
    audit_gj = json.loads((DATA / "connectivity_audit.geojson").read_text(encoding="utf-8"))["features"]
    c = audit_json["counts"]
    ex = audit_json["examples"]
    assert c["total_issues"] == c["orphan_lakes"] + c["dead_end_drains"] + c["broken_links"]
    assert len(audit_gj) == c["total_issues"]
    for key in ("orphan_lakes", "dead_end_drains", "broken_links"):
        if c[key] >= 5:
            assert len(ex[key]) == 5, f"Expected 5 examples for {key}, got {len(ex[key])}"
        else:
            assert len(ex[key]) == c[key]


def test_buffer_pressure_multiwidth_monotonicity_and_legal_note():
    buf = json.loads((DATA / "buffer_pressure.geojson").read_text(encoding="utf-8"))["features"]
    assert len(buf) >= 200
    for f in buf:
        p = f["properties"]
        assert "under legal challenge" in p["legal_note"].lower()
        w = p["widths"]
        assert w["w15"]["built_ha"] <= w["w50"]["built_ha"] + 0.05
        assert w["w50"]["built_ha"] <= w["w100"]["built_ha"] + 0.05


if __name__ == "__main__":
    tests = [
        test_health_index_equal_weight_and_bounds,
        test_connectivity_audit_counts_and_examples,
        test_buffer_pressure_multiwidth_monotonicity_and_legal_note,
    ]
    for fn in tests:
        fn()
        print(f"PASS: {fn.__name__}")
    print(f"\nAll {len(tests)}/{len(tests)} Stage 2 health/connectivity/buffer tests passed.")
