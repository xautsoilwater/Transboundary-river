#!/usr/bin/env python3
"""
1. 从 WRI Global Power Plant Database 提取全球光伏 (Solar) 与风电 (Wind) 电站，
   清洗属性并补齐中文译名，导出为 wefe_dss_platform/data/renewable_plants.geojson。
2. 清洗 Natural Earth 10m 全球冰川边界矢量，自动核算面积 (km²) 与质心坐标，
   并按全球山地冰川分区标注中文名称，导出为 wefe_dss_platform/data/glaciers.geojson。
"""

import csv
import json
import math
import re
from pathlib import Path
from typing import Dict, List, Optional, Tuple

from build_hydropower_db import COUNTRY_ZH, PINYIN_EXTRA_ZH, _parse_float, _parse_int, _pick_latest_generation
from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

ROOT_DIR = Path(__file__).resolve().parent.parent
CSV_PATH = ROOT_DIR / "data" / "raw" / "global_power_plant_database.csv"
GLACIER_RAW_PATH = ROOT_DIR / "data" / "raw" / "ne_10m_glaciated_areas.geojson"
OUT_RENEWABLES = ROOT_DIR / "data" / "renewable_plants.geojson"
OUT_GLACIERS = ROOT_DIR / "data" / "glaciers.geojson"

_RENEW_SUFFIX_RE = re.compile(
    r"\b(solar photovoltaic|photovoltaic|solar pv|solar park|solar farm|solar power plant|"
    r"solar plant|solar station|solar energy|solar|wind farm|wind park|wind power plant|"
    r"wind plant|wind turbine|wind energy|wind|power plant|power station|generating station|"
    r"pv|station|plant|farm|park)\b",
    re.IGNORECASE,
)


def translate_renewable_name(raw_name: str, fuel: str, country_long: str) -> str:
    suffix = "光伏电站" if fuel == "Solar" else "风电场"
    if not raw_name:
        return f"未命名{suffix}"
    if re.search(r"[\u4e00-\u9fff]", raw_name):
        s = raw_name.strip()
        return s if ("光伏" in s or "风电" in s or "电站" in s or "风场" in s) else f"{s}{suffix}"

    cleaned = raw_name.strip()
    if country_long and cleaned.lower().endswith(" " + country_long.lower()):
        cleaned = cleaned[: -len(country_long) - 1].strip()
    core = _RENEW_SUFFIX_RE.sub(" ", cleaned)
    core = re.sub(r"\s+", " ", core).strip(" -_,()")
    if not core:
        core = cleaned

    tokens = re.split(r"([\s\-/()]+)", core)
    out = []
    for tok in tokens:
        if not tok or re.match(r"^[\s\-/()]+$", tok):
            out.append("-" if tok == "-" else ("" if tok.isspace() else tok))
            continue
        tu = tok.upper()
        if tu in PINYIN_EXTRA_ZH:
            out.append(PINYIN_EXTRA_ZH[tu])
        elif tu in GRDC_EXACT_DICT:
            out.append(GRDC_EXACT_DICT[tu])
        elif re.match(r"^[0-9]+$", tok):
            out.append(f"{tok}号")
        else:
            out.append(transliterate_word(tok))

    zh = "".join(out).strip("-")
    zh = re.sub(r"\s+", "", zh)
    if not zh:
        return f"{raw_name.strip()}{suffix}"
    if not zh.endswith(("电站", "风电场", "风场", "电厂")):
        zh += suffix
    return zh


def build_renewables() -> None:
    features = []
    with open(CSV_PATH, "r", encoding="utf-8") as f:
        reader = csv.DictReader(f)
        for row in reader:
            fuel = row.get("primary_fuel", "")
            if fuel not in ("Solar", "Wind"):
                continue
            lat = _parse_float(row.get("latitude", ""))
            lon = _parse_float(row.get("longitude", ""))
            if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
                continue

            cap_mw = _parse_float(row.get("capacity_mw", ""))
            comm_year = _parse_int(row.get("commissioning_year", ""))
            country_code = (row.get("country") or "").strip()
            country_long = (row.get("country_long") or "").strip()
            country_zh = COUNTRY_ZH.get(country_long, country_long or country_code)
            raw_name = (row.get("name") or "").strip()
            name_zh = translate_renewable_name(raw_name, fuel, country_long)

            gen_gwh, gen_year, gen_is_est = _pick_latest_generation(row)
            util_hours = None
            if cap_mw and cap_mw > 0 and gen_gwh is not None:
                util_hours = int(round((gen_gwh * 1000.0) / cap_mw))

            features.append({
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(lon, 5), round(lat, 5)],
                },
                "properties": {
                    "id": (row.get("gppd_idnr") or f"REN_{len(features)+1}").strip(),
                    "fuel": fuel,
                    "fuel_zh": "光伏发电" if fuel == "Solar" else "风力发电",
                    "name": raw_name,
                    "name_zh": name_zh,
                    "country": country_long,
                    "country_code": country_code,
                    "country_zh": country_zh,
                    "capacity_mw": round(cap_mw, 2) if cap_mw is not None else None,
                    "commissioning_year": comm_year,
                    "owner": (row.get("owner") or "").strip(),
                    "source": (row.get("source") or "").strip(),
                    "url": (row.get("url") or "").strip(),
                    "gen_gwh": gen_gwh,
                    "gen_year": gen_year,
                    "gen_is_est": gen_is_est,
                    "util_hours": util_hours,
                },
            })

    features.sort(key=lambda x: -(x["properties"].get("capacity_mw") or 0))
    gj = {
        "type": "FeatureCollection",
        "name": "WRI_Global_Solar_Wind_Plants",
        "features": features,
    }
    with open(OUT_RENEWABLES, "w", encoding="utf-8") as f:
        json.dump(gj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"EXPORTED {len(features)} solar/wind plants -> {OUT_RENEWABLES} ({OUT_RENEWABLES.stat().st_size / 1024 / 1024:.2f} MB)")


def _ring_area_km2_and_centroid(ring: List[List[float]]) -> Tuple[float, float, float]:
    if not ring or len(ring) < 3:
        return 0.0, 0.0, 0.0
    n = len(ring)
    cx = sum(pt[0] for pt in ring) / n
    cy = sum(pt[1] for pt in ring) / n
    cos_lat = math.cos(math.radians(max(-85.0, min(85.0, cy))))
    km_per_deg_lat = 111.132
    km_per_deg_lon = 111.320 * cos_lat
    area2 = 0.0
    for i in range(n - 1):
        x1, y1 = ring[i][0] * km_per_deg_lon, ring[i][1] * km_per_deg_lat
        x2, y2 = ring[i + 1][0] * km_per_deg_lon, ring[i + 1][1] * km_per_deg_lat
        area2 += x1 * y2 - x2 * y1
    return abs(area2) * 0.5, cx, cy


def _classify_glacier_region(lon: float, lat: float) -> Tuple[str, str]:
    if lat >= 60:
        return "极地/高纬冰川区", "Arctic / High-Latitude"
    if lat <= -60:
        return "南极冰盖", "Antarctica"
    if 68 <= lon <= 88 and 39.5 <= lat <= 45.5:
        return "天山山脉冰川区", "Tian Shan Glaciers"
    if 70 <= lon <= 78 and 35.5 <= lat <= 39.5:
        return "帕米尔-喀喇昆仑冰川区", "Pamir-Karakoram Glaciers"
    if 78 <= lon <= 104 and 27 <= lat <= 39.5:
        return "青藏高原-喜马拉雅冰川区", "Tibetan Plateau & Himalaya"
    if 84 <= lon <= 95 and 45.5 <= lat <= 51:
        return "阿尔泰山冰川区", "Altai Glaciers"
    if 40 <= lon <= 50 and 40 <= lat <= 44:
        return "高加索山脉冰川区", "Caucasus Glaciers"
    if 5 <= lon <= 16 and 44 <= lat <= 48:
        return "阿尔卑斯山冰川区", "European Alps"
    if -170 <= lon <= -110 and 45 <= lat <= 62:
        return "落基山-阿拉斯加冰川区", "Alaska & Rockies"
    if -78 <= lon <= -64 and -56 <= lat <= -10:
        return "安第斯山脉冰川区", "Andes Glaciers"
    if 166 <= lon <= 175 and -46 <= lat <= -42:
        return "南阿尔卑斯山冰川区", "Southern Alps (NZ)"
    return "山地冰川区", "Mountain Glaciers"


def build_glaciers() -> None:
    with open(GLACIER_RAW_PATH, "r", encoding="utf-8") as f:
        raw_gj = json.load(f)

    out_feats = []
    for idx, feat in enumerate(raw_gj.get("features", [])):
        geom = feat.get("geometry")
        if not geom:
            continue
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue

        total_area = 0.0
        w_lon, w_lat = 0.0, 0.0
        polys = [coords] if gtype == "Polygon" else (coords if gtype == "MultiPolygon" else [])
        for poly in polys:
            if not poly or not poly[0]:
                continue
            a, cx, cy = _ring_area_km2_and_centroid(poly[0])
            total_area += a
            w_lon += cx * max(a, 0.01)
            w_lat += cy * max(a, 0.01)

        if total_area <= 0:
            continue
        denom = sum(max(_ring_area_km2_and_centroid(p[0])[0], 0.01) for p in polys if p and p[0]) or 1.0
        clon = w_lon / denom
        clat = w_lat / denom
        # 过滤南极冰盖极庞大面元（保留阿尔卑斯/天山/帕米尔/青藏/阿拉斯加/安第斯等流域冰川，南极可保留但标注）
        reg_zh, reg_en = _classify_glacier_region(clon, clat)
        raw_name = (feat.get("properties") or {}).get("name") or ""
        name_zh = f"{reg_zh} #{idx+1}" if not raw_name else f"{raw_name} ({reg_zh})"

        out_feats.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "id": f"GLACIER_{idx+1}",
                "name": raw_name or f"{reg_en} #{idx+1}",
                "name_zh": name_zh,
                "region_zh": reg_zh,
                "region_en": reg_en,
                "area_km2": round(total_area, 2),
                "centroid": [round(clon, 4), round(clat, 4)],
            },
        })

    gj = {
        "type": "FeatureCollection",
        "name": "NaturalEarth_Global_Glaciers",
        "features": out_feats,
    }
    with open(OUT_GLACIERS, "w", encoding="utf-8") as f:
        json.dump(gj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"EXPORTED {len(out_feats)} glaciers -> {OUT_GLACIERS} ({OUT_GLACIERS.stat().st_size / 1024 / 1024:.2f} MB)")


if __name__ == "__main__":
    build_renewables()
    build_glaciers()
