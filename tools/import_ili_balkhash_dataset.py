#!/usr/bin/env python3
"""
导入 Zenodo 17075252 (Water_cycle_components_in_BLB.xlsx) 中的
伊犁河-巴尔喀什湖流域 1950-2014 长序列实测与重建径流站点数据。
"""
import json
from pathlib import Path
from typing import Any, Dict, List

import openpyxl

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
STATIONS_PATH = DATA_DIR / "grdc_stations.geojson"
TS_DIR = DATA_DIR / "grdc_timeseries"
BLB_XLSX = DATA_DIR / "external_gauges" / "ili_balkhash" / "Water_cycle_components_in_BLB.xlsx"

# 9 个平台上此前缺失且物理量级精确的伊犁河-巴尔喀什湖水文站（保留原已有 GRDC 的 Dobyn/Kapchagay/Tekeli 不重复建站）
BLB_STATIONS: List[Dict[str, Any]] = [
    {
        "sheet": "Yamate",
        "grdc_no": "BLB-YAMATE",
        "name": "Yamate (Yamadu)",
        "name_zh": "雅马渡",
        "river": "Ili River",
        "river_zh": "伊犁河",
        "country": "CN",
        "lon": 81.798,
        "lat": 43.625,
        "area_km2": 47600.0,
    },
    {
        "sheet": "Tekes_kafuqihai",
        "grdc_no": "BLB-TEKES",
        "name": "Tekes (Kafuqihai)",
        "name_zh": "卡甫其海",
        "river": "Tekes River",
        "river_zh": "特克斯河",
        "country": "CN",
        "lon": 81.783,
        "lat": 43.267,
        "area_km2": 27800.0,
    },
    {
        "sheet": "Kunes_zeketai",
        "grdc_no": "BLB-KUNES",
        "name": "Kunes (Zeketai)",
        "name_zh": "则克台",
        "river": "Kunes River",
        "river_zh": "巩乃斯河",
        "country": "CN",
        "lon": 83.258,
        "lat": 43.433,
        "area_km2": 6840.0,
    },
    {
        "sheet": "Kashi_tuohai",
        "grdc_no": "BLB-KASHI",
        "name": "Kashi (Tuohai)",
        "name_zh": "托海",
        "river": "Kash River",
        "river_zh": "喀什河",
        "country": "CN",
        "lon": 81.920,
        "lat": 43.810,
        "area_km2": 8656.0,
    },
    {
        "sheet": "Ushtobe",
        "grdc_no": "BLB-USHTOBE",
        "name": "Ushtobe",
        "name_zh": "乌什托别",
        "river": "Karatal River",
        "river_zh": "卡拉塔尔河",
        "country": "KZ",
        "lon": 77.980,
        "lat": 45.240,
        "area_km2": 13800.0,
    },
    {
        "sheet": "Lepsy",
        "grdc_no": "BLB-LEPSY",
        "name": "Lepsy",
        "name_zh": "列普瑟",
        "river": "Lepsy River",
        "river_zh": "列普瑟河",
        "country": "KZ",
        "lon": 78.940,
        "lat": 46.230,
        "area_km2": 8110.0,
    },
    {
        "sheet": "Lepsinsk",
        "grdc_no": "BLB-LEPSINSK",
        "name": "Lepsinsk",
        "name_zh": "列普辛斯克",
        "river": "Lepsy River",
        "river_zh": "列普瑟河",
        "country": "KZ",
        "lon": 80.550,
        "lat": 45.550,
        "area_km2": 1220.0,
    },
    {
        "sheet": "Chann",
        "grdc_no": "BLB-CHANN",
        "name": "Chann",
        "name_zh": "恰伦(阿克苏河)",
        "river": "Aksu River (Balkhash)",
        "river_zh": "阿克苏河(巴尔喀什湖)",
        "country": "KZ",
        "lon": 79.540,
        "lat": 45.380,
        "area_km2": 1340.0,
    },
    {
        "sheet": "Ayaguz",
        "grdc_no": "BLB-AYAGUZ",
        "name": "Ayaguz",
        "name_zh": "阿亚古兹",
        "river": "Ayaguz River",
        "river_zh": "阿亚古兹河",
        "country": "KZ",
        "lon": 80.430,
        "lat": 47.960,
        "area_km2": 15700.0,
    },
]

SECONDS_PER_YEAR = 365.25 * 86400.0


def compute_trend_per_decade(annual_series: List[Dict[str, Any]]) -> float:
    if len(annual_series) < 5:
        return 0.0
    xs = [float(r["year"]) for r in annual_series]
    ys = [float(r["obs_q"]) for r in annual_series]
    mx = sum(xs) / len(xs)
    my = sum(ys) / len(ys)
    den = sum((x - mx) ** 2 for x in xs)
    if den <= 1e-12:
        return 0.0
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den
    return round(slope * 10.0, 2)


def main() -> None:
    TS_DIR.mkdir(parents=True, exist_ok=True)
    wb = openpyxl.load_workbook(str(BLB_XLSX), read_only=True, data_only=True)
    with open(STATIONS_PATH, "r", encoding="utf-8") as f:
        fc = json.load(f)

    features = fc.get("features", [])
    feat_by_id = {str((ft.get("properties") or {}).get("grdc_no") or ""): ft for ft in features}

    added = 0
    for st in BLB_STATIONS:
        ws = wb[st["sheet"]]
        area_km2 = float(st["area_km2"])
        annual_series: List[Dict[str, Any]] = []
        for row in ws.iter_rows(values_only=True):
            if not row or not isinstance(row[0], (int, float)):
                continue
            yr = int(row[0])
            runoff_mm = row[7]
            if not isinstance(runoff_mm, (int, float)):
                continue
            # Runoff (mm/yr) -> 流量 (m³/s): Q = R(mm) * Area(km²) * 1000 / SECONDS_PER_YEAR
            q_m3s = round(float(runoff_mm) * area_km2 * 1000.0 / SECONDS_PER_YEAR, 2)
            annual_series.append({"year": yr, "obs_q": q_m3s})

        if not annual_series:
            continue
        vals = [r["obs_q"] for r in annual_series]
        gno = st["grdc_no"]
        source_label = "Zenodo 17075252 (巴尔喀什湖-伊犁河水文年鉴与GLDAS/ERA5重建 1950-2014)"
        ts_obj = {
            "grdc_no": gno,
            "station": st["name"],
            "name_cn": st["name_zh"],
            "river": st["river"],
            "country": st["country"],
            "area_km2": area_km2,
            "altitude_m": 0,
            "data_source": source_label,
            "mean_q": round(sum(vals) / len(vals), 2),
            "max_q": round(max(vals), 2),
            "min_q": round(min(vals), 2),
            "valid_years": len(annual_series),
            "valid_months": len(annual_series) * 12,
            "trend_per_decade": compute_trend_per_decade(annual_series),
            "annual_series": annual_series,
            "monthly_climatology": [],
            "monthly_recent": [],
        }
        with open(TS_DIR / f"{gno}.json", "w", encoding="utf-8") as tf:
            json.dump(ts_obj, tf, ensure_ascii=False, separators=(",", ":"))

        props = {
            "grdc_no": gno,
            "name": st["name"],
            "name_zh": st["name_zh"],
            "river": st["river"],
            "river_zh": st["river_zh"],
            "country": st["country"],
            "area_km2": area_km2,
            "altitude": 0,
            "has_daily": False,
            "has_monthly": False,
            "has_timeseries": True,
            "start_year": annual_series[0]["year"],
            "end_year": annual_series[-1]["year"],
            "valid_months": len(annual_series) * 12,
            "mean_q_m3s": ts_obj["mean_q"],
            "max_q_m3s": ts_obj["max_q"],
            "data_source": source_label,
        }
        if gno in feat_by_id:
            feat_by_id[gno]["properties"] = props
        else:
            ft = {
                "type": "Feature",
                "properties": props,
                "geometry": {"type": "Point", "coordinates": [st["lon"], st["lat"]]},
            }
            features.append(ft)
            feat_by_id[gno] = ft
            added += 1

    fc["features"] = features
    with open(STATIONS_PATH, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))

    print(f"Added Ili-Balkhash stations with 1950-2014 series: +{added}. Total stations: {len(features)}")


if __name__ == "__main__":
    main()
