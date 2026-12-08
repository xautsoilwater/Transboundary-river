/**
 * @file lake_editor_panel.js
 * @description 重点湖泊与大型水库专属属性编辑器及湖泊总表抽屉检索控制器
 */

// ---------- 7.5 重点湖泊与大型水库独立悬浮信息面板 (Lake Attribute Floating Inspector) ----------
let currentSelectedLake = null;
let lakePanelIsWide = false;
let lakePanelDragInitialized = false;

function initLakePanelInteractions() {
  if (lakePanelDragInitialized) return;
  const box = document.getElementById('cardLakeEditor');
  const handle = document.getElementById('lakePanelDragHandle');
  if (!box || !handle) return;
  lakePanelDragInitialized = true;

  let dragging = false;
  let startX = 0, startY = 0, origLeft = 0, origTop = 0;

  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = box.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    origLeft = rect.left;
    origTop = rect.top;
    box.style.right = 'auto';
    box.style.left = `${origLeft}px`;
    box.style.top = `${origTop}px`;
    document.body.style.userSelect = 'none';
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const nx = Math.max(8, Math.min(window.innerWidth - 120, origLeft + (e.clientX - startX)));
    const ny = Math.max(48, Math.min(window.innerHeight - 80, origTop + (e.clientY - startY)));
    box.style.left = `${nx}px`;
    box.style.top = `${ny}px`;
  });

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    document.body.style.userSelect = '';
  });

  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    box.style.left = '';
    box.style.top = '';
    box.style.right = '';
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !box.classList.contains('hidden')) {
      clearLakeSelection();
    }
  });
}

window.toggleLakePanelWide = function() {
  const box = document.getElementById('cardLakeEditor');
  const btn = document.getElementById('btnLakeWideToggle');
  if (!box) return;
  lakePanelIsWide = !lakePanelIsWide;
  if (lakePanelIsWide) {
    box.classList.remove('w-[388px]');
    box.classList.add('w-[520px]');
    if (btn) btn.innerText = '还原';
  } else {
    box.classList.remove('w-[520px]');
    box.classList.add('w-[388px]');
    if (btn) btn.innerText = '加宽';
  }
  setTimeout(() => refreshNasaLakeCharts(), 220);
};

// 当用户在数字地图上点击任意湖泊/水库水体时触发：独立悬浮呈现，不强行打开右侧“水系与湖泊”面板
window.routeLakeToRightPanel = function(feat) {
  if (!feat) return;
  currentSelectedLake = feat;
  initLakePanelInteractions();

  // 🌟 与河流、水文站独立悬浮窗互斥联动
  if (typeof clearRiverSelection === 'function') {
    clearRiverSelection();
  }
  if (typeof window.closeGrdcStationInspector === 'function') {
    window.closeGrdcStationInspector();
  }

  const lakeCard = document.getElementById('cardLakeEditor');
  if (lakeCard) {
    lakeCard.classList.remove('hidden');
    // 若未手动拖拽过且右侧主栏已展开，自动左移避让不遮挡
    if (!lakeCard.style.left) {
      const rightDock = document.getElementById('rightDock');
      const rightOpen = (typeof AppState !== 'undefined' && AppState.docks && AppState.docks.right);
      if (rightOpen && rightDock) {
        const dockW = rightDock.getBoundingClientRect().width || 384;
        lakeCard.style.right = `${dockW + 24}px`;
      } else {
        lakeCard.style.right = '';
      }
    }
  }

  const emptyState = document.getElementById('lakeEmptyState');
  const activeForm = document.getElementById('lakeActiveForm');
  const clearBtn = document.getElementById('lakeClearBtn');
  const badge = document.getElementById('lakeEditBadge');

  if (emptyState) emptyState.classList.add('hidden');
  if (activeForm) activeForm.classList.remove('hidden');
  if (clearBtn) clearBtn.classList.remove('hidden');
  if (badge) {
    badge.classList.remove('hidden');
    const pType = feat.properties?.type;
    badge.innerText = pType === 'Reservoir' ? '人工水库' : ((pType === 'Saline Lake' || pType === 'SaltLake') ? '咸水内陆湖' : (pType === 'Wetland' ? '湿地湖沼' : '天然湖泊'));
  }

  // 回显各项属性
  const p = feat.properties || {};
  const titleEl = document.getElementById('lakePanelTitleName');
  if (titleEl) titleEl.innerText = p.name || p.custom_name || p.name_en || '未命名湖泊';
  const elName = document.getElementById('editLakeName');
  const elId = document.getElementById('editLakeId');
  const elType = document.getElementById('editLakeType');
  const elArea = document.getElementById('editLakeArea');
  const elFill = document.getElementById('editLakeFillColor');
  const elOpacity = document.getElementById('editLakeFillOpacity');
  const elOpacityVal = document.getElementById('lakeOpacityVal');
  const elStroke = document.getElementById('editLakeStrokeColor');
  const elStrokeW = document.getElementById('editLakeStrokeWidth');
  const elStrokeWVal = document.getElementById('lakeStrokeWidthVal');
  const elLabel = document.getElementById('editLakeShowLabel');
  const elNameEn = document.getElementById('editLakeNameEn');

  if (elName) elName.value = p.name || p.custom_name || '';
  if (elId) elId.value = p.id || feat.id || 'LAKE-GEO';
  if (elType) elType.value = p.type || 'Lake';
  if (elArea) {
    const a = p.area_sqkm;
    elArea.value = (a && !isNaN(a)) ? (Number(a).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' km²') : '计算中...';
  }

  const map = window.digitalMap || digitalMap;
  const defFill = map?.lakeStyle?.fillColor || '#2B83BA';
  const defOpacity = map?.lakeStyle?.fillOpacity ?? 0.45;
  const defStroke = map?.lakeStyle?.strokeColor || '#38BDF8';
  const defStrokeW = map?.lakeStyle?.strokeWidth || 1.4;

  const curFill = p.fillColor || p.custom_fillColor || defFill;
  const curOpacity = (p.fillOpacity !== undefined) ? Number(p.fillOpacity) : ((p.custom_fillOpacity !== undefined) ? Number(p.custom_fillOpacity) : defOpacity);
  const curStroke = p.strokeColor || p.custom_strokeColor || defStroke;
  const curStrokeW = (p.strokeWidth !== undefined) ? Number(p.strokeWidth) : ((p.custom_strokeWidth !== undefined) ? Number(p.custom_strokeWidth) : defStrokeW);

  if (elFill) elFill.value = curFill.startsWith('#') ? curFill : '#2B83BA';
  if (elOpacity) elOpacity.value = curOpacity;
  if (elOpacityVal) elOpacityVal.innerText = Math.round(curOpacity * 100) + '%';
  if (elStroke) elStroke.value = curStroke.startsWith('#') ? curStroke : '#38BDF8';
  if (elStrokeW) elStrokeW.value = curStrokeW;
  if (elStrokeWVal) elStrokeWVal.innerText = Number(curStrokeW).toFixed(1) + ' px';

  const previewStroke = document.getElementById('previewLakeStroke');
  if (previewStroke) {
    previewStroke.style.height = `${Math.max(1, Math.min(8, curStrokeW))}px`;
    previewStroke.style.backgroundColor = curStroke;
  }

  if (elLabel) elLabel.checked = (p.show_label !== false && p.custom_show_label !== false);
  if (elNameEn) elNameEn.value = p.name_en || '';

  // 🛰️ 按需异步加载 NASA GSFC G-REALM 卫星测高水位与水域面积实测数据
  loadNasaLakeTelemetry(feat);
};

// 取消湖泊选中
function clearLakeSelection() {
  currentSelectedLake = null;
  const map = window.digitalMap || digitalMap;
  if (map) {
    map.selectedLake = null;
    map.requestRender();
  }
  const lakeCard = document.getElementById('cardLakeEditor');
  if (lakeCard) lakeCard.classList.add('hidden');
  const emptyState = document.getElementById('lakeEmptyState');
  const activeForm = document.getElementById('lakeActiveForm');
  const clearBtn = document.getElementById('lakeClearBtn');
  const badge = document.getElementById('lakeEditBadge');

  if (emptyState) emptyState.classList.remove('hidden');
  if (activeForm) activeForm.classList.add('hidden');
  if (clearBtn) clearBtn.classList.add('hidden');
  if (badge) badge.classList.add('hidden');
}
window.clearLakeSelection = clearLakeSelection;

// 实时更新湖泊单项属性 (热渲染，0延迟)
window.liveUpdateLake = function(key, val) {
  if (!currentSelectedLake) return;
  if (!currentSelectedLake.properties) currentSelectedLake.properties = {};
  currentSelectedLake.properties[key] = val;

  if (key === 'type') {
    const badge = document.getElementById('lakeEditBadge');
    if (badge) {
      badge.innerText = val === 'Reservoir' ? '人工水库' : ((val === 'Saline Lake' || val === 'SaltLake') ? '咸水内陆湖' : (val === 'Wetland' ? '湿地湖沼' : '天然湖泊'));
    }
  }

  const map = window.digitalMap || digitalMap;
  if (map) map.requestRender();
};

// 实时更新水体填充颜色与透明度
window.liveUpdateLakeFill = function(color, opacity) {
  if (!currentSelectedLake) return;
  if (!currentSelectedLake.properties) currentSelectedLake.properties = {};

  if (color !== null && color !== undefined) {
    currentSelectedLake.properties.fillColor = color;
    currentSelectedLake.properties.custom_fillColor = color;
    const elColor = document.getElementById('editLakeFillColor');
    if (elColor) elColor.value = color;
  }
  if (opacity !== null && opacity !== undefined) {
    const opVal = Number(opacity);
    currentSelectedLake.properties.fillOpacity = opVal;
    currentSelectedLake.properties.custom_fillOpacity = opVal;
    const elOp = document.getElementById('editLakeFillOpacity');
    if (elOp) elOp.value = opVal;
    const elVal = document.getElementById('lakeOpacityVal');
    if (elVal) elVal.innerText = Math.round(opVal * 100) + '%';
  }

  const map = window.digitalMap || digitalMap;
  if (map) map.requestRender();
  scheduleAutoPatchLake();
};

function scheduleAutoPatchLake() {
  if (!currentSelectedLake) return;
  const targetLake = currentSelectedLake;
  const fid = targetLake.properties?.id || targetLake.id;
  if (!fid || !window.WEFEStorageService?.patchFeatureOnServer) return;
  clearTimeout(window.__lakeAutoPatchTimer);
  window.__lakeAutoPatchTimer = setTimeout(() => {
    window.WEFEStorageService.patchFeatureOnServer('central_asia_lakes', fid, targetLake.properties);
  }, 500);
}

// 点击色块预设快捷设色
window.setLakePresetFill = function(hex) {
  window.liveUpdateLakeFill(hex, null);
};

// 实时更新水岸线轮廓与线宽
window.liveUpdateLakeStroke = function(color, width) {
  if (!currentSelectedLake) return;
  if (!currentSelectedLake.properties) currentSelectedLake.properties = {};

  if (color !== null && color !== undefined) {
    currentSelectedLake.properties.strokeColor = color;
    currentSelectedLake.properties.custom_strokeColor = color;
    const elCol = document.getElementById('editLakeStrokeColor');
    if (elCol) elCol.value = color;
  }
  if (width !== null && width !== undefined) {
    const wVal = Number(width);
    currentSelectedLake.properties.strokeWidth = wVal;
    currentSelectedLake.properties.custom_strokeWidth = wVal;
    const elW = document.getElementById('editLakeStrokeWidth');
    if (elW) elW.value = wVal;
    const elVal = document.getElementById('lakeStrokeWidthVal');
    if (elVal) elVal.innerText = wVal.toFixed(1) + ' px';
  }

  const curStroke = currentSelectedLake.properties.strokeColor || '#38BDF8';
  const curStrokeW = currentSelectedLake.properties.strokeWidth || 1.4;
  const previewStroke = document.getElementById('previewLakeStroke');
  if (previewStroke) {
    previewStroke.style.height = `${Math.max(1, Math.min(8, curStrokeW))}px`;
    previewStroke.style.backgroundColor = curStroke;
  }

  const map = window.digitalMap || digitalMap;
  if (map) map.requestRender();
  scheduleAutoPatchLake();
};

// 聚焦居中到当前湖泊
window.centerOnCurrentLake = function() {
  if (!currentSelectedLake) return;
  const map = window.digitalMap || digitalMap;
  if (map) {
    map.centerOnLake(currentSelectedLake);
    showToast(`已平滑聚焦到【${currentSelectedLake.properties?.name || '选中水体'}】！`, 'info');
  }
};

// 重置当前湖泊个性化样式为流域标准样式
window.resetCurrentLakeStyle = function() {
  if (!currentSelectedLake || !currentSelectedLake.properties) return;
  delete currentSelectedLake.properties.fillColor;
  delete currentSelectedLake.properties.custom_fillColor;
  delete currentSelectedLake.properties.fillOpacity;
  delete currentSelectedLake.properties.custom_fillOpacity;
  delete currentSelectedLake.properties.strokeColor;
  delete currentSelectedLake.properties.custom_strokeColor;
  delete currentSelectedLake.properties.strokeWidth;
  delete currentSelectedLake.properties.custom_strokeWidth;
  currentSelectedLake.properties.show_label = true;

  window.routeLakeToRightPanel(currentSelectedLake);
  const map = window.digitalMap || digitalMap;
  if (map) map.requestRender();
  window.saveLakeChangesUI?.();
  showToast('已重置该湖泊样式为全流域标准配色并同步至服务器！', 'info');
};

// 持久化保存湖泊修改到服务端文件 (central_asia_lakes.geojson，支持 Gzip 秒传)
window.saveLakeChangesUI = async function() {
  const btn = document.getElementById('btnSaveLakeEdits');
  const originalText = btn ? btn.innerHTML : '💾 保存修改';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>⏳ 保存中...</span>';
  }

  const map = window.digitalMap || digitalMap;
  if (!map || !map.geoData.lakes || !map.geoData.lakes.features) {
    showToast('湖泊数据未完全加载，无法保存', 'error');
    if (btn) { btn.disabled = false; btn.innerHTML = originalText; }
    return;
  }

  try {
    const payload = {
      type: 'FeatureCollection',
      features: map.geoData.lakes.features
    };

    let ok = false;
    if (window.WEFEStorageService?.saveLakesToServer) {
      ok = await window.WEFEStorageService.saveLakesToServer(payload);
    } else {
      const res = await fetch('/api/save_lakes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      ok = data.status === 'ok' || data.status === 'success';
    }

    if (ok) {
      showToast(`🎉 成功保存湖泊水库修改！已同步更新 ${payload.features.length.toLocaleString()} 个水体要素到服务端！`, 'success');
    } else {
      showToast('保存失败: 服务器返回异常状态', 'error');
    }
  } catch (e) {
    console.error('保存湖泊失败:', e);
    showToast('保存湖泊数据到磁盘时发生异常，请检查网络或后端服务', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  }
};

// ---------- 7.6 🛰️ NASA GSFC G-REALM 卫星测高湖泊水位与水域面积矢量 SVG 渲染引擎 ----------
let currentNasaLakeData = null;
let currentNasaLevelMode = 'annual'; // 'annual' | 'monthly'

const NASA_SVG_NS = 'http://www.w3.org/2000/svg';
const NASA_FONT_EN = '"Times New Roman", Times, serif';
const NASA_FONT_MIX = '"Times New Roman", "Songti SC", "SimSun", "STSong", "Noto Serif CJK SC", serif';

function nasaSvgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(NASA_SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== null) el.textContent = text;
  return el;
}

function getNasaLakePalette() {
  const isDark = document.documentElement.classList.contains('dark');
  if (isDark) {
    return { frame: '#CBD5E1', axisTitle: '#F1F5F9', tickText: '#E2E8F0', line: '#38BDF8', node: '#38BDF8', extLine: '#34D399', extNode: '#34D399' };
  }
  return { frame: '#000000', axisTitle: '#000000', tickText: '#000000', line: '#0B3BFF', node: '#0B3BFF', extLine: '#047857', extNode: '#047857' };
}

function computeNiceRangeTicks(minVal, maxVal, targetIntervals = 4, clampZero = false) {
  let lo = Number(minVal), hi = Number(maxVal);
  if (!isFinite(lo) || !isFinite(hi)) return { minTick: 0, maxTick: 1, step: 0.25, ticks: [0, 0.5, 1] };
  if (Math.abs(hi - lo) < 1e-6) { lo -= 0.5; hi += 0.5; }
  const pad = (hi - lo) * 0.1;
  lo = clampZero ? Math.max(0, lo - pad) : (lo - pad);
  hi += pad;
  const roughStep = (hi - lo) / targetIntervals;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 1;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;
  const step = niceNorm * mag;
  const minTick = Math.floor(lo / step) * step;
  const maxTick = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = minTick; v <= maxTick + step * 1e-6; v += step) {
    ticks.push(Number(v.toFixed(6)));
  }
  return { minTick, maxTick, step, ticks };
}

function formatNasaTick(val, step) {
  if (step >= 1) return String(Math.round(val));
  if (step >= 0.1) return val.toFixed(1);
  return val.toFixed(2);
}

function attachNasaHover(container, svg, points, pad, plotW, plotH, lineColor) {
  if (!points.length) return;
  const vLine = nasaSvgEl('line', {
    x1: 0, y1: pad.t, x2: 0, y2: pad.t + plotH,
    stroke: lineColor, 'stroke-width': 0.9, 'stroke-dasharray': '3,2',
    opacity: 0, 'pointer-events': 'none'
  });
  const dot = nasaSvgEl('circle', {
    cx: 0, cy: 0, r: 4.2, fill: lineColor, stroke: '#FFFFFF', 'stroke-width': 1.5,
    opacity: 0, 'pointer-events': 'none'
  });
  svg.appendChild(vLine);
  svg.appendChild(dot);

  const tip = document.createElement('div');
  tip.className = 'hidden pointer-events-none absolute z-20 px-2 py-1 rounded-md shadow-lg border text-[10px] whitespace-nowrap leading-tight bg-slate-900/95 text-white border-white/15';
  tip.style.fontFamily = NASA_FONT_MIX;
  container.appendChild(tip);

  const hit = nasaSvgEl('rect', {
    x: pad.l, y: pad.t, width: Math.max(1, plotW), height: Math.max(1, plotH),
    fill: 'transparent', 'pointer-events': 'all', style: 'cursor: crosshair;'
  });
  svg.appendChild(hit);

  const onMove = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const mx = clientX - rect.left;
    let nearest = points[0], bestD = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - mx);
      if (d < bestD) { bestD = d; nearest = points[i]; }
    }
    if (!nearest) return;
    vLine.setAttribute('x1', nearest.x.toFixed(1));
    vLine.setAttribute('x2', nearest.x.toFixed(1));
    vLine.setAttribute('opacity', '0.75');
    dot.setAttribute('cx', nearest.x.toFixed(1));
    dot.setAttribute('cy', nearest.y.toFixed(1));
    dot.setAttribute('opacity', '1');
    tip.innerHTML = nearest.tooltipHtml;
    tip.classList.remove('hidden');

    const tipW = tip.offsetWidth || 100;
    const tipH = tip.offsetHeight || 28;
    const contW = container.clientWidth || rect.width;
    let tx = nearest.x + 10;
    if (tx + tipW > contW - 4) tx = nearest.x - tipW - 10;
    tx = Math.max(4, tx);
    let ty = nearest.y - tipH - 8;
    if (ty < 2) ty = nearest.y + 10;
    tip.style.left = `${tx}px`;
    tip.style.top = `${ty}px`;
  };
  hit.addEventListener('mousemove', (e) => onMove(e.clientX));
  hit.addEventListener('mouseenter', (e) => onMove(e.clientX));
  hit.addEventListener('mouseleave', () => {
    vLine.setAttribute('opacity', '0');
    dot.setAttribute('opacity', '0');
    tip.classList.add('hidden');
  });
}

function renderAcademicSeriesSvg(containerId, series, opts) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  if (!series || !series.length) return;

  const w = container.clientWidth || 320;
  const h = container.clientHeight || 136;
  const pal = getNasaLakePalette();
  const pad = { l: 58, r: 10, t: 10, b: 22 };
  const plotW = Math.max(40, w - pad.l - pad.r);
  const plotH = Math.max(40, h - pad.t - pad.b);

  const svg = nasaSvgEl('svg', {
    xmlns: NASA_SVG_NS, width: w, height: h, viewBox: `0 0 ${w} ${h}`,
    class: 'w-full h-full block overflow-visible'
  });

  // 1. 纵轴轴题 (中文宋体 + 英文数字 Times New Roman)
  const yMid = pad.t + plotH / 2;
  svg.appendChild(nasaSvgEl('text', {
    x: 13, y: yMid, transform: `rotate(-90 13 ${yMid})`,
    'text-anchor': 'middle', 'dominant-baseline': 'middle',
    fill: pal.axisTitle, 'font-size': '10.5', 'font-family': NASA_FONT_MIX
  }, opts.yAxisTitle));

  // 2. Y 轴整洁刻度与朝内短刻度线
  const vals = series.map((s) => s.val);
  const yScale = computeNiceRangeTicks(Math.min(...vals), Math.max(...vals), 4, !!opts.clampZero);
  const toY = (v) => pad.t + plotH - ((v - yScale.minTick) / (yScale.maxTick - yScale.minTick)) * plotH;

  yScale.ticks.forEach((v) => {
    const y = Math.round(toY(v)) + 0.5;
    if (v > yScale.minTick && v < yScale.maxTick) {
      svg.appendChild(nasaSvgEl('line', {
        x1: pad.l + 0.5, y1: y, x2: pad.l + 4.5, y2: y,
        stroke: pal.frame, 'stroke-width': 1
      }));
    }
    svg.appendChild(nasaSvgEl('text', {
      x: pad.l - 5, y, 'text-anchor': 'end', 'dominant-baseline': 'middle',
      fill: pal.tickText, 'font-size': '10', 'font-family': NASA_FONT_EN
    }, formatNasaTick(v, yScale.step)));
  });

  // 3. X 轴映射与朝内刻度
  let toX;
  const xTicks = [];
  if (opts.isAnnual && series.length > 1) {
    const minY = Math.min(...series.map((s) => s.xVal));
    const maxY = Math.max(...series.map((s) => s.xVal));
    const span = Math.max(1, maxY - minY);
    const xPad = Math.max(0.5, span * 0.03);
    const xMin = minY - xPad, xMax = maxY + xPad;
    toX = (s) => pad.l + ((s.xVal - xMin) / (xMax - xMin)) * plotW;
    const step = [1, 2, 5, 10, 20].find((st) => span / st <= 5) || 10;
    const first = Math.ceil(minY / step) * step;
    for (let yr = first; yr <= maxY; yr += step) {
      xTicks.push({ x: pad.l + ((yr - xMin) / (xMax - xMin)) * plotW, label: String(yr) });
    }
    if (xTicks.length < 2) {
      xTicks.length = 0;
      xTicks.push({ x: toX(series[0]), label: String(minY) });
      xTicks.push({ x: toX(series[series.length - 1]), label: String(maxY) });
    }
  } else {
    toX = (_s, idx) => pad.l + (series.length > 1 ? (idx / (series.length - 1)) * plotW : plotW / 2);
    const idxs = series.length > 2 ? [0, Math.floor(series.length / 2), series.length - 1] : [0, series.length - 1];
    idxs.forEach((idx) => { if (series[idx]) xTicks.push({ x: toX(series[idx], idx), label: series[idx].label }); });
  }

  xTicks.forEach((tk) => {
    const xx = Math.round(tk.x) + 0.5;
    svg.appendChild(nasaSvgEl('line', {
      x1: xx, y1: pad.t + plotH + 0.5, x2: xx, y2: pad.t + plotH - 3.5,
      stroke: pal.frame, 'stroke-width': 1
    }));
    svg.appendChild(nasaSvgEl('text', {
      x: tk.x, y: pad.t + plotH + 13, 'text-anchor': 'middle',
      fill: pal.tickText, 'font-size': '10', 'font-family': NASA_FONT_EN
    }, tk.label));
  });

  // 4. 折线与实心点
  const pts = series.map((s, idx) => ({
    x: toX(s, idx),
    y: toY(s.val),
    tooltipHtml: `<div class="font-bold text-sky-300">${s.tipTitle}</div><div>${s.val.toFixed(opts.decimals ?? 2)} ${opts.unit}</div>`
  }));
  svg.appendChild(nasaSvgEl('polyline', {
    points: pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '),
    fill: 'none', stroke: opts.lineColor, 'stroke-width': 1.35, 'stroke-linejoin': 'round'
  }));
  if (series.length <= 65) {
    const r = series.length > 40 ? 1.9 : 2.5;
    pts.forEach((p) => svg.appendChild(nasaSvgEl('circle', { cx: p.x.toFixed(2), cy: p.y.toFixed(2), r, fill: opts.nodeColor })));
  }

  // 5. 四边封闭纯黑细框压顶
  svg.appendChild(nasaSvgEl('rect', {
    x: pad.l + 0.5, y: pad.t + 0.5, width: plotW, height: plotH,
    fill: 'none', stroke: pal.frame, 'stroke-width': 1.1, 'pointer-events': 'none'
  }));

  container.appendChild(svg);
  attachNasaHover(container, svg, pts, pad, plotW, plotH, opts.lineColor);
}

function refreshNasaLakeCharts() {
  if (!currentNasaLakeData) return;
  const pal = getNasaLakePalette();
  const lvl = currentNasaLakeData.level;
  const ext = currentNasaLakeData.extent;

  const lvlCard = document.getElementById('nasaLakeLevelCard');
  if (lvl && lvlCard) {
    lvlCard.classList.remove('hidden');
    const isAnn = currentNasaLevelMode === 'annual';
    const bA = document.getElementById('btnNasaLevelAnnual');
    const bM = document.getElementById('btnNasaLevelMonthly');
    const activeCls = 'px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-600 text-white transition';
    const idleCls = 'px-1.5 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 hover:bg-sky-500/20 transition';
    if (bA) bA.className = isAnn ? activeCls : idleCls;
    if (bM) bM.className = !isAnn ? activeCls : idleCls;

    const series = isAnn
      ? (lvl.annual_series || []).map((d) => ({ xVal: d.year, label: String(d.year), val: d.val, tipTitle: `${d.year} 年均值` }))
      : (lvl.monthly_series || []).map((d, i) => ({ xVal: i, label: d.date, val: d.val, tipTitle: d.date }));

    const yTitle = lvl.is_absolute_m ? '湖面海拔（m）' : '相对水位变化（m）';
    renderAcademicSeriesSvg('nasaLakeLevelChart', series, {
      isAnnual: isAnn, yAxisTitle: yTitle, unit: 'm', decimals: 2,
      lineColor: pal.line, nodeColor: pal.node
    });
  } else if (lvlCard) {
    lvlCard.classList.add('hidden');
  }

  const extCard = document.getElementById('nasaLakeExtentCard');
  if (ext && extCard) {
    extCard.classList.remove('hidden');
    const series = (ext.monthly_series || []).map((d, i) => ({
      xVal: i, label: d.date, val: d.area_km2, tipTitle: `${d.date} 水域面积`
    }));
    renderAcademicSeriesSvg('nasaLakeExtentChart', series, {
      isAnnual: false, yAxisTitle: '水域面积（km²）', unit: 'km²', decimals: 1,
      lineColor: pal.extLine, nodeColor: pal.extNode, clampZero: true
    });
  } else if (extCard) {
    extCard.classList.add('hidden');
  }
}
window.refreshNasaLakeCharts = refreshNasaLakeCharts;

window.switchNasaLakeChartMode = function(mode) {
  currentNasaLevelMode = mode;
  refreshNasaLakeCharts();
};

async function loadNasaLakeTelemetry(feat) {
  const sec = document.getElementById('nasaLakeSection');
  if (!sec) return;
  const nasaId = feat?.properties?.nasa_gwm_id;
  if (!nasaId) {
    currentNasaLakeData = null;
    sec.classList.add('hidden');
    return;
  }
  try {
    const resp = await fetch(`/api/nasa_lake_series/${encodeURIComponent(nasaId)}`);
    if (!resp.ok) {
      currentNasaLakeData = null;
      sec.classList.add('hidden');
      return;
    }
    const data = await resp.json();
    currentNasaLakeData = data;
    sec.classList.remove('hidden');

    const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
    const lvl = data.level;
    const ext = data.extent;
    if (lvl) {
      setTxt('nasaLakeLatestLevel', `${lvl.latest_val.toFixed(2)} m (${lvl.end_date})`);
      setTxt('nasaLakeLevelTrend', `${lvl.trend_per_decade >= 0 ? '+' : ''}${lvl.trend_per_decade.toFixed(2)} m·10a⁻¹ (${lvl.start_date.slice(0, 4)}–${lvl.end_date.slice(0, 4)})`);
      setTxt('nasaLakeSatBadge', `卫星: ${(lvl.satellites || []).slice(0, 4).join('/')}`);
      setTxt('nasaLakeMaxMin', `高 ${lvl.max_val.toFixed(2)} / 低 ${lvl.min_val.toFixed(2)} m`);
    } else if (ext) {
      setTxt('nasaLakeLatestLevel', `面积 ${ext.latest_area_km2.toLocaleString()} km²`);
      setTxt('nasaLakeLevelTrend', `${ext.start_date.slice(0, 4)}–${ext.end_date.slice(0, 4)} (${ext.obs_count}次)`);
    }
    const link = document.getElementById('nasaLakeSourceLink');
    if (link && data.source_url) link.href = data.source_url;
    refreshNasaLakeCharts();
  } catch (e) {
    console.warn('[NASA Lake] 加载卫星湖泊数据失败:', e);
    sec.classList.add('hidden');
  }
}

window.exportNasaLakeSvg = function(kind = 'level') {
  const cid = kind === 'extent' ? 'nasaLakeExtentChart' : 'nasaLakeLevelChart';
  const svg = document.querySelector(`#${cid} svg`);
  if (!svg || !currentNasaLakeData) return;
  const clone = svg.cloneNode(true);
  const w = clone.getAttribute('width') || 320, h = clone.getAttribute('height') || 136;
  clone.insertBefore(nasaSvgEl('rect', { x: 0, y: 0, width: w, height: h, fill: '#FFFFFF' }), clone.firstChild);
  clone.querySelectorAll('[pointer-events="all"]').forEach((n) => n.remove());
  const str = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `NASA_GWM_${currentNasaLakeData.nasa_id}_${kind}.svg`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

window.exportCurrentNasaLakeData = function() {
  if (!currentNasaLakeData) return;
  const d = currentNasaLakeData;
  const lines = [
    '# NASA GSFC G-REALM 卫星湖泊实测数据导出',
    `NASA_ID,${d.nasa_id}`,
    `湖泊名称,${d.name}`,
    `数据来源,${d.source_url}`,
    ''
  ];
  if (d.level?.annual_series?.length) {
    lines.push('# 一、年均卫星实测水位');
    lines.push('年份,水位(m),相对水位变化(m),年观测次数');
    d.level.annual_series.forEach((r) => lines.push(`${r.year},${r.val},${r.rel ?? ''},${r.n}`));
    lines.push('');
  }
  if (d.level?.monthly_series?.length) {
    lines.push('# 二、月均卫星实测水位');
    lines.push('年月,水位(m),相对水位变化(m)');
    d.level.monthly_series.forEach((r) => lines.push(`${r.date},${r.val},${r.rel ?? ''}`));
    lines.push('');
  }
  if (d.extent?.monthly_series?.length) {
    lines.push('# 三、月均卫星实测水域面积');
    lines.push('年月,水域面积(km²)');
    d.extent.monthly_series.forEach((r) => lines.push(`${r.date},${r.area_km2}`));
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `NASA_GWM_${d.nasa_id}_${String(d.name).replace(/\s+/g, '_')}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (typeof showToast === 'function') showToast(`✅ 已导出 NASA 湖泊实测数据 (${a.download})`, 'success');
};

// ---------- 湖泊总表抽屉检索控制器 ----------
let isLakeTableDrawerOpen = false;

window.toggleLakeTableDrawer = function() {
  const drawer = document.getElementById('lakeTableDrawer');
  if (!drawer) return;
  isLakeTableDrawerOpen = !isLakeTableDrawerOpen;
  if (isLakeTableDrawerOpen) {
    drawer.classList.remove('translate-x-full');
    window.buildLakeTableList();
  } else {
    drawer.classList.add('translate-x-full');
  }
};

window.buildLakeTableList = function(searchTerm = '') {
  const container = document.getElementById('lakeTableListContainer');
  const countBadge = document.getElementById('filteredLakeCount');
  const map = window.digitalMap || digitalMap;
  if (!container || !map || !map.geoData.lakes || !map.geoData.lakes.features) return;

  container.innerHTML = '';
  const term = (searchTerm || '').trim().toLowerCase();
  const allLakes = map.geoData.lakes.features;

  // 按面积从大到小排序
  const sorted = allLakes.slice().sort((a, b) => (b.properties?.area_sqkm || 0) - (a.properties?.area_sqkm || 0));

  let matchedCount = 0;
  for (const feat of sorted) {
    const p = feat.properties || {};
    const name = (p.name || '').toLowerCase();
    const nameEn = (p.name_en || '').toLowerCase();
    const id = (p.id || feat.id || '').toLowerCase();
    const type = (p.type || '').toLowerCase();

    if (term) {
      const match = name.includes(term) || nameEn.includes(term) || id.includes(term) || type.includes(term);
      if (!match) continue;
    }

    matchedCount++;
    if (matchedCount > 150) continue; // 仅渲染前150条保证丝滑滚动

    const item = document.createElement('div');
    item.className = 'p-2 rounded-lg bg-slate-100/70 dark:bg-slate-800/60 hover:bg-sky-500/10 border border-slate-200/60 dark:border-white/5 cursor-pointer transition flex items-center justify-between';
    
    const displayName = p.name || p.id || '未命名湖泊/水体';
    const fillCol = p.fillColor || p.custom_fillColor || '#2B83BA';
    const areaStr = p.area_sqkm ? (Number(p.area_sqkm).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' km²') : '面积未知';
    const typeLabel = p.type === 'Reservoir' ? '人工水库' : (p.type === 'SaltLake' ? '咸水湖' : (p.type === 'Wetland' ? '湿地' : '天然湖'));

    item.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <span class="w-3 h-3 rounded shrink-0 border border-white/20" style="background:${fillCol}"></span>
        <div class="min-w-0">
          <div class="font-bold text-slate-800 dark:text-slate-100 truncate">${displayName}</div>
          <div class="text-[10px] text-slate-400 font-mono flex items-center gap-1.5">
            <span class="px-1 py-0.2 rounded bg-sky-500/10 text-sky-600 dark:text-sky-300">${typeLabel}</span>
            <span>${p.name_en || p.id || ''}</span>
          </div>
        </div>
      </div>
      <div class="text-right shrink-0">
        <div class="font-mono font-bold text-sky-600 dark:text-sky-400 text-[11px]">${areaStr}</div>
      </div>
    `;

    item.onclick = () => {
      map.selectedLake = feat;
      map.centerOnLake(feat);
      map.requestRender();
      window.routeLakeToRightPanel(feat);
      window.toggleLakeTableDrawer();
    };

    container.appendChild(item);
  }

  if (countBadge) {
    countBadge.innerText = `显示 ${Math.min(matchedCount, 150)} / ${matchedCount} 个结果`;
  }
};

window.filterLakeTableList = function(val) {
  window.buildLakeTableList(val);
};


