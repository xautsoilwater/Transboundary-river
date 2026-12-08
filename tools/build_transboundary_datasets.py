#!/usr/bin/env python3
"""
构建三大国际跨界河流核心权威数据集：
1. OSU TFDD 全球跨界河流流域与水政治合作/风险边界 (2024版, 313 个流域) -> data/transboundary_basins.geojson
2. UNESCO-IGRAC 2025 全球跨界含水层边界 (2025版, 426 个含水层) -> data/transboundary_aquifers.geojson
3. OSU TFDD 跨界河流规划与在建水电大坝 (2021版, 1,926 座) -> data/transboundary_proposed_dams.geojson
"""

import json
import math
from pathlib import Path
from typing import Any, List

ROOT = Path(__file__).resolve().parent.parent
RAW = ROOT / "data" / "raw" / "transboundary"
DATA = ROOT / "data"

COUNTRY_ZH_MAP = {
    "Kazakhstan": "哈萨克斯坦",
    "Uzbekistan": "乌兹别克斯坦",
    "Kyrgyzstan": "吉尔吉斯斯坦",
    "Tajikistan": "塔吉克斯坦",
    "Turkmenistan": "土库曼斯坦",
    "Afghanistan": "阿富汗",
    "China": "中国",
    "Russia": "俄罗斯",
    "Iran": "伊朗",
    "Pakistan": "巴基斯坦",
    "India": "印度",
    "Mongolia": "蒙古",
    "Azerbaijan": "阿塞拜疆",
    "Georgia": "格鲁吉亚",
    "Armenia": "亚美尼亚",
}


def _haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def _simplify_ring(ring: List[List[float]], eps: float = 0.005) -> List[List[float]]:
    """使用 Douglas-Peucker 算法按几何偏离容差保真抽稀，保留所有关键转折点。"""
    if len(ring) <= 6:
        return [[round(p[0], 4), round(p[1], 4)] for p in ring]
    keep = [False] * len(ring)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(ring) - 1)]
    eps2 = eps * eps
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        x1, y1 = ring[s][0], ring[s][1]
        x2, y2 = ring[e][0], ring[e][1]
        dx, dy = x2 - x1, y2 - y1
        len2 = dx * dx + dy * dy
        max_d2 = -1.0
        idx = -1
        for i in range(s + 1, e):
            px, py = ring[i][0], ring[i][1]
            if len2 == 0:
                d2 = (px - x1) ** 2 + (py - y1) ** 2
            else:
                t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / len2))
                qx, qy = x1 + t * dx, y1 + t * dy
                d2 = (px - qx) ** 2 + (py - qy) ** 2
            if d2 > max_d2:
                max_d2 = d2
                idx = i
        if max_d2 > eps2 and idx != -1:
            keep[idx] = True
            stack.append((s, idx))
            stack.append((idx, e))
    out = [[round(ring[i][0], 4), round(ring[i][1], 4)] for i in range(len(ring)) if keep[i]]
    if len(out) < 4:
        return [[round(p[0], 4), round(p[1], 4)] for p in ring[:4]]
    return out


def _simplify_geom(geom: dict, eps: float = 0.005) -> Any:
    if not geom:
        return None
    gt = geom.get("type")
    coords = geom.get("coordinates")
    if not coords:
        return None
    if gt == "Polygon":
        rings = [_simplify_ring(r, eps) for r in coords if len(r) >= 4]
        return {"type": "Polygon", "coordinates": rings} if rings else None
    if gt == "MultiPolygon":
        polys = []
        for poly in coords:
            rings = [_simplify_ring(r, eps) for r in poly if len(r) >= 4]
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
        geom = _simplify_geom(f.get("geometry"), eps=0.005)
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
        geom = _simplify_geom(f.get("geometry"), eps=0.003)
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


def merge_gdw_2024_ca_dams_and_planned() -> None:
    """将 GDW/TFDD 2024 中亚及周边现有大坝与 TFDD 2021 规划大坝合并入 data/fao_dams.geojson。"""
    fao_path = DATA / "fao_dams.geojson"
    fao_fc = json.loads(fao_path.read_text(encoding="utf-8"))
    # 幂等清理：保留原 FAO 2310 座基准，重新合入 GDW-DAM 与 TFDD-PDAM
    existing_feats = [
        f for f in fao_fc.get("features", [])
        if not str((f.get("properties") or {}).get("id", "")).startswith(("TFDD-PDAM-", "GDW-DAM-"))
    ]
    existing_pts = []
    for f in existing_feats:
        p = f.setdefault("properties", {})
        p["dam_status"] = "existing"
        c = (f.get("geometry") or {}).get("coordinates")
        if c and len(c) >= 2:
            existing_pts.append((float(c[0]), float(c[1]), f))

    # 1. 合入 GDW / OSU TFDD 2024 中亚及周边现有大坝 (609 座)
    gdw_path = RAW / "tfdd_existing_dams_2024_ca.geojson"
    gdw_added = 0
    gdw_enriched = 0
    if gdw_path.exists():
        gdw_fc = json.loads(gdw_path.read_text(encoding="utf-8"))
        gseq = 1
        for f in gdw_fc.get("features", []):
            geom = f.get("geometry") or {}
            coords = geom.get("coordinates")
            if geom.get("type") != "Point" or not coords or len(coords) < 2:
                continue
            lon, lat = float(coords[0]), float(coords[1])
            p = f.get("properties") or {}
            dname = (p.get("DAM_NAME") or p.get("RES_NAME") or "").strip()
            rname = (p.get("RES_NAME") or "").strip()
            if not dname or dname == " ":
                dname = rname or f"Dam #{p.get('GDW_ID') or gseq}"
            country = (p.get("COUNTRY") or "").strip()
            river = (p.get("RIVER") or "").strip()
            basin = (p.get("MAIN_BASIN") or "").strip()
            sub_basin = (p.get("SUB_BASIN") or "").strip()
            year_dam = p.get("YEAR_DAM")
            year_val = int(year_dam) if year_dam and 1800 <= int(year_dam) <= 2026 else None
            hgt = p.get("DAM_HGT_M")
            hgt_val = round(float(hgt), 1) if hgt and float(hgt) > 0 else None
            cap = p.get("CAP_MCM")
            cap_val = round(float(cap), 2) if cap and float(cap) > 0 else None
            area = p.get("AREA_SKM")
            area_val = round(float(area), 2) if area and float(area) > 0 else None
            mw = p.get("POWER_MW")
            mw_val = round(float(mw), 1) if mw and float(mw) > 0 else None

            purps = []
            for col, lbl in [("USE_ELEC", "水电"), ("USE_IRRI", "灌溉"), ("USE_SUPP", "供水"), ("USE_FCON", "防洪"), ("USE_RECR", "生态/旅游")]:
                if str(p.get(col) or "").strip() in ("Main", "Major", "Sec"):
                    purps.append(lbl)
            if not purps and p.get("MAIN_USE") and str(p.get("MAIN_USE")).strip():
                purps.append(str(p.get("MAIN_USE")).strip())
            if not purps:
                purps = ["综合水利"]

            # 空间去重（3.5 km 内视为同一座大坝，仅补充缺失属性）
            matched = None
            for ex_lon, ex_lat, ex_f in existing_pts:
                if abs(ex_lon - lon) < 0.06 and abs(ex_lat - lat) < 0.06:
                    if _haversine_km(lon, lat, ex_lon, ex_lat) < 3.5:
                        matched = ex_f
                        break
            if matched is not None:
                mp = matched["properties"]
                if not mp.get("height_m") and hgt_val:
                    mp["height_m"] = hgt_val
                if not mp.get("capacity_hm3") and cap_val:
                    mp["capacity_hm3"] = cap_val
                if not mp.get("completed") and year_val:
                    mp["completed"] = year_val
                if not mp.get("mw_install") and mw_val:
                    mp["mw_install"] = mw_val
                gdw_enriched += 1
                continue

            new_feat = {
                "type": "Feature",
                "properties": {
                    "id": f"GDW-DAM-{gseq:04d}",
                    "name": dname,
                    "name_zh": "",
                    "alter_name": rname if rname and rname != dname else "",
                    "country": country,
                    "country_zh": COUNTRY_ZH_MAP.get(country, ""),
                    "region": "中亚及周边" if 45 <= lon <= 88 and 34 <= lat <= 55 else "亚洲",
                    "admin": (p.get("ADMIN_UNIT") or "").strip(),
                    "nearest_city": (p.get("NEAR_CITY") or "").strip(),
                    "river": river,
                    "river_zh": "",
                    "maj_basin": basin,
                    "maj_basin_zh": "",
                    "sub_basin": sub_basin,
                    "completed": year_val,
                    "dam_status": "existing",
                    "height_m": hgt_val,
                    "capacity_hm3": cap_val,
                    "area_km2": area_val,
                    "mw_install": mw_val,
                    "purposes": purps,
                    "validated": True,
                    "notes": f"GDW_ID: {p.get('GDW_ID') or '--'} | GRanD_ID: {p.get('GRAND_ID') or '--'}",
                    "source": "Global Dam Watch / OSU TFDD (2024)",
                },
                "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            }
            existing_feats.append(new_feat)
            existing_pts.append((lon, lat, new_feat))
            gseq += 1
            gdw_added += 1

    # 2. 合入 OSU TFDD 2021 跨界规划/在建大坝
    src = json.loads((RAW / "tfdd_proposed_dams.geojson").read_text(encoding="utf-8"))
    added_planned = 0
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
                "country_zh": COUNTRY_ZH_MAP.get(country, ""),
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
        added_planned += 1

    fao_fc["features"] = existing_feats
    fao_path.write_text(json.dumps(fao_fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    old_pd = DATA / "transboundary_proposed_dams.geojson"
    if old_pd.exists():
        old_pd.unlink()
    print(f"GDW 2024: +{gdw_added} new (enriched {gdw_enriched}) | Planned: +{added_planned} -> total {len(existing_feats)} dams")


if __name__ == "__main__":
    build_tfdd_basins()
    build_igrac_aquifers()
    merge_gdw_2024_ca_dams_and_planned()
