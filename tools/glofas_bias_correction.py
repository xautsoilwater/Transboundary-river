#!/usr/bin/env python3
"""
ECMWF GloFAS v4 (Open-Meteo Flood API) 精准河段采样与 GRDC 实测约束分月偏差校正引擎。
核心机制：
1. 3x3 邻域主河道像元自动吸附（半径 ~5km，单次批量查询 9 像元，锁定最大汇流主槽）；
2. 自动匹配同流域/最近邻具有重叠观测期 (1984-2026) 的 GRDC 官方实测水文站；
3. 基于共同重叠期执行分月比例 + 方差保持偏差校正 (Seasonal Bias Correction / QM)，
   并透明输出校正前后的真实统计评估指标 (NSE, R², PBIAS%)。
"""
import datetime
import glob
import json
import math
import os
import re
import time
import urllib.error
import urllib.request
from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2.0 * r * math.asin(min(1.0, math.sqrt(a)))


def _fetch_json(url: str, timeout: int = 22, retries: int = 3) -> Any:
    last_err: Optional[Exception] = None
    for attempt in range(retries + 1):
        req = urllib.request.Request(url, headers={"User-Agent": "WEFE-DSS/2.1"})
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            last_err = e
            if e.code in (429, 500, 502, 503, 504) and attempt < retries:
                retry_after = e.headers.get("Retry-After") if e.headers else None
                try:
                    wait_s = min(6.0, float(retry_after)) if retry_after else (1.2 * (2 ** attempt))
                except ValueError:
                    wait_s = 1.2 * (2 ** attempt)
                time.sleep(wait_s)
                continue
            raise
        except (urllib.error.URLError, TimeoutError) as e:
            last_err = e
            if attempt < retries:
                time.sleep(1.0 * (attempt + 1))
                continue
            raise
    if last_err:
        raise last_err
    raise RuntimeError("Unexpected fetch failure")


def snap_to_main_channel(lat: float, lon: float) -> Tuple[float, float, float]:
    """
    在点击坐标周围 3x3 邻域 (±0.05°, 约 5km) 单次批量探测 GloFAS 河网流量，
    自动吸附到汇流量最大的主河道像元，避免粗栅格落入岸边旱坡导致流量骤降。
    返回 (snapped_lat, snapped_lon, offset_km)。
    """
    base_lat = round((math.floor(lat / 0.05) + 0.5) * 0.05, 3)
    base_lon = round((math.floor(lon / 0.05) + 0.5) * 0.05, 3)
    pts = [
        (round(base_lat + dy, 3), round(base_lon + dx, 3))
        for dy in (-0.05, 0.0, 0.05)
        for dx in (-0.05, 0.0, 0.05)
    ]
    lats = ",".join(str(p[0]) for p in pts)
    lons = ",".join(str(p[1]) for p in pts)
    url = (
        f"https://flood-api.open-meteo.com/v1/flood?"
        f"latitude={lats}&longitude={lons}&daily=river_discharge&past_days=5&forecast_days=1"
    )
    try:
        res = _fetch_json(url, timeout=12)
        if not isinstance(res, list) or not res:
            return base_lat, base_lon, 0.0
        best_lat, best_lon, best_q = base_lat, base_lon, -1.0
        for item in res:
            qs = [float(x) for x in (item.get("daily", {}).get("river_discharge") or []) if x is not None]
            if not qs:
                continue
            avg_q = sum(qs) / len(qs)
            if avg_q > best_q:
                best_q = avg_q
                best_lat = float(item.get("latitude", base_lat))
                best_lon = float(item.get("longitude", base_lon))
        off_km = round(_haversine_km(lat, lon, best_lat, best_lon), 2)
        return round(best_lat, 3), round(best_lon, 3), off_km
    except Exception:
        return base_lat, base_lon, 0.0


def _compute_metrics(obs: List[float], sim: List[float]) -> Dict[str, Optional[float]]:
    """计算水文标准客观评价指标：NSE、R²、PBIAS(%)。"""
    n = min(len(obs), len(sim))
    if n < 3:
        return {"nse": None, "r2": None, "pbias": None, "n": n}
    o = obs[:n]
    s = sim[:n]
    mo = sum(o) / n
    ms = sum(s) / n
    sum_o = sum(o)
    pbias = round(((sum(s) - sum_o) / sum_o) * 100.0, 1) if abs(sum_o) > 1e-6 else None

    ss_res = sum((si - oi) ** 2 for oi, si in zip(o, s))
    ss_tot = sum((oi - mo) ** 2 for oi in o)
    nse = round(1.0 - ss_res / ss_tot, 3) if ss_tot > 1e-9 else None

    num = sum((oi - mo) * (si - ms) for oi, si in zip(o, s))
    den_o = math.sqrt(ss_tot)
    den_s = math.sqrt(sum((si - ms) ** 2 for si in s))
    r2 = round((num / (den_o * den_s)) ** 2, 3) if (den_o > 1e-9 and den_s > 1e-9) else None
    return {"nse": nse, "r2": r2, "pbias": pbias, "n": n}


# 常见中亚干流中文名 -> GRDC 英文河流关键词映射（优先匹配同干流实测站）
RIVER_ZH_TO_EN_HINTS = {
    "伊犁": ["ILE", "ILI"],
    "锡尔": ["SYR", "NARYN"],
    "阿姆": ["AMU", "VAKHSH", "PANJ", "PYANDZH"],
    "额尔齐斯": ["IRTYSH", "ERTIS"],
    "楚河": ["CHU", "CHUY"],
    "塔拉斯": ["TALAS"],
    "泽拉夫尚": ["ZERAVSHAN"],
    "乌拉尔": ["URAL"],
    "托博尔": ["TOBOL"],
    "伊希姆": ["ISHIM"],
    "努拉": ["NURA"],
    "卡拉塔尔": ["KARATAL"],
    "阿克苏": ["AKSU"],
    "萨雷苏": ["SARYSU"],
    "穆尔加布": ["MURGAP", "MURGHAB"],
    "喀布尔": ["KABUL"],
}


def _river_name_matches(river_zh: str, grdc_river_en: str) -> bool:
    if not river_zh or not grdc_river_en:
        return False
    ru = grdc_river_en.upper()
    if river_zh.upper() in ru:
        return True
    for zh_key, en_list in RIVER_ZH_TO_EN_HINTS.items():
        if zh_key in river_zh:
            return any(ek in ru for ek in en_list)
    return False


def _collect_candidate_grdc_refs(
    data_dir: str,
    lat: float,
    lon: float,
    sim_mean_q: float,
    river_name: str = "",
    max_radius_km: float = 160.0,
    limit: int = 12,
) -> Tuple[List[Dict[str, Any]], Dict[str, Tuple[Dict[str, Any], str, float]]]:
    """
    收集点击河段周边 (默认 <=160km) 具备 1984+ 至少 3 年重叠实测序列的候选 GRDC/CA 站，
    按空间距离从近到远排序；返回公开候选列表与内部映射。
    """
    st_path = os.path.join(data_dir, "grdc_stations.geojson")
    ts_dir = os.path.join(data_dir, "grdc_timeseries")
    if not os.path.exists(st_path) or not os.path.isdir(ts_dir):
        return [], {}

    with open(st_path, "r", encoding="utf-8") as f:
        gj = json.load(f)

    raw_cands = []
    meta_map: Dict[str, Tuple[Dict[str, Any], str, float]] = {}
    for feat in gj.get("features", []):
        coords = (feat.get("geometry") or {}).get("coordinates") or []
        if len(coords) < 2:
            continue
        p = feat.get("properties") or {}
        grdc_no = str(p.get("grdc_no") or "").strip()
        if not grdc_no:
            continue
        end_yr = int(p.get("end_year") or 0)
        if end_yr < 1986:
            continue
        obs_q = float(p.get("mean_q_m3s") or 0)
        if obs_q <= 0:
            continue
        ts_file = os.path.join(ts_dir, f"{grdc_no}.json")
        if not os.path.exists(ts_file):
            continue

        st_lon, st_lat = float(coords[0]), float(coords[1])
        dist = round(_haversine_km(lat, lon, st_lat, st_lon), 1)
        p_with_coord = dict(p)
        p_with_coord["_lat"] = st_lat
        p_with_coord["_lon"] = st_lon
        meta_map[grdc_no] = (p_with_coord, ts_file, dist)

        if dist > max_radius_km:
            continue

        same_river = _river_name_matches(river_name, str(p.get("river") or ""))
        ratio = (obs_q / sim_mean_q) if sim_mean_q > 0.05 else 1.0
        same_mag = (0.25 <= ratio <= 4.0) if sim_mean_q > 0.05 else False
        raw_cands.append((dist, grdc_no, p_with_coord, ts_file, obs_q, ratio, same_mag, same_river, end_yr))

    raw_cands.sort(key=lambda x: x[0])

    candidates: List[Dict[str, Any]] = []
    for dist, grdc_no, p, ts_file, obs_q, ratio, same_mag, same_river, end_yr in raw_cands[:30]:
        try:
            with open(ts_file, "r", encoding="utf-8") as tf:
                ts_data = json.load(tf)
            ann = [r for r in (ts_data.get("annual_series") or []) if int(r.get("year", 0)) >= 1984]
            if len(ann) < 3:
                continue
        except Exception:
            continue

        log_pen = abs(math.log(max(0.05, ratio))) * 25.0 if sim_mean_q > 0.05 else 0.0
        auto_score = dist - (45.0 if same_river else 0.0) + log_pen - min(15.0, max(0, end_yr - 1990) * 0.4)
        candidates.append({
            "grdc_no": grdc_no,
            "name": p.get("name") or p.get("station_en") or grdc_no,
            "name_zh": p.get("name_zh") or "",
            "river": p.get("river") or "",
            "country": p.get("country") or "",
            "dist_km": dist,
            "lat": round(p["_lat"], 4),
            "lon": round(p["_lon"], 4),
            "mean_q": round(obs_q, 2),
            "start_year": p.get("start_year"),
            "end_year": end_yr,
            "same_magnitude": same_mag,
            "same_river": same_river,
            "_auto_score": auto_score,
        })
        if len(candidates) >= limit:
            break

    return candidates, meta_map


def _apply_grdc_bias_correction(
    data_dir: str,
    lat: float,
    lon: float,
    annual_series: List[Dict[str, Any]],
    monthly_recent: List[Dict[str, Any]],
    monthly_clim: List[Dict[str, Any]],
    forecast_series: List[Dict[str, Any]],
    river_name: str = "",
    ref_grdc: str = "auto",
    max_auto_radius_km: float = 80.0,
) -> Tuple[Optional[Dict[str, Any]], List[Dict[str, Any]]]:
    """
    基于邻近 GRDC/CA 官方实测站进行分月比例偏差校正 (Seasonal Bias Correction)：
    - 自动模式 ("auto") 严格限制仅从 <=80km 且满足同量级守卫 (0.25~4.0x) 站点中优选，避免远站失去参考价值；
    - 手动模式 (具体站号) 允许用户自由指定参考站实时重新校正直至透明对比 NSE/R²/PBIAS；
    - 返回 (bias_info, candidate_refs_list)。
    """
    sim_mean_all = sum(float(r["obs_q"]) for r in annual_series) / len(annual_series) if annual_series else 0.0
    candidates, meta_map = _collect_candidate_grdc_refs(
        data_dir, lat, lon, sim_mean_q=sim_mean_all, river_name=river_name, max_radius_km=160.0, limit=12
    )
    public_cands = [{k: v for k, v in c.items() if not k.startswith("_")} for c in candidates]

    mode_str = (ref_grdc or "auto").strip()
    if mode_str.lower() == "none":
        return None, public_cands

    chosen_meta = None
    chosen_ts = None
    chosen_dist = 0.0
    corr_mode = "auto"

    if mode_str.lower() == "auto":
        # 严格限制自动匹配半径 <= 80 km 且必须同量级
        eligible = [c for c in candidates if c["dist_km"] <= max_auto_radius_km and c["same_magnitude"]]
        if not eligible:
            return None, public_cands
        eligible.sort(key=lambda c: c["_auto_score"])
        best_id = eligible[0]["grdc_no"]
        if best_id in meta_map:
            chosen_meta, ts_file, chosen_dist = meta_map[best_id]
            try:
                with open(ts_file, "r", encoding="utf-8") as tf:
                    chosen_ts = json.load(tf)
            except Exception:
                chosen_ts = None
    else:
        corr_mode = "manual"
        if mode_str in meta_map:
            chosen_meta, ts_file, chosen_dist = meta_map[mode_str]
            try:
                with open(ts_file, "r", encoding="utf-8") as tf:
                    chosen_ts = json.load(tf)
            except Exception:
                chosen_ts = None

    if not chosen_meta or not chosen_ts:
        return None, public_cands

    ref_props, ref_ts, dist_km = chosen_meta, chosen_ts, chosen_dist
    sim_by_year = {int(r["year"]): float(r["obs_q"]) for r in annual_series}
    obs_by_year = {
        int(r["year"]): float(r["obs_q"])
        for r in (ref_ts.get("annual_series") or [])
        if int(r["year"]) in sim_by_year and float(r["obs_q"]) > 0
    }
    common_years = sorted(obs_by_year.keys())
    if len(common_years) < 3:
        return None, public_cands

    obs_vec = [obs_by_year[y] for y in common_years]
    sim_vec = [sim_by_year[y] for y in common_years]
    sum_sim = sum(sim_vec)
    if sum_sim <= 1e-6:
        return None, public_cands

    # 1. 全局重叠期水量校正因子
    k_global = sum(obs_vec) / sum_sim
    k_global = max(0.08, min(8.0, k_global))

    # 2. 分月气候态比例校正因子
    sim_clim = {int(r["month"]): float(r["mean_q"]) for r in monthly_clim if float(r["mean_q"]) > 0}
    obs_clim = {int(r["month"]): float(r["mean_q"]) for r in (ref_ts.get("monthly_climatology") or []) if float(r["mean_q"]) > 0}
    monthly_factors: Dict[int, float] = {}
    for m in range(1, 13):
        if m in sim_clim and m in obs_clim and sim_clim[m] > 1e-4:
            km = obs_clim[m] / sim_clim[m]
            monthly_factors[m] = round(max(0.08, min(8.0, km)), 4)
        else:
            monthly_factors[m] = round(k_global, 4)

    # 3. 对年序列执行校正（按全局比例 + 重叠期均值-标准差保持校正）
    mean_o = sum(obs_vec) / len(obs_vec)
    mean_s = sum(sim_vec) / len(sim_vec)
    std_o = math.sqrt(sum((x - mean_o) ** 2 for x in obs_vec) / len(obs_vec))
    std_s = math.sqrt(sum((x - mean_s) ** 2 for x in sim_vec) / len(sim_vec))
    raw_metrics = _compute_metrics(obs_vec, sim_vec)
    use_var_match = (std_s > 1e-4 and std_o > 1e-4 and (raw_metrics["r2"] or 0) >= 0.15)
    var_ratio = min(2.0, max(0.35, std_o / std_s)) if use_var_match else k_global

    def _corr_annual(q_sim: float) -> float:
        if use_var_match:
            val = mean_o + (q_sim - mean_s) * var_ratio
            return round(max(0.0, val), 3)
        return round(max(0.0, q_sim * k_global), 3)

    for row in annual_series:
        row["corr_q"] = _corr_annual(float(row["obs_q"]))
        yr = int(row["year"])
        if yr in obs_by_year:
            row["ref_obs_q"] = round(obs_by_year[yr], 3)

    corr_vec = [_corr_annual(sim_by_year[y]) for y in common_years]
    corr_metrics = _compute_metrics(obs_vec, corr_vec)

    # 4. 对月度历史序列与未来 90 天预报应用分月比例因子
    for row in monthly_recent:
        m = int(row.get("month") or 1)
        km = monthly_factors.get(m, k_global)
        row["corr_q"] = round(max(0.0, float(row["q"]) * km), 3)

    for row in forecast_series:
        m = int(str(row["date"])[5:7])
        km = monthly_factors.get(m, k_global)
        row["corr_q"] = round(max(0.0, float(row["q"]) * km), 3)
        if row.get("p25") is not None:
            row["corr_p25"] = round(max(0.0, float(row["p25"]) * km), 3)
        if row.get("p75") is not None:
            row["corr_p75"] = round(max(0.0, float(row["p75"]) * km), 3)

    corr_annual_vals = [float(r["corr_q"]) for r in annual_series]
    corr_mean_q = round(sum(corr_annual_vals) / len(corr_annual_vals), 3) if corr_annual_vals else 0.0

    corr_trend = 0.0
    if len(annual_series) >= 5:
        xs = [r["year"] for r in annual_series]
        ys = corr_annual_vals
        mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
        den = sum((x - mx) ** 2 for x in xs)
        if den > 0:
            corr_trend = round((sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den) * 10.0, 3)

    return {
        "enabled": True,
        "mode": corr_mode,
        "method": "分月比例+方差保持偏差校正 (Seasonal Bias Correction)",
        "ref_grdc_no": str(ref_props.get("grdc_no")),
        "ref_name": ref_props.get("name") or ref_props.get("station_en") or "",
        "ref_name_zh": ref_props.get("name_zh") or "",
        "ref_river": ref_props.get("river") or "",
        "ref_lat": round(float(ref_props.get("_lat", lat)), 4),
        "ref_lon": round(float(ref_props.get("_lon", lon)), 4),
        "ref_dist_km": dist_km,
        "overlap_years": len(common_years),
        "overlap_span": f"{common_years[0]}–{common_years[-1]}",
        "scale_factor": round(k_global, 3),
        "corr_mean_q": corr_mean_q,
        "corr_trend_per_decade": corr_trend,
        "metrics_raw": raw_metrics,
        "metrics_corrected": corr_metrics,
    }, public_cands


def _build_glofas_raw_payload(
    d_hist: Dict[str, Any],
    d_fcst: Dict[str, Any],
    glat: float,
    glon: float,
    today_str: str,
) -> Dict[str, Any]:
    h_times = d_hist.get("daily", {}).get("time", [])
    h_qs = d_hist.get("daily", {}).get("river_discharge", [])
    by_year = defaultdict(list)
    by_ym = defaultdict(list)
    by_mon = defaultdict(list)
    valid_all = []
    for t_str, q_val in zip(h_times, h_qs):
        if q_val is None:
            continue
        qv = float(q_val)
        yr = int(t_str[:4])
        mo = int(t_str[5:7])
        ym = t_str[:7]
        by_year[yr].append(qv)
        by_ym[ym].append((mo, qv))
        by_mon[mo].append(qv)
        valid_all.append(qv)

    annual_raw = [
        {"year": yr, "obs_q": round(sum(vs) / len(vs), 3)}
        for yr, vs in sorted(by_year.items())
        if len(vs) >= 60
    ]
    all_yms = sorted(by_ym.keys())
    monthly_raw = [
        {
            "date": ym,
            "month": by_ym[ym][0][0],
            "q": round(sum(x[1] for x in by_ym[ym]) / len(by_ym[ym]), 3),
        }
        for ym in all_yms[-180:]
    ]
    clim_raw = [
        {"month": m, "mean_q": round(sum(by_mon[m]) / len(by_mon[m]), 3)}
        for m in range(1, 13)
        if by_mon[m]
    ]

    trend_decade = 0.0
    if len(annual_raw) >= 5:
        xs = [r["year"] for r in annual_raw]
        ys = [r["obs_q"] for r in annual_raw]
        mx, my = sum(xs) / len(xs), sum(ys) / len(ys)
        den = sum((x - mx) ** 2 for x in xs)
        if den > 0:
            trend_decade = round((sum((x - mx) * (y - my) for x, y in zip(xs, ys)) / den) * 10.0, 3)

    f_daily = d_fcst.get("daily", {})
    f_times = f_daily.get("time", [])
    f_q = f_daily.get("river_discharge", [])
    f_p25 = f_daily.get("river_discharge_p25", [])
    f_p75 = f_daily.get("river_discharge_p75", [])
    fcst_raw = []
    for idx, dt_s in enumerate(f_times):
        qv = f_q[idx] if idx < len(f_q) else None
        if qv is None:
            continue
        fcst_raw.append({
            "date": dt_s,
            "q": round(float(qv), 3),
            "p25": round(float(f_p25[idx]), 3) if idx < len(f_p25) and f_p25[idx] is not None else None,
            "p75": round(float(f_p75[idx]), 3) if idx < len(f_p75) and f_p75[idx] is not None else None,
        })

    return {
        "source": "ECMWF GloFAS v4 (Open-Meteo Flood API)",
        "fetched_date": today_str,
        "grid_lat": d_hist.get("latitude", glat),
        "grid_lon": d_hist.get("longitude", glon),
        "elevation_m": d_hist.get("elevation"),
        "start_year": annual_raw[0]["year"] if annual_raw else None,
        "end_year": annual_raw[-1]["year"] if annual_raw else None,
        "valid_years": len(annual_raw),
        "mean_q": round(sum(valid_all) / len(valid_all), 3) if valid_all else 0.0,
        "trend_per_decade": trend_decade,
        "annual_series": annual_raw,
        "monthly_recent": monthly_raw,
        "monthly_climatology": clim_raw,
        "forecast_series": fcst_raw,
    }


def _find_nearby_cached_glofas(
    cache_dir: str,
    lat: float,
    lon: float,
    max_km: float = 8.0,
    today_only: Optional[str] = None,
) -> Optional[Tuple[float, float, float, Dict[str, Any]]]:
    """在本地 glofas_cache 中检索邻近主槽缓存像元（优先当日缓存、主槽流量最大者）。"""
    candidates: List[Tuple[float, float, float, float, Dict[str, Any]]] = []
    for fp in glob.glob(os.path.join(cache_dir, "glofas_raw_*.json")):
        m = re.search(r"glofas_raw_([-\d.]+)_([-\d.]+)\.json$", fp)
        if not m:
            continue
        clat, clon = float(m.group(1)), float(m.group(2))
        dist = _haversine_km(lat, lon, clat, clon)
        if dist > max_km:
            continue
        try:
            with open(fp, "r", encoding="utf-8") as cf:
                payload = json.load(cf)
            if today_only and payload.get("fetched_date") != today_only:
                continue
            mean_q = float(payload.get("mean_q") or 0.0)
            candidates.append((mean_q, -dist, clat, clon, payload))
        except Exception:
            continue
    if not candidates:
        return None
    candidates.sort(reverse=True)
    _, neg_dist, clat, clon, payload = candidates[0]
    return clat, clon, round(-neg_dist, 2), payload


def query_glofas_with_correction(
    data_dir: str,
    lat: float,
    lon: float,
    river_name: str = "",
    snap: bool = True,
    ref_grdc: str = "auto",
) -> Dict[str, Any]:
    """主入口：3x3 主槽吸附 + GloFAS 原始时序缓存 + 实时 GRDC 实测偏差校正 & 候选站返回。"""
    cache_dir = os.path.join(data_dir, "glofas_cache")
    os.makedirs(cache_dir, exist_ok=True)
    today_str = datetime.date.today().isoformat()

    raw_payload = None
    stale_payload = None

    # 0. 优先零配额命中本地 8km 邻域当日缓存（避免重复触发 Open-Meteo 429 限流）
    nearby_today = _find_nearby_cached_glofas(cache_dir, lat, lon, max_km=8.0, today_only=today_str)
    if nearby_today is not None:
        glat, glon, snap_offset_km, raw_payload = nearby_today
    else:
        # 1. 吸附到 3x3 邻域主河道像元
        if snap:
            glat, glon, snap_offset_km = snap_to_main_channel(lat, lon)
        else:
            glat = round((math.floor(lat / 0.05) + 0.5) * 0.05, 3)
            glon = round((math.floor(lon / 0.05) + 0.05) * 0.05, 3)
            snap_offset_km = 0.0

        # 仅缓存原始 GloFAS 数据，确保更换参考站或新入库测站实时毫秒级重算
        cache_file = os.path.join(cache_dir, f"glofas_raw_{glat:.3f}_{glon:.3f}.json")
        if os.path.exists(cache_file):
            try:
                with open(cache_file, "r", encoding="utf-8") as cf:
                    cached = json.load(cf)
                if cached.get("fetched_date") == today_str:
                    raw_payload = cached
                else:
                    stale_payload = cached
            except Exception:
                raw_payload = None

    if raw_payload is None:
        u_hist = (
            f"https://flood-api.open-meteo.com/v1/flood?"
            f"latitude={glat}&longitude={glon}&daily=river_discharge&start_date=1984-01-01&end_date={today_str}"
        )
        u_fcst = (
            f"https://flood-api.open-meteo.com/v1/flood?"
            f"latitude={glat}&longitude={glon}&daily=river_discharge,river_discharge_p25,river_discharge_p75&past_days=15&forecast_days=90"
        )

        d_hist = None
        d_fcst = None
        try:
            if snap:
                time.sleep(0.25)
            d_hist = _fetch_json(u_hist, timeout=22, retries=3)
            time.sleep(0.25)
            d_fcst = _fetch_json(u_fcst, timeout=22, retries=3)
        except Exception:
            if stale_payload is not None:
                raw_payload = stale_payload
            else:
                nearby_any = _find_nearby_cached_glofas(cache_dir, lat, lon, max_km=15.0, today_only=None)
                if nearby_any is not None:
                    glat, glon, snap_offset_km, raw_payload = nearby_any
                else:
                    raise

        if raw_payload is None and d_hist is not None and d_fcst is not None:
            raw_payload = _build_glofas_raw_payload(d_hist, d_fcst, glat, glon, today_str)
            cache_file = os.path.join(cache_dir, f"glofas_raw_{glat:.3f}_{glon:.3f}.json")
            with open(cache_file, "w", encoding="utf-8") as cf:
                json.dump(raw_payload, cf, ensure_ascii=False, separators=(",", ":"))

    # 2. 在内存拷贝上实时执行偏差校正，保证秒级切换参考站
    annual_series = [dict(r) for r in raw_payload.get("annual_series", [])]
    monthly_recent = [dict(r) for r in raw_payload.get("monthly_recent", [])]
    monthly_clim = [dict(r) for r in raw_payload.get("monthly_climatology", [])]
    forecast_series = [dict(r) for r in raw_payload.get("forecast_series", [])]

    grid_lat_val = float(raw_payload.get("grid_lat", glat))
    grid_lon_val = float(raw_payload.get("grid_lon", glon))

    bias_info, candidate_refs = _apply_grdc_bias_correction(
        data_dir=data_dir,
        lat=grid_lat_val,
        lon=grid_lon_val,
        annual_series=annual_series,
        monthly_recent=monthly_recent,
        monthly_clim=monthly_clim,
        forecast_series=forecast_series,
        river_name=river_name,
        ref_grdc=ref_grdc,
        max_auto_radius_km=80.0,
    )

    return {
        "source": raw_payload["source"],
        "fetched_date": raw_payload["fetched_date"],
        "click_lat": round(lat, 4),
        "click_lon": round(lon, 4),
        "grid_lat": grid_lat_val,
        "grid_lon": grid_lon_val,
        "snap_offset_km": round(_haversine_km(lat, lon, grid_lat_val, grid_lon_val), 2) if snap else 0.0,
        "elevation_m": raw_payload.get("elevation_m"),
        "start_year": raw_payload.get("start_year"),
        "end_year": raw_payload.get("end_year"),
        "valid_years": raw_payload.get("valid_years"),
        "mean_q": raw_payload.get("mean_q"),
        "trend_per_decade": raw_payload.get("trend_per_decade"),
        "max_auto_radius_km": 80,
        "bias_correction": bias_info,
        "candidate_refs": candidate_refs,
        "annual_series": annual_series,
        "monthly_recent": monthly_recent,
        "monthly_climatology": monthly_clim,
        "forecast_series": forecast_series,
    }
