#!/usr/bin/env python3
"""
解析 ESSD 2024 中国四十年地表水水质数据集 (china_essd_wq.csv)，
提取 CNEMC 中国环境监测总站及 GRQA 内陆淡水监测站实测指标
(pH、DO、CODMn 高锰酸盐指数、NH4N 氨氮、水温、NO3N、TP)，
合并入 wefe_dss_platform/data/water_quality_stations.geojson。
"""

import csv
import json
from pathlib import Path
from typing import Dict

ROOT_DIR = Path(__file__).resolve().parent.parent
ESSD_CSV = ROOT_DIR / "data" / "raw" / "china_essd_wq.csv"
WQ_GEOJSON = ROOT_DIR / "data" / "water_quality_stations.geojson"

IND_MAP = {
    "pH": ("ph", "pH"),
    "DO": ("do_mg_l", "mg/L"),
    "CODMn": ("codmn_mg_l", "mg/L"),
    "NH4N": ("nh4n_mg_l", "mg/L"),
    "TEMP": ("temp_c", "°C"),
    "NO3N": ("nitrate_mg_l", "mg/L"),
    "TP": ("tp_mg_l", "mg/L"),
    "TSSs": ("tss_mg_l", "mg/L"),
}


def _approx_cn_region(lon: float, lat: float) -> str:
    if lon < 96 and lat >= 36:
        return "新疆/西北内流区"
    if lon < 103 and lat < 36:
        return "青藏高原/西南诸河"
    if 96 <= lon <= 119 and 32 <= lat <= 42:
        return "黄河/海河流域"
    if 100 <= lon <= 122 and 26 <= lat < 32:
        return "长江流域"
    if lat < 26:
        return "珠江/东南诸河"
    return "松辽/华北流域"


def main() -> None:
    if not ESSD_CSV.exists():
        raise FileNotFoundError(f"Missing {ESSD_CSV}")

    sites: Dict[str, dict] = {}
    with open(ESSD_CSV, "r", encoding="utf-8") as f:
        for row in csv.DictReader(f):
            prov = (row.get("SourceProvider") or "").strip()
            if "Marine" in prov:
                continue  # 仅保留内陆淡水站点
            sid = (row.get("MonitoringLocationIdentifier") or "").strip()
            ind = (row.get("IndicatorsName") or "").strip()
            if not sid or ind not in IND_MAP:
                continue
            try:
                lon = float(row.get("LongitudeMeasure_WGS84") or "")
                lat = float(row.get("LatitudeMeasure_WGS84") or "")
                val = float(row.get("Value") or "")
            except ValueError:
                continue
            if not (-90 <= lat <= 90 and -180 <= lon <= 180) or val < 0:
                continue
            if ind == "pH" and not (0 < val <= 14):
                continue

            dt = (row.get("MonitoringDate") or "").strip()
            rec = sites.get(sid)
            if rec is None:
                rec = {
                    "lon": lon,
                    "lat": lat,
                    "provider": prov,
                    "latest_date": dt,
                    "total_n": 0,
                    "metrics": {},
                }
                sites[sid] = rec
            if dt > rec["latest_date"]:
                rec["latest_date"] = dt
            rec["total_n"] += 1

            key, unit = IND_MAP[ind]
            m = rec["metrics"].get(key)
            if m is None:
                rec["metrics"][key] = {"sum": val, "n": 1, "latest": val, "latest_dt": dt, "unit": unit}
            else:
                m["sum"] += val
                m["n"] += 1
                if dt >= m["latest_dt"]:
                    m["latest"] = val
                    m["latest_dt"] = dt

    cn_feats = []
    for sid, rec in sites.items():
        if not rec["metrics"]:
            continue
        metrics_out = {
            k: {
                "mean": round(m["sum"] / max(1, m["n"]), 2),
                "latest": round(m["latest"], 2),
                "n": m["n"],
                "unit": m["unit"],
            }
            for k, m in rec["metrics"].items()
        }
        reg = _approx_cn_region(rec["lon"], rec["lat"])
        is_cnemc = "CNEMC" in rec["provider"]
        cn_feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(rec["lon"], 5), round(rec["lat"], 5)]},
            "properties": {
                "id": f"CNEMC_{sid}",
                "name": f"CNEMC Surface Water Site #{sid}",
                "name_zh": f"中国地表水断面 #{sid}（{reg}）",
                "country": "China",
                "country_zh": "中国",
                "type_en": "River/Lake Section",
                "type_zh": "地表水国控断面" if is_cnemc else "流域监测断面",
                "org": "中国环境监测总站 (CNEMC)" if is_cnemc else rec["provider"],
                "huc8": reg,
                "latest_date": rec["latest_date"],
                "sample_count": rec["total_n"],
                "metrics": metrics_out,
                "has_measured": True,
            },
        })

    existing = []
    if WQ_GEOJSON.exists():
        with open(WQ_GEOJSON, "r", encoding="utf-8") as f:
            old_gj = json.load(f)
        for ft in old_gj.get("features", []):
            fid = (ft.get("properties") or {}).get("id", "")
            if not fid.startswith("CNEMC_"):
                existing.append(ft)

    merged = cn_feats + existing
    with open(WQ_GEOJSON, "w", encoding="utf-8") as f:
        json.dump(
            {"type": "FeatureCollection", "name": "Global_Asia_Measured_WQ_Stations", "features": merged},
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )

    asia_cnt = sum(
        1 for ft in merged
        if 35 <= ft["geometry"]["coordinates"][0] <= 150 and 0 <= ft["geometry"]["coordinates"][1] <= 60
    )
    print(f"ADDED {len(cn_feats)} China freshwater stations -> TOTAL={len(merged)}, ASIA_TOTAL={asia_cnt} ({WQ_GEOJSON.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
