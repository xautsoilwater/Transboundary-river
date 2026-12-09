#!/usr/bin/env python3
"""
1. 严格清理 grdc_stations.geojson 中所有无实测时间序列数据的空壳站点；
2. 修复/重建 CDR2 新疆 4 个带 1990-2024 实测+重建序列站点为标准 grdc_timeseries Schema；
3. 导入 R-ArcticNET (Ob Basin & Irtysh) 全部带真实逐月实测序列的新增站点（> 3km 去重，至少 24 个有效月）；
4. 确保平台中 100% 保留站点均具备真实时间序列数据。
"""
import csv
import io
import json
import math
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import shapefile

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
STATIONS_PATH = DATA_DIR / "grdc_stations.geojson"
TS_DIR = DATA_DIR / "grdc_timeseries"
CDR2_ZIP = DATA_DIR / "external_gauges" / "CDR2dataset.zip"
OB_ATTR_PATH = DATA_DIR / "external_gauges" / "r_arcticnet" / "Ob_Attributes.txt"
OB_DATA_PATH = DATA_DIR / "external_gauges" / "r_arcticnet" / "Ob_Data_m3_s.txt"

MONTH_COLS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

CDR2_RIVER_ZH = {
    "Boertala": "博尔塔拉河",
    "Talimu": "塔里木河",
    "Kaidou": "开都河",
    "Muzhati": "木扎提河",
}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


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


def build_standard_ts(
    grdc_no: str,
    station: str,
    name_cn: str,
    river: str,
    country: str,
    area_km2: float,
    altitude_m: float,
    data_source: str,
    monthly_records: List[Tuple[int, int, float]],
) -> Optional[Dict[str, Any]]:
    if len(monthly_records) < 12:
        return None
    monthly_records.sort()
    by_year: Dict[int, List[float]] = defaultdict(list)
    by_month: Dict[int, List[float]] = defaultdict(list)
    all_q: List[float] = []
    for yr, mo, qv in monthly_records:
        by_year[yr].append(qv)
        by_month[mo].append(qv)
        all_q.append(qv)

    annual_series = [
        {"year": yr, "obs_q": round(sum(vs) / len(vs), 2)}
        for yr, vs in sorted(by_year.items())
        if len(vs) >= 6
    ]
    if not annual_series:
        return None

    monthly_climatology = [
        {"month": m, "mean_q": round(sum(by_month[m]) / len(by_month[m]), 2)}
        for m in range(1, 13)
        if by_month[m]
    ]
    monthly_recent = [
        {"year": yr, "month": mo, "date": f"{yr:04d}-{mo:02d}", "q": round(qv, 3)}
        for yr, mo, qv in monthly_records[-180:]
    ]

    return {
        "grdc_no": grdc_no,
        "station": station,
        "name_cn": name_cn,
        "river": river,
        "country": country,
        "area_km2": round(area_km2, 1) if area_km2 else 0,
        "altitude_m": round(altitude_m, 1) if altitude_m else 0,
        "data_source": data_source,
        "mean_q": round(sum(all_q) / len(all_q), 2),
        "max_q": round(max(all_q), 2),
        "min_q": round(min(all_q), 2),
        "valid_years": len(annual_series),
        "valid_months": len(monthly_records),
        "trend_per_decade": compute_trend_per_decade(annual_series),
        "annual_series": annual_series,
        "monthly_climatology": monthly_climatology,
        "monthly_recent": monthly_recent,
    }


def infer_ob_country(name: str, lon: float, lat: float) -> str:
    up = name.upper()
    if any(k in up for k in ["BUKHTARM", "UST'-KAMEN", "PAVLODAR", "SEMIPALAT", "ISHIM", "PETROPAVLOVSK", "AKMOL", "KAMYSHINKA", "SERGEEVKA", "KAZGORODOK", "TERO-AKKAN", "UDARNY"]):
        return "KZ"
    if lat < 54.5 and 62.0 <= lon <= 86.0 and ("IRT" in up or "ISHIM" in up or "TOBOL" in up or "BUKHT" in up or "UBA" in up or "ULBA" in up):
        if lat < 51.0 or (lat < 53.5 and lon > 75.5):
            return "KZ"
    return "RU"


def main() -> None:
    TS_DIR.mkdir(parents=True, exist_ok=True)
    with open(STATIONS_PATH, "r", encoding="utf-8") as f:
        fc = json.load(f)

    # 1. 严格剔除无时间序列文件的站点（先保留有真实 grdc_timeseries/*.json 的站）
    kept_features: List[Dict[str, Any]] = []
    pruned_count = 0
    for ft in fc.get("features", []):
        p = ft.get("properties") or {}
        gno = str(p.get("grdc_no") or "")
        ts_path = TS_DIR / f"{gno}.json"
        if not gno or not ts_path.exists():
            pruned_count += 1
            continue
        kept_features.append(ft)

    feat_by_id = {str((ft.get("properties") or {}).get("grdc_no") or ""): ft for ft in kept_features}

    def has_nearby(lat: float, lon: float, radius_km: float = 3.0) -> bool:
        for ft in kept_features:
            c = (ft.get("geometry") or {}).get("coordinates") or []
            if len(c) >= 2 and haversine_km(lat, lon, float(c[1]), float(c[0])) < radius_km:
                return True
        return False

    # 2. 用标准 Schema 重建 CDR2 新疆 4 个长序列站
    if CDR2_ZIP.exists():
        with zipfile.ZipFile(CDR2_ZIP) as zf:
            sf = shapefile.Reader(
                shp=io.BytesIO(zf.read("01 Gauge metadata and validation/All gauges (1196).shp")),
                dbf=io.BytesIO(zf.read("01 Gauge metadata and validation/All gauges (1196).dbf")),
            )
            fields = [fld[0] for fld in sf.fields[1:]]
            csv_names = set(zf.namelist())
            for sr in sf.iterShapeRecords():
                lon, lat = float(sr.shape.points[0][0]), float(sr.shape.points[0][1])
                if not (lon < 95.5 and lat > 35.0):
                    continue
                rec = dict(zip(fields, sr.record))
                code = str(rec.get("code") or "").strip()
                csv_rel = f"02 Reconstructed discharge series/{code}.csv"
                if csv_rel not in csv_names:
                    continue
                gno = f"CDR2-{code}"
                rvnm = str(rec.get("rvnm") or "").strip()
                rv_zh = CDR2_RIVER_ZH.get(rvnm, rvnm)
                txt = zf.read(csv_rel).decode("utf-8", errors="replace")
                by_ym: Dict[Tuple[int, int], List[float]] = defaultdict(list)
                for row in csv.DictReader(txt.splitlines()):
                    dt = str(row.get("Date") or "").strip()
                    qv_s = row.get("Q")
                    if len(dt) >= 7 and qv_s not in (None, ""):
                        try:
                            by_ym[(int(dt[:4]), int(dt[5:7]))].append(float(qv_s))
                        except ValueError:
                            pass
                monthly_records = [(yr, mo, sum(vs) / len(vs)) for (yr, mo), vs in by_ym.items()]
                ts_obj = build_standard_ts(
                    grdc_no=gno,
                    station=f"{rvnm} ({code})",
                    name_cn=f"{rv_zh}({code}站)",
                    river=rvnm,
                    country="CN",
                    area_km2=0,
                    altitude_m=0,
                    data_source="CDR2 (中国水文站实测+遥感重建长序列 1990-2024)",
                    monthly_records=monthly_records,
                )
                if ts_obj and gno in feat_by_id:
                    with open(TS_DIR / f"{gno}.json", "w", encoding="utf-8") as tf:
                        json.dump(ts_obj, tf, ensure_ascii=False, separators=(",", ":"))
                    p = feat_by_id[gno]["properties"]
                    p["name_zh"] = f"{rv_zh}({code}站)"
                    p["river_zh"] = rv_zh
                    p["valid_months"] = ts_obj["valid_months"]
                    p["mean_q_m3s"] = ts_obj["mean_q"]
                    p["max_q_m3s"] = ts_obj["max_q"]
                    p["start_year"] = ts_obj["annual_series"][0]["year"]
                    p["end_year"] = ts_obj["annual_series"][-1]["year"]

    # 3. 解析 Ob_Data_m3_s.txt 并导入 R-ArcticNET 鄂毕-额尔齐斯水系全部带实测序列新站
    ob_series: Dict[str, List[Tuple[int, int, float]]] = defaultdict(list)
    if OB_DATA_PATH.exists():
        with open(OB_DATA_PATH, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f, delimiter="\t")
            for row in reader:
                pid = str(row.get("PointID") or "").strip()
                yr_s = row.get("Year")
                if not pid or not yr_s:
                    continue
                try:
                    yr = int(float(yr_s))
                except ValueError:
                    continue
                for idx, col in enumerate(MONTH_COLS, start=1):
                    val_s = row.get(col)
                    if val_s in (None, "", "-999", "-999.0", "-999.000", "NA"):
                        continue
                    try:
                        qv = float(val_s)
                    except ValueError:
                        continue
                    if qv >= 0 and qv < 1e7:
                        ob_series[pid].append((yr, idx, qv))

    ob_added = 0
    if OB_ATTR_PATH.exists():
        with open(OB_ATTR_PATH, "r", encoding="utf-8", errors="replace") as f:
            reader = csv.DictReader(f, delimiter="\t")
            for row in reader:
                pid = str(row.get("PointID") or "").strip()
                lat_s, lon_s = row.get("Lat"), row.get("Long")
                if not pid or not lat_s or not lon_s:
                    continue
                try:
                    lat = float(lat_s)
                    lon = float(lon_s)
                except ValueError:
                    continue
                gno = f"RARCTIC-{pid}"
                if gno in feat_by_id or has_nearby(lat, lon, radius_km=3.0):
                    continue

                recs = ob_series.get(pid, [])
                if len(recs) < 24:
                    continue

                raw_name = str(row.get("Name") or pid).strip()
                if " At " in raw_name:
                    river_en, stn_en = raw_name.split(" At ", 1)
                elif " at " in raw_name:
                    river_en, stn_en = raw_name.split(" at ", 1)
                else:
                    river_en, stn_en = "Ob-Irtysh", raw_name

                area_km2 = float(row.get("DArea") or 0) if row.get("DArea") else 0.0
                alt_m = float(row.get("Gauge_altitude") or 0) if row.get("Gauge_altitude") else 0.0
                country = infer_ob_country(raw_name, lon, lat)

                ts_obj = build_standard_ts(
                    grdc_no=gno,
                    station=stn_en.strip(),
                    name_cn=stn_en.strip(),
                    river=river_en.strip(),
                    country=country,
                    area_km2=area_km2,
                    altitude_m=alt_m,
                    data_source="R-ArcticNET v4.0 (SHI 官方逐月实测径流)",
                    monthly_records=recs,
                )
                if not ts_obj:
                    continue

                with open(TS_DIR / f"{gno}.json", "w", encoding="utf-8") as tf:
                    json.dump(ts_obj, tf, ensure_ascii=False, separators=(",", ":"))

                new_ft = {
                    "type": "Feature",
                    "properties": {
                        "grdc_no": gno,
                        "name": stn_en.strip(),
                        "name_zh": stn_en.strip(),
                        "river": river_en.strip(),
                        "river_zh": river_en.strip(),
                        "country": country,
                        "area_km2": ts_obj["area_km2"],
                        "altitude": ts_obj["altitude_m"],
                        "has_daily": False,
                        "has_monthly": True,
                        "has_timeseries": True,
                        "start_year": ts_obj["annual_series"][0]["year"],
                        "end_year": ts_obj["annual_series"][-1]["year"],
                        "valid_months": ts_obj["valid_months"],
                        "mean_q_m3s": ts_obj["mean_q"],
                        "max_q_m3s": ts_obj["max_q"],
                        "data_source": "R-ArcticNET v4.0 (SHI 官方逐月实测径流)",
                    },
                    "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
                }
                kept_features.append(new_ft)
                feat_by_id[gno] = new_ft
                ob_added += 1

    fc["features"] = kept_features
    with open(STATIONS_PATH, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"Pruned empty (no ts): {pruned_count}, "
        f"Added R-ArcticNET Ob/Irtysh with real monthly ts: +{ob_added}. "
        f"Final total stations (100% with ts): {len(kept_features)}"
    )


if __name__ == "__main__":
    main()
