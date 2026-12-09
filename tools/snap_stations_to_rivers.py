#!/usr/bin/env python3
"""
利用高精度 river_network.geojson 对中亚及周边（46°E-95°E, 34°N-59°N）水文站坐标进行
同名河道垂足精确吸附校准（修正 2 位小数精度或估算坐标导致的岸边/旱地偏移）。
"""
import json
import math
from pathlib import Path
from typing import List, Tuple

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
RIVERS_PATH = DATA_DIR / "river_network.geojson"
STATIONS_PATH = DATA_DIR / "grdc_stations.geojson"


def haversine_km(lon1: float, lat1: float, lon2: float, lat2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def project_point_to_seg(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> Tuple[float, float]:
    dx, dy = bx - ax, by - ay
    if dx == 0.0 and dy == 0.0:
        return ax, ay
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    return ax + t * dx, ay + t * dy


def clean_rname(s: str) -> str:
    return s.replace("河", "").replace("江", "").split("(")[0].strip()


def main() -> None:
    rivers = json.load(open(RIVERS_PATH, "r", encoding="utf-8")).get("features", [])
    fc = json.load(open(STATIONS_PATH, "r", encoding="utf-8"))
    stations = fc.get("features", [])

    riv_segs: List[Tuple[str, float, float, float, float, List[List[float]]]] = []
    for f in rivers:
        p = f.get("properties") or {}
        rname = str(p.get("name") or "")
        if not rname:
            continue
        g = f.get("geometry") or {}
        segs = (
            [g["coordinates"]]
            if g.get("type") == "LineString"
            else (g.get("coordinates") or [] if g.get("type") == "MultiLineString" else [])
        )
        for s in segs:
            if len(s) >= 2:
                xs = [c[0] for c in s]
                ys = [c[1] for c in s]
                riv_segs.append((rname, min(xs), max(xs), min(ys), max(ys), s))

    snapped = 0
    for st in stations:
        p = st.get("properties") or {}
        gno = str(p.get("grdc_no") or "")
        lon, lat = st["geometry"]["coordinates"]
        if not (46.0 <= lon <= 95.0 and 34.0 <= lat <= 59.0):
            continue

        rzh = str(p.get("river_zh") or p.get("river") or "")
        crzh = clean_rname(rzh)
        if len(crzh) < 2:
            continue

        best_d = 1e9
        best_xy = None
        best_rname = ""
        for rname, x0, x1, y0, y1, s in riv_segs:
            if lon < x0 - 0.5 or lon > x1 + 0.5 or lat < y0 - 0.5 or lat > y1 + 0.5:
                continue
            crn = clean_rname(rname)
            if len(crn) < 2:
                continue
            if not (crzh in crn or crn in crzh):
                continue
            for i in range(len(s) - 1):
                nx, ny = project_point_to_seg(lon, lat, s[i][0], s[i][1], s[i + 1][0], s[i + 1][1])
                d = haversine_km(lon, lat, nx, ny)
                if d < best_d:
                    best_d = d
                    best_xy = (nx, ny)
                    best_rname = rname

        if best_xy and 0.15 < best_d <= 25.0:
            st["geometry"]["coordinates"] = [round(best_xy[0], 4), round(best_xy[1], 4)]
            snapped += 1
            if gno.startswith("BLB-") or best_d >= 3.0:
                print(
                    f"Snapped {gno:14s} {p.get('name_zh',''):16s} ({best_d:4.1f}km) -> "
                    f"[{st['geometry']['coordinates'][0]}, {st['geometry']['coordinates'][1]}] ({best_rname})"
                )

    with open(STATIONS_PATH, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))
    print(f"Total stations snapped cleanly onto matched river centerlines: {snapped}")


if __name__ == "__main__":
    main()
