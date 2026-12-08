#!/usr/bin/env python3
"""
1. 拉取 USGS 近 30 天全球 M4.5+ 地震活动 GeoJSON (earthquake.usgs.gov)，
   清洗震级、深度、发震时间与中文地名，导出为 wefe_dss_platform/data/earthquakes.geojson。
2. 拉取 Natural Earth 10m 盐沼/干盐湖矢量 (ne_10m_playas.geojson)，
   核算面积与质心并补齐中文名称，导出为 wefe_dss_platform/data/playas.geojson。
"""

import datetime
import json
import math
import re
import urllib.request
from pathlib import Path
from typing import List, Tuple

from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_EQ = ROOT_DIR / "data" / "earthquakes.geojson"
OUT_PLAYA = ROOT_DIR / "data" / "playas.geojson"

REGION_ZH = {
    "Tajikistan": "塔吉克斯坦",
    "Kyrgyzstan": "吉尔吉斯斯坦",
    "Uzbekistan": "乌兹别克斯坦",
    "Kazakhstan": "哈萨克斯坦",
    "Turkmenistan": "土库曼斯坦",
    "Afghanistan": "阿富汗",
    "Pakistan": "巴基斯坦",
    "India": "印度",
    "China": "中国",
    "Xinjiang": "新疆",
    "Xizang": "西藏",
    "Sichuan": "四川",
    "Yunnan": "云南",
    "Qinghai": "青海",
    "Taiwan": "中国台湾",
    "Iran": "伊朗",
    "Turkey": "土耳其",
    "Russia": "俄罗斯",
    "Japan": "日本",
    "Indonesia": "印度尼西亚",
    "Philippines": "菲律宾",
    "Chile": "智利",
    "Peru": "秘鲁",
    "Mexico": "墨西哥",
    "Alaska": "阿拉斯加",
    "California": "加利福尼亚",
    "New Zealand": "新西兰",
    "Greece": "希腊",
    "Italy": "意大利",
    "Nepal": "尼泊尔",
    "Myanmar": "缅甸",
}


def _translate_place(place: str) -> str:
    if not place:
        return "未知震区"
    s = place.strip()
    for en, zh in REGION_ZH.items():
        s = re.sub(rf"\b{re.escape(en)}\b", zh, s, flags=re.IGNORECASE)
    s = re.sub(r"\bkm\s+(NNE|NNW|SSE|SSW|ENE|ESE|WNW|WSW|NE|NW|SE|SW|N|S|E|W)\s+of\b", "km 处 ·", s)
    s = s.replace("region", "地区").replace("border", "边境")
    return s


def build_earthquakes() -> None:
    url = "https://earthquake.usgs.gov/earthquakes/feed/v1.0/summary/4.5_month.geojson"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        gj = json.loads(r.read().decode("utf-8"))

    out = []
    for ft in gj.get("features", []):
        geom = ft.get("geometry") or {}
        coords = geom.get("coordinates") or []
        if len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        depth_km = round(float(coords[2]), 1) if len(coords) >= 3 and coords[2] is not None else None
        p = ft.get("properties") or {}
        mag = p.get("mag")
        if mag is None:
            continue
        t_ms = p.get("time")
        time_str = ""
        if t_ms:
            dt = datetime.datetime.fromtimestamp(t_ms / 1000.0, tz=datetime.timezone.utc) + datetime.timedelta(hours=8)
            time_str = dt.strftime("%Y-%m-%d %H:%M (UTC+8)")
        place = (p.get("place") or "").strip()

        out.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
            "properties": {
                "id": ft.get("id") or f"EQ_{len(out)+1}",
                "mag": round(float(mag), 1),
                "depth_km": depth_km,
                "place": place,
                "place_zh": _translate_place(place),
                "time_str": time_str,
                "tsunami": int(p.get("tsunami") or 0),
                "alert": p.get("alert") or "",
                "url": p.get("url") or "",
            },
        })

    out.sort(key=lambda x: -(x["properties"].get("mag") or 0))
    with open(OUT_EQ, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "name": "USGS_M45_Earthquakes", "features": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"EXPORTED {len(out)} earthquakes -> {OUT_EQ} ({OUT_EQ.stat().st_size / 1024:.1f} KB)")


def _ring_area(ring: List[List[float]]) -> Tuple[float, float, float]:
    if not ring or len(ring) < 3:
        return 0.0, 0.0, 0.0
    cx = sum(pt[0] for pt in ring) / len(ring)
    cy = sum(pt[1] for pt in ring) / len(ring)
    cos_lat = math.cos(math.radians(max(-85.0, min(85.0, cy))))
    kx, ky = 111.320 * cos_lat, 111.132
    a2 = 0.0
    for i in range(len(ring) - 1):
        a2 += (ring[i][0] * kx) * (ring[i + 1][1] * ky) - (ring[i + 1][0] * kx) * (ring[i][1] * ky)
    return abs(a2) * 0.5, cx, cy


def build_playas() -> None:
    url = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_playas.geojson"
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=25) as r:
        gj = json.loads(r.read().decode("utf-8"))

    out = []
    for idx, ft in enumerate(gj.get("features", [])):
        geom = ft.get("geometry")
        if not geom or not geom.get("coordinates"):
            continue
        p = ft.get("properties") or {}
        raw_name = (p.get("name") or p.get("name_en") or "").strip()
        polys = [geom["coordinates"]] if geom["type"] == "Polygon" else (geom["coordinates"] if geom["type"] == "MultiPolygon" else [])
        area = 0.0
        clon, clat = 0.0, 0.0
        for poly in polys:
            if poly and poly[0]:
                a, cx, cy = _ring_area(poly[0])
                if a > area:
                    clon, clat = cx, cy
                area += a
        if area <= 0:
            continue
        if raw_name:
            tu = raw_name.upper()
            zh = GRDC_EXACT_DICT.get(tu, "".join(transliterate_word(t) for t in re.split(r"[\s\-]+", raw_name) if t))
            if not zh.endswith(("盐沼", "盐湖", "干湖", "沼")):
                zh += "盐沼"
        else:
            zh = f"干盐湖/盐沼 #{idx+1}"

        out.append({
            "type": "Feature",
            "geometry": geom,
            "properties": {
                "id": f"PLAYA_{idx+1}",
                "name": raw_name or f"Playa #{idx+1}",
                "name_zh": zh,
                "area_km2": round(area, 2),
                "centroid": [round(clon, 4), round(clat, 4)],
            },
        })

    with open(OUT_PLAYA, "w", encoding="utf-8") as f:
        json.dump({"type": "FeatureCollection", "name": "NaturalEarth_Playas", "features": out}, f, ensure_ascii=False, separators=(",", ":"))
    print(f"EXPORTED {len(out)} playas -> {OUT_PLAYA} ({OUT_PLAYA.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    build_earthquakes()
    build_playas()
