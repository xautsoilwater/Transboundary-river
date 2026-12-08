/**
 * @file layout_domain_controller.js
 * @description 响应式折叠舱体、业务视角切换、情景推演与地图引擎挂载初始化
 */

// ---------- 1. 折叠与响应式舱体管理 (Collapsible Docks & Accordions) ----------
function toggleAccordion(id) {
  const el = document.getElementById(id);
  const icon = document.getElementById('icon_' + id);
  if (!el) return;
  el.classList.toggle('accordion-collapsed');
  if (icon) {
    icon.style.transform = el.classList.contains('accordion-collapsed') ? 'rotate(-90deg)' : 'rotate(0deg)';
  }
  setTimeout(() => {
    renderCurrentDomainCharts();
    renderMultiChannelTrend();
  }, 60);
}

let allLeftCollapsed = false;
function toggleAllLeftAccordions() {
  allLeftCollapsed = !allLeftCollapsed;
  ['accClimate', 'accReservoir', 'accAgriGW', 'accAdapt'].forEach(id => {
    const el = document.getElementById(id);
    const icon = document.getElementById('icon_' + id);
    if (allLeftCollapsed) {
      el.classList.add('accordion-collapsed');
      if (icon) icon.style.transform = 'rotate(-90deg)';
    } else {
      el.classList.remove('accordion-collapsed');
      if (icon) icon.style.transform = 'rotate(0deg)';
    }
  });
}

function toggleKPIRibbon(expand) {
  document.getElementById('kpiRibbonExpanded').classList.toggle('hidden', !expand);
  document.getElementById('kpiRibbonCollapsed').classList.toggle('hidden', expand);
}

function toggleDock(side) {
  AppState.docks[side] = !AppState.docks[side];
  applyDockLayout();
  window.WEFEUserStateSync?.scheduleSave({ ui: { docks: { ...AppState.docks } } });
}

function toggleRightDockWidth() {
  AppState.docks.rightWide = !AppState.docks.rightWide;
  const rightDock = document.getElementById('rightDock');
  const btn = document.getElementById('expandRightBtn');
  if (AppState.docks.rightWide) {
    rightDock.classList.remove('w-96');
    rightDock.classList.add('w-[540px]');
    btn.innerText = '标准';
  } else {
    rightDock.classList.remove('w-[540px]');
    rightDock.classList.add('w-96');
    btn.innerText = '加宽';
  }
  window.WEFEUserStateSync?.scheduleSave({ ui: { docks: { ...AppState.docks } } });
  setTimeout(renderCurrentDomainCharts, 320);
}

function toggleZenMode() {
  AppState.docks.zen = !AppState.docks.zen;
  const open = !AppState.docks.zen;
  AppState.docks.left = open;
  AppState.docks.right = open;
  AppState.docks.bottom = open;
  toggleKPIRibbon(open);
  applyDockLayout();
}

function applyDockLayout() {
  const leftDock = document.getElementById('leftDock');
  const rightDock = document.getElementById('rightDock');
  const bottomDock = document.getElementById('bottomDock');
  const leftArrow = document.getElementById('leftDockArrow');
  const rightArrow = document.getElementById('rightDockArrow');
  const overlayTools = document.getElementById('mapOverlayTools');

  // 左侧面板平滑收起与展开
  if (AppState.docks.left) {
    leftDock.style.transform = 'translateX(0)';
    leftArrow.style.transform = 'rotate(0deg)';
    if (window.innerWidth >= 768) overlayTools.style.left = '344px';
  } else {
    leftDock.style.transform = 'translateX(calc(-100% - 12px))';
    leftArrow.style.transform = 'rotate(180deg)';
    if (window.innerWidth >= 768) overlayTools.style.left = '24px';
  }

  // 右侧面板平滑收起与展开
  if (AppState.docks.right) {
    rightDock.style.transform = 'translateX(0)';
    rightArrow.style.transform = 'rotate(0deg)';
  } else {
    rightDock.style.transform = 'translateX(calc(100% + 12px))';
    rightArrow.style.transform = 'rotate(180deg)';
  }

  // 底部面板平滑收起与展开（已移除底部时间轴时安全跳过）
  const bottomCollapsedBtn = document.getElementById('bottomDockCollapsed');
  if (bottomDock) {
    if (AppState.docks.bottom) {
      bottomDock.style.transform = 'translate(-50%, 0)';
      bottomDock.style.opacity = '1';
      bottomDock.style.pointerEvents = 'auto';
      if (bottomCollapsedBtn) bottomCollapsedBtn.classList.add('hidden');
    } else {
      bottomDock.style.transform = 'translate(-50%, calc(100% + 20px))';
      bottomDock.style.opacity = '0';
      bottomDock.style.pointerEvents = 'none';
      if (bottomCollapsedBtn) bottomCollapsedBtn.classList.remove('hidden');
    }

    const leftSpace = AppState.docks.left ? 344 : 24;
    const rightSpace = AppState.docks.right ? (AppState.docks.rightWide ? 564 : 408) : 24;
    if (window.innerWidth >= 1024) {
      const availW = Math.max(300, window.innerWidth - leftSpace - rightSpace - 24);
      const targetW = Math.min(520, availW);
      bottomDock.style.width = targetW + 'px';
      bottomDock.style.left = (leftSpace + availW / 2) + 'px';
    } else {
      bottomDock.style.width = 'min(520px, 92vw)';
      bottomDock.style.left = '50%';
    }
  }

  // 同步更新顶部快捷控制器按钮的高亮状态
  const btnL = document.getElementById('btnToggleLeftTop');
  const btnR = document.getElementById('btnToggleRightTop');
  if (btnL) {
    btnL.className = AppState.docks.left ? 
      "p-1.5 rounded-md text-cyan-600 dark:text-cyan-400 bg-white dark:bg-slate-800 shadow-sm transition" :
      "p-1.5 rounded-md text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition";
  }
  if (btnR) {
    btnR.className = AppState.docks.right ? 
      "p-1.5 rounded-md text-cyan-600 dark:text-cyan-400 bg-white dark:bg-slate-800 shadow-sm transition" :
      "p-1.5 rounded-md text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300 transition";
  }

  setTimeout(() => {
    renderCurrentDomainCharts();
  }, 330);
}

// 窗口小屏自动折叠保护，杜绝挤压重叠
function handleResponsiveCheck() {
  if (window.innerWidth < 1024 && AppState.docks.left && AppState.docks.right) {
    AppState.docks.left = false;
  }
  applyDockLayout();
}

// ---------- 2. 业务视角与主题切换 ----------
function toggleTheme() {
  const html = document.documentElement;
  html.classList.toggle('dark');
  AppState.theme = html.classList.contains('dark') ? 'dark' : 'light';
  window.WEFEUserStateSync?.scheduleSave({ ui: { theme: AppState.theme } });
  renderCurrentDomainCharts();
  renderMultiChannelTrend();
  if (typeof window.refreshGrdcPanelPresentation === 'function') {
    window.refreshGrdcPanelPresentation();
  }
  if (typeof window.refreshNasaLakeCharts === 'function') {
    window.refreshNasaLakeCharts();
  }
  if (typeof window.refreshGlofasRiverChart === 'function') {
    window.refreshGlofasRiverChart();
  }
}

function switchDomainView(domain, skipSave = false) {
  AppState.domain = domain;
  if (!skipSave) {
    window.WEFEUserStateSync?.scheduleSave({ ui: { domain } });
  }
  // 如果右侧面板处于收起状态，点击顶部维度自动展开右侧面板
  if (!AppState.docks.right && !skipSave) {
    AppState.docks.right = true;
    applyDockLayout();
  }

  const titles = {
    overview: '综合态势',
    discharge: '水系与湖泊',
    groundwater: '地下水储量',
    agriculture: '农业与水盐',
    ecology: '生态与尾闾湖',
    climate: '气候风险',
    wefe: '协同与博弈'
  };
  const titleEl = document.getElementById('rightPanelTitle');
  if (titleEl && titles[domain]) titleEl.innerText = titles[domain];

  document.querySelectorAll('.domain-btn').forEach(btn => {
    if (btn.dataset.domain === domain) {
      btn.className = "domain-btn px-2.5 py-1 text-xs font-semibold rounded-lg bg-white dark:bg-cyan-600 text-cyan-700 dark:text-white shadow-sm whitespace-nowrap transition-all";
    } else {
      btn.className = "domain-btn px-2.5 py-1 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white whitespace-nowrap transition-all";
    }
  });

  document.querySelectorAll('.domain-view').forEach(v => v.classList.add('hidden'));
  const target = document.getElementById('view_' + domain);
  if (target) target.classList.remove('hidden');

  if (domain === 'discharge' && typeof initWaterSystemStylesUI === 'function') {
    initWaterSystemStylesUI();
  }
  if (typeof renderDomainRasterPanel === 'function') {
    renderDomainRasterPanel(domain);
  }

  setTimeout(renderCurrentDomainCharts, 30);
}

// ---------- 3. 情景参数更新与代理模型秒级推演 ----------
function updateScenarioParam(key, val, skipSave = false) {
  AppState.params[key] = parseFloat(val);
  if (key === 'precip') document.getElementById('valPrecip').innerText = (val > 0 ? '+' : '') + val + ' %';
  if (key === 'temp') document.getElementById('valTemp').innerText = '+' + parseFloat(val).toFixed(1) + ' °C';
  if (key === 'glacier') document.getElementById('valGlacier').innerText = parseFloat(val).toFixed(2) + ' x';
  if (key === 'efficiency') document.getElementById('valEfficiency').innerText = val + ' %';
  if (key === 'gw_quota') document.getElementById('valGWQuota').innerText = val + ' %';
  if (key === 'ecoflow') document.getElementById('valEcoFlow').innerText = val + ' 亿m³';
  if (!skipSave) {
    window.WEFEUserStateSync?.scheduleSave({ ui: { params: { ...AppState.params } } });
  }
  simulateInference();
}

function setScenario(type) {
  const badge = document.getElementById('sspBadge');
  const map = { baseline: 'Baseline', ssp126: 'SSP1-2.6', ssp245: 'SSP2-4.5', ssp585: 'SSP5-8.5' };
  badge.innerText = map[type];
  window.WEFEUserStateSync?.scheduleSave({ ui: { scenario: type } });
  if (type === 'baseline') { updateScenarioParam('precip', 0); updateScenarioParam('temp', 0.5); }
  if (type === 'ssp126') { updateScenarioParam('precip', 5); updateScenarioParam('temp', 1.0); }
  if (type === 'ssp245') { updateScenarioParam('precip', -15); updateScenarioParam('temp', 2.0); }
  if (type === 'ssp585') { updateScenarioParam('precip', -30); updateScenarioParam('temp', 3.8); }
}

function setReservoirMode(mode) {
  AppState.params.reservoirMode = mode;
  window.WEFEUserStateSync?.scheduleSave({ ui: { params: { reservoirMode: mode } } });
  simulateInference();
}

function toggleAdaptation() {
  simulateInference();
}

function resetParameters() {
  setScenario('ssp245');
  updateScenarioParam('efficiency', 30);
  updateScenarioParam('gw_quota', -20);
  updateScenarioParam('ecoflow', 45);
}

function simulateInference() {
  const p = AppState.params;
  const q = Math.round(640 + p.precip * 4.5 + (p.glacier - 0.8) * 200);
  const energy = Math.round(14500 + p.precip * 60 + (p.reservoirMode === 'energy' ? 1400 : 0));
  const gw = (-12.4 + p.gw_quota * 0.14 - p.temp * 1.1).toFixed(1);
  const food = Math.round(3500 + p.efficiency * 14 - p.temp * 60);
  const lake = Math.round(2150 + p.ecoflow * 12);

  document.getElementById('kpiDischarge').innerText = q;
  document.getElementById('kpiEnergy').innerText = energy.toLocaleString();
  document.getElementById('kpiGW').innerText = gw;
  document.getElementById('kpiFood').innerText = food.toLocaleString();
  document.getElementById('kpiLake').innerText = lake.toLocaleString();

  renderCurrentDomainCharts();
  renderMultiChannelTrend();
  if (typeof window.refreshGrdcPanelPresentation === 'function') {
    window.refreshGrdcPanelPresentation();
  }
  if (typeof window.refreshNasaLakeCharts === 'function') {
    window.refreshNasaLakeCharts();
  }
  if (typeof window.refreshGlofasRiverChart === 'function') {
    window.refreshGlofasRiverChart();
  }
}

// ---------- 4. 跨界河流真实地理空间数字地图引擎 (WGS84 Projection & GeoJSON) ----------
let digitalMap = null;

function setBundleLoadingBanner(visible, text = '') {
  let banner = document.getElementById('bundleLoadingBanner');
  if (!visible) {
    if (banner) banner.remove();
    return;
  }
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'bundleLoadingBanner';
    banner.className = 'fixed top-14 left-1/2 -translate-x-1/2 z-50 px-3.5 py-1.5 rounded-full bg-slate-900/90 border border-cyan-500/40 text-cyan-300 text-xs font-medium shadow-lg backdrop-blur-md flex items-center gap-2 pointer-events-none transition-opacity';
    document.body.appendChild(banner);
  }
  banner.innerHTML = `<span class="w-2 h-2 rounded-full bg-cyan-400 animate-ping"></span><span>${text}</span>`;
}

function applyCloudUserStateToApp(cloudState, map) {
  if (!cloudState || typeof cloudState !== 'object') return;

  // 1. 恢复主题与导航域
  if (cloudState.ui) {
    const ui = cloudState.ui;
    if (ui.theme === 'light') {
      document.documentElement.classList.remove('dark');
      AppState.theme = 'light';
    } else if (ui.theme === 'dark') {
      document.documentElement.classList.add('dark');
      AppState.theme = 'dark';
    }
    if (ui.docks) {
      Object.assign(AppState.docks, ui.docks);
      if (typeof applyDockLayout === 'function') applyDockLayout();
    }
    if (ui.params) {
      Object.assign(AppState.params, ui.params);
      if (typeof simulateInference === 'function') simulateInference();
    }
    if (ui.domain && ui.domain !== AppState.domain && typeof switchDomainView === 'function') {
      switchDomainView(ui.domain, true);
    }
  }

  // 2. 恢复地图视野 (中心经纬度与缩放等级)
  if (map && cloudState.viewport) {
    const vp = cloudState.viewport;
    if (typeof vp.centerLon === 'number' && !isNaN(vp.centerLon)) map.centerLon = vp.centerLon;
    if (typeof vp.centerLat === 'number' && !isNaN(vp.centerLat)) map.centerLat = vp.centerLat;
    if (typeof vp.zoomFloat === 'number' && !isNaN(vp.zoomFloat)) {
      map.zoomFloat = vp.zoomFloat;
      map.zoomLevel = Math.round(vp.zoomFloat);
    }
  }

  // 2.5 优先恢复用户新建的多套 DEM 配色方案列表 (保证后续底图名称识别)
  if (Array.isArray(cloudState.demPresets)) {
    try {
      localStorage.setItem('wefe_dem_presets_v1', JSON.stringify(cloudState.demPresets));
      if (typeof loadUserDEMPresetsFromStorage === 'function') loadUserDEMPresetsFromStorage();
      if (typeof renderCustomDEMBasemapMenu === 'function') renderCustomDEMBasemapMenu();
    } catch (e) {}
  }

  // 3. 恢复底图与默认底图设置
  if (cloudState.basemap && cloudState.basemap.key) {
    try {
      const rawKey = cloudState.basemap.key;
      const resolvedLbl = (typeof getBaseMapDisplayLabel === 'function') ? getBaseMapDisplayLabel(rawKey) : null;
      const bmKey = resolvedLbl ? rawKey : 'google_hybrid';
      const bmLabel = resolvedLbl || '🛰️ 谷歌遥感';
      localStorage.setItem('wefe_default_basemap', bmKey);
      localStorage.setItem('wefe_default_basemap_label', bmLabel);
    } catch (e) {}
  }

  // 4. 恢复 DEM 自定义配色方案
  if (cloudState.demCustom) {
    try {
      localStorage.setItem('wefe_dem_terrain_custom_config', JSON.stringify(cloudState.demCustom));
    } catch (e) {}
  }

  // 5. 恢复水系分级样式、属性与湖泊样式
  if (cloudState.waterStyles && map) {
    const ws = cloudState.waterStyles;
    if (ws.riverLevelStyles) {
      Object.keys(ws.riverLevelStyles).forEach(lvl => {
        if (map.riverLevelStyles[lvl]) Object.assign(map.riverLevelStyles[lvl], ws.riverLevelStyles[lvl]);
      });
    }
    if (ws.riverStyleMode) map.riverStyleMode = ws.riverStyleMode;
    if (ws.riverDatasetFilter) map.riverDatasetFilter = ws.riverDatasetFilter;
    if (ws.lakeStyle) Object.assign(map.lakeStyle, ws.lakeStyle);
    if (ws.glacierStyle && map.glacierStyle) Object.assign(map.glacierStyle, ws.glacierStyle);
    if (ws.riverLevelAttributes) {
      Object.keys(ws.riverLevelAttributes).forEach(lvl => {
        if (map.riverLevelAttributes[lvl]) Object.assign(map.riverLevelAttributes[lvl], ws.riverLevelAttributes[lvl]);
      });
    }
    map.saveWaterStylesToStorage(true); // 仅同步到 localStorage，避免重复回传云端
  }

  // 6. 恢复图层显隐开关与当前栅格层
  if (cloudState.layers && map) {
    Object.assign(map.layers, cloudState.layers);
    const layerDomMap = {
      boundary: 'layerBoundary',
      rivers: 'layerRivers',
      lakes: 'layerLakes',
      cities: 'layerCities',
      countries: 'layerCountries',
      subBasins: 'layerSubBasins',
      irrigation: 'layerIrrigation',
      nodes: 'layerNodes',
      grdcStations: 'layerGrdcStations',
      faoDams: 'layerFaoDams',
      hydropower: 'layerHydropower',
      glaciers: 'layerGlaciers',
      renewables: 'layerRenewables',
      waterQuality: 'layerWaterQuality',
      earthquakes: 'layerEarthquakes',
      playas: 'layerPlayas',
      transboundaryBasins: 'layerTransboundaryBasins',
      transboundaryAquifers: 'layerTransboundaryAquifers',
      aralSea: 'layerAralSea',
      riverLabels: 'layerRiverLabels',
      countryLabels: 'layerCountryLabels'
    };
    Object.keys(layerDomMap).forEach(k => {
      const el = document.getElementById(layerDomMap[k]);
      if (el && map.layers[k] !== undefined) el.checked = !!map.layers[k];
    });
  }
  try {
    const localStyles = localStorage.getItem('wefe_fao_layer_styles');
    if (localStyles && map) {
      map.faoLayerStyles = { ...(map.faoLayerStyles || {}), ...JSON.parse(localStyles) };
    }
  } catch (e) {}
  if (cloudState.faoLayerStyles && map) {
    map.faoLayerStyles = { ...(map.faoLayerStyles || {}), ...cloudState.faoLayerStyles };
  }
  if (cloudState.ui && cloudState.ui.rasterOpacity !== undefined && map && typeof setRasterOpacity === 'function') {
    const num = parseFloat(cloudState.ui.rasterOpacity);
    if (!isNaN(num)) {
      map.rasterOpacity = Math.max(0.1, Math.min(1.0, num));
    }
  }
  if (cloudState.activeRaster !== undefined && map && typeof setActiveRaster === 'function') {
    setActiveRaster(cloudState.activeRaster, true);
  } else if (map && typeof map.loadFaoRasterCatalog === 'function') {
    map.loadFaoRasterCatalog();
  }
  if (typeof refreshAllDomainRasterPanels === 'function') {
    refreshAllDomainRasterPanels();
  }
}

async function fetchGeodataBundleProgressive(map) {
  let serverMeta = null;
  try {
    const metaResp = await fetch('/api/bundle_meta', { cache: 'no-store' });
    if (metaResp.ok) serverMeta = await metaResp.json();
  } catch (e) {
    console.warn('[WEFE] 获取 bundle_meta 失败，尝试直接使用本地缓存:', e);
  }

  // 1. 尝试从 IndexedDB 秒读完整缓存数据束 (0 网络传输)
  try {
    const cachedRecord = await WefeLocalDB.get('wefe_geodata_bundle_v2');
    if (cachedRecord && cachedRecord.bundle && (!serverMeta || cachedRecord.version === serverMeta.version)) {
      console.log(`[WEFE] ⚡️ 命中 IndexedDB 矢量数据包缓存 (Ver: ${cachedRecord.version})，0 流量秒开加载！`);
      return { bundle: cachedRecord.bundle, isPartial: false, serverMeta };
    }
  } catch (e) {
    console.warn('[WEFE] 读取 IndexedDB 矢量数据包缓存失败:', e);
  }

  // 2. 分级渐进加载阶段一：超轻核心干流包 (~2.2 MB Gzip)，快速点亮干流、大湖与全球国界城市
  const verQuery = encodeURIComponent(serverMeta?.version || Date.now());
  const coreMb = serverMeta?.core_gzip_bytes ? (serverMeta.core_gzip_bytes / 1048576).toFixed(1) : '2.2';
  setBundleLoadingBanner(true, `正在极速加载核心干流与全球边界 (${coreMb} MB)...`);
  const t0 = performance.now();
  const coreResp = await fetch(`/api/geodata_core.json?v=${verQuery}`, { cache: 'no-store' });
  if (!coreResp.ok) throw new Error(`HTTP ${coreResp.status}`);
  const coreBundle = await coreResp.json();
  console.log(`[WEFE] ⚡️ 核心骨架包加载完毕，耗时 ${((performance.now() - t0) / 1000).toFixed(2)}s`);

  // 3. 后台静默流式加载阶段二：3~5级支流细网与微水体 (~4.5 MB Gzip)
  const secMb = serverMeta?.secondary_gzip_bytes ? (serverMeta.secondary_gzip_bytes / 1048576).toFixed(1) : '4.5';
  setBundleLoadingBanner(true, `核心水网已就绪，后台同步细支流网络 (${secMb} MB)...`);
  fetch(`/api/geodata_secondary.json?v=${verQuery}`, { cache: 'no-store' })
    .then(r => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json();
    })
    .then(secBundle => {
      const fullBundle = window.BASIN_GEODATA_BUNDLE || coreBundle;
      if (secBundle.river_network?.features?.length) {
        fullBundle.river_network.features = fullBundle.river_network.features.concat(secBundle.river_network.features);
      }
      if (secBundle.central_asia_lakes?.features?.length) {
        fullBundle.central_asia_lakes.features = fullBundle.central_asia_lakes.features.concat(secBundle.central_asia_lakes.features);
      }
      window.BASIN_GEODATA_BUNDLE = fullBundle;
      if (map) {
        map.loadGeoJSONData({
          rivers: map.layers.rivers !== false ? fullBundle.river_network : null,
          lakes: map.layers.lakes !== false ? fullBundle.central_asia_lakes : null
        });
        if (fullBundle.river_network && typeof window.initRiverUndoBaseline === 'function') {
          window.initRiverUndoBaseline(fullBundle.river_network);
        }
      }
      if (typeof initWaterSystemStylesUI === 'function') {
        initWaterSystemStylesUI();
      }
      if (serverMeta?.version) {
        WefeLocalDB.set('wefe_geodata_bundle_v2', {
          version: serverMeta.version,
          bundle: fullBundle
        }).catch(() => {});
      }
      console.log(`[WEFE] ✅ 全量水系与微水体同步完毕 (总耗时 ${((performance.now() - t0) / 1000).toFixed(2)}s)`);
    })
    .catch(err => console.warn('[WEFE] 后台同步次级支流包异常:', err))
    .finally(() => setBundleLoadingBanner(false));

  return { bundle: coreBundle, isPartial: true, serverMeta };
}

async function initMapEngine() {
  digitalMap = new BasinDigitalMap('mainBasinCanvas', 'mapViewport');
  window.digitalMap = digitalMap;

  // 1. 立即同步拉取云端用户状态，同时启动底图渲染循环
  const cloudStatePromise = window.WEFEUserStateSync ? window.WEFEUserStateSync.loadFromServer() : Promise.resolve({});
  if (typeof refreshAllDomainRasterPanels === 'function') refreshAllDomainRasterPanels();
  if (typeof digitalMap.loadFaoRasterCatalog === 'function') digitalMap.loadFaoRasterCatalog();
  digitalMap.startRenderLoop();

  const cloudState = await cloudStatePromise;
  applyCloudUserStateToApp(cloudState, digitalMap);

  try {
    if (typeof loadUserDEMPresetsFromStorage === 'function') loadUserDEMPresetsFromStorage();
    let savedDefaultKey = localStorage.getItem('wefe_default_basemap') || 'google_hybrid';
    let savedDefaultLabel = (typeof getBaseMapDisplayLabel === 'function') ? getBaseMapDisplayLabel(savedDefaultKey) : BASE_MAP_DICT[savedDefaultKey];
    if (!savedDefaultLabel) {
      savedDefaultKey = 'google_hybrid';
      savedDefaultLabel = BASE_MAP_DICT[savedDefaultKey] || '🛰️ 谷歌遥感';
      localStorage.setItem('wefe_default_basemap', savedDefaultKey);
      localStorage.setItem('wefe_default_basemap_label', savedDefaultLabel);
    }
    currentActiveBaseMapKey = savedDefaultKey;
    currentActiveBaseMapLabel = savedDefaultLabel;
    digitalMap.setBaseMapMode((typeof isDEMBaseMapKey === 'function' && isDEMBaseMapKey(savedDefaultKey)) ? 'dem_custom' : savedDefaultKey);
    const lbl = document.getElementById('activeBaseLabel');
    if (lbl) lbl.innerText = savedDefaultLabel;
    if (typeof renderCustomDEMBasemapMenu === 'function') renderCustomDEMBasemapMenu();
    else updateDefaultBaseMapUI(savedDefaultKey);
  } catch (e) {
    console.warn('恢复默认底图配置失败:', e);
  }

  initDEMColormapCustomizer();

  // 2. 分级渐进加载矢量数据束 (服务端磁盘为唯一权威真理源，IndexedDB 按服务端 version 校验镜像)
  if (!window.BASIN_GEODATA_BUNDLE) {
    try {
      const res = await fetchGeodataBundleProgressive(digitalMap);
      window.BASIN_GEODATA_BUNDLE = res.bundle;
    } catch (e) {
      console.error('[WEFE] 加载空间数据包失败:', e);
      setBundleLoadingBanner(false);
      if (typeof showToast === 'function') showToast('矢量数据包加载异常，请刷新重试', 'error');
      return;
    }
  }

  const bundle = window.BASIN_GEODATA_BUNDLE;
  if (bundle) {
    digitalMap.loadGeoJSONData({
      boundary: digitalMap.layers.boundary !== false ? bundle.basin_boundary : null,
      rivers: digitalMap.layers.rivers !== false ? bundle.river_network : null,
      nodes: digitalMap.layers.nodes !== false ? bundle.hydraulic_nodes : null,
      grdcStations: digitalMap.layers.grdcStations !== false ? (bundle.grdc_stations || null) : null,
      irrigation: digitalMap.layers.irrigation !== false ? bundle.irrigation_districts : null,
      aralSea: digitalMap.layers.aralSea !== false ? bundle.aral_sea_multi_epochs : null,
      lakes: digitalMap.layers.lakes !== false ? bundle.central_asia_lakes : null,
      cities: digitalMap.layers.cities !== false ? bundle.central_asia_cities : null,
      countries: digitalMap.layers.countries !== false ? bundle.central_asia_countries : null,
      subBasins: digitalMap.layers.subBasins !== false ? bundle.sub_basins : null
    });
    if (bundle.river_network && typeof window.initRiverUndoBaseline === 'function') {
      window.initRiverUndoBaseline(bundle.river_network);
    }
  }

  // 每次初始化均异步无缓存拉取最新 /api/grdc_stations，确保增补/合并水文站后线上零延迟同步
  fetch(`/api/grdc_stations?t=${Date.now()}`, { cache: 'no-store' })
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        const curCount = digitalMap.geoData.grdcStations?.features?.length || 0;
        const bundleCount = window.BASIN_GEODATA_BUNDLE?.grdc_stations?.features?.length || 0;
        if (window.BASIN_GEODATA_BUNDLE && bundleCount !== fc.features.length) {
          window.BASIN_GEODATA_BUNDLE.grdc_stations = fc;
        }
        if (digitalMap.layers.grdcStations !== false && (!digitalMap.geoData.grdcStations || curCount !== fc.features.length)) {
          digitalMap.geoData.grdcStations = fc;
          digitalMap.requestRender();
          const drawer = document.getElementById('grdcTableDrawer');
          if (drawer && !drawer.classList.contains('translate-x-full') && typeof window.buildGrdcTableList === 'function') {
            window.buildGrdcTableList(document.querySelector('#grdcTableDrawer input')?.value || '');
          }
        }
      }
    })
    .catch(() => {});

  // 异步拉取联合国 FAO 亚洲水坝矢量数据库 (2,310 座)
  fetch('data/fao_dams.geojson?v=20261207_v9')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.faoDams = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 异步拉取 WRI 全球水电站矢量数据库 (7,156 座)
  fetch('data/hydropower_plants.geojson?v=20261207_v23')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.hydropower = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 异步拉取全球山地冰川编目矢量 (1,885 处)
  fetch('data/glaciers.geojson?v=20261207_v13')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.glaciers = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 若用户已开启全球光伏/风电图层则立即拉取 (16,009 座)
  if (digitalMap.layers.renewables) {
    fetch('data/renewable_plants.geojson?v=20261207_v13')
      .then(r => r.ok ? r.json() : null)
      .then(fc => {
        if (fc && Array.isArray(fc.features)) {
          digitalMap.geoData.renewables = fc;
          digitalMap.requestRender();
        }
      })
      .catch(() => {});
  }

  // 异步拉取 WQP 淡水质量监测站点 (100% 含实测指标有效站)
  fetch('data/water_quality_stations.geojson?v=20261207_v22')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.waterQuality = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 异步拉取 USGS M4.5+ 全球地震活动 (503 条)
  fetch('data/earthquakes.geojson?v=20261207_v16')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.earthquakes = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 异步拉取 Natural Earth 干盐湖/盐沼矢量 (73 处)
  fetch('data/playas.geojson?v=20261207_v16')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.playas = fc;
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  // 异步拉取 OSU TFDD 全球跨界河流流域 (313 处)
  fetch('data/transboundary_basins.geojson?v=20261208_v40')
    .then(r => r.ok ? r.json() : null)
    .then(fc => {
      if (fc && Array.isArray(fc.features)) {
        digitalMap.geoData.transboundaryBasins = fc;
        if (typeof window.renderBasinDropdownList === 'function') {
          window.renderBasinDropdownList();
        }
        digitalMap.requestRender();
      }
    })
    .catch(() => {});

  initWaterSystemStylesUI();
}

