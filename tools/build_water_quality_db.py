#!/usr/bin/env python3
"""
从 US EPA / USGS Water Quality Portal (WQP) 拉取欧亚及国际河湖水质监测站点与实测水质指标
(pH、电导率、总溶解固体 TDS、溶解氧 DO、水温、浊度、硝酸盐、氯化物、硫酸盐等)，
严格过滤掉无实测数据的空壳站点及经度符号错误噪点，补齐中文译名后导出为：
wefe_dss_platform/data/water_quality_stations.geojson
"""

import csv
import io
import json
import re
import urllib.request
from pathlib import Path
from typing import Dict

from translate_grdc_names import EXACT_DICT as GRDC_EXACT_DICT
from translate_grdc_names import transliterate_word

ROOT_DIR = Path(__file__).resolve().parent.parent
OUT_PATH = ROOT_DIR / "data" / "water_quality_stations.geojson"

TYPE_ZH = {
    "Stream": "河流断面",
    "River/Stream": "河流断面",
    "Lake, Reservoir, Impoundment": "湖泊/水库",
    "Well": "地下水井",
    "Spring": "泉水",
    "Estuary": "河口",
    "Canal": "运河/干渠",
    "Facility": "水利设施",
    "Ocean": "近海",
}

PARAM_KEY_MAP = {
    "pH": ("ph", "pH"),
    "Specific conductance": ("ec_us_cm", "µS/cm"),
    "Total dissolved solids": ("tds_mg_l", "mg/L"),
    "Dissolved oxygen (DO)": ("do_mg_l", "mg/L"),
    "Temperature, water": ("temp_c", "°C"),
    "Turbidity": ("turbidity", "NTU"),
    "Nitrate": ("nitrate_mg_l", "mg/L"),
    "Chloride": ("chloride_mg_l", "mg/L"),
    "Sulfate": ("sulfate_mg_l", "mg/L"),
    "Total suspended solids": ("tss_mg_l", "mg/L"),
}

# 剔除 WQP 中把美国本地站点西经误填为东经的噪点机构/海滩名
_US_NOISE_ORG_RE = re.compile(
    r"(California|Delaware|North Carolina|Florida|Texas|Maryland|New Jersey|Oregon|Washington|"
    r"Virginia Department|Hawaii|Alaska|EPA Beach)",
    re.IGNORECASE,
)


def translate_wq_name(raw: str) -> str:
    if not raw:
        return "未命名水质站"
    s = raw.strip()
    if re.search(r"[\u4e00-\u9fff]", s):
        return s
    tokens = re.split(r"([\s\-/(),.]+)", s)
    out = []
    for tok in tokens:
        if not tok or re.match(r"^[\s\-/(),.]+$", tok):
            out.append(" " if tok.isspace() else tok)
            continue
        tu = tok.upper()
        if tu in GRDC_EXACT_DICT:
            out.append(GRDC_EXACT_DICT[tu])
        elif tu in {"RIVER", "R"}:
            out.append("河")
        elif tu in {"BRIDGE", "BR"}:
            out.append("大桥")
        elif tu in {"AT", "NEAR", "UPSTREAM", "DOWNSTREAM", "FROM", "CITY", "LAKE", "RESERVOIR"}:
            m = {
                "AT": "@",
                "NEAR": "近",
                "UPSTREAM": "上游",
                "DOWNSTREAM": "下游",
                "FROM": "",
                "CITY": "市",
                "LAKE": "湖",
                "RESERVOIR": "水库",
            }
            out.append(m[tu])
        elif re.match(r"^[0-9]+$", tok):
            out.append(tok)
        else:
            out.append(transliterate_word(tok))
    zh = re.sub(r"\s+", "", "".join(out))
    return zh or s


def _fetch_json(url: str, timeout: int = 25) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def _fetch_results_summary() -> Dict[str, dict]:
    """拉取 25E..135E 全域核心理化水质实测指标均值与最新值。"""
    summary: Dict[str, dict] = {}
    chars = (
        "pH;Specific%20conductance;Total%20dissolved%20solids;Dissolved%20oxygen%20(DO);"
        "Temperature,%20water;Turbidity;Nitrate;Chloride;Sulfate;Total%20suspended%20solids"
    )
    bboxes = ["25,10,55,55", "55,10,95,55", "95,10,135,55"]
    for bb in bboxes:
        url = (
            f"https://www.waterqualitydata.us/data/Result/search?"
            f"bBox={bb}&characteristicName={chars}&mimeType=csv&sorted=no"
        )
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=30) as r:
                raw_csv = r.read().decode("utf-8", errors="replace")
            for row in csv.DictReader(io.StringIO(raw_csv)):
                sid = (row.get("MonitoringLocationIdentifier") or "").strip()
                cname = (row.get("CharacteristicName") or "").strip()
                val_s = (row.get("ResultMeasureValue") or "").strip()
                dt = (row.get("ActivityStartDate") or "").strip()
                if not sid or cname not in PARAM_KEY_MAP or not val_s:
                    continue
                try:
                    val = float(val_s)
                except ValueError:
                    continue
                key, unit = PARAM_KEY_MAP[cname]
                st_rec = summary.setdefault(sid, {"latest_date": "", "metrics": {}})
                if dt > st_rec["latest_date"]:
                    st_rec["latest_date"] = dt
                m = st_rec["metrics"].setdefault(key, {"sum": 0.0, "n": 0, "latest": val, "latest_dt": dt, "unit": unit})
                m["sum"] += val
                m["n"] += 1
                if dt >= m["latest_dt"]:
                    m["latest"] = val
                    m["latest_dt"] = dt
        except Exception as e:
            print(f"WARN: Result fetch for {bb} partial: {e}")
    return summary


def main() -> None:
    url_st = "https://www.waterqualitydata.us/data/Station/search?bBox=25,10,135,60&mimeType=geojson"
    gj = _fetch_json(url_st, timeout=25)
    raw_feats = gj.get("features", [])
    print(f"Fetched {len(raw_feats)} WQP Eurasia stations")

    res_map = _fetch_results_summary()
    print(f"Matched measured water-quality records for {len(res_map)} stations")

    features = []
    skipped_empty = 0
    skipped_noise = 0
    for ft in raw_feats:
        geom = ft.get("geometry")
        if not geom or geom.get("type") != "Point":
            continue
        coords = geom.get("coordinates") or []
        if len(coords) < 2:
            continue
        lon, lat = float(coords[0]), float(coords[1])
        p = ft.get("properties") or {}
        sid = (p.get("MonitoringLocationIdentifier") or "").strip()
        raw_name = (p.get("MonitoringLocationName") or sid).strip()
        type_en = (p.get("MonitoringLocationTypeName") or "Stream").strip()
        org = (p.get("OrganizationFormalName") or p.get("OrganizationIdentifier") or "WQP").strip()

        # 过滤美国本地机构误标东经的噪点
        if _US_NOISE_ORG_RE.search(org) and "VIJAYAWADA" not in raw_name.upper():
            skipped_noise += 1
            continue

        rec = res_map.get(sid) or {}
        metrics_raw = rec.get("metrics") or {}
        if not metrics_raw:
            skipped_empty += 1
            continue

        metrics_out = {}
        for k, m in metrics_raw.items():
            metrics_out[k] = {
                "mean": round(m["sum"] / max(1, m["n"]), 2),
                "latest": round(m["latest"], 2),
                "n": m["n"],
                "unit": m["unit"],
            }

        tds_est = None
        if "tds_mg_l" in metrics_out:
            tds_est = metrics_out["tds_mg_l"]["mean"]
        elif "ec_us_cm" in metrics_out:
            tds_est = round(metrics_out["ec_us_cm"]["mean"] * 0.65, 1)

        type_zh = TYPE_ZH.get(type_en, type_en)
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [round(lon, 5), round(lat, 5)]},
            "properties": {
                "id": sid,
                "name": raw_name,
                "name_zh": translate_wq_name(raw_name),
                "type_en": type_en,
                "type_zh": type_zh,
                "org": org,
                "huc8": (p.get("HUCEightDigitCode") or "").strip(),
                "latest_date": rec.get("latest_date") or "",
                "metrics": metrics_out,
                "tds_est_mg_l": tds_est,
                "has_measured": True,
            },
        })

    out_gj = {
        "type": "FeatureCollection",
        "name": "WQP_Eurasia_Measured_Water_Quality_Stations",
        "features": features,
    }
    with open(OUT_PATH, "w", encoding="utf-8") as f:
        json.dump(out_gj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"EXPORTED {len(features)} valid stations (skipped_empty={skipped_empty}, skipped_noise={skipped_noise}) -> {OUT_PATH}")


if __name__ == "__main__":
    main()
