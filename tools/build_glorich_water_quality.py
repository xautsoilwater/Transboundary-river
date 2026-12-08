#!/usr/bin/env python3
"""
流式解析 PANGAEA GLORICH 全球河流水化学数据库 (sampling_locations.csv + hydrochemistry.csv)，
汇总每座站点的多年实测水质均值、最新值与采样次数，并与 WQP 欧亚实测站合并，
导出全球高质量淡水质量监测站至 wefe_dss_platform/data/water_quality_stations.geojson。
"""

import csv
import io
import json
import re
import zipfile
from pathlib import Path
from typing import Dict

from build_hydropower_db import COUNTRY_ZH
from build_water_quality_db import translate_wq_name

ROOT_DIR = Path(__file__).resolve().parent.parent
GLORICH_ZIP = ROOT_DIR / "data" / "raw" / "glorich.zip"
WQP_GEOJSON = ROOT_DIR / "data" / "water_quality_stations.geojson"
OUT_PATH = ROOT_DIR / "data" / "water_quality_stations.geojson"

# GLORICH 列映射: (列名, 目标key, 换算系数_到标准单位, 单位)
# GLORICH 中 SpecCond25C (µS/cm), pH, DO_mgL (mg/L), Temp_water (°C), SPM (mg/L),
# 而 Cl (µmol/L -> mg/L * 0.035453), SO4 (µmol/L -> mg/L * 0.09606), NO3 (µmol/L -> mg/L * 0.062005)
GLORICH_METRICS = [
    ("SpecCond25C", "ec_us_cm", 1.0, "µS/cm"),
    ("pH", "ph", 1.0, "pH"),
    ("DO_mgL", "do_mg_l", 1.0, "mg/L"),
    ("Temp_water", "temp_c", 1.0, "°C"),
    ("SPM", "tss_mg_l", 1.0, "mg/L"),
    ("Cl", "chloride_mg_l", 0.035453, "mg/L"),
    ("SO4", "sulfate_mg_l", 0.09606, "mg/L"),
    ("NO3", "nitrate_mg_l", 0.062005, "mg/L"),
]

EXTRA_COUNTRY_ZH = {
    **COUNTRY_ZH,
    "USA": "美国",
    "United States": "美国",
    "UK": "英国",
    "Russian Federation": "俄罗斯",
    "Korea, Republic of": "韩国",
    "Czechia": "捷克",
    "Viet Nam": "越南",
    "Iran, Islamic Republic of": "伊朗",
    "Venezuela, Bolivarian Republic of": "委内瑞拉",
    "Bolivia, Plurinational State of": "玻利维亚",
    "Tanzania, United Republic of": "坦桑尼亚",
}


def _parse_date_key(dt_str: str) -> str:
    # "7/3/1991 00:00:00" or "1991-07-03"
    s = (dt_str or "").strip().split(" ")[0]
    if "/" in s:
        parts = s.split("/")
        if len(parts) == 3:
            m, d, y = parts
            return f"{y.zfill(4)}-{m.zfill(2)}-{d.zfill(2)}"
    return s


def main() -> None:
    if not GLORICH_ZIP.exists():
        raise FileNotFoundError(f"Missing {GLORICH_ZIP}")

    # 保留此前拉取的 30 座 WQP 欧亚实测站
    wqp_feats = []
    if WQP_GEOJSON.exists():
        with open(WQP_GEOJSON, "r", encoding="utf-8") as f:
            old_gj = json.load(f)
        for ft in old_gj.get("features", []):
            sid = (ft.get("properties") or {}).get("id", "")
            if not sid.startswith("GLORICH_"):
                wqp_feats.append(ft)

    locs: Dict[str, dict] = {}
    with zipfile.ZipFile(GLORICH_ZIP) as z:
        with z.open("sampling_locations.csv") as f:
            for row in csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace")):
                sid = (row.get("STAT_ID") or "").strip()
                try:
                    lat = float(row.get("Latitude") or "")
                    lon = float(row.get("Longitude") or "")
                except ValueError:
                    continue
                if not sid or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                    continue
                locs[sid] = {
                    "name": (row.get("STATION_NAME") or f"Station {sid}").strip(),
                    "country": (row.get("Country") or "").strip(),
                    "state": (row.get("State") or "").strip(),
                    "lat": lat,
                    "lon": lon,
                }
    print(f"Loaded {len(locs)} GLORICH sampling locations")

    stats: Dict[str, dict] = {}
    row_cnt = 0
    with zipfile.ZipFile(GLORICH_ZIP) as z:
        with z.open("hydrochemistry.csv") as f:
            reader = csv.DictReader(io.TextIOWrapper(f, encoding="utf-8", errors="replace"))
            for row in reader:
                row_cnt += 1
                sid = (row.get("STAT_ID") or "").strip()
                if sid not in locs:
                    continue
                dt_iso = _parse_date_key(row.get("RESULT_DATETIME") or "")
                st_rec = stats.get(sid)
                for col, key, factor, unit in GLORICH_METRICS:
                    vs = (row.get(col) or "").strip()
                    if not vs:
                        continue
                    try:
                        val = float(vs) * factor
                    except ValueError:
                        continue
                    if val < 0 or (key == "ph" and not (0 < val <= 14)):
                        continue
                    if st_rec is None:
                        st_rec = {"latest_date": dt_iso, "total_n": 0, "metrics": {}}
                        stats[sid] = st_rec
                    if dt_iso > st_rec["latest_date"]:
                        st_rec["latest_date"] = dt_iso
                    m = st_rec["metrics"].get(key)
                    if m is None:
                        st_rec["metrics"][key] = {"sum": val, "n": 1, "latest": val, "latest_dt": dt_iso, "unit": unit}
                    else:
                        m["sum"] += val
                        m["n"] += 1
                        if dt_iso >= m["latest_dt"]:
                            m["latest"] = val
                            m["latest_dt"] = dt_iso
                if st_rec is not None:
                    st_rec["total_n"] += 1

    print(f"Scanned {row_cnt} hydrochemistry rows -> {len(stats)} stations with valid measurements")

    glorich_feats = []
    for sid, rec in stats.items():
        loc = locs[sid]
        metrics_out = {}
        for k, m in rec["metrics"].items():
            metrics_out[k] = {
                "mean": round(m["sum"] / max(1, m["n"]), 2),
                "latest": round(m["latest"], 2),
                "n": m["n"],
                "unit": m["unit"],
            }
        tds_est = None
        if "ec_us_cm" in metrics_out:
            tds_est = round(metrics_out["ec_us_cm"]["mean"] * 0.65, 1)

        c_en = loc["country"]
        c_zh = EXTRA_COUNTRY_ZH.get(c_en, c_en)
        glorich_feats.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(loc["lon"], 5), round(loc["lat"], 5)]},
            "properties": {
                "id": f"GLORICH_{sid}",
                "name": loc["name"],
                "name_zh": translate_wq_name(loc["name"]),
                "country": c_en,
                "country_zh": c_zh,
                "type_en": "River/Stream",
                "type_zh": "河流断面",
                "org": f"GLORICH ({c_zh})" if c_zh else "GLORICH Global River Chemistry DB",
                "huc8": loc["state"],
                "latest_date": rec["latest_date"],
                "sample_count": rec["total_n"],
                "metrics": metrics_out,
                "tds_est_mg_l": tds_est,
                "has_measured": True,
            },
        })

    # 按样本数降序排列，保证优质长序列站点优先渲染
    glorich_feats.sort(key=lambda x: -(x["properties"].get("sample_count") or 0))
    all_feats = wqp_feats + glorich_feats

    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "type": "FeatureCollection",
                "name": "Global_Measured_Water_Quality_Stations",
                "features": all_feats,
            },
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )
    print(f"EXPORTED {len(all_feats)} total water quality stations (WQP={len(wqp_feats)}, GLORICH={len(glorich_feats)}) -> {OUT_PATH} ({OUT_PATH.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    main()
