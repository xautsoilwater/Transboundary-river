#!/usr/bin/env python3
"""
从联合国 FAO AQUAMAPS 官方 WFS 接口拉取中亚、中东及南亚/东亚三大水坝数据库，
统一字段结构并按空间名称去重，输出为标准 GeoJSON: data/fao_dams.geojson。
"""

import json
import os
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

from shapely.geometry import Point, shape

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_PATH = os.path.join(BASE_DIR, "data", "fao_dams.geojson")
LAKES_PATH = os.path.join(BASE_DIR, "data", "central_asia_lakes.geojson")

# 对 FAO 原始数据中误填为水库/湖泊质心的枢纽校正至真实混凝土/土石主坝坝体坐标 (lon, lat)
DAM_EXACT_COORDS: Dict[str, Tuple[float, float]] = {
    "chardarya": (67.9636, 41.2547),
    "kapshagay": (77.0880, 43.9220),
    "bukhtarma (zaisan lake)": (83.3478, 49.6600),
}

WFS_SOURCES: List[Tuple[str, str]] = [
    ("中亚", "aquamaps:dams_central_asia"),
    ("中东", "aquamaps:dams_middleeast_38078"),
    ("南亚与东亚", "aquamaps:dams_southern_eastern_asia"),
]

PURPOSE_LABELS = [
    (["irrigation"], "灌溉"),
    (["hydroel", "electricit"], "水电"),
    (["flood"], "防洪"),
    (["water_sup", "supply"], "供水"),
    (["navig", "navigation"], "航运"),
    (["recreat", "recreation"], "文旅"),
    (["livestock"], "畜牧"),
    (["pollution"], "治污"),
    (["other"], "其他"),
]


def _to_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        num = float(val)
        if num <= 0:
            return None
        return round(num, 2)
    except (TypeError, ValueError):
        return None


def _to_year(val: Any) -> Optional[int]:
    if val is None or val == "":
        return None
    try:
        y = int(float(val))
        return y if 1800 <= y <= 2035 else None
    except (TypeError, ValueError):
        return None


def _clean_str(val: Any) -> str:
    if val is None:
        return ""
    s = str(val).strip()
    return "" if s.lower() in ("none", "null", "na", "n/a") else s


def fetch_wfs_geojson(type_name: str) -> List[Dict[str, Any]]:
    url = (
        "https://data.apps.fao.org/map/gsrv/gsrv1/aquamaps/wfs"
        f"?service=WFS&version=2.0.0&request=GetFeature&typeNames={type_name}&outputFormat=application/json"
    )
    print(f"  [WFS 请求] {type_name} ...")
    req = urllib.request.Request(url, headers={"User-Agent": "WEFE-DSS-Platform/2.0"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        payload = json.loads(resp.read().decode("utf-8"))
    feats = payload.get("features", [])
    print(f"  [获取完成] {type_name}: {len(feats)} 条")
    return feats


def extract_lonlat(feat: Dict[str, Any], props: Dict[str, Any]) -> Optional[Tuple[float, float]]:
    geom = feat.get("geometry") or {}
    coords = geom.get("coordinates")
    gtype = geom.get("type")
    if gtype == "Point" and isinstance(coords, list) and len(coords) >= 2:
        lon, lat = coords[0], coords[1]
    elif gtype == "MultiPoint" and isinstance(coords, list) and coords and len(coords[0]) >= 2:
        lon, lat = coords[0][0], coords[0][1]
    else:
        lon, lat = props.get("long") or props.get("lon"), props.get("lat")
    try:
        lon_f, lat_f = float(lon), float(lat)
        if -180.0 <= lon_f <= 180.0 and -90.0 <= lat_f <= 90.0 and not (lon_f == 0.0 and lat_f == 0.0):
            return round(lon_f, 5), round(lat_f, 5)
    except (TypeError, ValueError):
        return None
    return None


def main() -> None:
    seen_keys = set()
    cleaned_features: List[Dict[str, Any]] = []
    region_counts: Dict[str, int] = {}

    for region, type_name in WFS_SOURCES:
        feats = fetch_wfs_geojson(type_name)
        for feat in feats:
            props = feat.get("properties") or {}
            lonlat = extract_lonlat(feat, props)
            if not lonlat:
                continue
            lon, lat = lonlat
            name = _clean_str(props.get("name")) or _clean_str(props.get("alter_name")) or "Unnamed Dam"
            dedup_key = (name.lower(), round(lon, 2), round(lat, 2))
            if dedup_key in seen_keys:
                continue
            seen_keys.add(dedup_key)

            coord_calibrated = False
            raw_coords = None
            if name.lower() in DAM_EXACT_COORDS:
                raw_coords = [lon, lat]
                lon, lat = DAM_EXACT_COORDS[name.lower()]
                coord_calibrated = True

            purposes = []
            for p_keys, p_zh in PURPOSE_LABELS:
                if any(_clean_str(props.get(pk)).lower() in ("x", "yes", "1", "true", "y") for pk in p_keys):
                    purposes.append(p_zh)

            sediment_val = _to_float(props.get("sediment") if props.get("sediment") is not None else props.get("sedimentat"))
            refer_str = _clean_str(props.get("refer") or props.get("natl_ref"))
            other_ref_str = _clean_str(props.get("other_ref"))
            validated_flag = _clean_str(props.get("validated")).lower() in ("x", "yes", "1", "true", "y")

            norm_props = {
                "id": f"FAO-DAM-{len(cleaned_features) + 1:04d}",
                "name": name,
                "alter_name": _clean_str(props.get("alter_name")),
                "country": _clean_str(props.get("country")),
                "iso": _clean_str(props.get("iso")),
                "region": region,
                "admin": _clean_str(props.get("admin")),
                "nearest_city": _clean_str(props.get("nearest") or props.get("city")),
                "river": _clean_str(props.get("river")),
                "maj_basin": _clean_str(props.get("maj_basin") or props.get("major_basi")),
                "sub_basin": _clean_str(props.get("sub_basin")),
                "completed": _to_year(props.get("completed") if props.get("completed") is not None else props.get("year")),
                "height_m": _to_float(props.get("height")),
                "capacity_hm3": _to_float(props.get("capacity")),
                "area_km2": _to_float(props.get("area")),
                "sediment": sediment_val,
                "purposes": purposes,
                "refer": refer_str,
                "other_ref": other_ref_str,
                "validated": validated_flag,
                "notes": _clean_str(props.get("notes")),
                "source": "UN FAO AQUASTAT / AQUAMAPS",
            }
            if coord_calibrated and raw_coords:
                norm_props["coord_calibrated"] = True
                norm_props["raw_coords"] = raw_coords
            cleaned_features.append(
                {
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [lon, lat]},
                    "properties": norm_props,
                }
            )
            region_counts[region] = region_counts.get(region, 0) + 1

    # 空间拓扑防御核验: 确保 0 座水坝误落在水库/湖泊多边形内部
    inside_list = []
    if os.path.exists(LAKES_PATH):
        with open(LAKES_PATH, "r", encoding="utf-8") as lf:
            lake_geoms = [
                (lf_feat["properties"].get("name") or "?", shape(lf_feat["geometry"]))
                for lf_feat in json.load(lf).get("features", [])
            ]
        for feat in cleaned_features:
            lon, lat = feat["geometry"]["coordinates"]
            pt = Point(lon, lat)
            for lname, lgeom in lake_geoms:
                if lgeom.contains(pt):
                    inside_list.append((feat["properties"]["name"], lname, lon, lat))
                    break
    print(f"空间拓扑校验: 落入水库/湖泊内部水坝数 = {len(inside_list)}")
    if inside_list:
        for item in inside_list:
            print("  [警告] 仍在湖库内部:", item)

    os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(
            {
                "type": "FeatureCollection",
                "name": "fao_dams",
                "source": "UN FAO AQUAMAPS WFS",
                "total": len(cleaned_features),
                "features": cleaned_features,
            },
            f,
            ensure_ascii=False,
            separators=(",", ":"),
        )

    size_kb = os.path.getsize(OUT_PATH) / 1024.0
    print(f"\n=== 写出完成: {OUT_PATH} ({size_kb:.1f} KB) ===")
    print(f"总去重水坝数: {len(cleaned_features)} 座 | 区域分布: {region_counts}")

    top5 = sorted(
        [f["properties"] for f in cleaned_features if f["properties"]["capacity_hm3"] is not None],
        key=lambda x: x["capacity_hm3"],
        reverse=True,
    )[:5]
    print("最大库容前 5 座水坝:")
    for d in top5:
        print(f"  - {d['name']} ({d['country']}, {d['region']}) | 库容 {d['capacity_hm3']} hm³ | 河流 {d['river']}")


if __name__ == "__main__":
    main()
