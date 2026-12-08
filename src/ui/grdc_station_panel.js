/**
 * @file grdc_station_panel.js
 * @description GRDC 水文站专属科研分析面板：站点档案展示、多物理量纲换算（流量 m³/s · 径流量 亿m³ · 径流深 mm）、
 * 100% 忠实 GRDC 官方实测径流过程线与年内 12 月丰枯季分配图（均含规范旋转纵轴轴题）及检索抽屉控制器
 */

let currentSelectedGrdcStation = null;
let currentGrdcSeriesCache = null;
let currentGrdcChartMode = 'annual'; // 'annual' | 'monthly'
let currentGrdcUnitMode = 'flow';    // 'flow' (m³/s) | 'volume' (亿m³) | 'depth' (mm)

// 各月平均天数 (1-12月)，用于 Q (m³/s) -> 月径流量 W (亿m³) 严格物理换算
const DAYS_IN_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const SEC_PER_YEAR_E8 = (365.25 * 86400) / 1e8; // 0.315576 亿m³ / (m³/s · yr)

/**
 * 将流量 Q (m³/s) 严格物理换算为目标呈现单位
 * @param {number} q_m3s 流量 (m³/s)
 * @param {'flow'|'volume'|'depth'} unitMode 目标单位模式
 * @param {'annual'|'monthly'} periodType 年尺度或月尺度
 * @param {number} month1to12 月份 (1-12，仅月尺度生效)
 * @param {number} areaKm2 流域控制面积 (km²，径流深换算必需)
 */
function convertGrdcValue(q_m3s, unitMode, periodType, month1to12, areaKm2) {
  const q = Number(q_m3s);
  if (!isFinite(q)) return 0;
  if (unitMode === 'flow') return q;

  // 径流量 W (亿m³)
  let volE8 = 0;
  if (periodType === 'annual') {
    volE8 = q * SEC_PER_YEAR_E8;
  } else {
    const days = DAYS_IN_MONTH[Math.max(0, Math.min(11, (month1to12 || 1) - 1))];
    volE8 = (q * days * 86400) / 1e8;
  }
  if (unitMode === 'volume') return volE8;

  // 径流深 R (mm) = W(亿m³) * 1e8 m³ / (Area(km²) * 1e6 m²) * 1000 mm/m = W(亿m³) * 1e5 / Area(km²)
  if (unitMode === 'depth') {
    if (!areaKm2 || areaKm2 <= 0) return 0;
    return (volE8 * 100000) / areaKm2;
  }
  return q;
}

function getGrdcUnitMeta(unitMode, periodType) {
  if (unitMode === 'volume') {
    return {
      unitLabel: '亿m³',
      axisTitle: periodType === 'annual' ? '年径流量（亿m³）' : '月径流量（亿m³）',
      chartTitle: periodType === 'annual' ? '📈 GRDC 实测年径流量过程线 (亿m³)' : '📈 GRDC 实测月径流量过程线 (亿m³)',
      seasonalTitle: '📊 年内 12 个月丰枯季径流量分配 (亿m³ · 6–8月夏汛)',
      seasonalAxisTitle: '月径流量（亿m³）'
    };
  }
  if (unitMode === 'depth') {
    return {
      unitLabel: 'mm',
      axisTitle: periodType === 'annual' ? '年径流深（mm）' : '月径流深（mm）',
      chartTitle: periodType === 'annual' ? '📈 GRDC 实测年径流深过程线 (mm)' : '📈 GRDC 实测月径流深过程线 (mm)',
      seasonalTitle: '📊 年内 12 个月丰枯季径流深分配 (mm · 6–8月夏汛)',
      seasonalAxisTitle: '月径流深（mm）'
    };
  }
  return {
    unitLabel: 'm³/s',
    axisTitle: periodType === 'annual' ? '年均流量（m³/s）' : '月均流量（m³/s）',
    chartTitle: '📈 GRDC 官方实测流量过程线 (m³/s)',
    seasonalTitle: '📊 年内 12 个月丰枯季流量分配 (m³/s · 6–8月夏汛)',
    seasonalAxisTitle: '月均流量（m³/s）'
  };
}

function formatNum(v) {
  if (!isFinite(v)) return '--';
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString();
  if (Math.abs(v) >= 100) return v.toFixed(1);
  return v.toFixed(2);
}

// 出版级学术混排字体：英文/数字严格使用 Times New Roman，中文自动回退至宋体 (Songti SC / SimSun)
const ACADEMIC_FONT_EN = '"Times New Roman", Times, serif';
const ACADEMIC_FONT_MIX = '"Times New Roman", "Songti SC", "SimSun", "STSong", "Noto Serif CJK SC", serif';

/**
 * 计算学术图表规范整洁刻度 (1 / 2 / 2.5 / 5 × 10^k)
 */
function computeNiceScale(rawMax, targetIntervals = 5) {
  const safeMax = Math.max(Number(rawMax) || 0, 1e-6);
  const roughStep = safeMax / targetIntervals;
  const mag = Math.pow(10, Math.floor(Math.log10(roughStep)));
  const norm = roughStep / mag;
  let niceNorm = 1;
  if (norm <= 1) niceNorm = 1;
  else if (norm <= 2) niceNorm = 2;
  else if (norm <= 2.5) niceNorm = 2.5;
  else if (norm <= 5) niceNorm = 5;
  else niceNorm = 10;
  const step = niceNorm * mag;
  const maxTick = Math.ceil(safeMax / step) * step;
  const ticks = [];
  for (let v = 0; v <= maxTick + step * 1e-6; v += step) {
    ticks.push(Number(v.toFixed(6)));
  }
  return { maxTick, step, ticks };
}

function formatNiceTick(val, step) {
  if (Math.abs(val) < 1e-9) return '0';
  if (step >= 1) return String(Math.round(val));
  if (step >= 0.1) return val.toFixed(1);
  return val.toFixed(2);
}

/**
 * 根据当前深色/浅色主题返回出版级科研图表配色板（参考四边封闭黑框 + 朝内刻度 + 纯蓝点线风格）
 */
function getGrdcChartPalette() {
  const isDark = document.documentElement.classList.contains('dark');
  if (isDark) {
    return {
      frame: '#CBD5E1',
      axisTitle: '#F1F5F9',
      tickText: '#E2E8F0',
      line: '#38BDF8',
      node: '#38BDF8',
      floodBand: 'rgba(56, 189, 248, 0.10)'
    };
  }
  return {
    frame: '#000000',
    axisTitle: '#000000',
    tickText: '#000000',
    line: '#0B3BFF',
    node: '#0B3BFF',
    floodBand: 'rgba(11, 59, 255, 0.06)'
  };
}

/**
 * 统一刷新卡片统计数值与双图渲染（响应单位切换、年/月切换或深浅色主题切换）
 */
function refreshGrdcPanelPresentation() {
  if (!currentSelectedGrdcStation) return;
  const p = currentSelectedGrdcStation.properties || {};
  const areaKm2 = Number(p.area_km2 || currentGrdcSeriesCache?.area_km2 || 0);

  // 若选了径流深但该站无有效集水面积，自动提示并回退到径流量
  if (currentGrdcUnitMode === 'depth' && areaKm2 <= 0) {
    if (typeof showToast === 'function') {
      showToast('该水文站缺少控制流域面积元数据，无法换算径流深 (mm)，已切换为径流量 (亿m³)', 'warning');
    }
    currentGrdcUnitMode = 'volume';
  }

  // 同步单位按钮高亮状态
  const activeCls = 'px-2 py-0.5 rounded font-bold bg-cyan-600 text-white transition';
  const idleCls = 'px-2 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:bg-cyan-500/20 transition';
  const bFlow = document.getElementById('btnGrdcUnitFlow');
  const bVol = document.getElementById('btnGrdcUnitVol');
  const bDepth = document.getElementById('btnGrdcUnitDepth');
  if (bFlow) bFlow.className = currentGrdcUnitMode === 'flow' ? activeCls : idleCls;
  if (bVol) bVol.className = currentGrdcUnitMode === 'volume' ? activeCls : idleCls;
  if (bDepth) bDepth.className = currentGrdcUnitMode === 'depth' ? activeCls : idleCls;

  const meta = getGrdcUnitMeta(currentGrdcUnitMode, currentGrdcChartMode);
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };

  setTxt('grdcHydroTitle', meta.chartTitle);
  setTxt('grdcSeasonalTitle', meta.seasonalTitle);

  // 更新多年均流/年径流量与趋势指标
  const baseMeanQ = currentGrdcSeriesCache ? Number(currentGrdcSeriesCache.mean_q || 0) : Number(p.mean_q_m3s || 0);
  if (baseMeanQ > 0) {
    const convMean = convertGrdcValue(baseMeanQ, currentGrdcUnitMode, 'annual', 1, areaKm2);
    const meanUnit = currentGrdcUnitMode === 'flow' ? 'm³/s' : (currentGrdcUnitMode === 'volume' ? '亿m³/a' : 'mm/a');
    setTxt('grdcMeanQ', `${formatNum(convMean)} ${meanUnit}`);
  } else {
    setTxt('grdcMeanQ', '--');
  }

  if (!currentGrdcSeriesCache) return;

  const baseTrend = Number(currentGrdcSeriesCache.trend_per_decade || 0);
  const convTrend = convertGrdcValue(baseTrend, currentGrdcUnitMode, 'annual', 1, areaKm2);
  setTxt('grdcTrendBadge', `${convTrend >= 0 ? '+' : ''}${convTrend.toFixed(2)} ${meta.unitLabel}·10a⁻¹`);

  // 根据当前视图（年均/月度）与单位计算峰谷值
  const series = currentGrdcChartMode === 'monthly'
    ? (currentGrdcSeriesCache.monthly_recent || []).map((d) => convertGrdcValue(d.q, currentGrdcUnitMode, 'monthly', d.month, areaKm2))
    : (currentGrdcSeriesCache.annual_series || []).map((d) => convertGrdcValue(d.obs_q, currentGrdcUnitMode, 'annual', 1, areaKm2));

  if (series.length > 0) {
    const maxV = Math.max(...series);
    const minV = Math.min(...series);
    setTxt('grdcMaxMinBadge', `峰 ${formatNum(maxV)} / 谷 ${formatNum(minV)} ${meta.unitLabel} (${currentGrdcSeriesCache.valid_years ?? '--'}年)`);
  } else {
    setTxt('grdcMaxMinBadge', '--');
  }

  renderGrdcHydrographCanvas(currentGrdcSeriesCache, currentGrdcChartMode, currentGrdcUnitMode, areaKm2);
  renderGrdcSeasonalBarCanvas(currentGrdcSeriesCache, currentGrdcUnitMode, areaKm2);
}
window.refreshGrdcPanelPresentation = refreshGrdcPanelPresentation;

/**
 * 当地图上点击或从抽屉选中 GRDC 水文站时，直接弹出独立悬浮信息面板（不强行打开或切换右侧“水系与湖泊”面板）
 */
let grdcPanelIsWide = false;
let grdcPanelDragInitialized = false;

function initGrdcPanelInteractions() {
  if (grdcPanelDragInitialized) return;
  const box = document.getElementById('grdcStationInspectorBox');
  const handle = document.getElementById('grdcPanelDragHandle');
  if (!box || !handle) return;
  grdcPanelDragInitialized = true;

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

  // 双击标题栏复位到屏幕右上角默认停靠位
  handle.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    box.style.left = '';
    box.style.top = '';
    box.style.right = '';
  });

  // Esc 快捷关闭独立站点信息面板
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !box.classList.contains('hidden')) {
      window.closeGrdcStationInspector();
    }
  });
}

window.toggleGrdcPanelWide = function() {
  const box = document.getElementById('grdcStationInspectorBox');
  const btn = document.getElementById('btnGrdcWideToggle');
  if (!box) return;
  grdcPanelIsWide = !grdcPanelIsWide;
  if (grdcPanelIsWide) {
    box.classList.remove('w-[388px]');
    box.classList.add('w-[560px]');
    if (btn) btn.innerText = '还原';
  } else {
    box.classList.remove('w-[560px]');
    box.classList.add('w-[388px]');
    if (btn) btn.innerText = '加宽';
  }
  setTimeout(() => refreshGrdcPanelPresentation(), 220);
};

window.routeGrdcStationToRightPanel = async function(feat) {
  if (!feat) return;
  if (typeof window.clearRiverSelection === 'function') window.clearRiverSelection();
  if (typeof window.clearLakeSelection === 'function') window.clearLakeSelection();
  currentSelectedGrdcStation = feat;
  initGrdcPanelInteractions();

  const grdcBox = document.getElementById('grdcStationInspectorBox');
  if (grdcBox) {
    grdcBox.classList.remove('hidden');
    // 若未手动拖拽过，且右侧主面板恰好展开，自动左移避让不遮挡“水系与湖泊”等主面板
    if (!grdcBox.style.left) {
      const rightDock = document.getElementById('rightDock');
      const rightOpen = (typeof AppState !== 'undefined' && AppState.docks && AppState.docks.right);
      if (rightOpen && rightDock) {
        const dockW = rightDock.getBoundingClientRect().width || 384;
        grdcBox.style.right = `${dockW + 24}px`;
      } else {
        grdcBox.style.right = '';
      }
    }
  }
  const scrollBody = document.getElementById('grdcPanelScrollBody');
  if (scrollBody) scrollBody.scrollTop = 0;

  const p = feat.properties || {};
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };

  const enName = p.name || p.station_en || 'GRDC 水文站';
  const zhName = (p.name_zh || '').trim();
  const titleEl = document.getElementById('grdcTitleName');
  if (titleEl) {
    if (zhName && zhName !== enName) {
      titleEl.innerHTML = `${enName} <span class="font-semibold text-cyan-700 dark:text-cyan-300">（${zhName}）</span>`;
    } else {
      titleEl.innerText = enName;
    }
  }
  setTxt('grdcNoBadge', `GRDC #${p.grdc_no || '--'}`);
  setTxt('grdcRiverName', p.river || '--');
  setTxt('grdcCountryCode', p.country || '--');
  setTxt('grdcAreaKm2', p.area_km2 ? `${Number(p.area_km2).toLocaleString()} km²` : '--');
  setTxt('grdcAltitudeM', p.altitude_m ? `${p.altitude_m} m` : '--');
  setTxt('grdcObsSpan', (p.start_year && p.end_year) ? `${p.start_year} – ${p.end_year}` : '--');
  setTxt('grdcDataSourceTip', p.data_source || 'GRDC Station Catalogue');

  const grdcNo = p.grdc_no;
  if (!grdcNo) return;

  try {
    const resp = await fetch(`/api/grdc_series/${encodeURIComponent(grdcNo)}`);
    if (!resp.ok) {
      currentGrdcSeriesCache = null;
      setTxt('grdcTrendBadge', '暂无时序');
      setTxt('grdcMaxMinBadge', '--');
      refreshGrdcPanelPresentation();
      clearGrdcCanvases('当前站点仅含目录元数据，无实测径流序列');
      return;
    }
    currentGrdcSeriesCache = await resp.json();
    refreshGrdcPanelPresentation();
  } catch (err) {
    console.warn('[GRDC Panel] 加载实测径流时序失败:', err);
    clearGrdcCanvases('加载实测径流序列异常');
  }
};

window.closeGrdcStationInspector = function() {
  const grdcBox = document.getElementById('grdcStationInspectorBox');
  if (grdcBox) {
    grdcBox.classList.add('hidden');
  }
  currentSelectedGrdcStation = null;
  const map = window.digitalMap;
  if (map) {
    map.selectedGrdcStation = null;
    map.requestRender();
  }
};

window.switchGrdcUnitMode = function(unitMode) {
  currentGrdcUnitMode = unitMode;
  refreshGrdcPanelPresentation();
};

window.switchGrdcChartMode = function(mode) {
  currentGrdcChartMode = mode;
  const bAnn = document.getElementById('btnGrdcModeAnnual');
  const bMon = document.getElementById('btnGrdcModeMonthly');
  if (bAnn && bMon) {
    const active = 'px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-600 text-white transition';
    const idle = 'px-2 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:bg-cyan-500/20 transition';
    bAnn.className = mode === 'annual' ? active : idle;
    bMon.className = mode === 'monthly' ? active : idle;
  }
  refreshGrdcPanelPresentation();
};

function clearGrdcCanvases(msg) {
  ['grdcHydrographChart', 'grdcSeasonalChart'].forEach((cid) => {
    const el = document.getElementById(cid);
    if (!el) return;
    el.innerHTML = `<div class="w-full h-full flex items-center justify-center text-[11px] text-slate-400">${msg}</div>`;
  });
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  if (text !== null) el.textContent = text;
  return el;
}

/**
 * 为原生矢量 SVG 图表绑定交互式鼠标悬停读数（吸附最近数据点 + 垂向虚线 + 高亮圆点 + 智能避让数字提示框）
 */
function attachSvgHoverTooltip(container, svg, points, pad, plotW, plotH, pal) {
  if (!points || !points.length) return;

  const hoverLine = svgEl('line', {
    x1: 0, y1: pad.t, x2: 0, y2: pad.t + plotH,
    stroke: pal.line, 'stroke-width': 0.9, 'stroke-dasharray': '3,2',
    opacity: 0, 'pointer-events': 'none'
  });
  const hoverDot = svgEl('circle', {
    cx: 0, cy: 0, r: 4.5,
    fill: pal.node, stroke: '#FFFFFF', 'stroke-width': 1.6,
    opacity: 0, 'pointer-events': 'none'
  });
  svg.appendChild(hoverLine);
  svg.appendChild(hoverDot);

  const tip = document.createElement('div');
  tip.className = 'hidden pointer-events-none absolute z-20 px-2 py-1 rounded-md shadow-lg border text-[10px] whitespace-nowrap leading-tight bg-slate-900/95 text-white border-white/15 dark:bg-slate-800/95';
  tip.style.fontFamily = ACADEMIC_FONT_MIX;
  container.appendChild(tip);

  const hitRect = svgEl('rect', {
    x: pad.l, y: pad.t, width: Math.max(1, plotW), height: Math.max(1, plotH),
    fill: 'transparent', 'pointer-events': 'all', style: 'cursor: crosshair;'
  });
  svg.appendChild(hitRect);

  const showAtClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    const mx = clientX - rect.left;
    let nearest = points[0];
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - mx);
      if (d < bestDist) {
        bestDist = d;
        nearest = points[i];
      }
    }
    if (!nearest) return;

    hoverLine.setAttribute('x1', nearest.x.toFixed(1));
    hoverLine.setAttribute('x2', nearest.x.toFixed(1));
    hoverLine.setAttribute('opacity', '0.75');
    hoverDot.setAttribute('cx', nearest.x.toFixed(1));
    hoverDot.setAttribute('cy', nearest.y.toFixed(1));
    hoverDot.setAttribute('opacity', '1');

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

  hitRect.addEventListener('mousemove', (e) => showAtClientX(e.clientX));
  hitRect.addEventListener('mouseenter', (e) => showAtClientX(e.clientX));
  hitRect.addEventListener('mouseleave', () => {
    hoverLine.setAttribute('opacity', '0');
    hoverDot.setAttribute('opacity', '0');
    tip.classList.add('hidden');
  });
}

/**
 * 绘制纯粹 GRDC 实测径流过程线（原生矢量 SVG · 四边封闭纯黑细框 · 朝内刻度 · 中文宋体 + 英文数字 Times New Roman · 悬停读数）
 */
function renderGrdcHydrographCanvas(data, mode = 'annual', unitMode = 'flow', areaKm2 = 0) {
  const container = document.getElementById('grdcHydrographChart');
  if (!container) return;
  container.innerHTML = '';

  const w = container.clientWidth || 320;
  const h = container.clientHeight || 160;

  const series = mode === 'monthly'
    ? (data.monthly_recent || []).map((d, i) => ({
        xVal: i,
        label: d.date,
        rawQ: Number(d.q),
        obs: convertGrdcValue(d.q, unitMode, 'monthly', d.month, areaKm2)
      }))
    : (data.annual_series || []).map((d) => ({
        xVal: Number(d.year),
        label: String(d.year),
        rawQ: Number(d.obs_q),
        obs: convertGrdcValue(d.obs_q, unitMode, 'annual', 1, areaKm2)
      }));

  if (!series.length) {
    clearGrdcCanvases('暂无观测序列数据');
    return;
  }

  const pal = getGrdcChartPalette();
  const meta = getGrdcUnitMeta(unitMode, mode);
  const pad = { l: 54, r: 10, t: 10, b: 22 };
  const plotW = Math.max(40, w - pad.l - pad.r);
  const plotH = Math.max(40, h - pad.t - pad.b);

  const svg = svgEl('svg', {
    xmlns: SVG_NS,
    width: w,
    height: h,
    viewBox: `0 0 ${w} ${h}`,
    class: 'w-full h-full block overflow-visible'
  });

  // 1. 旋转 -90° 纵轴轴题 (中文宋体 + 英文数字 Times New Roman)
  const yMid = pad.t + plotH / 2;
  svg.appendChild(svgEl('text', {
    x: 13, y: yMid,
    transform: `rotate(-90 13 ${yMid})`,
    'text-anchor': 'middle', 'dominant-baseline': 'middle',
    fill: pal.axisTitle, 'font-size': '11', 'font-family': ACADEMIC_FONT_MIX
  }, meta.axisTitle));

  // 2. 规范整洁 Y 轴刻度与朝内短刻度线
  const allVals = series.map((s) => s.obs).filter((v) => isFinite(v));
  const rawMax = Math.max(...allVals, 0.1) * 1.08;
  const yScale = computeNiceScale(rawMax, 5);
  const maxVal = yScale.maxTick;
  const toY = (v) => pad.t + plotH - (v / maxVal) * plotH;

  yScale.ticks.forEach((val) => {
    const y = Math.round(toY(val)) + 0.5;
    if (val > 0 && val < maxVal) {
      svg.appendChild(svgEl('line', {
        x1: pad.l + 0.5, y1: y, x2: pad.l + 4.5, y2: y,
        stroke: pal.frame, 'stroke-width': 1
      }));
    }
    svg.appendChild(svgEl('text', {
      x: pad.l - 5, y: y,
      'text-anchor': 'end', 'dominant-baseline': 'middle',
      fill: pal.tickText, 'font-size': '10.5', 'font-family': ACADEMIC_FONT_EN
    }, formatNiceTick(val, yScale.step)));
  });

  // 3. X 轴映射与朝内刻度线
  let toX;
  const xTickMarks = [];
  if (mode === 'annual' && series.length > 1) {
    const minYear = Math.min(...series.map((s) => s.xVal));
    const maxYear = Math.max(...series.map((s) => s.xVal));
    const span = Math.max(1, maxYear - minYear);
    const xPad = Math.max(0.6, span * 0.03);
    const xMin = minYear - xPad;
    const xMax = maxYear + xPad;
    toX = (s) => pad.l + ((s.xVal - xMin) / (xMax - xMin)) * plotW;

    const stepCandidates = [1, 2, 5, 10, 20, 25];
    const targetCount = plotW >= 360 ? 6 : 5;
    const yrStep = stepCandidates.find((st) => span / st <= targetCount) || 20;
    const firstTick = Math.ceil(minYear / yrStep) * yrStep;
    for (let yr = firstTick; yr <= maxYear; yr += yrStep) {
      xTickMarks.push({ x: pad.l + ((yr - xMin) / (xMax - xMin)) * plotW, label: String(yr) });
    }
    if (xTickMarks.length < 2) {
      xTickMarks.length = 0;
      xTickMarks.push({ x: toX(series[0]), label: String(minYear) });
      xTickMarks.push({ x: toX(series[series.length - 1]), label: String(maxYear) });
    }
  } else {
    toX = (_s, idx) => pad.l + (series.length > 1 ? (idx / (series.length - 1)) * plotW : plotW / 2);
    const idxs = series.length > 2 ? [0, Math.floor(series.length / 2), series.length - 1] : [0, series.length - 1];
    idxs.forEach((idx) => {
      if (series[idx]) xTickMarks.push({ x: toX(series[idx], idx), label: series[idx].label });
    });
  }

  xTickMarks.forEach((tk) => {
    const xx = Math.round(tk.x) + 0.5;
    svg.appendChild(svgEl('line', {
      x1: xx, y1: pad.t + plotH + 0.5, x2: xx, y2: pad.t + plotH - 3.5,
      stroke: pal.frame, 'stroke-width': 1
    }));
    svg.appendChild(svgEl('text', {
      x: tk.x, y: pad.t + plotH + 13,
      'text-anchor': 'middle',
      fill: pal.tickText, 'font-size': '10.5', 'font-family': ACADEMIC_FONT_EN
    }, tk.label));
  });

  // 4. 学术纯蓝矢量折线
  const pts = series.map((s, idx) => {
    const x = toX(s, idx);
    const y = toY(s.obs);
    const extraQ = unitMode !== 'flow' ? `<div class="text-[9px] text-slate-300">流量 ${formatNum(s.rawQ)} m³/s</div>` : '';
    return {
      x, y,
      tooltipHtml: `<div class="font-bold text-cyan-300">${mode === 'annual' ? `${s.label} 年` : s.label}</div><div>${formatNum(s.obs)} ${meta.unitLabel}</div>${extraQ}`
    };
  });
  const polyStr = pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: polyStr, fill: 'none',
    stroke: pal.line, 'stroke-width': 1.35, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));

  // 5. 实心矢量数据点
  if (mode === 'annual' || series.length <= 65) {
    const ptR = series.length > 45 ? 2.0 : 2.6;
    pts.forEach((p) => {
      svg.appendChild(svgEl('circle', {
        cx: p.x.toFixed(2), cy: p.y.toFixed(2), r: ptR, fill: pal.node
      }));
    });
  }

  // 6. 四边封闭纯黑细框压顶
  svg.appendChild(svgEl('rect', {
    x: pad.l + 0.5, y: pad.t + 0.5, width: plotW, height: plotH,
    fill: 'none', stroke: pal.frame, 'stroke-width': 1.1, 'pointer-events': 'none'
  }));

  container.appendChild(svg);
  attachSvgHoverTooltip(container, svg, pts, pad, plotW, plotH, pal);
}

/**
 * 绘制年内 12 个月多年平均丰枯季分配点线图（原生矢量 SVG · 悬停显示精确数字）
 */
function renderGrdcSeasonalBarCanvas(data, unitMode = 'flow', areaKm2 = 0) {
  const container = document.getElementById('grdcSeasonalChart');
  if (!container) return;
  container.innerHTML = '';

  const climRaw = data.monthly_climatology || [];
  if (!climRaw.length) return;

  const w = container.clientWidth || 320;
  const h = container.clientHeight || 128;

  const clim = climRaw.map((d) => ({
    month: d.month,
    rawQ: Number(d.mean_q),
    val: convertGrdcValue(d.mean_q, unitMode, 'monthly', d.month, areaKm2)
  }));

  const pal = getGrdcChartPalette();
  const meta = getGrdcUnitMeta(unitMode, 'monthly');
  const pad = { l: 54, r: 10, t: 10, b: 22 };
  const plotW = Math.max(40, w - pad.l - pad.r);
  const plotH = Math.max(40, h - pad.t - pad.b);

  const svg = svgEl('svg', {
    xmlns: SVG_NS,
    width: w,
    height: h,
    viewBox: `0 0 ${w} ${h}`,
    class: 'w-full h-full block overflow-visible'
  });

  // 1. 旋转 -90° 纵轴轴题
  const yMid = pad.t + plotH / 2;
  svg.appendChild(svgEl('text', {
    x: 13, y: yMid,
    transform: `rotate(-90 13 ${yMid})`,
    'text-anchor': 'middle', 'dominant-baseline': 'middle',
    fill: pal.axisTitle, 'font-size': '11', 'font-family': ACADEMIC_FONT_MIX
  }, meta.seasonalAxisTitle));

  const rawMax = Math.max(...clim.map((d) => d.val), 0.1) * 1.12;
  const yScale = computeNiceScale(rawMax, 4);
  const maxVal = yScale.maxTick;
  const xStep = plotW / Math.max(clim.length, 1);
  const toX = (idx) => pad.l + xStep * (idx + 0.5);
  const toY = (v) => pad.t + plotH - (v / maxVal) * plotH;

  // 2. 6–8 月夏汛柔和背景提示
  if (clim.length === 12) {
    const floodStart = toX(5) - xStep * 0.45;
    const floodEnd = toX(7) + xStep * 0.45;
    svg.appendChild(svgEl('rect', {
      x: floodStart.toFixed(2), y: pad.t + 0.5,
      width: (floodEnd - floodStart).toFixed(2), height: plotH,
      fill: pal.floodBand
    }));
  }

  // 3. Y 轴整洁刻度与朝内短刻度线
  yScale.ticks.forEach((val) => {
    const y = Math.round(toY(val)) + 0.5;
    if (val > 0 && val < maxVal) {
      svg.appendChild(svgEl('line', {
        x1: pad.l + 0.5, y1: y, x2: pad.l + 4.5, y2: y,
        stroke: pal.frame, 'stroke-width': 1
      }));
    }
    svg.appendChild(svgEl('text', {
      x: pad.l - 5, y: y,
      'text-anchor': 'end', 'dominant-baseline': 'middle',
      fill: pal.tickText, 'font-size': '10.5', 'font-family': ACADEMIC_FONT_EN
    }, formatNiceTick(val, yScale.step)));
  });

  // 4. 学术纯蓝矢量折线
  const pts = clim.map((item, idx) => {
    const x = toX(idx);
    const y = toY(item.val);
    const extraQ = unitMode !== 'flow' ? `<div class="text-[9px] text-slate-300">月均流量 ${formatNum(item.rawQ)} m³/s</div>` : '';
    return {
      x, y,
      month: item.month,
      tooltipHtml: `<div class="font-bold text-cyan-300">${item.month} 月（多年平均）</div><div>${formatNum(item.val)} ${meta.unitLabel}</div>${extraQ}`
    };
  });
  const polyStr = pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
  svg.appendChild(svgEl('polyline', {
    points: polyStr, fill: 'none',
    stroke: pal.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));

  // 5. 各月实心圆点与 X 轴朝内刻度 + 月份标签
  pts.forEach((p) => {
    svg.appendChild(svgEl('circle', {
      cx: p.x.toFixed(2), cy: p.y.toFixed(2), r: 2.7, fill: pal.node
    }));
    const xx = Math.round(p.x) + 0.5;
    svg.appendChild(svgEl('line', {
      x1: xx, y1: pad.t + plotH + 0.5, x2: xx, y2: pad.t + plotH - 3.5,
      stroke: pal.frame, 'stroke-width': 1
    }));
    svg.appendChild(svgEl('text', {
      x: p.x, y: pad.t + plotH + 13,
      'text-anchor': 'middle',
      fill: pal.tickText, 'font-size': '9.5', 'font-family': ACADEMIC_FONT_MIX
    }, `${p.month}月`));
  });

  // 6. 四边封闭纯黑细框压顶
  svg.appendChild(svgEl('rect', {
    x: pad.l + 0.5, y: pad.t + 0.5, width: plotW, height: plotH,
    fill: 'none', stroke: pal.frame, 'stroke-width': 1.1, 'pointer-events': 'none'
  }));

  container.appendChild(svg);
  attachSvgHoverTooltip(container, svg, pts, pad, plotW, plotH, pal);
}

/**
 * 一键导出当前矢量 SVG 出版级科研图
 */
window.exportGrdcSvgChart = function(kind = 'hydro') {
  const containerId = kind === 'seasonal' ? 'grdcSeasonalChart' : 'grdcHydrographChart';
  const container = document.getElementById(containerId);
  const svg = container && container.querySelector('svg');
  if (!svg || !currentSelectedGrdcStation) {
    if (typeof showToast === 'function') showToast('暂无可导出的矢量图表', 'warning');
    return;
  }
  const clone = svg.cloneNode(true);
  // 移除透明交互感应层并添加纯白出版背景底板
  const w = clone.getAttribute('width') || 320;
  const h = clone.getAttribute('height') || 160;
  const bg = svgEl('rect', { x: 0, y: 0, width: w, height: h, fill: '#FFFFFF' });
  clone.insertBefore(bg, clone.firstChild);
  clone.querySelectorAll('[pointer-events="all"]').forEach((n) => n.remove());

  const serializer = new XMLSerializer();
  const svgStr = '<?xml version="1.0" encoding="UTF-8"?>\n' + serializer.serializeToString(clone);
  const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const p = currentSelectedGrdcStation.properties || {};
  const grdcNo = p.grdc_no || 'station';
  const suffix = kind === 'seasonal' ? 'monthly_climatology' : currentGrdcChartMode;
  const a = document.createElement('a');
  a.href = url;
  a.download = `GRDC_${grdcNo}_${suffix}_${currentGrdcUnitMode}.svg`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (typeof showToast === 'function') {
    showToast(`✅ 已导出出版级矢量图 (${a.download})`, 'success');
  }
};

/**
 * 一键导出当前选中 GRDC 水文站的完整实测数据 (UTF-8 BOM CSV，Excel 直接打开不乱码)
 */
window.exportCurrentGrdcStationData = function() {
  if (!currentSelectedGrdcStation) {
    if (typeof showToast === 'function') showToast('请先在地图上选中一个水文站', 'warning');
    return;
  }
  const p = currentSelectedGrdcStation.properties || {};
  const grdcNo = p.grdc_no || 'unknown';
  const stationName = p.name || p.station_en || 'GRDC_Station';
  const areaKm2 = Number(p.area_km2 || currentGrdcSeriesCache?.area_km2 || 0);
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };

  const lines = [];
  lines.push('# GRDC 官方实测水文站数据导出');
  lines.push(`站号 (GRDC_No),${esc(grdcNo)}`);
  lines.push(`站名 (Station),${esc(stationName)}`);
  lines.push(`所属河流 (River),${esc(p.river || '--')}`);
  lines.push(`国家/地区 (Country),${esc(p.country || '--')}`);
  lines.push(`控制流域面积 (km²),${areaKm2 > 0 ? areaKm2 : '--'}`);
  lines.push(`海拔 (m),${p.altitude_m ?? '--'}`);
  lines.push(`观测起止年代,${(p.start_year && p.end_year) ? `${p.start_year}-${p.end_year}` : '--'}`);
  lines.push(`数据来源,${esc(p.data_source || 'GRDC')}`);
  lines.push('');

  const data = currentGrdcSeriesCache;
  if (data) {
    if (Array.isArray(data.annual_series) && data.annual_series.length > 0) {
      lines.push('# 一、年实测径流序列');
      lines.push('年份,年均流量(m³/s),年径流量(亿m³),年径流深(mm)');
      data.annual_series.forEach((row) => {
        const q = Number(row.obs_q);
        const vol = convertGrdcValue(q, 'volume', 'annual', 1, areaKm2);
        const depth = areaKm2 > 0 ? convertGrdcValue(q, 'depth', 'annual', 1, areaKm2).toFixed(2) : '';
        lines.push(`${row.year},${q.toFixed(3)},${vol.toFixed(4)},${depth}`);
      });
      lines.push('');
    }
    if (Array.isArray(data.monthly_climatology) && data.monthly_climatology.length > 0) {
      lines.push('# 二、年内12个月多年平均分配');
      lines.push('月份,月均流量(m³/s),月径流量(亿m³),月径流深(mm)');
      data.monthly_climatology.forEach((row) => {
        const q = Number(row.mean_q);
        const vol = convertGrdcValue(q, 'volume', 'monthly', row.month, areaKm2);
        const depth = areaKm2 > 0 ? convertGrdcValue(q, 'depth', 'monthly', row.month, areaKm2).toFixed(2) : '';
        lines.push(`${row.month}月,${q.toFixed(3)},${vol.toFixed(4)},${depth}`);
      });
      lines.push('');
    }
    if (Array.isArray(data.monthly_recent) && data.monthly_recent.length > 0) {
      lines.push('# 三、实测月度径流序列');
      lines.push('年月,月均流量(m³/s),月径流量(亿m³),月径流深(mm)');
      data.monthly_recent.forEach((row) => {
        const q = Number(row.q);
        const vol = convertGrdcValue(q, 'volume', 'monthly', row.month, areaKm2);
        const depth = areaKm2 > 0 ? convertGrdcValue(q, 'depth', 'monthly', row.month, areaKm2).toFixed(2) : '';
        lines.push(`${row.date},${q.toFixed(3)},${vol.toFixed(4)},${depth}`);
      });
    }
  } else {
    lines.push('# 说明：当前站点仅含目录元数据，暂无实测径流时间序列');
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const safeName = String(stationName).replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48);
  const a = document.createElement('a');
  a.href = url;
  a.download = `GRDC_${grdcNo}_${safeName}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  if (typeof showToast === 'function') {
    showToast(`✅ 已导出水文站 #${grdcNo} 实测数据 (${a.download})`, 'success');
  }
};

/**
 * GRDC 水文站检索总表抽屉控制
 */
window.toggleGrdcTableDrawer = function() {
  const drawer = document.getElementById('grdcTableDrawer');
  if (!drawer) return;
  const isClosed = drawer.classList.contains('translate-x-full');
  drawer.classList.toggle('translate-x-full');
  if (isClosed) {
    window.buildGrdcTableList('');
  }
};

window.buildGrdcTableList = function(keyword = '') {
  const listEl = document.getElementById('grdcTableListBody');
  const badgeEl = document.getElementById('grdcTableCountBadge');
  const map = window.digitalMap;
  if (!listEl || !map || !map.geoData.grdcStations) return;

  const q = (keyword || '').trim().toLowerCase();
  const feats = map.geoData.grdcStations.features || [];
  const matched = feats.filter((f) => {
    if (!q) return true;
    const p = f.properties || {};
    return (
      String(p.name || '').toLowerCase().includes(q) ||
      String(p.name_zh || '').toLowerCase().includes(q) ||
      String(p.station_en || '').toLowerCase().includes(q) ||
      String(p.river || '').toLowerCase().includes(q) ||
      String(p.river_zh || '').toLowerCase().includes(q) ||
      String(p.grdc_no || '').toLowerCase().includes(q) ||
      String(p.country || '').toLowerCase().includes(q)
    );
  });

  if (badgeEl) badgeEl.innerText = `${matched.length} / ${feats.length} 站`;
  listEl.innerHTML = '';

  matched.forEach((feat) => {
    const p = feat.properties || {};
    const zhSuffix = p.name_zh ? ` <span class="font-normal text-cyan-700 dark:text-cyan-300">（${p.name_zh}）</span>` : '';
    const row = document.createElement('div');
    row.className = 'p-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-800/70 hover:bg-cyan-500/15 border border-slate-200/60 dark:border-white/10 cursor-pointer transition space-y-1';
    row.onclick = () => {
      if (!map.layers.grdcStations) {
        map.layers.grdcStations = true;
        const chk = document.getElementById('layerGrdcStations');
        if (chk) chk.checked = true;
      }
      map.centerOnGrdcStation(feat);
      const drawer = document.getElementById('grdcTableDrawer');
      if (drawer && !drawer.classList.contains('translate-x-full')) {
        drawer.classList.add('translate-x-full');
      }
      window.routeGrdcStationToRightPanel(feat);
    };
    row.innerHTML = `
      <div class="flex items-start justify-between gap-2">
        <span class="font-bold text-xs text-slate-800 dark:text-white leading-snug break-words">${p.name || p.station_en}${zhSuffix}</span>
        <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 shrink-0">#${p.grdc_no}</span>
      </div>
      <div class="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
        <span class="break-words">${p.river || '--'} · ${p.country || '--'}</span>
        <span class="font-mono text-emerald-600 dark:text-emerald-400 shrink-0">${p.mean_q_m3s || '--'} m³/s</span>
      </div>
    `;
    listEl.appendChild(row);
  });
};

/**
 * 网页端直接上传官方 GRDC 压缩包 (.zip / .txt / .csv) 实时解析入库并热刷新地图
 */
window.handleGrdcPackageUpload = async function(event) {
  const file = event.target.files && event.target.files[0];
  if (!file) return;
  event.target.value = '';

  if (typeof showToast === 'function') {
    showToast(`⏳ 正在上传并解析 GRDC 数据文件：${file.name}...`, 'info');
  }

  try {
    const buf = await file.arrayBuffer();
    const resp = await fetch(`/api/grdc_upload?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: buf
    });
    const res = await resp.json();
    if (resp.ok && res.status === 'success') {
      const stResp = await fetch('/api/grdc_stations');
      if (stResp.ok && window.digitalMap) {
        const fc = await stResp.json();
        window.digitalMap.geoData.grdcStations = fc;
        window.digitalMap.requestRender();
        window.buildGrdcTableList('');
      }
      if (typeof showToast === 'function') {
        showToast(`✅ GRDC 导入成功！共入库 ${res.stations_count} 个水文站、${res.timeseries_count} 条实测序列`, 'success');
      }
    } else {
      if (typeof showToast === 'function') {
        showToast(`❌ GRDC 导入失败：${res.message || '未知错误'}`, 'error');
      }
    }
  } catch (err) {
    if (typeof showToast === 'function') {
      showToast(`❌ 上传异常：${err.message}`, 'error');
    }
  }
};
