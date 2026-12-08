/**
 * @file basemap_dem_controller.js
 * @description 底图字典、默认底图状态管理与 DEM 自然地理配色微调系统
 */

// ---------- 底图与默认底图全局字典与状态管理 ----------
const BASE_MAP_DICT = {
  'google_hybrid': '🛰️ 谷歌遥感',
  'esri_hybrid': '🛰️ Esri遥感',
  'esri_satellite': '🌍 纯净影像',
  'dem_custom': '🏔️ 默认 DEM',
  'esri_topo': '🗺️ 水文地形',
  'landuse_osm': '🌾 地表覆被'
};

let currentActiveBaseMapKey = 'google_hybrid';
let currentActiveBaseMapLabel = '🛰️ 谷歌遥感';
let userDEMPresets = [];

function isDEMBaseMapKey(key) {
  return key === 'dem_custom' || (typeof key === 'string' && key.startsWith('dem_preset_'));
}

function getBaseMapDisplayLabel(key) {
  if (BASE_MAP_DICT[key]) return BASE_MAP_DICT[key];
  if (typeof key === 'string' && key.startsWith('dem_preset_')) {
    const hit = userDEMPresets.find(p => p.id === key);
    if (hit) return `🏔️ ${hit.name}`;
  }
  return null;
}

function loadUserDEMPresetsFromStorage() {
  try {
    const raw = localStorage.getItem('wefe_dem_presets_v1');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        userDEMPresets = parsed.filter(p => p && p.id && p.name && Array.isArray(p.stops) && p.stops.length >= 2);
      }
    }
  } catch (e) {
    userDEMPresets = [];
  }
  return userDEMPresets;
}

function persistUserDEMPresets() {
  try {
    localStorage.setItem('wefe_dem_presets_v1', JSON.stringify(userDEMPresets));
  } catch (e) {}
  window.WEFEUserStateSync?.scheduleSave({ demPresets: userDEMPresets });
}

function renderCustomDEMBasemapMenu() {
  const listEl = document.getElementById('customDemBasemapList');
  if (listEl) {
    listEl.innerHTML = userDEMPresets.map(p => {
      const lbl = `🏔️ ${p.name}`;
      const safeLbl = lbl.replace(/'/g, "\\'");
      return `
        <div class="flex items-center justify-between gap-0.5 group rounded hover:bg-cyan-500/20 px-1.5 py-1 transition" data-basemap-row="${p.id}">
          <button type="button" onclick="selectBaseMap('${p.id}', '${safeLbl}')" data-basemap-key="${p.id}" class="flex-1 min-w-0 text-left text-[11px] text-slate-700 dark:text-slate-200 flex items-center justify-between gap-1">
            <span class="group-hover:text-amber-500 truncate font-medium">${lbl}</span>
            <span onclick="event.stopPropagation(); setDefaultBaseMap('${p.id}', '${safeLbl}')" class="star-btn cursor-pointer px-1 py-0.5 text-xs transition select-none shrink-0" title="设为默认">☆</span>
          </button>
          <button type="button" onclick="event.stopPropagation(); deleteDEMPreset('${p.id}')" class="text-[10px] text-slate-400 hover:text-rose-500 px-1 py-0.5 rounded opacity-60 group-hover:opacity-100 transition shrink-0" title="删除此 DEM 配色">✕</button>
        </div>
      `;
    }).join('');
  }

  const selEl = document.getElementById('demPresetSelect');
  if (selEl) {
    const opts = [`<option value="dem_custom">🏔️ 默认 DEM</option>`].concat(
      userDEMPresets.map(p => `<option value="${p.id}">🏔️ ${p.name}</option>`)
    );
    selEl.innerHTML = opts.join('');
    selEl.value = isDEMBaseMapKey(currentActiveBaseMapKey) ? currentActiveBaseMapKey : 'dem_custom';
  }

  const defaultKey = (() => {
    try { return localStorage.getItem('wefe_default_basemap') || currentActiveBaseMapKey; } catch (e) { return currentActiveBaseMapKey; }
  })();
  updateDefaultBaseMapUI(defaultKey);
}

function updateDefaultBaseMapUI(defaultKey) {
  const items = document.querySelectorAll('#baseMenu [data-basemap-key]');
  items.forEach(btn => {
    const key = btn.getAttribute('data-basemap-key');
    const star = btn.querySelector('.star-btn');
    const row = btn.closest('[data-basemap-row]') || btn;
    if (key === defaultKey) {
      row.classList.add('bg-cyan-500/15', 'font-semibold');
      if (star) {
        star.innerHTML = '★';
        star.className = 'star-btn cursor-pointer px-1 py-0.5 text-amber-400 text-xs font-bold transition select-none';
        star.title = '当前默认底图';
      }
    } else {
      row.classList.remove('bg-cyan-500/15', 'font-semibold');
      if (star) {
        star.innerHTML = '☆';
        star.className = 'star-btn cursor-pointer px-1 py-0.5 text-slate-400/50 hover:text-amber-400 hover:scale-125 text-xs transition select-none';
        star.title = '设为默认';
      }
    }
  });
}

function setDefaultBaseMap(key, label) {
  if (!key || !getBaseMapDisplayLabel(key)) {
    key = getBaseMapDisplayLabel(currentActiveBaseMapKey) ? currentActiveBaseMapKey : 'google_hybrid';
  }
  if (!label) label = getBaseMapDisplayLabel(key) || '🛰️ 谷歌遥感';
  try {
    localStorage.setItem('wefe_default_basemap', key);
    localStorage.setItem('wefe_default_basemap_label', label);
  } catch(e) {
    console.warn('LocalStorage 写入受限:', e);
  }
  window.WEFEUserStateSync?.scheduleSave({ basemap: { key, label } });
  updateDefaultBaseMapUI(key);
  showToast(`★ 默认底图已设为: ${label}`, 'success');
}

function applyDEMPresetByKey(key) {
  if (key === 'dem_custom') {
    currentDEMTerrainStops = JSON.parse(JSON.stringify(DEFAULT_TERRAIN_COLOR_STOPS));
    currentDEMColormapState = {
      preset: 'terrain',
      minElev: -50,
      maxElev: 4500,
      hillshade: true,
      hillshadeIntensity: 0.03,
      invert: false
    };
  } else {
    const preset = userDEMPresets.find(p => p.id === key);
    if (!preset) return false;
    currentDEMTerrainStops = JSON.parse(JSON.stringify(preset.stops));
    currentDEMColormapState = {
      preset: 'terrain',
      minElev: preset.minElev !== undefined ? preset.minElev : -50,
      maxElev: preset.maxElev !== undefined ? preset.maxElev : 4500,
      hillshade: preset.hillshade !== undefined ? preset.hillshade : true,
      hillshadeIntensity: preset.hillshadeIntensity !== undefined ? preset.hillshadeIntensity : 0.03,
      invert: !!preset.invert
    };
  }
  syncDEMControlsUI();
  renderDEMColorStopsList();
  applyCustomDEMColormap();
  const selEl = document.getElementById('demPresetSelect');
  if (selEl) selEl.value = key;
  return true;
}

function selectBaseMap(key, label) {
  const resolvedLabel = getBaseMapDisplayLabel(key);
  if (!resolvedLabel) {
    key = 'google_hybrid';
    label = BASE_MAP_DICT[key];
  } else if (!label) {
    label = resolvedLabel;
  }
  currentActiveBaseMapKey = key;
  currentActiveBaseMapLabel = label;
  const lbl = document.getElementById('activeBaseLabel');
  if (lbl) lbl.innerText = label;

  if (isDEMBaseMapKey(key)) {
    applyDEMPresetByKey(key);
    setBaseMap('dem_custom');
  } else {
    setBaseMap(key);
  }

  try {
    localStorage.setItem('wefe_default_basemap', key);
    localStorage.setItem('wefe_default_basemap_label', label);
  } catch(e) {}
  window.WEFEUserStateSync?.scheduleSave({ basemap: { key, label } });
  const m = document.getElementById('baseMenu');
  if (m) m.classList.add('hidden');

  // 仅在点击“＋新增DEM”时才打开配色面板；普通切换底图时保持收起
  const dock = document.getElementById('demColormapDock');
  if (dock) {
    dock.classList.add('hidden');
  }
}

// ---------- DEM 自然地理配色微调与持久化系统 ----------
const DEFAULT_TERRAIN_COLOR_STOPS = [
  { elev: -50, color: '#719df4' },
  { elev: -10, color: '#9bc3f8' },
  { elev: 1, color: '#daf5cc' },
  { elev: 500, color: '#b5d694' },
  { elev: 800, color: '#f2e8bf' },
  { elev: 1000, color: '#e9e0a5' },
  { elev: 2400, color: '#DBAC5C' },
  { elev: 3500, color: '#B87344' },
  { elev: 4200, color: '#8C6455' },
  { elev: 4500, color: '#FFFFFF' }
];

let currentDEMTerrainStops = JSON.parse(JSON.stringify(DEFAULT_TERRAIN_COLOR_STOPS));

let currentDEMColormapState = {
  preset: 'terrain',
  minElev: -50,
  maxElev: 4500,
  hillshade: true,
  hillshadeIntensity: 0.03,
  invert: false
};

function hexToRgb(hex) {
  let c = (hex || '#000000').replace('#', '');
  if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
  const num = parseInt(c, 16) || 0;
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex(r, g, b) {
  return '#' + [r, g, b].map(x => {
    const hex = Math.max(0, Math.min(255, Math.round(x))).toString(16);
    return hex.length === 1 ? '0' + hex : hex;
  }).join('').toUpperCase();
}

function toggleDEMColormapDock(show) {
  const dock = document.getElementById('demColormapDock');
  if (!dock) return;
  if (typeof show === 'boolean') {
    if (show) dock.classList.remove('hidden');
    else dock.classList.add('hidden');
  } else {
    dock.classList.toggle('hidden');
  }
}

// 渲染具体高程数值与对应颜色微调列表 (无冗余地貌说明)
function renderDEMColorStopsList() {
  const container = document.getElementById('demColorStopsList');
  if (!container) return;

  // 确保按高程升序排列
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);

  container.innerHTML = currentDEMTerrainStops.map((stop, idx) => `
    <div class="flex items-center justify-between text-[10px] py-1 px-1.5 rounded hover:bg-slate-200/50 dark:hover:bg-white/5 transition group">
      <!-- 左侧：颜色微点 + 高程数值可编辑框 -->
      <div class="flex items-center gap-1.5 min-w-0">
        <span id="demStopDot_${idx}" class="w-2.5 h-2.5 rounded-full border border-black/20 dark:border-white/20 shadow-sm flex-shrink-0" style="background-color: ${stop.color}"></span>
        <div class="flex items-center gap-0.5 font-mono">
          <input type="number" value="${stop.elev}" onchange="onDEMStopElevChange(${idx}, this.value)" class="w-14 text-[10px] bg-slate-100 dark:bg-black/30 border border-slate-300 dark:border-white/10 rounded px-1 py-0.5 font-mono text-center text-slate-700 dark:text-slate-200 focus:outline-none focus:border-amber-500" title="修改特定高程数值">
          <span class="text-slate-400 text-[9px]">m</span>
        </div>
      </div>

      <!-- 右侧：HEX 色彩码 + 拾色器 + 删除按钮 -->
      <div class="flex items-center gap-1.5 flex-shrink-0">
        <span id="demStopHex_${idx}" class="font-mono text-[9px] text-slate-400 uppercase">${stop.color}</span>
        <div id="demStopBox_${idx}" class="relative w-4 h-4 rounded border border-slate-300 dark:border-white/20 shadow-sm overflow-hidden cursor-pointer flex-shrink-0" style="background-color: ${stop.color}">
          <input type="color" value="${stop.color}" oninput="onDEMStopColorInput(${idx}, this.value)" onchange="onDEMStopColorChange(${idx}, this.value)" class="absolute -top-2 -left-2 w-8 h-8 cursor-pointer opacity-0" title="微调 ${stop.elev}m 颜色">
        </div>
        ${currentDEMTerrainStops.length > 2 ? `
          <button onclick="removeDEMColorStop(${idx})" class="text-slate-400 hover:text-rose-500 px-1 py-0.5 text-[10px] transition rounded" title="删除该特定高程">✕</button>
        ` : '<span class="w-4"></span>'}
      </div>
    </div>
  `).join('');

  updateDEMGradientPreview();
}

// 动态更新连续渐变条与高程标签 (根据各高程真实比例计算百分比)
function updateDEMGradientPreview() {
  const bar = document.getElementById('demGradientPreview');
  if (bar && currentDEMTerrainStops.length >= 2) {
    const minE = currentDEMColormapState.minElev;
    const maxE = currentDEMColormapState.maxElev;
    const rangeE = Math.max(1, maxE - minE);

    const gradStops = currentDEMTerrainStops.map(s => {
      const pct = Math.max(0, Math.min(100, ((s.elev - minE) / rangeE) * 100));
      return `${s.color} ${pct.toFixed(1)}%`;
    });
    bar.style.background = `linear-gradient(to right, ${gradStops.join(', ')})`;
  }
  const minLbl = document.getElementById('gradMinElev');
  const maxLbl = document.getElementById('gradMaxElev');
  if (minLbl) minLbl.innerText = `${currentDEMColormapState.minElev}m`;
  if (maxLbl) maxLbl.innerText = `${currentDEMColormapState.maxElev}m`;
}

// 用户修改特定高程数值
function onDEMStopElevChange(idx, val) {
  const num = parseInt(val);
  if (isNaN(num)) return;
  currentDEMTerrainStops[idx].elev = num;
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);
  renderDEMColorStopsList();
  applyCustomDEMColormap();
}

// 新增特定高程色阶
function addDEMColorStop() {
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);
  let maxGap = -1;
  let insertElev = 1000;
  let leftColor = '#6BA84D';
  let rightColor = '#C6C96B';

  for (let i = 0; i < currentDEMTerrainStops.length - 1; i++) {
    const gap = currentDEMTerrainStops[i + 1].elev - currentDEMTerrainStops[i].elev;
    if (gap > maxGap && gap >= 100) {
      maxGap = gap;
      insertElev = Math.round((currentDEMTerrainStops[i].elev + currentDEMTerrainStops[i + 1].elev) / 2);
      leftColor = currentDEMTerrainStops[i].color;
      rightColor = currentDEMTerrainStops[i + 1].color;
    }
  }

  // 计算新高程的平滑过渡默认颜色
  const rgb0 = hexToRgb(leftColor);
  const rgb1 = hexToRgb(rightColor);
  const midRgb = [
    Math.round((rgb0[0] + rgb1[0]) / 2),
    Math.round((rgb0[1] + rgb1[1]) / 2),
    Math.round((rgb0[2] + rgb1[2]) / 2)
  ];
  const newColor = rgbToHex(midRgb[0], midRgb[1], midRgb[2]);

  currentDEMTerrainStops.push({ elev: insertElev, color: newColor });
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);

  renderDEMColorStopsList();
  applyCustomDEMColormap();
  showToast(`已新增特定高程 ${insertElev}m`, 'info');
}

// 删除某特定高程节点
function removeDEMColorStop(idx) {
  if (currentDEMTerrainStops.length <= 2) {
    showToast('高程色阶至少保留 2 个端点', 'warning');
    return;
  }
  const removed = currentDEMTerrainStops.splice(idx, 1)[0];
  renderDEMColorStopsList();
  applyCustomDEMColormap();
  showToast(`已移除 ${removed.elev}m 高程色阶`, 'info');
}

// 实时微调某层高程颜色
function onDEMStopColorInput(idx, hexVal) {
  if (!currentDEMTerrainStops[idx]) return;
  currentDEMTerrainStops[idx].color = hexVal;

  const dot = document.getElementById(`demStopDot_${idx}`);
  if (dot) dot.style.backgroundColor = hexVal;
  const hex = document.getElementById(`demStopHex_${idx}`);
  if (hex) hex.innerText = hexVal.toUpperCase();
  const box = document.getElementById(`demStopBox_${idx}`);
  if (box) box.style.backgroundColor = hexVal;

  updateDEMGradientPreview();
  applyCustomDEMColormap();
}

function onDEMStopColorChange(idx, hexVal) {
  onDEMStopColorInput(idx, hexVal);
}

// 将色标参数注入引擎并触发刷新
function applyCustomDEMColormap() {
  if (!window.digitalMap) return;
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);

  const minE = currentDEMColormapState.minElev;
  const maxE = currentDEMColormapState.maxElev;
  const rangeE = Math.max(1, maxE - minE);

  const stops = currentDEMTerrainStops.map(s => {
    let t = (s.elev - minE) / rangeE;
    t = Math.max(0, Math.min(1, t));
    return [t, hexToRgb(s.color)];
  });

  // 确保端点覆盖 0 和 1
  if (stops.length > 0 && stops[0][0] > 0) {
    stops.unshift([0, stops[0][1]]);
  }
  if (stops.length > 0 && stops[stops.length - 1][0] < 1) {
    stops.push([1, stops[stops.length - 1][1]]);
  }

  window.digitalMap.updateDEMColormap({
    preset: 'terrain',
    customStops: stops,
    minElev: minE,
    maxElev: maxE,
    hillshade: currentDEMColormapState.hillshade,
    hillshadeIntensity: currentDEMColormapState.hillshadeIntensity,
    invert: currentDEMColormapState.invert
  });
}

function syncDEMControlsUI() {
  const minInput = document.getElementById('demMinElevInput');
  const maxInput = document.getElementById('demMaxElevInput');
  if (minInput) minInput.value = currentDEMColormapState.minElev;
  if (maxInput) maxInput.value = currentDEMColormapState.maxElev;
  const hsCheck = document.getElementById('demHillshadeCheck');
  if (hsCheck) hsCheck.checked = currentDEMColormapState.hillshade;
  const hsPct = Math.round((currentDEMColormapState.hillshadeIntensity || 0) * 100);
  const hsSlider = document.getElementById('demHillshadeSlider');
  if (hsSlider) hsSlider.value = hsPct;
  const hsVal = document.getElementById('demHillshadeVal');
  if (hsVal) hsVal.innerText = hsPct + '%';
  const invBtn = document.getElementById('demInvertBtn');
  if (invBtn) {
    if (currentDEMColormapState.invert) {
      invBtn.classList.add('bg-amber-500', 'text-white');
      invBtn.classList.remove('bg-slate-200', 'dark:bg-white/10');
    } else {
      invBtn.classList.remove('bg-amber-500', 'text-white');
      invBtn.classList.add('bg-slate-200', 'dark:bg-white/10');
    }
  }
}

function openNewDEMCreator() {
  if (!isDEMBaseMapKey(currentActiveBaseMapKey)) {
    selectBaseMap('dem_custom', '🏔️ 默认 DEM');
  } else {
    const dock = document.getElementById('demColormapDock');
    if (dock) dock.classList.remove('hidden');
    const m = document.getElementById('baseMenu');
    if (m) m.classList.add('hidden');
  }
  const row = document.getElementById('demNewPresetRow');
  const inp = document.getElementById('demNewPresetNameInput');
  if (row) row.classList.remove('hidden');
  if (inp) {
    inp.value = `配色方案 ${userDEMPresets.length + 1}`;
    inp.focus();
    inp.select();
  }
}

function saveAsNewDEMPreset(customName) {
  const inp = document.getElementById('demNewPresetNameInput');
  const rawName = (customName !== undefined ? customName : (inp ? inp.value : '')).trim();
  if (!rawName) {
    showToast('请输入新 DEM 底图名称', 'warning');
    if (inp) inp.focus();
    return;
  }
  currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);
  const id = `dem_preset_${Date.now()}`;
  const newPreset = {
    id,
    name: rawName,
    stops: JSON.parse(JSON.stringify(currentDEMTerrainStops)),
    minElev: currentDEMColormapState.minElev,
    maxElev: currentDEMColormapState.maxElev,
    hillshade: currentDEMColormapState.hillshade,
    hillshadeIntensity: currentDEMColormapState.hillshadeIntensity,
    invert: currentDEMColormapState.invert
  };
  userDEMPresets.push(newPreset);
  persistUserDEMPresets();
  renderCustomDEMBasemapMenu();

  const row = document.getElementById('demNewPresetRow');
  if (row) row.classList.add('hidden');
  selectBaseMap(id, `🏔️ ${rawName}`);
  showToast(`★ 已新建并保存 DEM 底图: ${rawName}`, 'success');
}

function deleteDEMPreset(presetId) {
  const idx = userDEMPresets.findIndex(p => p.id === presetId);
  if (idx < 0) return;
  const removed = userDEMPresets.splice(idx, 1)[0];
  persistUserDEMPresets();
  renderCustomDEMBasemapMenu();
  if (currentActiveBaseMapKey === presetId) {
    selectBaseMap('dem_custom', '🏔️ 默认 DEM');
  }
  showToast(`已删除 DEM 底图: ${removed.name}`, 'info');
}

function onDEMPresetSelectChange(key) {
  const lbl = getBaseMapDisplayLabel(key) || '🏔️ 默认 DEM';
  selectBaseMap(key, lbl);
}

// 保存配置到 localStorage 与云端 (默认 DEM 不被覆写时保留出厂默认；若选中自定义方案则更新对应方案)
function saveDEMColormap() {
  try {
    currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);
    const payload = {
      stops: JSON.parse(JSON.stringify(currentDEMTerrainStops)),
      minElev: currentDEMColormapState.minElev,
      maxElev: currentDEMColormapState.maxElev,
      hillshade: currentDEMColormapState.hillshade,
      hillshadeIntensity: currentDEMColormapState.hillshadeIntensity,
      invert: currentDEMColormapState.invert
    };
    if (currentActiveBaseMapKey && currentActiveBaseMapKey.startsWith('dem_preset_')) {
      const target = userDEMPresets.find(p => p.id === currentActiveBaseMapKey);
      if (target) {
        Object.assign(target, payload);
        persistUserDEMPresets();
        showToast(`★ 已更新 DEM 方案: ${target.name}`, 'success');
        return;
      }
    }
    localStorage.setItem('wefe_dem_terrain_custom_config', JSON.stringify(payload));
    window.WEFEUserStateSync?.scheduleSave({ demCustom: payload });
    showToast('★ 默认 DEM 高程配色已保存（如需另存为新底图请点击“＋存为新底图”）', 'success');
  } catch (e) {
    console.error('保存 DEM 配色失败:', e);
    showToast('保存配色失败', 'error');
  }
}

// 恢复出厂默认自然地理配色
function resetDEMColormap() {
  currentDEMTerrainStops = JSON.parse(JSON.stringify(DEFAULT_TERRAIN_COLOR_STOPS));
  currentDEMColormapState = {
    preset: 'terrain',
    minElev: -50,
    maxElev: 4500,
    hillshade: true,
    hillshadeIntensity: 0.03,
    invert: false
  };

  try {
    localStorage.removeItem('wefe_dem_terrain_custom_config');
  } catch (e) {}

  syncDEMControlsUI();
  renderDEMColorStopsList();
  applyCustomDEMColormap();
  showToast('已恢复当前默认 DEM 高程配色', 'info');
}

// 读取并初始化本地保存的配置
function initDEMColormapCustomizer() {
  loadUserDEMPresetsFromStorage();
  renderCustomDEMBasemapMenu();

  if (currentActiveBaseMapKey && currentActiveBaseMapKey.startsWith('dem_preset_')) {
    if (applyDEMPresetByKey(currentActiveBaseMapKey)) return;
  }

  try {
    const raw = localStorage.getItem('wefe_dem_terrain_custom_config');
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved && Array.isArray(saved.stops) && saved.stops.length >= 2) {
        currentDEMTerrainStops = saved.stops.map(s => {
          if (s.elev !== undefined) return { elev: s.elev, color: s.color };
          const minE = saved.minElev !== undefined ? saved.minElev : -50;
          const maxE = saved.maxElev !== undefined ? saved.maxElev : 4500;
          const calcElev = Math.round(minE + (s.t || 0) * (maxE - minE));
          return { elev: calcElev, color: s.color };
        });
        currentDEMTerrainStops.sort((a, b) => a.elev - b.elev);

        if (saved.minElev !== undefined) currentDEMColormapState.minElev = saved.minElev;
        if (saved.maxElev !== undefined) currentDEMColormapState.maxElev = saved.maxElev;
        if (saved.hillshade !== undefined) currentDEMColormapState.hillshade = saved.hillshade;
        if (saved.hillshadeIntensity !== undefined) currentDEMColormapState.hillshadeIntensity = saved.hillshadeIntensity;
        if (saved.invert !== undefined) currentDEMColormapState.invert = saved.invert;
      }
    }
  } catch (e) {
    console.warn('读取本地 DEM 配色方案失败:', e);
  }

  syncDEMControlsUI();
  renderDEMColorStopsList();
  applyCustomDEMColormap();
}

function onDEMRangeChange() {
  const minInput = document.getElementById('demMinElevInput');
  const maxInput = document.getElementById('demMaxElevInput');
  const minVal = parseFloat(minInput.value) || -50;
  const maxVal = parseFloat(maxInput.value) || 4500;

  currentDEMColormapState.minElev = minVal;
  currentDEMColormapState.maxElev = maxVal;

  updateDEMGradientPreview();
  applyCustomDEMColormap();
}

function onDEMHillshadeToggle(checked) {
  currentDEMColormapState.hillshade = !!checked;
  applyCustomDEMColormap();
}

function onDEMHillshadeIntensity(val) {
  const v = parseInt(val) || 65;
  currentDEMColormapState.hillshadeIntensity = v / 100;
  const valEl = document.getElementById('demHillshadeVal');
  if (valEl) valEl.innerText = v + '%';
  applyCustomDEMColormap();
}

function onDEMInvertToggle() {
  currentDEMColormapState.invert = !currentDEMColormapState.invert;
  const btn = document.getElementById('demInvertBtn');
  if (btn) {
    if (currentDEMColormapState.invert) {
      btn.classList.add('bg-amber-500', 'text-white');
      btn.classList.remove('bg-slate-200', 'dark:bg-white/10');
    } else {
      btn.classList.remove('bg-amber-500', 'text-white');
      btn.classList.add('bg-slate-200', 'dark:bg-white/10');
    }
  }
  applyCustomDEMColormap();
}

const AppState = {
  theme: 'dark',
  basin: 'aral',
  domain: 'overview',
  docks: { left: false, right: false, bottom: false, rightWide: false, zen: false },
  params: { precip: -15, temp: 2.0, glacier: 0.82, reservoirMode: 'pareto', efficiency: 30, gw_quota: -20, ecoflow: 45 },
  layers: { particles: true, gw: true, et: true, aral: true },
  timeline: { year: 2032, isPlaying: false, timer: null },
  map: { zoom: 1.0, offsetX: 0, offsetY: 0, isDragging: false, startX: 0, startY: 0 }
};

