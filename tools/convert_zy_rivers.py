#!/usr/bin/env python3
"""
将用户桌面 /Users/wanghaitao/Desktop/ZY-figures/中亚水系/rivers.shp 真实矢量
高效转换为平台高保真、多级分级水网 GeoJSON
"""
import os
import json
import geopandas as gpd

shp_path = '/Users/wanghaitao/Desktop/ZY-figures/中亚水系/rivers.shp'
out_path = '/Users/wanghaitao/Documents/Gemini/wefe_dss_platform/data/river_network.geojson'

print(f"📖 正在读取真实 Shapefile: {shp_path} ...")
gdf = gpd.read_file(shp_path)

# 确保为 WGS84 经纬度坐标系
if gdf.crs != 'EPSG:4326':
    print(f" 转换投影从 {gdf.crs} 到 EPSG:4326 ...")
    gdf = gdf.to_crs('EPSG:4326')

# 裁剪并保留中亚与咸海主要区域: 经度 50 ~ 88, 纬度 35 ~ 55
sub = gdf.cx[50:88, 35:55].copy()
print(f" 提取中亚区域河流要素数: {len(sub)} 条")

# 拓扑保形简化 (tolerance=0.002 约 200 米，兼顾极高视觉保真度与 WebGL/Canvas 秒级渲染)
sub['geometry'] = sub.geometry.simplify(tolerance=0.002, preserve_topology=True)

# 规范化属性
features = []
for idx, row in sub.iterrows():
    if row.geometry is None or row.geometry.is_empty:
        continue
    
    r_id = str(row['R_ID']) if row['R_ID'] is not None and not (isinstance(row['R_ID'], float) and row['R_ID'] != row['R_ID']) else f"RIV-{idx}"
    r_level = int(row['R_level']) if row['R_level'] is not None and not (isinstance(row['R_level'], float) and row['R_level'] != row['R_level']) else 4
    length = float(row['Length']) if row['Length'] is not None and not (isinstance(row['Length'], float) and row['Length'] != row['Length']) else 0.0
    name = str(row['name']).strip() if row['name'] is not None and str(row['name']).strip() not in ['', 'None', 'nan'] else ''
    
    # 根据 R_level 分配科学制图样式
    # 1级: 特大干流; 2级: 主要支流; 3级: 次级河流; 4-5级: 细小水系与毛渠
    if r_level == 1:
        color = '#06b6d4' # 鲜艳青碧
        width = 3.6
    elif r_level == 2:
        color = '#38bdf8' # 天青蓝
        width = 2.4
    elif r_level == 3:
        color = '#60a5fa' # 浅湛蓝
        width = 1.6
    else:
        color = '#93c5fd' # 淡蓝细流
        width = 1.0

    # 特殊标识运河
    if '运河' in name:
        color = '#f59e0b' # 琥珀金黄
        width = max(width, 2.0)
    
    feat = {
        "type": "Feature",
        "id": r_id,
        "properties": {
            "id": r_id,
            "name": name,
            "order": r_level,
            "length_km": round(length, 2),
            "color": color,
            "width": width
        },
        "geometry": json.loads(gpd.GeoSeries([row.geometry]).to_json())['features'][0]['geometry']
    }
    features.append(feat)

geojson_bundle = {
    "type": "FeatureCollection",
    "name": "Central_Asia_Real_Rivers_Dataset",
    "crs": {"type": "name", "properties": {"name": "urn:ogc:def:crs:OGC:1.3:CRS84"}},
    "features": features
}

with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(geojson_bundle, f, ensure_ascii=False)

file_size_mb = os.path.getsize(out_path) / (1024 * 1024)
print(f"✅ 转换成功！输出到: {out_path}")
print(f" -> 总要素数: {len(features)} 条河流")
print(f" -> 文件大小: {file_size_mb:.2f} MB")
