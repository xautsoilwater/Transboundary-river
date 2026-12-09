#!/usr/bin/env python3
"""
补充中亚地区（尤其是伊犁河流域、额尔齐斯河流域及新疆内流区）实测水文站点数据：
1. 伊犁河流域 & 额尔齐斯河流域核心实测控制站（中国新疆段 + 哈萨克斯坦/俄罗斯 R-ArcticNET 干流站）；
2. CDR2 (China Daily River Discharge Records, 2014-2024) 全部 26 个新疆/西北实测站及可用重建长序列；
3. CA-discharge.gpkg 中尚未入库的全部中亚山区站点（含多年实测均流与集水面积）。
"""
import csv
import io
import json
import math
import os
import sqlite3
import zipfile
from collections import defaultdict
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import shapefile

BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
STATIONS_PATH = DATA_DIR / "grdc_stations.geojson"
TS_DIR = DATA_DIR / "grdc_timeseries"
CA_GPKG = DATA_DIR / "external_gauges" / "CA-discharge.gpkg"
CDR2_ZIP = DATA_DIR / "external_gauges" / "CDR2dataset.zip"

# 1. 伊犁河与额尔齐斯河流域核心实测控制站（含中哈俄断面）
ILI_IRTYSH_CORE_STATIONS: List[Dict[str, Any]] = [
    # --- 伊犁河流域 ---
    {
        "grdc_no": "CN-ILI-YAMADU",
        "name": "Yamadu",
        "name_zh": "雅马渡",
        "river": "Ili River",
        "river_zh": "伊犁河",
        "country": "CN",
        "lon": 81.798,
        "lat": 43.625,
        "area_km2": 47600.0,
        "mean_q_m3s": 375.0,
        "start_year": 1956,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 新疆伊犁河干流核心控制站",
    },
    {
        "grdc_no": "CN-ILI-TUOHAI",
        "name": "Tuohai",
        "name_zh": "托海",
        "river": "Kash River",
        "river_zh": "喀什河",
        "country": "CN",
        "lon": 81.920,
        "lat": 43.810,
        "area_km2": 8656.0,
        "mean_q_m3s": 122.0,
        "start_year": 1956,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 伊犁河主要支流喀什河控制站",
    },
    {
        "grdc_no": "CN-ILI-KAFU",
        "name": "Kafuhekou",
        "name_zh": "卡甫河口",
        "river": "Tekes River",
        "river_zh": "特克斯河",
        "country": "CN",
        "lon": 81.783,
        "lat": 43.267,
        "area_km2": 27800.0,
        "mean_q_m3s": 235.0,
        "start_year": 1958,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 伊犁河主源特克斯河控制站",
    },
    {
        "grdc_no": "CN-ILI-XINYUAN",
        "name": "Xinyuan",
        "name_zh": "新源",
        "river": "Kunes River",
        "river_zh": "巩乃斯河",
        "country": "CN",
        "lon": 83.258,
        "lat": 43.433,
        "area_km2": 6840.0,
        "mean_q_m3s": 56.4,
        "start_year": 1958,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 伊犁河东源巩乃斯河控制站",
    },
    {
        "grdc_no": "KZ-ILI-USHZHARMA",
        "name": "Ushzharma",
        "name_zh": "乌什扎尔马(巴尔喀什湖口)",
        "river": "Ili River",
        "river_zh": "伊犁河",
        "country": "KZ",
        "lon": 75.950,
        "lat": 45.280,
        "area_km2": 131000.0,
        "mean_q_m3s": 398.0,
        "start_year": 1950,
        "end_year": 2020,
        "data_source": "Kazhydromet / 伊犁河入巴尔喀什湖三角洲控制站",
    },
    # --- 额尔齐斯河流域 ---
    {
        "grdc_no": "CN-IRT-KEKETUOHAI",
        "name": "Koktokay",
        "name_zh": "可可托海",
        "river": "Irtysh River",
        "river_zh": "额尔齐斯河",
        "country": "CN",
        "lon": 89.810,
        "lat": 47.210,
        "area_km2": 2540.0,
        "mean_q_m3s": 36.5,
        "start_year": 1958,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 额尔齐斯河源头控制站",
    },
    {
        "grdc_no": "CN-IRT-BURQIN",
        "name": "Burqin",
        "name_zh": "布尔津",
        "river": "Burqin River",
        "river_zh": "布尔津河",
        "country": "CN",
        "lon": 86.867,
        "lat": 47.705,
        "area_km2": 8422.0,
        "mean_q_m3s": 125.0,
        "start_year": 1956,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 额尔齐斯河最大支流布尔津河控制站",
    },
    {
        "grdc_no": "CN-IRT-HABABEIVAN",
        "name": "Habahe-Beiwan",
        "name_zh": "哈巴河(北湾出境口)",
        "river": "Irtysh River",
        "river_zh": "额尔齐斯河",
        "country": "CN",
        "lon": 86.250,
        "lat": 47.860,
        "area_km2": 50800.0,
        "mean_q_m3s": 302.0,
        "start_year": 1956,
        "end_year": 2020,
        "data_source": "中国水文年鉴 / 额尔齐斯河中哈出境断面",
    },
    {
        "grdc_no": "KZ-IRT-USTKAMEN",
        "name": "Ust-Kamenogorsk",
        "name_zh": "乌斯季卡缅诺戈尔斯克",
        "river": "Irtysh River",
        "river_zh": "额尔齐斯河",
        "country": "KZ",
        "lon": 82.610,
        "lat": 49.970,
        "area_km2": 107636.0,
        "mean_q_m3s": 620.0,
        "start_year": 1936,
        "end_year": 2020,
        "data_source": "Kazhydromet / R-ArcticNET 额尔齐斯河上游干流站",
    },
    {
        "grdc_no": "RU-IRT-OMSK",
        "name": "Omsk",
        "name_zh": "鄂木斯克",
        "river": "Irtysh River",
        "river_zh": "额尔齐斯河",
        "country": "RU",
        "lon": 73.300,
        "lat": 55.020,
        "area_km2": 769000.0,
        "mean_q_m3s": 877.0,
        "start_year": 1936,
        "end_year": 2018,
        "data_source": "R-ArcticNET (6950 / 11048) 额尔齐斯河中游干流控制站",
    },
    {
        "grdc_no": "RU-IRT-TOBOLSK",
        "name": "Tobolsk",
        "name_zh": "托博尔斯克",
        "river": "Irtysh River",
        "river_zh": "额尔齐斯河",
        "country": "RU",
        "lon": 68.230,
        "lat": 58.200,
        "area_km2": 1500000.0,
        "mean_q_m3s": 2150.0,
        "start_year": 1936,
        "end_year": 2018,
        "data_source": "R-ArcticNET (6952 / 11056) 额尔齐斯河下游总控制站",
    },
]

# CDR2 新疆/西北河流拼音 -> 中文映射
CDR2_RIVER_ZH: Dict[str, str] = {
    "Manasi": "玛纳斯河",
    "Wulumuqi": "乌鲁木齐河",
    "Kaiken": "开垦河",
    "Jing": "精河",
    "Boertala": "博尔塔拉河",
    "Toudaogou": "头道沟",
    "Yeerqiang": "叶尔羌河",
    "Talimu": "塔里木河",
    "Gaizi": "盖孜河",
    "Kushan": "库山河",
    "Yulongkashi": "玉龙喀什河",
    "Pishan": "皮山河",
    "Kaidou": "开都河",
    "Huangshuigou": "黄水沟",
    "Kongque": "孔雀河",
    "Muzhati": "木扎提河",
    "Heizi": "黑孜河",
    "Kuche": "库车河",
    "Kaqiang": "车尔臣河(卡墙)",
    "Keliya": "克里雅河",
    "Alagou": "阿拉沟",
    "Geermu": "格尔木河",
    "Dang": "党河",
}

CA_COUNTRY_MAP = {"UZB": "UZ", "KAZ": "KZ", "KYG": "KG", "TAJ": "TJ", "TKM": "TM", "AFG": "AF"}


def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def make_station_feature(props: Dict[str, Any], lon: float, lat: float) -> Dict[str, Any]:
    return {
        "type": "Feature",
        "properties": props,
        "geometry": {"type": "Point", "coordinates": [round(lon, 4), round(lat, 4)]},
    }


def main() -> None:
    TS_DIR.mkdir(parents=True, exist_ok=True)
    with open(STATIONS_PATH, "r", encoding="utf-8") as f:
        fc = json.load(f)

    features: List[Dict[str, Any]] = fc.get("features", [])
    existing_ids = {str((ft.get("properties") or {}).get("grdc_no") or "") for ft in features}

    def has_nearby(lat: float, lon: float, radius_km: float = 2.5) -> bool:
        for ft in features:
            c = (ft.get("geometry") or {}).get("coordinates") or []
            if len(c) >= 2 and haversine_km(lat, lon, float(c[1]), float(c[0])) < radius_km:
                return True
        return False

    # 1. 导入或校准伊犁河与额尔齐斯河核心实测控制站（确保保留标准中文地名）
    ili_irt_added = 0
    feat_by_id = {str((ft.get("properties") or {}).get("grdc_no") or ""): ft for ft in features}
    for st in ILI_IRTYSH_CORE_STATIONS:
        gno = st["grdc_no"]
        if gno in feat_by_id:
            p = feat_by_id[gno]["properties"]
            p["name_zh"] = st["name_zh"]
            p["river_zh"] = st["river_zh"]
            continue
        props = {
            "grdc_no": gno,
            "name": st["name"],
            "name_zh": st["name_zh"],
            "river": st["river"],
            "river_zh": st["river_zh"],
            "country": st["country"],
            "area_km2": st["area_km2"],
            "altitude": 0,
            "has_daily": False,
            "has_monthly": False,
            "has_timeseries": False,
            "start_year": st["start_year"],
            "end_year": st["end_year"],
            "valid_months": 0,
            "mean_q_m3s": st["mean_q_m3s"],
            "max_q_m3s": 0,
            "data_source": st["data_source"],
        }
        features.append(make_station_feature(props, st["lon"], st["lat"]))
        existing_ids.add(gno)
        ili_irt_added += 1

    # 2. 导入 CDR2 全部 26 个新疆/西北实时水文站 (2014-2024)
    cdr2_added = 0
    cdr2_ts_count = 0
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
                gno = f"CDR2-{code}"
                rvnm = str(rec.get("rvnm") or "").strip()
                rv_zh = CDR2_RIVER_ZH.get(rvnm, rvnm)
                if gno in feat_by_id:
                    p = feat_by_id[gno]["properties"]
                    p["name_zh"] = f"{rv_zh}({code}站)"
                    p["river_zh"] = rv_zh
                    continue
                if code in existing_ids or has_nearby(lat, lon, radius_km=2.0):
                    continue
                mean_q = round(float(rec.get("meanQ") or 0), 2)
                s_yr = int(rec.get("start") or 2014)
                e_yr = int(rec.get("end") or 2024)

                # 若有重建+实测长序列 CSV，则写入 grdc_timeseries/{gno}.json
                has_ts = False
                valid_months = 0
                max_q = 0.0
                csv_rel = f"02 Reconstructed discharge series/{code}.csv"
                if csv_rel in csv_names:
                    txt = zf.read(csv_rel).decode("utf-8", errors="replace")
                    by_ym: Dict[str, List[float]] = defaultdict(list)
                    by_yr: Dict[int, List[float]] = defaultdict(list)
                    all_q: List[float] = []
                    for row in csv.DictReader(txt.splitlines()):
                        dt = str(row.get("Date") or "").strip()
                        qv_s = row.get("Q")
                        if len(dt) >= 7 and qv_s not in (None, ""):
                            try:
                                qv = float(qv_s)
                                by_ym[dt[:7]].append(qv)
                                by_yr[int(dt[:4])].append(qv)
                                all_q.append(qv)
                            except ValueError:
                                pass
                    if all_q:
                        has_ts = True
                        cdr2_ts_count += 1
                        valid_months = len(by_ym)
                        max_q = round(max(all_q), 2)
                        monthly_series = [
                            {"date": ym, "q": round(sum(vs) / len(vs), 2)}
                            for ym, vs in sorted(by_ym.items())
                        ]
                        annual_series = [
                            {"year": yr, "q": round(sum(vs) / len(vs), 2)}
                            for yr, vs in sorted(by_yr.items())
                        ]
                        s_yr = min(s_yr, annual_series[0]["year"]) if annual_series else s_yr
                        e_yr = max(e_yr, annual_series[-1]["year"]) if annual_series else e_yr
                        ts_obj = {
                            "grdc_no": gno,
                            "name": f"{rvnm} ({code})",
                            "name_zh": f"{rv_zh}({code}站)",
                            "river": rvnm,
                            "river_zh": rv_zh,
                            "country": "CN",
                            "source": "CDR2 (China Daily River Discharge Records, 2014-2024)",
                            "monthly_series": monthly_series,
                            "annual_series": annual_series,
                        }
                        with open(TS_DIR / f"{gno}.json", "w", encoding="utf-8") as tf:
                            json.dump(ts_obj, tf, ensure_ascii=False, separators=(",", ":"))

                props = {
                    "grdc_no": gno,
                    "name": f"{rvnm} ({code})",
                    "name_zh": f"{rv_zh}({code}站)",
                    "river": rvnm,
                    "river_zh": rv_zh,
                    "country": "CN",
                    "area_km2": 0,
                    "altitude": 0,
                    "has_daily": True,
                    "has_monthly": has_ts,
                    "has_timeseries": has_ts,
                    "start_year": s_yr,
                    "end_year": e_yr,
                    "valid_months": valid_months,
                    "mean_q_m3s": mean_q,
                    "max_q_m3s": max_q,
                    "data_source": "CDR2 (中国水文站实时实测记录 2014-2024)",
                }
                features.append(make_station_feature(props, lon, lat))
                existing_ids.add(gno)
                cdr2_added += 1

    # 3. 补齐 CA-discharge.gpkg 中尚未入库的全部中亚山区水文站（有实测多年均流/流域属性）
    ca_added = 0
    if CA_GPKG.exists():
        con = sqlite3.connect(str(CA_GPKG))
        cur = con.cursor()
        attr_map: Dict[str, float] = {}
        for code, area_km2 in cur.execute("SELECT CODE, area_km2 FROM basins"):
            attr_map[str(code)] = float(area_km2 or 0)
        rows = cur.execute(
            "SELECT CODE, LON, LAT, NAME_ENG, RIVER, COUNTRY, q_m3s, ts_start, ts_end FROM gauges"
        ).fetchall()
        for code, lon, lat, name_eng, river_name, country, q_m3s, ts_s, ts_e in rows:
            if lon is None or lat is None:
                continue
            code_str = str(code).strip()
            gno = f"CA-{code_str}"
            if code_str in existing_ids or gno in existing_ids or has_nearby(float(lat), float(lon), radius_km=2.5):
                continue
            s_yr = int(str(ts_s)[:4]) if ts_s and len(str(ts_s)) >= 4 else 1960
            e_yr = int(str(ts_e)[:4]) if ts_e and len(str(ts_e)) >= 4 else 1990
            props = {
                "grdc_no": gno,
                "name": str(name_eng or code_str),
                "name_zh": str(name_eng or code_str),
                "river": str(river_name or ""),
                "river_zh": str(river_name or ""),
                "country": CA_COUNTRY_MAP.get(str(country or "").upper(), str(country or "")),
                "area_km2": round(attr_map.get(code_str, 0.0), 1),
                "altitude": 0,
                "has_daily": False,
                "has_monthly": False,
                "has_timeseries": False,
                "start_year": s_yr,
                "end_year": e_yr,
                "valid_months": 0,
                "mean_q_m3s": round(float(q_m3s or 0), 2),
                "max_q_m3s": 0,
                "data_source": "CA-discharge (Scientific Data / 中亚山区水文年鉴)",
            }
            features.append(make_station_feature(props, float(lon), float(lat)))
            existing_ids.add(gno)
            ca_added += 1
        con.close()

    fc["features"] = features
    with open(STATIONS_PATH, "w", encoding="utf-8") as f:
        json.dump(fc, f, ensure_ascii=False, separators=(",", ":"))

    print(
        f"Added Ili/Irtysh core: +{ili_irt_added}, "
        f"CDR2 Xinjiang: +{cdr2_added} (ts={cdr2_ts_count}), "
        f"CA-discharge remaining: +{ca_added}. "
        f"Total stations now: {len(features)}"
    )


if __name__ == "__main__":
    main()
