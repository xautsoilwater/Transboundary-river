/**
 * @file main.js
 * @description WEFE 跨界流域数字孪生平台模块化主入口 (Application Bootstrap Entry)
 */

import { globalEventBus } from './core/event_bus.js';
import {
  DEFAULT_RIVER_LEVEL_STYLES,
  DEFAULT_RIVER_LEVEL_ATTRIBUTES,
  DEFAULT_LAKE_STYLE
} from './core/water_store.js';
import { StorageService } from './core/storage_service.js';
import { userStateSync } from './core/user_state_sync.js';
import { BasinDigitalMap } from './map/basin_map_engine.js?v=20261208_v41';

// 挂载全局核心服务与地图引擎构造函数
window.wefeEventBus = globalEventBus;
window.WEFEWaterStoreDefaults = {
  DEFAULT_RIVER_LEVEL_STYLES,
  DEFAULT_RIVER_LEVEL_ATTRIBUTES,
  DEFAULT_LAKE_STYLE
};
window.WEFEStorageService = StorageService;
window.WEFEUserStateSync = userStateSync;
window.BasinDigitalMap = BasinDigitalMap;

function bootstrapApplication() {
  if (typeof window.initMapEngine === 'function') {
    window.initMapEngine();
  }
  if (typeof window.toggleKPIRibbon === 'function') {
    window.toggleKPIRibbon(false); // 默认收起顶部核心指标横幅为迷你胶囊
  }
  if (typeof window.applyDockLayout === 'function') {
    window.applyDockLayout();
  }
  if (typeof window.simulateInference === 'function') {
    window.simulateInference();
  }
}

if (document.readyState === 'loading') {
  window.addEventListener('DOMContentLoaded', bootstrapApplication);
} else {
  bootstrapApplication();
}
