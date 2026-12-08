#!/usr/bin/env python3
"""
构建三大国际跨界河流核心权威数据集：
1. OSU TFDD 全球跨界河流流域与水政治合作/风险边界 (2024版, 313 个流域) -> data/transboundary_basins.geojson
2. UNESCO-IGRAC 2025 全球跨界含水层边界 (2025版, 426 个含水层) -> data/transboundary_aquifers.geojson
3. OSU TFDD 跨界河流规划与在建水电大坝 (2021版, 1,926 座) -> data/transboundary_proposed_dams.geojson
"""

import json
from pathlib import Path
from typing import Any, List

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "transboundary"
DATA = ROOT / "data"


def _simplify_ring(ring: List[List[float]], max_pts: int = 120) -> List[List[float]]:
    if len(ring) <= max_pts:
        return [[round(p[0], 3), round(p[1], 3)] for p in ring]
    step = max(1, len(ring) // max_pts)
    out = [[round(ring[i][0], 3), round(ring[i][1], 3)] for i in range(0, len(ring), step)]
    last = [round(ring[-1][0], 3), round(ring[-1][1], 3)]
    if out[-1] != last:
        out.append(last)
    return out


def _simplify_geom(geom: dict, max_pts: int = 120) -> Any:
    if not geom:
        return None
    gt = geom.get("type")
    coords = geom.get("coordinates")
    if not coords:
        return None
    if gt == "Polygon":
        rings = [_simplify_ring(r, max_pts) for r in coords if len(r) >= 4]
        return {"type": "Polygon", "coordinates": rings} if rings else None
    if gt == "MultiPolygon":
        polys = []
        for poly in coords:
            rings = [_simplify_ring(r, max_pts) for r in poly if len(r) >= 4]
            if rings:
                polys.append(rings)
        return {"type": "MultiPolygon", "coordinates": polys} if polys else None
    return geom


def _bbox_center(geom: dict) -> List[float]:
    pts: List[List[float]] = []
    gt = geom.get("type")
    coords = geom.get("coordinates") or []
    if gt == "Polygon" and coords:
        pts = coords[0]
    elif gt == "MultiPolygon" and coords and coords[0]:
        pts = coords[0][0]
    if not pts:
        return [0.0, 0.0]
    xs = [p[0] for p in pts]
    ys = [p[1] for p in pts]
    return [round((min(xs) + max(xs)) * 0.5, 3), round((min(ys) + max(ys)) * 0.5, 3)]


def build_tfdd_basins() -> None:
    src = json.loads((RAW / "tfdd_basins.geojson").read_text(encoding="utf-8"))
    out_feats = []
    for f in src.get("features", []):
        geom = _simplify_geom(f.get("geometry"), max_pts=90)
        if not geom:
            continue
        p = f.get("properties") or {}
        out_feats.append({
            "type": "Feature",
            "properties": {
                "bcode": p.get("BCODE") or "",
                "name": p.get("Basin_Name") or "Unknown Basin",
                "continent": p.get("Continent_") or "",
                "area_km2": p.get("Area_km2"),
                "riparian_countries": p.get("Riparian_C") or "",
                "num_riparians": p.get("NumberRipa"),
                "treaty_count": p.get("Count_of_T") or 0,
                "rbo_count": p.get("Count_of_R") or 0,
                "hydropol_tension": str(p.get("HydroPolTe") or ""),
                "events_count": p.get("Events__19"),
                "dams_exist": p.get("EstDam24") if p.get("EstDam24") is not None else p.get("Dams_Exist"),
                "dams_planned": p.get("Dam_Plnd20") if p.get("Dam_Plnd20") is not None else p.get("Dam_Plnd"),
                "runoff": p.get("runoff"),
                "withdrawal": p.get("withdrawal"),
                "pop_2022": p.get("Pop_2022") or p.get("Pop_2020"),
                "centroid": _bbox_center(geom),
                "year": "2024 (OSU TFDD)",
                "source": "Oregon State Univ. TFDD (2024)",
            },
            "geometry": geom,
        })
    out_path = DATA / "transboundary_basins.geojson"
    out_path.write_text(json.dumps({"type": "FeatureCollection", "features": out_feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Built {out_path.name}: {len(out_feats)} basins, {out_path.stat().st_size/1e6:.2f} MB")


def build_igrac_aquifers() -> None:
    src = json.loads((RAW / "igrac_tba_2025.geojson").read_text(encoding="utf-8"))
    out_feats = []
    for f in src.get("features", []):
        geom = _simplify_geom(f.get("geometry"), max_pts=80)
        if not geom:
            continue
        p = f.get("properties") or {}
        litho = ", ".join([str(x).strip() for x in (p.get("litho_a"), p.get("litho_b"), p.get("litho_c")) if x])
        out_feats.append({
            "type": "Feature",
            "properties": {
                "code": p.get("code") or "",
                "name": p.get("name_eng") or p.get("name") or "Unknown Aquifer",
                "name_local": p.get("name") or "",
                "countries": p.get("countries") or "",
                "region": p.get("region") or "",
                "aq_system": p.get("aq_system") or "",
                "aq_type": p.get("aq_type") or "",
                "lithology": litho or "--",
                "report_sdg": p.get("report_sdg") or "--",
                "ref": p.get("ref_shape") or "",
                "centroid": _bbox_center(geom),
                "year": "2025 (IGRAC TBA)",
                "source": "UNESCO-IGRAC Transboundary Aquifers (2025)",
            },
            "geometry": geom,
        })
    out_path = DATA / "transboundary_aquifers.geojson"
    out_path.write_text(json.dumps({"type": "FeatureCollection", "features": out_feats}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Built {out_path.name}: {len(out_feats)} aquifers, {out_path.stat().st_size/1e6:.2f} MB")


def merge_proposed_dams_into_fao_dams() -> None:
    """将 OSU TFDD 2021 跨界规划/在建大坝合并入 data/fao_dams.geojson，以 dam_status 区分已建与规划。"""
    fao_path = DATA / "fao_dams.geojson"
    fao_fc = json.loads(fao_path.read_text(encoding="utf-8"))
    # 剔除之前可能已合并过的 TFDD-PDAM 记录，保证脚本幂等可重复运行
    existing_feats = [
        f for f in fao_fc.get("features", [])
        if not str((f.get("properties") or {}).get("id", "")).startswith("TFDD-PDAM-")
    ]
    for f in existing_feats:
        p = f.setdefault("properties", {})
        p["dam_status"] = "existing"

    src = json.loads((RAW / "tfdd_proposed_dams.geojson").read_text(encoding="utf-8"))
    added = 0
    seq = 1
    for f in src.get("features", []):
        geom = f.get("geometry") or {}
        coords = geom.get("coordinates")
        if geom.get("type") != "Point" or not coords or len(coords) < 2:
            continue
        p = f.get("properties") or {}
        name = (p.get("Name") or "Unnamed Proposed Dam").strip()
        country = (p.get("Country") or "").strip()
        river = (p.get("River") or "").strip()
        basin = (p.get("TB_River_B") or "").strip()
        continent = (p.get("Continent") or "").strip()
        mw = p.get("MW_Install")
        status = (p.get("STATUS") or "Planned").strip()

        purp = ["水电", "规划建设"]
        if mw is not None and float(mw or 0) > 0:
            purp = ["水电", f"装机 {float(mw):g} MW"]

        existing_feats.append({
            "type": "Feature",
            "properties": {
                "id": f"TFDD-PDAM-{seq:04d}",
                "name": name,
                "name_zh": "",
                "alter_name": "",
                "country": country,
                "country_zh": "",
                "region": continent or "国际跨界流域",
                "admin": f"跨界规划 ({status})",
                "river": river,
                "river_zh": "",
                "maj_basin": basin,
                "maj_basin_zh": "",
                "sub_basin": "",
                "completed": None,
                "dam_status": "planned",
                "planned_status": status,
                "mw_install": float(mw) if mw is not None else None,
                "height_m": None,
                "capacity_hm3": None,
                "area_km2": None,
                "purposes": purp,
                "validated": False,
                "notes": f"所属跨界流域: {basin or '--'} | 建设状态: {status}",
                "source": "OSU TFDD Proposed Dams (2021)",
            },
            "geometry": {"type": "Point", "coordinates": [round(float(coords[0]), 4), round(float(coords[1]), 4)]},
        })
        seq += 1
        added += 1

    fao_fc["features"] = existing_feats
    fao_path.write_text(json.dumps(fao_fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    old_pd = DATA / "transboundary_proposed_dams.geojson"
    if old_pd.exists():
        old_pd.unlink()
    print(f"Merged {added} planned dams into {fao_path.name} -> total {len(existing_feats)} dams")


if __name__ == "__main__":
    build_tfdd_basins()
    build_igrac_aquifers()
    merge_proposed_dams_into_fao_dams()
