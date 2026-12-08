/**
 * @file water_store.js
 * @description 流域水系 1~5 级样式、水文水质默认模板与湖泊样式单一真理配置源 (Single Source of Truth)。
 */

export const DEFAULT_RIVER_LEVEL_STYLES = {
  1: { level: 1, name: '1级 干流', desc: '阿姆河/锡尔河等跨国干流', visible: true, width: 4.5, color: '#0284C7', defaultWidth: 4.5, defaultColor: '#0284C7' },
  2: { level: 2, name: '2级 骨干支流', desc: '瓦赫什/纳伦/泽拉夫善等一级支流', visible: true, width: 3.2, color: '#0EA5E9', defaultWidth: 3.2, defaultColor: '#0EA5E9' },
  3: { level: 3, name: '3级 次级支流', desc: '区域性中小型自然河流与干渠', visible: true, width: 2.2, color: '#38BDF8', defaultWidth: 2.2, defaultColor: '#38BDF8' },
  4: { level: 4, name: '4级 一般支流', desc: '山前季节性溪流与支渠', visible: true, width: 1.5, color: '#7DD3FC', defaultWidth: 1.5, defaultColor: '#7DD3FC' },
  5: { level: 5, name: '5级 末级渠系', desc: '灌区末级配水渠与退水渠', visible: true, width: 1.1, color: '#BAE6FD', defaultWidth: 1.1, defaultColor: '#BAE6FD' }
};

export const DEFAULT_RIVER_LEVEL_ATTRIBUTES = {
  1: {
    level: 1,
    name: '1级 干流',
    flow_rate_m3s: 1200.0,
    velocity_ms: 1.8,
    salinity_g_l: 0.65,
    water_quality: 'Ⅱ类',
    eco_flow_ratio: 35,
    loss_rate_pct: 4.5,
    function_type: '跨国干流输水与生态维系',
    management: '跨国水委会 (ICWC) 联合调度',
    custom_fields: {}
  },
  2: {
    level: 2,
    name: '2级 骨干支流',
    flow_rate_m3s: 380.0,
    velocity_ms: 1.4,
    salinity_g_l: 0.85,
    water_quality: 'Ⅱ类',
    eco_flow_ratio: 30,
    loss_rate_pct: 6.0,
    function_type: '梯级水电调控与区域供水',
    management: '流域管理局与国家水利部',
    custom_fields: {}
  },
  3: {
    level: 3,
    name: '3级 次级支流',
    flow_rate_m3s: 85.0,
    velocity_ms: 1.0,
    salinity_g_l: 1.25,
    water_quality: 'Ⅲ类',
    eco_flow_ratio: 22,
    loss_rate_pct: 9.5,
    function_type: '绿洲农业引水与城镇供水',
    management: '州/省水资源管理厅',
    custom_fields: {}
  },
  4: {
    level: 4,
    name: '4级 一般支流',
    flow_rate_m3s: 18.0,
    velocity_ms: 0.7,
    salinity_g_l: 1.85,
    water_quality: 'Ⅳ类',
    eco_flow_ratio: 15,
    loss_rate_pct: 14.0,
    function_type: '灌区配水与山洪排导',
    management: '灌区管理总局',
    custom_fields: {}
  },
  5: {
    level: 5,
    name: '5级 末级渠系',
    flow_rate_m3s: 4.5,
    velocity_ms: 0.45,
    salinity_g_l: 2.80,
    water_quality: 'Ⅴ类',
    eco_flow_ratio: 10,
    loss_rate_pct: 20.0,
    function_type: '田间末级配水与农田排盐退水',
    management: '用水户协会 (WUA)',
    custom_fields: {}
  }
};

export const DEFAULT_LAKE_STYLE = {
  visible: true,
  fillColor: '#2B83BA',
  fillOpacity: 0.45,
  strokeColor: '#38BDF8',
  strokeWidth: 1.4,
  showLabel: true,
  defaultFillColor: '#2B83BA',
  defaultFillOpacity: 0.45,
  defaultStrokeColor: '#38BDF8',
  defaultStrokeWidth: 1.4
};

export function cloneDefaultRiverStyles() {
  return JSON.parse(JSON.stringify(DEFAULT_RIVER_LEVEL_STYLES));
}

export function cloneDefaultRiverAttributes() {
  return JSON.parse(JSON.stringify(DEFAULT_RIVER_LEVEL_ATTRIBUTES));
}

export function cloneDefaultLakeStyle() {
  return JSON.parse(JSON.stringify(DEFAULT_LAKE_STYLE));
}
