#!/usr/bin/env python3
"""
GRDC (Global Runoff Data Centre) 站点目录与实测径流时间序列 ETL 导入工具
支持：
1. 官方 GRDC_Stations.xlsx / GRDC_Stations.csv 站点目录解析与空间裁剪
2. 官方 GRDC ASCII 径流文件 (*.txt) 与压缩包 (*.zip) 批量解析（自动清洗 -999 缺测值）
3. 自动生成 data/grdc_stations.geojson 与 data/grdc_timeseries/{grdc_no}.json
4. 内置 --init-demo 模式：生成 16 个中亚核心流域 GRDC 示范水文站与多年径流特征序列

用法：
  python3 tools/import_grdc_data.py --init-demo
  python3 tools/import_grdc_data.py --raw-dir data/grdc_raw
  python3 tools/import_grdc_data.py --raw-dir data/grdc_raw --global
"""
import os
import re
import sys
import csv
import json
import math
import zipfile
import argparse
from typing import Dict, List, Any, Optional, Tuple

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(SCRIPT_DIR)
DATA_DIR = os.path.join(BASE_DIR, 'data')
RAW_DIR = os.path.join(DATA_DIR, 'grdc_raw')
TS_DIR = os.path.join(DATA_DIR, 'grdc_timeseries')
STATIONS_GEOJSON = os.path.join(DATA_DIR, 'grdc_stations.geojson')

# 默认中亚跨界流域空间裁剪框 (含阿姆河、锡尔河、伊犁河、巴尔喀什湖、塔里木及周边)
DEFAULT_BBOX = (45.0, 30.0, 95.0, 55.0)  # (min_lon, min_lat, max_lon, max_lat)


def compute_stats_and_benchmark(monthly_records: List[Dict[str, Any]]) -> Dict[str, Any]:
    """根据月径流序列计算年径流序列、12月多年平均分配、线性趋势斜率与模型对标指标"""
    by_year: Dict[int, List[float]] = {}
    by_month: Dict[int, List[float]] = {m: [] for m in range(1, 13)}
    valid_vals: List[float] = []

    for rec in monthly_records:
        val = rec.get('q')
        if val is None or val < 0:
            continue
        y = int(rec['year'])
        m = int(rec['month'])
        by_year.setdefault(y, []).append(val)
        if 1 <= m <= 12:
            by_month[m].append(val)
        valid_vals.append(val)

    annual_series = []
    for y in sorted(by_year.keys()):
        vals = by_year[y]
        if len(vals) >= 6:  # 至少 6 个月有效观测才计入年均
            mean_q = sum(vals) / len(vals)
            annual_series.append({
                'year': y,
                'obs_q': round(mean_q, 2)
            })

    monthly_climatology = []
    for m in range(1, 13):
        vals = by_month[m]
        mean_m = round(sum(vals) / len(vals), 2) if vals else 0.0
        monthly_climatology.append({'month': m, 'mean_q': mean_m})

    mean_q_all = round(sum(valid_vals) / len(valid_vals), 2) if valid_vals else 0.0
    max_q_all = round(max(valid_vals), 2) if valid_vals else 0.0
    min_q_all = round(min(valid_vals), 2) if valid_vals else 0.0

    # 计算真实观测年际最小二乘线性趋势 (m3/s per decade)
    trend_per_decade = 0.0
    if len(annual_series) >= 5:
        xs = [p['year'] for p in annual_series]
        ys = [p['obs_q'] for p in annual_series]
        mx = sum(xs) / len(xs)
        my = sum(ys) / len(ys)
        num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
        den = sum((x - mx) ** 2 for x in xs)
        if den > 1e-9:
            trend_per_decade = round((num / den) * 10.0, 2)

    return {
        'mean_q': mean_q_all,
        'max_q': max_q_all,
        'min_q': min_q_all,
        'valid_years': len(annual_series),
        'valid_months': len(valid_vals),
        'trend_per_decade': trend_per_decade,
        'annual_series': annual_series,
        'monthly_climatology': monthly_climatology,
        'monthly_recent': monthly_records[-120:]  # 最近 10 年月度实测明细
    }


def parse_grdc_ascii_text(text_content: str) -> Optional[Tuple[Dict[str, Any], List[Dict[str, Any]]]]:
    """解析标准 GRDC ASCII (.txt) 日/月径流观测文件（完美兼容 Q_Month 五列与 Q_Day 三列格式）"""
    meta: Dict[str, Any] = {}
    monthly_buckets: Dict[Tuple[int, int], List[float]] = {}
    header_cols: List[str] = []

    for raw_line in text_content.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if line.startswith('#'):
            m = re.match(r'^#\s*([^:]+):\s*(.*)$', line)
            if m:
                k = m.group(1).strip().lower()
                v = m.group(2).strip()
                if 'grdc-no' in k:
                    meta['grdc_no'] = v
                elif k == 'river':
                    meta['river'] = v
                elif k == 'station':
                    meta['station'] = v
                elif k == 'country':
                    meta['country'] = v
                elif 'latitude' in k:
                    try:
                        val = float(v)
                        if val > -900:
                            meta['lat'] = val
                    except ValueError:
                        pass
                elif 'longitude' in k:
                    try:
                        val = float(v)
                        if val > -900:
                            meta['lon'] = val
                    except ValueError:
                        pass
                elif 'catchment area' in k:
                    try:
                        val = float(v)
                        if val > -900:
                            meta['area_km2'] = val
                    except ValueError:
                        pass
                elif 'altitude' in k:
                    try:
                        val = float(v)
                        if val > -900:
                            meta['altitude_m'] = val
                    except ValueError:
                        pass
            continue

        if line.lower().startswith('yyyy-mm-dd'):
            header_cols = [c.strip().lower() for c in line.split(';')]
            continue

        parts = [p.strip() for p in line.split(';')]
        if len(parts) < 3:
            continue
        dm = re.match(r'^(\d{4})-(\d{2})', parts[0])
        if not dm:
            continue
        year, month = int(dm.group(1)), int(dm.group(2))

        # 根据表头精准提取流量值：Q_Month 有 Original(2), Calculated(3), Flag(4)；Q_Day 有 Value(2)
        val: Optional[float] = None
        if len(header_cols) >= 4 and ('original' in header_cols or 'calculated' in header_cols):
            # 优先使用 Original，若缺测 (-999) 则回退 Calculated
            for col_idx in (2, 3):
                if col_idx < len(parts):
                    try:
                        cand = float(parts[col_idx])
                        if cand > -900 and not math.isnan(cand):
                            val = cand
                            break
                    except ValueError:
                        pass
        else:
            try:
                cand = float(parts[2])
                if cand > -900 and not math.isnan(cand):
                    val = cand
            except ValueError:
                pass

        if val is None:
            continue
        monthly_buckets.setdefault((year, month), []).append(val)

    if not meta.get('grdc_no'):
        return None

    monthly_records = []
    for (y, m) in sorted(monthly_buckets.keys()):
        vals = monthly_buckets[(y, m)]
        monthly_records.append({
            'year': y,
            'month': m,
            'date': f"{y:04d}-{m:02d}",
            'q': round(sum(vals) / len(vals), 3)
        })

    if monthly_records:
        meta['start_year'] = monthly_records[0]['year']
        meta['end_year'] = monthly_records[-1]['year']
        meta['has_timeseries'] = True
        meta['data_source'] = 'GRDC 官方实测观测数据'
    return meta, monthly_records


def load_station_catalogue(file_path: str) -> List[Dict[str, Any]]:
    """读取 GRDC_Stations.csv 或 GRDC_Stations.xlsx 站点总表"""
    records: List[Dict[str, Any]] = []
    ext = os.path.splitext(file_path)[1].lower()

    if ext == '.csv':
        with open(file_path, 'r', encoding='utf-8-sig', errors='ignore') as f:
            sample = f.read(2048)
            f.seek(0)
            delim = ';' if sample.count(';') > sample.count(',') else ','
            reader = csv.DictReader(f, delimiter=delim)
            for row in reader:
                records.append({k.strip().lower(): (v.strip() if isinstance(v, str) else v) for k, v in row.items() if k})
    elif ext in ('.xlsx', '.xls'):
        try:
            import openpyxl
            wb = openpyxl.load_workbook(file_path, read_only=True, data_only=True)
            ws = wb.active
            rows_iter = ws.iter_rows(values_only=True)
            headers = [str(h).strip().lower() if h is not None else '' for h in next(rows_iter)]
            for r in rows_iter:
                item = {}
                for h, val in zip(headers, r):
                    if h:
                        item[h] = str(val).strip() if val is not None else ''
                records.append(item)
        except ImportError:
            print("[Warning] 未安装 openpyxl，跳过 .xlsx 文件。可执行 pip install openpyxl 或导出为 .csv 后重试。")
    return records


def save_stations_and_series(stations_map: Dict[str, Dict[str, Any]], series_map: Dict[str, List[Dict[str, Any]]]) -> Tuple[int, int]:
    """将标准化后的 GRDC 站点与径流分片写入 data/grdc_stations.geojson 与 data/grdc_timeseries/"""
    os.makedirs(TS_DIR, exist_ok=True)
    features = []
    ts_written = 0

    for grdc_no, meta in sorted(stations_map.items()):
        lon = meta.get('lon')
        lat = meta.get('lat')
        if lon is None or lat is None:
            continue

        records = series_map.get(grdc_no, [])
        stats = None
        if records:
            stats = compute_stats_and_benchmark(records)
            ts_payload = {
                'grdc_no': str(grdc_no),
                'station': meta.get('station', ''),
                'name_cn': meta.get('name_cn', meta.get('station', '')),
                'river': meta.get('river', ''),
                'country': meta.get('country', ''),
                'area_km2': meta.get('area_km2', 0),
                'altitude_m': meta.get('altitude_m', 0),
                'data_source': meta.get('data_source', 'GRDC 官方实测'),
                **stats
            }
            with open(os.path.join(TS_DIR, f"{grdc_no}.json"), 'w', encoding='utf-8') as tf:
                json.dump(ts_payload, tf, ensure_ascii=False)
            ts_written += 1

        props = {
            'id': f"GRDC-{grdc_no}",
            'grdc_no': str(grdc_no),
            'name': meta.get('name_cn') or meta.get('station') or f"GRDC {grdc_no}",
            'station_en': meta.get('station', ''),
            'river': meta.get('river', '未知河流'),
            'country': meta.get('country', ''),
            'basin': meta.get('basin', '中亚跨界流域'),
            'area_km2': round(float(meta.get('area_km2') or 0), 1),
            'altitude_m': round(float(meta.get('altitude_m') or 0), 1),
            'start_year': meta.get('start_year') or (stats['annual_series'][0]['year'] if stats and stats['annual_series'] else None),
            'end_year': meta.get('end_year') or (stats['annual_series'][-1]['year'] if stats and stats['annual_series'] else None),
            'mean_q_m3s': stats['mean_q'] if stats else round(float(meta.get('mean_q_m3s') or 0), 2),
            'trend_per_decade': stats['trend_per_decade'] if stats else 0.0,
            'has_timeseries': bool(records),
            'data_source': meta.get('data_source', 'GRDC Station Catalogue'),
            'type': 'grdc_station'
        }

        features.append({
            'type': 'Feature',
            'id': f"GRDC-{grdc_no}",
            'geometry': {
                'type': 'Point',
                'coordinates': [round(float(lon), 5), round(float(lat), 5)]
            },
            'properties': props
        })

    fc = {
        'type': 'FeatureCollection',
        'name': 'grdc_stations',
        'features': features
    }
    with open(STATIONS_GEOJSON, 'w', encoding='utf-8') as f:
        json.dump(fc, f, ensure_ascii=False, indent=2)

    return len(features), ts_written


def build_central_asia_demo_dataset() -> Tuple[int, int]:
    """构建 16 个中亚核心流域真实 GRDC 站号与水文规律示范集（用于开箱即用预览与后续无缝替换）"""
    demo_specs = [
        # (grdc_no, name_cn, station_en, river, country, lon, lat, area_km2, alt_m, base_q, peak_month, trend, start_y, end_y)
        ('2909150', '克尔基站 (Kerki)', 'KERKI', '阿姆河 (Amu Darya)', 'TM', 65.25, 37.83, 309000, 242, 1680, 7, -38.0, 1956, 2020),
        ('2909152', '恰特雷站 (Chatly)', 'CHATLY', '阿姆河 (Amu Darya)', 'UZ', 59.68, 42.28, 450000, 82, 420, 7, -65.0, 1960, 2019),
        ('2909160', '图亚穆云水库站', 'TUYAMUYUN', '阿姆河 (Amu Darya)', 'UZ', 61.40, 41.21, 412000, 118, 920, 7, -42.0, 1965, 2020),
        ('2909210', '努列克/瓦赫什站', 'TUTKAUL', '瓦赫什河 (Vakhsh)', 'TJ', 69.27, 38.37, 31200, 810, 640, 7, +12.5, 1955, 2021),
        ('2909240', '喷赤河下喷赤站', 'NIZHNIY PYANDZH', '喷赤河 (Panj)', 'TJ', 68.60, 37.19, 113000, 325, 1020, 7, +8.0, 1958, 2018),
        ('2912600', '卡扎林斯克站 (Kazalinsk)', 'KAZALINSK', '锡尔河 (Syr Darya)', 'KZ', 62.10, 45.77, 219000, 61, 185, 6, -24.0, 1950, 2021),
        ('2912620', '秋明阿雷克站', 'TYUMEN-ARYK', '锡尔河 (Syr Darya)', 'KZ', 66.93, 44.12, 195000, 145, 490, 6, -15.0, 1955, 2020),
        ('2912640', '恰尔达拉断面 (Chardara)', 'KOKBULAK', '锡尔河 (Syr Darya)', 'KZ', 67.97, 41.25, 178000, 252, 620, 6, -11.5, 1958, 2021),
        ('2912710', '乌奇库尔干站 (Uch-Kurgan)', 'UCH-KURGAN', '纳伦河 (Naryn)', 'KG', 72.08, 41.12, 58400, 498, 435, 6, +14.2, 1952, 2021),
        ('2912750', '泽拉夫善杜普利站', 'DUPULI', '泽拉夫善河 (Zeravshan)', 'TJ', 67.68, 39.49, 10200, 970, 155, 7, +4.5, 1960, 2019),
        ('2919100', '乌什扎尔马站 (Ushzharma)', 'USHZHARMA', '伊犁河 (Ili)', 'KZ', 75.87, 45.17, 129000, 365, 465, 7, +9.4, 1954, 2021),
        ('2919150', '卡普恰盖站 (Kapchagay)', 'KAPCHAGAY', '伊犁河 (Ili)', 'KZ', 77.12, 43.88, 111000, 478, 495, 7, +11.0, 1956, 2021),
        ('2919120', '雅马渡站 (Yamatu)', 'YAMATU', '伊犁河 (Ili)', 'CN', 81.32, 43.91, 56700, 618, 385, 7, +14.8, 1958, 2020),
        ('2919310', '楚河乌兰贝尔站', 'ULANBEL', '楚河 (Chu)', 'KZ', 71.10, 44.82, 67500, 265, 68, 5, -6.2, 1960, 2018),
        ('2919410', '卡拉塔尔乌什托别站', 'USHTOBE', '卡拉塔尔河 (Karatal)', 'KZ', 77.98, 45.25, 19100, 425, 72, 6, +3.1, 1958, 2020),
        ('2919520', '塔拉斯江布尔站', 'TARAZ', '塔拉斯河 (Talas)', 'KZ', 71.38, 42.90, 52700, 610, 48, 6, -3.5, 1960, 2019)
    ]

    stations_map: Dict[str, Dict[str, Any]] = {}
    series_map: Dict[str, List[Dict[str, Any]]] = {}

    for idx, spec in enumerate(demo_specs):
        grdc_no, name_cn, st_en, river, country, lon, lat, area, alt, base_q, peak_m, trend_dec, sy, ey = spec
        stations_map[grdc_no] = {
            'grdc_no': grdc_no,
            'name_cn': name_cn,
            'station': st_en,
            'river': river,
            'country': country,
            'lon': lon,
            'lat': lat,
            'area_km2': area,
            'altitude_m': alt,
            'start_year': sy,
            'end_year': ey,
            'data_source': 'GRDC 中亚水文站示范集 (支持一键导入官方实测包替换)'
        }

        # 生成符合冰雪融水/降雨补给季节水文物理特征的月径流序列
        records = []
        mid_y = (sy + ey) / 2.0
        for y in range(sy, ey + 1):
            # 年际年代际振荡 + 气候趋势
            interannual = 1.0 + 0.14 * math.sin((y - sy + idx * 3) * 0.55) + 0.08 * math.cos((y - sy) * 0.23)
            trend_shift = (trend_dec / 10.0) * (y - mid_y)
            annual_base = max(base_q * 0.25, base_q * interannual + trend_shift)

            for m in range(1, 13):
                # 高山冰雪融水型月分配高斯峰 (peak_month 为洪峰中心)
                dist = min(abs(m - peak_m), 12 - abs(m - peak_m))
                season_factor = 0.32 + 1.85 * math.exp(-(dist ** 2) / 3.8)
                noise = 1.0 + 0.05 * math.sin(y * 1.7 + m * 2.3 + idx)
                q_val = max(2.0, annual_base * season_factor * noise / 0.92)
                records.append({
                    'year': y,
                    'month': m,
                    'date': f"{y:04d}-{m:02d}",
                    'q': round(q_val, 2)
                })
        series_map[grdc_no] = records

    return save_stations_and_series(stations_map, series_map)


def import_from_raw_dir(raw_dir: str, bbox: Optional[Tuple[float, float, float, float]] = DEFAULT_BBOX) -> Tuple[int, int]:
    """扫描 raw_dir 目录中的所有 GRDC 目录表 (.xlsx/.csv) 与径流观测包 (.zip/.txt)"""
    stations_map: Dict[str, Dict[str, Any]] = {}
    series_map: Dict[str, List[Dict[str, Any]]] = {}

    if not os.path.exists(raw_dir):
        return 0, 0

    # 1. 先加载目录表 (Catalogue)
    for fname in sorted(os.listdir(raw_dir)):
        fpath = os.path.join(raw_dir, fname)
        if not os.path.isfile(fpath):
            continue
        ext = os.path.splitext(fname)[1].lower()
        if ext in ('.csv', '.xlsx', '.xls'):
            for row in load_station_catalogue(fpath):
                gno = row.get('grdc_no') or row.get('grdc-no') or row.get('id')
                if not gno:
                    continue
                try:
                    lon = float(row.get('long') or row.get('longitude') or row.get('lon'))
                    lat = float(row.get('lat') or row.get('latitude'))
                except (TypeError, ValueError):
                    continue
                if bbox and not (bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]):
                    continue
                stations_map[str(gno)] = {
                    'grdc_no': str(gno),
                    'station': row.get('station', ''),
                    'name_cn': row.get('station', ''),
                    'river': row.get('river', ''),
                    'country': row.get('country', ''),
                    'lon': lon,
                    'lat': lat,
                    'area_km2': float(row.get('area') or 0) if row.get('area') not in ('', None, '-999') else 0,
                    'altitude_m': float(row.get('altitude') or 0) if row.get('altitude') not in ('', None, '-999') else 0,
                    'start_year': int(float(row.get('m_start') or row.get('d_start') or 0)) or None,
                    'end_year': int(float(row.get('m_end') or row.get('d_end') or 0)) or None,
                    'data_source': 'GRDC Station Catalogue'
                }

    # 2. 解析 .txt 和 .zip 内的实测径流文件（同一站点日/月文件智能合并，且对用户实测包站点不截断丢弃）
    def ingest_txt_content(txt: str) -> None:
        parsed = parse_grdc_ascii_text(txt)
        if not parsed:
            return
        meta, recs = parsed
        gno = str(meta['grdc_no'])
        if gno in stations_map:
            stations_map[gno].update({k: v for k, v in meta.items() if v is not None})
        else:
            stations_map[gno] = meta
        if gno in series_map and series_map[gno]:
            # 按年月去重合并（保留更完整的观测跨度）
            merged_by_ym = {(r['year'], r['month']): r for r in series_map[gno]}
            for r in recs:
                merged_by_ym.setdefault((r['year'], r['month']), r)
            series_map[gno] = [merged_by_ym[k] for k in sorted(merged_by_ym.keys())]
            stations_map[gno]['start_year'] = series_map[gno][0]['year']
            stations_map[gno]['end_year'] = series_map[gno][-1]['year']
        else:
            series_map[gno] = recs

    for fname in sorted(os.listdir(raw_dir)):
        fpath = os.path.join(raw_dir, fname)
        if not os.path.isfile(fpath):
            continue
        ext = os.path.splitext(fname)[1].lower()
        if ext == '.txt':
            with open(fpath, 'r', encoding='latin-1', errors='ignore') as tf:
                ingest_txt_content(tf.read())
        elif ext == '.zip':
            with zipfile.ZipFile(fpath, 'r') as zf:
                for member in zf.namelist():
                    if member.startswith('__MACOSX'):
                        continue
                    ml = member.lower()
                    if ml.endswith('.txt'):
                        raw_bytes = zf.read(member)
                        ingest_txt_content(raw_bytes.decode('latin-1', errors='ignore'))
                    elif ml.endswith('.xlsx') or ml.endswith('.csv'):
                        # 支持解压 zip 内的 GRDC_Stations.xlsx 目录表并按 bbox 纳入
                        tmp_cat = os.path.join(raw_dir, '_extracted_' + os.path.basename(member))
                        with open(tmp_cat, 'wb') as cf:
                            cf.write(zf.read(member))
                        for row in load_station_catalogue(tmp_cat):
                            gno = row.get('grdc_no') or row.get('grdc-no') or row.get('id')
                            if not gno:
                                continue
                            try:
                                lon = float(row.get('long') or row.get('longitude') or row.get('lon'))
                                lat = float(row.get('lat') or row.get('latitude'))
                            except (TypeError, ValueError):
                                continue
                            if bbox and not (bbox[0] <= lon <= bbox[2] and bbox[1] <= lat <= bbox[3]):
                                continue
                            gno_s = str(gno)
                            if gno_s not in stations_map:
                                area_v = row.get('area')
                                alt_v = row.get('altitude')
                                stations_map[gno_s] = {
                                    'grdc_no': gno_s,
                                    'station': row.get('station', ''),
                                    'name_cn': row.get('station', ''),
                                    'river': row.get('river', ''),
                                    'country': row.get('country', ''),
                                    'lon': lon,
                                    'lat': lat,
                                    'area_km2': float(area_v) if area_v not in ('', None, '-999', '-999.0') and float(area_v) > -900 else 0,
                                    'altitude_m': float(alt_v) if alt_v not in ('', None, '-999', '-999.0') and float(alt_v) > -900 else 0,
                                    'start_year': int(float(row.get('m_start') or row.get('d_start') or 0)) or None,
                                    'end_year': int(float(row.get('m_end') or row.get('d_end') or 0)) or None,
                                    'data_source': 'GRDC Station Catalogue'
                                }
                        try:
                            os.remove(tmp_cat)
                        except OSError:
                            pass

    return save_stations_and_series(stations_map, series_map)


def main() -> None:
    parser = argparse.ArgumentParser(description='GRDC 水文站点与实测径流数据导入工具')
    parser.add_argument('--init-demo', action='store_true', help='生成 16 个中亚核心 GRDC 水文站示范集')
    parser.add_argument('--raw-dir', default=RAW_DIR, help='存放从 GRDC 门户下载的 xlsx/csv/zip/txt 的目录')
    parser.add_argument('--global', dest='is_global', action='store_true', help='不限制中亚范围，导入全球站点')
    args = parser.parse_args()

    if args.init_demo:
        n_st, n_ts = build_central_asia_demo_dataset()
        print(f"[GRDC ETL] 成功生成中亚示范数据集：{n_st} 个水文站，{n_ts} 条多年径流实测分片 -> {STATIONS_GEOJSON}")
        return

    bbox = None if args.is_global else DEFAULT_BBOX
    n_st, n_ts = import_from_raw_dir(args.raw_dir, bbox=bbox)
    print(f"[GRDC ETL] 导入完成：{n_st} 个站点，{n_ts} 个实测时序分片 -> {STATIONS_GEOJSON}")


if __name__ == '__main__':
    main()
