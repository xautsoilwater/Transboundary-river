/**
 * @file basin_map_engine.js
 * @description 跨界流域数字孪生引擎主组装入口 (Modular Microkernel Facade)
 * 将视口微内核 (BasinDigitalMapCore)、5 大独立图层渲染器、2 大纯几何算法模块与 3 大交互编辑工具插件组装为完整引擎。
 */

import { BasinDigitalMapCore } from './core/map_viewport.js?v=20261208_v44';
import { tileDemLayerMethods } from './layers/tile_dem_layer.js?v=20261204_v1';
import { rasterFieldLayerMethods } from './layers/raster_field_layer.js?v=20261207_v30';
import { lakeLayerMethods } from './layers/lake_layer.js';
import { riverLayerMethods } from './layers/river_layer.js?v=20261208_v44';
import { cartoBaseLayerMethods } from './layers/carto_base_layer.js';
import { grdcStationLayerMethods } from './layers/grdc_station_layer.js?v=20261203_v3';
import { faoDamLayerMethods } from './layers/fao_dam_layer.js?v=20261208_v34';
import { hydropowerLayerMethods } from './layers/hydropower_layer.js?v=20261207_v5';
import { glacierLayerMethods } from './layers/glacier_layer.js?v=20261207_v14';
import { renewableLayerMethods } from './layers/renewable_layer.js?v=20261207_v13';
import { waterQualityLayerMethods } from './layers/water_quality_layer.js?v=20261207_v22';
import { seismicPlayaLayerMethods } from './layers/seismic_playa_layer.js?v=20261207_v16';
import { transboundaryLayerMethods } from './layers/transboundary_layer.js?v=20261208_v38';
import { topologyMergerMethods } from './geometry/topology_merger.js';
import { curveSmootherMethods } from './geometry/curve_smoother.js';
import { lineSplitToolMethods } from './tools/line_split_tool.js?v=20261208_v35';
import { nodeEditToolMethods } from './tools/node_edit_tool.js';
import { waterStyleManagerMethods } from './tools/water_style_manager.js?v=20261209_v1';

// 挂载独立图层、几何算子与编辑工具插件至微内核原型
Object.assign(
  BasinDigitalMapCore.prototype,
  tileDemLayerMethods,
  rasterFieldLayerMethods,
  lakeLayerMethods,
  riverLayerMethods,
  cartoBaseLayerMethods,
  grdcStationLayerMethods,
  faoDamLayerMethods,
  hydropowerLayerMethods,
  glacierLayerMethods,
  renewableLayerMethods,
  waterQualityLayerMethods,
  seismicPlayaLayerMethods,
  transboundaryLayerMethods,
  topologyMergerMethods,
  curveSmootherMethods,
  lineSplitToolMethods,
  nodeEditToolMethods,
  waterStyleManagerMethods
);

export class BasinDigitalMap extends BasinDigitalMapCore {}

if (typeof window !== 'undefined') {
  window.BasinDigitalMap = BasinDigitalMap;
}
