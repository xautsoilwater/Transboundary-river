#!/usr/bin/env python3
"""
补充中国区域湖泊与主要河网：
1. 从 Natural Earth 10m 湖泊 (ne_10m_lakes.geojson) 提取中国范围湖泊，去重后合并至 data/central_asia_lakes.geojson；
2. 从 Natural Earth 10m 河流 (ne_10m_rivers_lake_centerlines.geojson) 提取中国范围河网，去重后合并至 data/river_network.geojson。
"""

import json
import math
from pathlib import Path
from typing import List, Tuple

ROOT_DIR = Path(__file__).resolve().parent.parent
LAKES_PATH = ROOT_DIR / "data" / "central_asia_lakes.geojson"
RIVERS_PATH = ROOT_DIR / "data" / "river_network.geojson"
NE_LAKES = ROOT_DIR / "data" / "raw" / "china_hydro" / "ne_10m_lakes.geojson"
NE_RIVERS = ROOT_DIR / "data" / "raw" / "china_hydro" / "ne_10m_rivers_lake_centerlines.geojson"

CN_LON_MIN, CN_LON_MAX = 73.0, 135.5
CN_LAT_MIN, CN_LAT_MAX = 18.0, 53.6

RIVER_ZH_MAP = {
    "Yangtze": "长江", "Chang Jiang": "长江", "Yellow": "黄河", "Huang He": "黄河",
    "Pearl": "珠江", "Xi": "西江", "Xi Jiang": "西江", "Amur": "黑龙江",
    "Songhua": "松花江", "Nen": "嫩江", "Liao": "辽河", "Hai": "海河",
    "Huai": "淮河", "Han": "汉江", "Min": "闽江", "Min Jiang": "闽江",
    "Jialing": "嘉陵江", "Yalong": "雅砻江", "Dadu": "大渡河", "Wu": "乌江",
    "Yuan": "沅江", "Xiang": "湘江", "Gan": "赣江", "Wei": "渭河",
    "Fen": "汾河", "Yi": "沂河", "Luan": "滦河", "Yalu": "鸭绿江",
    "Tumen": "图们江", "Ussuri": "乌苏里江", "Tarim": "塔里木河",
    "Yarkand": "叶尔羌河", "Hotan": "和田河", "Aksu": "阿克苏河",
    "Ili": "伊犁河", "Irtysh": "额尔齐斯河", "Ertix": "额尔齐斯河",
    "Mekong": "澜沧江", "Lancang": "澜沧江", "Salween": "怒江", "Nu": "怒江",
    "Brahmaputra": "雅鲁藏布江", "Yarlung Tsangpo": "雅鲁藏布江",
    "Qiantang": "钱塘江", "Ou": "瓯江", "Hongshui": "红水河", "Liu": "柳江",
    "Yu": "郁江", "Jinsha": "金沙江", "Tuotuo": "沱沱河", "Tongtian": "通天河",
    "Shule": "疏勒河", "Hei": "黑河", "Shiyang": "石羊河", "Kaidu": "开都河",
    "Kongque": "孔雀河", "Manas": "玛纳斯河", "Ulungur": "乌伦古河",
    "Qarqan": "车尔臣河", "Keriya": "克里雅河", "Indus": "狮泉河/印度河",
    "Sutlej": "象泉河", "Red": "元江/红河", "Yuan Jiang": "元江",
}


def in_china(lon: float, lat: float) -> bool:
    return CN_LON_MIN <= lon <= CN_LON_MAX and CN_LAT_MIN <= lat <= CN_LAT_MAX


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(min(1.0, a)))


def ring_bbox_and_area_km2(ring: List[List[float]]) -> Tuple[List[float], float, float, float]:
    xs = [p[0] for p in ring]
    ys = [p[1] for p in ring]
    bbox = [round(min(xs), 5), round(min(ys), 5), round(max(xs), 5), round(max(ys), 5)]
    cx = sum(xs) / len(xs)
    cy = sum(ys) / len(ys)
    lat_scale = 111.32
    lon_scale = 111.32 * max(0.2, math.cos(math.radians(cy)))
    area2 = 0.0
    for i in range(len(ring) - 1):
        x0, y0 = ring[i][0] * lon_scale, ring[i][1] * lat_scale
        x1, y1 = ring[i + 1][0] * lon_scale, ring[i + 1][1] * lat_scale
        area2 += x0 * y1 - x1 * y0
    return bbox, round(abs(area2) * 0.5, 1), cx, cy


def line_length_km(coords: List[List[float]]) -> float:
    total = 0.0
    for i in range(len(coords) - 1):
        total += haversine_km(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])
    return round(total, 2)


def supplement_lakes() -> int:
    existing = json.loads(LAKES_PATH.read_text(encoding="utf-8"))
    feats = existing.get("features", [])

    existing_centroids = []
    existing_names = set()
    max_idx = len(feats) + 10
    for f in feats:
        p = f.get("properties", {})
        for nm in (p.get("name"), p.get("name_en")):
            if nm:
                existing_names.add(str(nm).strip().lower())
        bb = p.get("bbox")
        if bb and len(bb) == 4:
            existing_centroids.append(((bb[0] + bb[2]) * 0.5, (bb[1] + bb[3]) * 0.5))

    ne = json.loads(NE_LAKES.read_text(encoding="utf-8"))
    added = 0
    for f in ne.get("features", []):
        geom = f.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue
        polys = [coords] if gtype == "Polygon" else (coords if gtype == "MultiPolygon" else [])
        if not polys:
            continue
        p = f.get("properties", {})
        name_en = (p.get("name") or "").strip()
        name_zh = (p.get("name_zh") or p.get("name_zht") or name_en or "中国湖泊").strip()
        scalerank = int(p.get("scalerank") or 5)

        for poly in polys:
            if not poly or not poly[0] or len(poly[0]) < 4:
                continue
            bbox, area_sqkm, cx, cy = ring_bbox_and_area_km2(poly[0])
            if not in_china(cx, cy):
                continue
            # 去重：名字匹配或质心 18km 内已有湖泊
            if name_en and name_en.lower() in existing_names:
                continue
            if name_zh and name_zh.lower() in existing_names:
                continue
            if any(haversine_km(cx, cy, ex, ey) < 18.0 for ex, ey in existing_centroids):
                continue

            max_idx += 1
            feats.append({
                "type": "Feature",
                "properties": {
                    "id": f"lake_cn_{max_idx}",
                    "name": name_zh,
                    "name_en": name_en or name_zh,
                    "area_sqkm": area_sqkm,
                    "type": "Lake",
                    "scalerank": scalerank,
                    "bbox": bbox,
                    "source": "Natural Earth 10m (China)",
                },
                "geometry": {"type": "Polygon", "coordinates": poly},
            })
            existing_centroids.append((cx, cy))
            if name_en:
                existing_names.add(name_en.lower())
            if name_zh:
                existing_names.add(name_zh.lower())
            added += 1

    existing["features"] = feats
    LAKES_PATH.write_text(json.dumps(existing, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Lakes supplemented: +{added} -> total {len(feats)}")
    return added


def supplement_rivers() -> int:
    existing = json.loads(RIVERS_PATH.read_text(encoding="utf-8"))
    feats = existing.get("features", [])

    existing_cn_names = set()
    for f in feats:
        p = f.get("properties", {})
        g = f.get("geometry") or {}
        coords = g.get("coordinates") or []
        if g.get("type") == "LineString" and coords:
            lon, lat = coords[0][0], coords[0][1]
            if in_china(lon, lat):
                for nm in (p.get("name"), p.get("name_en")):
                    if nm:
                        existing_cn_names.add(str(nm).strip().lower())

    ne = json.loads(NE_RIVERS.read_text(encoding="utf-8"))
    added = 0
    seq = 1
    for f in ne.get("features", []):
        geom = f.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue
        lines = [coords] if gtype == "LineString" else (coords if gtype == "MultiLineString" else [])
        if not lines:
            continue

        p = f.get("properties", {})
        name_en = (p.get("name") or "").strip()
        name_zh = (p.get("name_zh") or RIVER_ZH_MAP.get(name_en) or name_en or "中国水系").strip()
        scalerank = float(p.get("scalerank") or 6.0)
        order = 1 if scalerank <= 2 else (2 if scalerank <= 5 else 3)

        # 检查是否至少有一个端点/中点在中国范围，且在中东部或尚未收录
        in_cn_lines = []
        for ln in lines:
            if len(ln) < 2:
                continue
            mid = ln[len(ln) // 2]
            if in_china(ln[0][0], ln[0][1]) or in_china(ln[-1][0], ln[-1][1]) or in_china(mid[0], mid[1]):
                in_cn_lines.append(ln)
        if not in_cn_lines:
            continue

        # 避免和新疆/西部已有同名干流重复
        if name_en and name_en.lower() in existing_cn_names:
            continue
        if name_zh and name_zh.lower() in existing_cn_names:
            continue

        for ln in in_cn_lines:
            length_km = line_length_km(ln)
            if length_km < 15.0:
                continue
            rid = f"RIV-CN-{seq:04d}"
            seq += 1
            feats.append({
                "type": "Feature",
                "properties": {
                    "id": rid,
                    "name": name_zh,
                    "name_en": name_en or name_zh,
                    "name_alt": "",
                    "order": order,
                    "length_km": length_km,
                    "dataset": "rivers2",
                    "dataset_label": "骨干命名水系 (rivers2)",
                    "source": "Natural Earth 10m (China)",
                    "color": "#0EA5E9",
                    "width": 2.0 if order == 1 else (1.4 if order == 2 else 1.0),
                    "flow_rate_m3s": "--",
                    "velocity_ms": "--",
                    "salinity_g_l": "--",
                    "water_quality_grade": "II",
                    "eco_flow_ratio": 0.25,
                    "loss_rate_pct": 5.0,
                    "function_type": "天然河道",
                    "management": "水利部/流域机构",
                    "visible": True,
                    "custom_width": None,
                    "custom_color": None,
                    "custom_visible": True,
                    "riparian_states": ["中国"],
                },
                "geometry": {"type": "LineString", "coordinates": ln},
            })
            added += 1

    existing["features"] = feats
    RIVERS_PATH.write_text(json.dumps(existing, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"Rivers supplemented: +{added} -> total {len(feats)}")
    return added


if __name__ == "__main__":
    supplement_lakes()
    supplement_rivers()
