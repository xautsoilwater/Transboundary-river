#!/usr/bin/env python3
"""
从 NASA GSFC Global Water Measurements (G-REALM) 官方公开接口拉取中亚及周边
(44°E–92°E, 34°N–56°N) 全部湖泊与水库的卫星雷达测高水位 (10-Day / Monthly / SWOT)
与湖泊水域面积 (Lake Extent) 实测时间序列，分片入库并自动与 central_asia_lakes.geojson 空间关联。
"""
import concurrent.futures
import http.cookiejar
import json
import math
import re
import urllib.request
from collections import defaultdict
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
TS_DIR = DATA_DIR / "nasa_gwm_timeseries"
LAKES_GEOJSON = DATA_DIR / "central_asia_lakes.geojson"
CATALOG_OUT = DATA_DIR / "nasa_gwm_catalog.json"

LON_MIN, LON_MAX = 44.0, 92.0
LAT_MIN, LAT_MAX = 34.0, 56.0

PRODUCT_PERIOD_CANDIDATES = {
    "1": ["10d"],
    "2": ["35d", "27d", "21d"],
    "21": ["27d", "35d", "21d"],
    "22": ["27d", "21d", "35d"],
    "26": ["21d", "27d", "35d"],
}


def fetch_text(url: str, timeout: int = 20) -> str | None:
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            if resp.status != 200:
                return None
            return resp.read().decode("utf-8", errors="ignore")
    except Exception:
        return None


def parse_level_txt(raw: str) -> dict | None:
    if not raw:
        return None
    egm2008_conv = None
    m_conv = re.search(r"EGM2008\s*=\s*([-+]?\d+(?:\.\d+)?)\s*m", raw)
    if m_conv:
        egm2008_conv = float(m_conv.group(1))

    obs_rows = []
    satellites = set()
    for line in raw.splitlines():
        s = line.strip()
        if not s or s.startswith("c") or ":" in s:
            continue
        parts = s.split()
        if len(parts) < 8:
            continue
        sat = parts[0]
        # 寻找 YYYYMMDD 日期字段
        date_str = None
        date_idx = -1
        for idx in (2, 1, 3):
            if idx < len(parts) and re.fullmatch(r"(19|20)\d{6}", parts[idx]):
                date_str = parts[idx]
                date_idx = idx
                break
        if not date_str:
            continue

        # 相对水位 (通常在 date_idx + 3) 与 绝对海拔 EGM2008 (通常在倒数第2列)
        rel_h = None
        abs_h = None
        try:
            cand_rel = float(parts[date_idx + 3])
            if abs(cand_rel) < 500:
                rel_h = cand_rel
        except Exception:
            pass

        if len(parts) >= 14:
            try:
                cand_abs = float(parts[-2])
                if -500 < cand_abs < 8000 and abs(cand_abs - 999.99) > 0.1 and abs(cand_abs - 9999.99) > 0.1:
                    abs_h = cand_abs
            except Exception:
                pass

        if abs_h is None and rel_h is not None and egm2008_conv is not None:
            abs_h = round(egm2008_conv + rel_h, 2)

        if rel_h is None and abs_h is None:
            continue

        satellites.add(sat)
        iso_date = f"{date_str[:4]}-{date_str[4:6]}-{date_str[6:8]}"
        obs_rows.append((iso_date, rel_h, abs_h))

    if not obs_rows:
        return None

    obs_rows.sort(key=lambda r: r[0])

    # 按月聚合 (YYYY-MM) 和按年聚合 (YYYY)
    by_month = defaultdict(list)
    by_year = defaultdict(list)
    for iso_date, rel_h, abs_h in obs_rows:
        ym = iso_date[:7]
        yr = int(iso_date[:4])
        val = abs_h if abs_h is not None else rel_h
        by_month[ym].append((val, rel_h, abs_h))
        by_year[yr].append((val, rel_h, abs_h))

    monthly_series = []
    for ym in sorted(by_month.keys()):
        vals = by_month[ym]
        mean_val = sum(v[0] for v in vals) / len(vals)
        rels = [v[1] for v in vals if v[1] is not None]
        monthly_series.append({
            "date": ym,
            "val": round(mean_val, 3),
            "rel": round(sum(rels) / len(rels), 3) if rels else None,
        })

    annual_series = []
    for yr in sorted(by_year.keys()):
        vals = by_year[yr]
        mean_val = sum(v[0] for v in vals) / len(vals)
        rels = [v[1] for v in vals if v[1] is not None]
        annual_series.append({
            "year": yr,
            "val": round(mean_val, 3),
            "rel": round(sum(rels) / len(rels), 3) if rels else None,
            "n": len(vals),
        })

    # 线性趋势 (m / 10a)
    trend_decade = 0.0
    if len(annual_series) >= 3:
        xs = [r["year"] for r in annual_series]
        ys = [r["val"] for r in annual_series]
        mx = sum(xs) / len(xs)
        my = sum(ys) / len(ys)
        num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        den = sum((x - mx) ** 2 for x in xs)
        if den > 0:
            trend_decade = round((num / den) * 10.0, 3)

    is_absolute = any(r[2] is not None for r in obs_rows)
    all_vals = [r["val"] for r in monthly_series]
    return {
        "is_absolute_m": is_absolute,
        "datum": "EGM2008 海拔水位 (m)" if is_absolute else "相对水位变化 (m)",
        "egm2008_ref_m": egm2008_conv,
        "satellites": sorted(satellites),
        "start_date": obs_rows[0][0],
        "end_date": obs_rows[-1][0],
        "obs_count": len(obs_rows),
        "valid_years": len(annual_series),
        "latest_val": monthly_series[-1]["val"],
        "max_val": round(max(all_vals), 3),
        "min_val": round(min(all_vals), 3),
        "trend_per_decade": trend_decade,
        "annual_series": annual_series,
        "monthly_series": monthly_series,
    }


def parse_extent_txt(raw: str) -> dict | None:
    if not raw:
        return None
    by_month = defaultdict(list)
    by_year = defaultdict(list)
    obs_count = 0
    first_date = None
    last_date = None

    for line in raw.splitlines():
        s = line.strip()
        if not s or not re.match(r"^(19|20)\d{6}\s+", s):
            continue
        parts = s.split()
        if len(parts) < 4:
            continue
        try:
            d = parts[0]
            area = float(parts[1])
            qflag = int(parts[3])
        except Exception:
            continue
        if area <= 0 or area >= 99990 or qflag > 1:
            continue
        iso = f"{d[:4]}-{d[4:6]}-{d[6:8]}"
        if first_date is None or iso < first_date:
            first_date = iso
        if last_date is None or iso > last_date:
            last_date = iso
        obs_count += 1
        by_month[iso[:7]].append(area)
        by_year[int(d[:4])].append(area)

    if obs_count == 0:
        return None

    monthly_series = [
        {"date": ym, "area_km2": round(sum(vals) / len(vals), 2)}
        for ym, vals in sorted(by_month.items())
    ]
    annual_series = [
        {"year": yr, "area_km2": round(sum(vals) / len(vals), 2), "n": len(vals)}
        for yr, vals in sorted(by_year.items())
    ]
    all_a = [r["area_km2"] for r in monthly_series]
    return {
        "start_date": first_date,
        "end_date": last_date,
        "obs_count": obs_count,
        "latest_area_km2": monthly_series[-1]["area_km2"],
        "max_area_km2": round(max(all_a), 2),
        "min_area_km2": round(min(all_a), 2),
        "annual_series": annual_series,
        "monthly_series": monthly_series,
    }


def fetch_one_lake(lake_rec: dict) -> dict | None:
    lid = str(lake_rec["id"]).strip()
    lid_pad = lid.zfill(6)
    level_data = None
    level_url = None
    extent_data = None
    extent_url = None

    # 1. 拉取水位产品
    if lake_rec.get("has_nrt"):
        u = f"https://earth.gsfc.nasa.gov/gwm/timeseries/lake{lid_pad}.10d.2.txt"
        parsed = parse_level_txt(fetch_text(u))
        if parsed:
            level_data = parsed
            level_url = u

    if level_data is None and lake_rec.get("has_monthly"):
        ptype = str(lake_rec.get("monthly_ptype") or "22")
        for period in PRODUCT_PERIOD_CANDIDATES.get(ptype, ["27d", "21d", "35d"]):
            u = f"https://earth.gsfc.nasa.gov/gwm/timeseries/lake{lid_pad}.{period}.2.txt"
            parsed = parse_level_txt(fetch_text(u))
            if parsed:
                level_data = parsed
                level_url = u
                break

    # 2. 拉取水域面积产品
    if lake_rec.get("has_extent"):
        u = f"https://earth.gsfc.nasa.gov/gwm/timeseries/lake{lid_pad}.ext.2.txt"
        parsed = parse_extent_txt(fetch_text(u))
        if parsed:
            extent_data = parsed
            extent_url = u

    if level_data is None and extent_data is None:
        return None

    out = {
        "nasa_id": lid,
        "name": lake_rec["name"],
        "lon": round(lake_rec["lon"], 4),
        "lat": round(lake_rec["lat"], 4),
        "source": "NASA GSFC G-REALM / Global Water Measurements",
        "source_url": f"https://earth.gsfc.nasa.gov/gwm/lake/{lid}",
        "level_url": level_url,
        "extent_url": extent_url,
        "level": level_data,
        "extent": extent_data,
    }
    (TS_DIR / f"{lid}.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return out


def compute_geom_bbox_and_center(geom: dict):
    coords = []
    gtype = geom.get("type")
    if gtype == "Polygon":
        for ring in geom.get("coordinates", []):
            coords.extend(ring)
    elif gtype == "MultiPolygon":
        for poly in geom.get("coordinates", []):
            for ring in poly:
                coords.extend(ring)
    if not coords:
        return None
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    return (min(lons), min(lats), max(lons), max(lats), sum(lons) / len(lons), sum(lats) / len(lats), coords)


def main():
    TS_DIR.mkdir(parents=True, exist_ok=True)
    cj = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))
    opener.addheaders = [("User-Agent", "Mozilla/5.0"), ("X-Requested-With", "XMLHttpRequest")]

    print("[1/4] Fetching NASA GWM global catalog...")
    html = opener.open("https://earth.gsfc.nasa.gov/gwm/lake/Index", timeout=20).read().decode("utf-8", errors="ignore")
    ssid = re.search(r"const\s+ssid\s*=\s*'([^']+)'", html).group(1)
    raw = opener.open(f"https://earth.gsfc.nasa.gov/gwm/lake/FindAll/9999/{ssid}", timeout=30).read().decode("utf-8", errors="ignore")
    catalog = json.loads(raw[6:])

    merged = {}
    for cat_key, flag in [("nrt", "has_nrt"), ("monthly", "has_monthly"), ("extent", "has_extent")]:
        for item in catalog.get(cat_key, []):
            lon = float(item.get("lon", -999))
            if lon > 180:
                lon -= 360
            lat = float(item.get("lat", -999))
            if not (LON_MIN <= lon <= LON_MAX and LAT_MIN <= lat <= LAT_MAX):
                continue
            lid = str(item.get("id")).strip()
            rec = merged.setdefault(lid, {
                "id": lid,
                "name": item.get("name", f"Lake {lid}"),
                "lon": lon,
                "lat": lat,
                "has_nrt": False,
                "has_monthly": False,
                "has_extent": False,
                "monthly_ptype": None,
            })
            rec[flag] = True
            if cat_key == "monthly":
                rec["monthly_ptype"] = item.get("product_type")

    print(f"[2/4] Found {len(merged)} unique Central Asia lakes/reservoirs in NASA GWM. Downloading timeseries...")
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=10) as ex:
        futs = [ex.submit(fetch_one_lake, rec) for rec in merged.values()]
        for f in concurrent.futures.as_completed(futs):
            r = f.result()
            if r:
                results.append(r)

    results.sort(key=lambda r: r["name"])
    print(f"[3/4] Successfully ingested {len(results)} lakes with real NASA timeseries!")

    # 空间匹配到 central_asia_lakes.geojson
    print(f"[4/4] Linking NASA timeseries to {LAKES_GEOJSON.name}...")
    gj = json.loads(LAKES_GEOJSON.read_text(encoding="utf-8"))
    lake_geoms = []
    for idx, feat in enumerate(gj.get("features", [])):
        info = compute_geom_bbox_and_center(feat.get("geometry") or {})
        if info:
            lake_geoms.append((idx, feat, info))

    matched_count = 0
    catalog_summary = []
    for rec in results:
        rlon, rlat = rec["lon"], rec["lat"]
        best_feat = None
        best_score = 999.0
        for _idx, feat, (minx, miny, maxx, maxy, cx, cy, coords) in lake_geoms:
            # 快速包围盒粗筛 (放宽 0.35 度)
            if not (minx - 0.35 <= rlon <= maxx + 0.35 and miny - 0.35 <= rlat <= maxy + 0.35):
                continue
            # 计算到轮廓最近点距离（抽样加速）
            step = max(1, len(coords) // 120)
            min_d = min(math.hypot(c[0] - rlon, c[1] - rlat) for c in coords[::step])
            inside_bonus = 0.0 if (minx <= rlon <= maxx and miny <= rlat <= maxy) else 0.08
            score = min_d + inside_bonus
            if score < best_score:
                best_score = score
                best_feat = feat

        linked_name = None
        if best_feat is not None and best_score <= 0.35:
            p = best_feat.setdefault("properties", {})
            # 若同一大湖被多个 NASA 轨道命中，优先保留包含水位且记录更长的产品
            old_n = int(p.get("nasa_obs_count") or 0)
            new_n = (rec["level"]["obs_count"] if rec["level"] else 0) + (rec["extent"]["obs_count"] if rec["extent"] else 0)
            if new_n >= old_n or not p.get("nasa_gwm_id"):
                p["nasa_gwm_id"] = rec["nasa_id"]
                p["nasa_gwm_name"] = rec["name"]
                p["nasa_has_level"] = bool(rec["level"])
                p["nasa_has_extent"] = bool(rec["extent"])
                p["nasa_obs_count"] = new_n
                p["nasa_latest_date"] = (rec["level"]["end_date"] if rec["level"] else rec["extent"]["end_date"])
                matched_count += 1
            linked_name = p.get("name") or p.get("name_en")

        catalog_summary.append({
            "nasa_id": rec["nasa_id"],
            "name": rec["name"],
            "linked_lake_name": linked_name,
            "lon": rec["lon"],
            "lat": rec["lat"],
            "has_level": bool(rec["level"]),
            "has_extent": bool(rec["extent"]),
            "latest_date": (rec["level"]["end_date"] if rec["level"] else rec["extent"]["end_date"]),
            "latest_level_m": rec["level"]["latest_val"] if rec["level"] else None,
            "latest_area_km2": rec["extent"]["latest_area_km2"] if rec["extent"] else None,
        })

    LAKES_GEOJSON.write_text(json.dumps(gj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    CATALOG_OUT.write_text(json.dumps(catalog_summary, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"Done! Linked {matched_count} lake polygons in central_asia_lakes.geojson.")
    print("Top matched lakes:")
    for item in catalog_summary:
        if item["linked_lake_name"]:
            print(f"  NASA #{item['nasa_id']} {item['name']} <-> {item['linked_lake_name']} | level={item['has_level']} ({item['latest_level_m']}m) | extent={item['has_extent']} ({item['latest_area_km2']}km²)")


if __name__ == "__main__":
    main()
