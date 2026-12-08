/**
 * @file river_editor_panel.js
 * @description 河流水系专属属性编辑器、显式节点圆圈编辑开关、拉框删除、曲线平滑与折线打断修剪控制器
 */

// ---------- 7. 河流水系专属属性编辑器与交互控制 (River Attribute Editor) ----------
let currentSelectedRiver = null;

// 全局轻量级 Toast 提示函数 (杜绝任何阻塞式原生 alert 弹窗)
function showToast(message, type = 'success') {
  const toast = document.getElementById('globalToast');
  const content = document.getElementById('globalToastContent');
  if (!toast || !content) return;
  
  let bg = 'bg-slate-900/95 text-white border-blue-500/40';
  let icon = 'ℹ️';
  if (type === 'success') {
    bg = 'bg-slate-900/95 text-emerald-300 border-emerald-500/50 shadow-emerald-500/20';
    icon = '✅';
  } else if (type === 'warning') {
    bg = 'bg-slate-900/95 text-amber-300 border-amber-500/50 shadow-amber-500/20';
    icon = '⚠️';
  } else if (type === 'error') {
    bg = 'bg-slate-900/95 text-rose-300 border-rose-500/50 shadow-rose-500/20';
    icon = '❌';
  }
  
  content.className = `glass-panel px-4 py-2.5 rounded-xl shadow-2xl text-xs font-semibold flex items-center gap-2 border ${bg}`;
  content.innerHTML = `<span>${icon}</span><span>${message}</span>`;
  
  toast.classList.remove('opacity-0', '-translate-y-4');
  toast.classList.add('opacity-100', 'translate-y-0');
  
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => {
    toast.classList.remove('opacity-100', 'translate-y-0');
    toast.classList.add('opacity-0', '-translate-y-4');
  }, 3000);
}

// 现代 IndexedDB 本地大容量持久化 (容量高达 500MB+，彻底解决 LocalStorage 5MB 溢出)
const WefeLocalDB = {
  dbName: 'WefeBasinDatabase',
  storeName: 'geoLayers',
  open() {
    return new Promise((resolve) => {
      if (!window.indexedDB) { resolve(null); return; }
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(this.storeName)) {
          db.createObjectStore(this.storeName);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    });
  },
  async set(key, val) {
    try {
      const db = await this.open();
      if (!db) return;
      const tx = db.transaction(this.storeName, 'readwrite');
      tx.objectStore(this.storeName).put(val, key);
    } catch(e) { console.warn('IndexedDB set error:', e); }
  },
  async get(key) {
    try {
      const db = await this.open();
      if (!db) return null;
      return new Promise(res => {
        const tx = db.transaction(this.storeName, 'readonly');
        const req = tx.objectStore(this.storeName).get(key);
        req.onsuccess = () => res(req.result);
        req.onerror = () => res(null);
      });
    } catch(e) { return null; }
  }
};

let riverPanelIsWide = false;
let riverPanelDragInitialized = false;

function initRiverPanelInteractions() {
  if (riverPanelDragInitialized) return;
  const box = document.getElementById('riverInspectorPanel');
  const handle = document.getElementById('riverPanelDragHandle');
  if (!box || !handle) return;
  riverPanelDragInitialized = true;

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
      clearRiverSelection();
    }
  });
}

window.toggleRiverPanelWide = function() {
  const box = document.getElementById('riverInspectorPanel');
  const btn = document.getElementById('btnRiverWideToggle');
  if (!box) return;
  riverPanelIsWide = !riverPanelIsWide;
  if (riverPanelIsWide) {
    box.classList.remove('w-[388px]');
    box.classList.add('w-[540px]');
    if (btn) btn.innerText = '还原';
  } else {
    box.classList.remove('w-[540px]');
    box.classList.add('w-[388px]');
    if (btn) btn.innerText = '加宽';
  }
  setTimeout(() => refreshGlofasRiverChart(), 220);
};

// 当用户在数字地图上点击任意河流线段时触发：独立悬浮呈现，支持传入精确点击断面坐标
window.routeRiverToRightPanel = function(feat, clickCoord = null) {
  if (!feat) return;
  if (typeof window.clearLakeSelection === 'function') window.clearLakeSelection();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();
  currentSelectedRiver = feat;
  window._lastRiverClickCoord = clickCoord;
  initRiverPanelInteractions();

  const panel = document.getElementById('riverInspectorPanel');
  if (panel) {
    panel.classList.remove('hidden');
    // 若未手动拖拽过且右侧主栏已展开，自动左移避让不遮挡
    if (!panel.style.left) {
      const rightDock = document.getElementById('rightDock');
      const rightOpen = (typeof AppState !== 'undefined' && AppState.docks && AppState.docks.right);
      if (rightOpen && rightDock) {
        const dockW = rightDock.getBoundingClientRect().width || 384;
        panel.style.right = `${dockW + 24}px`;
      } else {
        panel.style.right = '';
      }
    }
  }

  const emptyState = document.getElementById('riverEmptyState');
  const activeForm = document.getElementById('riverActiveForm');
  const clearBtn = document.getElementById('riverClearBtn');
  const badge = document.getElementById('riverEditBadge');

  if (emptyState) emptyState.classList.add('hidden');
  if (activeForm) {
    activeForm.classList.remove('hidden');
    activeForm.scrollTop = 0;
  }
  if (clearBtn) clearBtn.classList.remove('hidden');
  if (badge) badge.innerText = '正在编辑';

  // 填入基础属性
  const p = feat.properties || {};
  const titleEl = document.getElementById('riverPanelTitleName');
  const idBadgeEl = document.getElementById('riverPanelIdBadge');
  if (titleEl) titleEl.innerText = p.name || '未命名河流';
  if (idBadgeEl) idBadgeEl.innerText = p.id || feat.id || 'RIV-NEW';
  const lvl = p.order || 4;
  const map = window.digitalMap || digitalMap;
  const lvlAttrs = map?.getRiverLevelAttributes ? map.getRiverLevelAttributes(lvl) : null;

  const lvlStyle = map?.riverLevelStyles ? map.riverLevelStyles[lvl] : null;
  const isCustomMode = map?.riverStyleMode === 'level_base';
  const initialWidth = (isCustomMode && p.custom_width === true && p.width !== undefined)
    ? Number(p.width)
    : (lvlStyle ? Number(lvlStyle.width) : (Number(p.width) || 2.0));
  const initialColor = (isCustomMode && p.custom_color === true && p.color)
    ? p.color
    : (lvlStyle ? lvlStyle.color : (p.color || '#38bdf8'));

  // 显隐可见性回显
  const isVis = p.visible !== false && p.custom_visible !== false;
  const elVis = document.getElementById('editRiverVisible');
  if (elVis) elVis.checked = isVis;
  const visBadge = document.getElementById('riverVisibleBadge');
  if (visBadge) {
    visBadge.innerText = isVis ? '图面可见' : '已隐藏';
    visBadge.className = isVis 
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 font-semibold';
  }

  document.getElementById('editRiverName').value = p.name || '';
  document.getElementById('editRiverId').value = p.id || feat.id || 'RIV-NEW';
  document.getElementById('editRiverOrder').value = lvl;
  document.getElementById('editRiverWidth').value = initialWidth;
  const riverValEl = document.getElementById('riverWidthVal');
  if (riverValEl) riverValEl.innerText = initialWidth.toFixed(1) + ' px';
  document.getElementById('editRiverColor').value = initialColor;

  const singlePreview = document.getElementById('preview_single_river_line');
  if (singlePreview) {
    singlePreview.style.height = `${Math.max(1, Math.min(16, initialWidth))}px`;
    singlePreview.style.backgroundColor = initialColor;
  }
  document.getElementById('editRiverLength').value = p.length_km || 0;
  document.getElementById('editRiverRiparian').value = Array.isArray(p.riparian_states) ? p.riparian_states.join('、') : (p.riparian_states || '');

  // 填入水文动力学与生态水质数据属性 (未单独设定的自动回显并继承当前级别标准属性)
  const flowRate = (p.flow_rate_m3s !== undefined) ? p.flow_rate_m3s : (lvlAttrs ? lvlAttrs.flow_rate_m3s : 25);
  const velocity = (p.velocity_ms !== undefined) ? p.velocity_ms : (lvlAttrs ? lvlAttrs.velocity_ms : 0.8);
  const salinity = (p.salinity_g_l !== undefined) ? p.salinity_g_l : (lvlAttrs ? lvlAttrs.salinity_g_l : 1.2);
  const wqGrade = p.water_quality_grade || (lvlAttrs ? lvlAttrs.water_quality : 'Ⅲ类');
  const funcType = p.function_type || (lvlAttrs ? lvlAttrs.function_type : '');

  const elFlow = document.getElementById('editRiverFlowRate');
  const elVel = document.getElementById('editRiverVelocity');
  const elSal = document.getElementById('editRiverSalinity');
  const elWq = document.getElementById('editRiverWaterQuality');
  const elFunc = document.getElementById('editRiverFunction');

  if (elFlow) elFlow.value = flowRate;
  if (elVel) elVel.value = velocity;
  if (elSal) elSal.value = salinity;
  if (elWq) elWq.value = wqGrade;
  if (elFunc) elFunc.value = funcType;

  // 渲染自定义扩展属性字段
  renderCustomFields(p);

  // 刷新节点拓扑与端点微调工具箱
  refreshRiverNodePanel(feat);

  // 初始化折线打断与修剪会话状态
  initRiverSplitSession(feat);

  // 🌊 初始化当前河段 GloFAS v4 为“待点击加载”状态（不自动拉取，由用户显式触发）
  resetGlofasRiverUI(feat, window._lastRiverClickCoord || null);
};

// 单条河流一键同步继承本级标准数据属性
function syncCurrentRiverFromLevelAttributesUI() {
  if (!currentSelectedRiver) return;
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const lvl = currentSelectedRiver.properties?.order || 4;
  const lvlAttrs = map.getRiverLevelAttributes ? map.getRiverLevelAttributes(lvl) : null;
  if (!lvlAttrs) return;

  liveUpdateRiver('flow_rate_m3s', lvlAttrs.flow_rate_m3s);
  liveUpdateRiver('velocity_ms', lvlAttrs.velocity_ms);
  liveUpdateRiver('salinity_g_l', lvlAttrs.salinity_g_l);
  liveUpdateRiver('water_quality_grade', lvlAttrs.water_quality);
  liveUpdateRiver('function_type', lvlAttrs.function_type);

  const elFlow = document.getElementById('editRiverFlowRate');
  const elVel = document.getElementById('editRiverVelocity');
  const elSal = document.getElementById('editRiverSalinity');
  const elWq = document.getElementById('editRiverWaterQuality');
  const elFunc = document.getElementById('editRiverFunction');

  if (elFlow) elFlow.value = lvlAttrs.flow_rate_m3s;
  if (elVel) elVel.value = lvlAttrs.velocity_ms;
  if (elSal) elSal.value = lvlAttrs.salinity_g_l;
  if (elWq) elWq.value = lvlAttrs.water_quality;
  if (elFunc) elFunc.value = lvlAttrs.function_type;

  showToast(`已成功将本段河流数据属性同步为【${lvlAttrs.name}】的推荐标准值！`, 'success');
}

function clearRiverSelection() {
  // 🌟 安全清理打断修剪状态（绝不盲目覆写还原已编辑保存的河流几何坐标）
  if (currentSplitState) {
    const map = window.digitalMap || digitalMap;
    if (map) {
      map.riverSplitState = null;
      map.isSplitMode = false;
    }
    currentSplitState = null;
    toggleRiverSplitMode(false);
  }
  currentSelectedRiver = null;
  currentGlofasData = null;
  currentGlofasClickCoord = null;
  ++glofasFetchSeq;
  const map = window.digitalMap || digitalMap;
  if (map) {
    map.selectedRiver = null;
    map.glofasSampleMarker = null;
    map.requestRender();
  }
  const panel = document.getElementById('riverInspectorPanel');
  if (panel) panel.classList.add('hidden');
  const emptyState = document.getElementById('riverEmptyState');
  if (emptyState) emptyState.classList.remove('hidden');
  const clearBtn = document.getElementById('riverClearBtn');
  if (clearBtn) clearBtn.classList.add('hidden');
  const badge = document.getElementById('riverEditBadge');
  if (badge) badge.innerText = '未选中';
}


// ---------- 8.4.5 🌟 河流控制节点微调、拉框多选、微线段双击删除与延伸画图前端控制器 ----------
let isNodeListExpanded = false;

// 同步节点编辑模式与属性面板开关状态
function syncNodeEditingUIState() {
  const map = window.digitalMap || digitalMap;
  const enabled = !!(map && map.enableNodeEditing);
  const btn = document.getElementById('btnToggleNodeEditing');
  const tip = document.getElementById('nodeEditingCollapsedTip');
  const body = document.getElementById('riverNodeToolBody');

  if (btn) {
    if (enabled) {
      btn.innerHTML = '<span>✅ 退出节点编辑</span>';
      btn.className = 'px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] shadow-sm transition flex items-center gap-1';
    } else {
      btn.innerHTML = '<span>✏️ 编辑曲线节点</span>';
      btn.className = 'px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] shadow-sm transition flex items-center gap-1';
    }
  }
  if (tip) {
    tip.classList.toggle('hidden', enabled);
  }
  if (body) {
    body.classList.toggle('hidden', !enabled);
  }
}

// 点击属性面板按钮，显式开启/关闭河流曲线节点圆圈编辑
window.toggleRiverNodeEditingUI = function() {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.selectedRiver) {
    if (typeof showToast === 'function') showToast('请先在地图上选中一条河流', 'warning');
    return;
  }
  const next = map.setNodeEditingEnabled(!map.enableNodeEditing);
  syncNodeEditingUIState();
  if (typeof showToast === 'function') {
    if (next) {
      showToast('📐 已显示河流节点圆圈，可拖拽节点、框选或平滑曲线', 'info');
    } else {
      showToast('✅ 已退出节点编辑并隐藏节点圆圈', 'info');
    }
  }
};

// 刷新节点控制面板的统计信息与坐标清单 (全量支持 MultiLineString 与所有子分段)
function refreshRiverNodePanel(feat) {
  const map = window.digitalMap || digitalMap;
  if (!feat || !map) return;
  syncNodeEditingUIState();

  const segs = map.getRiverSegments(feat);
  let totalCount = 0;
  segs.forEach(s => totalCount += (s.coords ? s.coords.length : 0));
  const isMulti = feat.geometry && feat.geometry.type === 'MultiLineString';

  // 1. 刷新多分段顺向缝合提示条
  const multiNotice = document.getElementById('multiLineMergeNotice');
  const multiBadge = document.getElementById('multiLineSegCountBadge');
  if (multiNotice) {
    if (isMulti && segs.length > 1) {
      multiNotice.classList.remove('hidden');
      if (multiBadge) multiBadge.innerText = `${segs.length} 个子分段`;
    } else {
      multiNotice.classList.add('hidden');
    }
  }

  // 2. 刷新顶部徽章统计
  const totalBadge = document.getElementById('nodeTotalCountBadge');
  const detailBadge = document.getElementById('nodeSubCountDetail');
  const listCountBadge = document.getElementById('nodePointsListCount');
  const listEl = document.getElementById('riverNodesCoordinateList');

  if (totalBadge) totalBadge.innerText = `${totalCount} 个点`;
  if (detailBadge) {
    if (segs.length === 1) {
      const interior = Math.max(0, totalCount - 2);
      detailBadge.innerText = `起点 1 · 内部 ${interior} · 终点 1`;
    } else {
      detailBadge.innerText = `复合 ${segs.length} 分段 · 总计 ${totalCount} 节点`;
    }
  }
  if (listCountBadge) listCountBadge.innerText = totalCount;

  // 3. 刷新微线段选中条状态
  const segBox = document.getElementById('segmentSelectionBox');
  const segLabel = document.getElementById('selectedSegmentLabel');
  if (map.selectedLineSegment) {
    if (segBox) segBox.classList.remove('hidden');
    if (segLabel) segLabel.innerText = `分段${map.selectedLineSegment.segIndex + 1}: #${map.selectedLineSegment.startIndex + 1} - #${map.selectedLineSegment.endIndex + 1}`;
  } else {
    if (segBox) segBox.classList.add('hidden');
  }

  // 4. 刷新拉框批量删除按钮状态
  updateBatchDeleteButtonState(map.selectedNodeKeys ? map.selectedNodeKeys.size : 0);

  // 5. 刷新曲线平滑撤销按键状态
  const btnSmoothUndo = document.getElementById('btnSmoothRiverUndo');
  if (btnSmoothUndo) {
    if (feat && feat._smoothBackup) {
      btnSmoothUndo.classList.remove('hidden');
    } else {
      btnSmoothUndo.classList.add('hidden');
    }
  }

  if (!listEl) return;
  listEl.innerHTML = '';

  if (totalCount === 0) {
    listEl.innerHTML = '<div class="text-slate-400 text-center py-1">暂无坐标点</div>';
    return;
  }

  // 遍历所有分段构建节点卡片
  segs.forEach(seg => {
    const coords = seg.coords;
    if (!coords || coords.length === 0) return;

    if (segs.length > 1) {
      const segHeader = document.createElement('div');
      segHeader.className = 'text-[9px] font-bold text-amber-500/90 pt-1 pb-0.5 border-b border-amber-500/20 flex items-center justify-between';
      segHeader.innerHTML = `<span>分段 #${seg.segIndex + 1}</span><span>${coords.length} 点</span>`;
      listEl.appendChild(segHeader);
    }

    coords.forEach((c, idx) => {
      const isStart = idx === 0;
      const isEnd = idx === coords.length - 1;
      const isInterior = !isStart && !isEnd;

      let badgeTag = '';
      if (isStart) {
        badgeTag = '<span class="px-1 py-0.2 rounded bg-emerald-500/20 text-emerald-500 font-bold text-[9px]">🟢 源头</span>';
      } else if (isEnd) {
        badgeTag = '<span class="px-1 py-0.2 rounded bg-rose-500/20 text-rose-500 font-bold text-[9px]">🔴 汇口</span>';
      } else {
        badgeTag = `<span class="px-1 py-0.2 rounded bg-slate-200 dark:bg-white/10 text-slate-500 dark:text-slate-400 font-bold text-[9px]">#${idx + 1}</span>`;
      }

      const item = document.createElement('div');
      item.className = 'flex items-center justify-between p-1 rounded bg-slate-50 dark:bg-slate-800/80 border border-slate-200/60 dark:border-white/5 text-[10px]';
      item.innerHTML = `
        <div class="flex items-center gap-1.5 min-w-0">
          ${badgeTag}
          <span class="text-slate-600 dark:text-slate-300 font-mono tracking-tight">[${c[0].toFixed(4)}°, ${c[1].toFixed(4)}°]</span>
        </div>
        <div class="flex items-center gap-1">
          ${isInterior ? `
            <button type="button" onclick="deleteRiverNodeAt(${seg.segIndex}, ${idx})" class="text-slate-400 hover:text-rose-500 px-1 font-bold transition" title="删除该内部拐点">🗑️</button>
          ` : `
            <span class="text-[9px] text-slate-400 px-1">端点</span>
          `}
        </div>
      `;
      listEl.appendChild(item);
    });
  });
}

// 展开/折叠节点清单
function toggleNodeListDisplay() {
  const listEl = document.getElementById('riverNodesCoordinateList');
  const btn = document.getElementById('btnToggleNodeList');
  if (!listEl || !btn) return;
  isNodeListExpanded = !isNodeListExpanded;
  if (isNodeListExpanded) {
    listEl.classList.remove('hidden');
    btn.innerText = '收起节点清单';
  } else {
    listEl.classList.add('hidden');
    btn.innerText = '展开节点清单';
  }
}

// 切换拉框多选模式
function toggleBoxSelectModeUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.toggleBoxSelectMode();
  updateBoxSelectModeButton(map.boxSelectMode);
}

function updateBoxSelectModeButton(isActive) {
  const btn = document.getElementById('btnToggleBoxSelectMode');
  const icon = document.getElementById('boxSelectBtnIcon');
  const txt = document.getElementById('boxSelectBtnTxt');
  if (!btn) return;
  if (isActive) {
    btn.className = 'px-2 py-1.5 rounded-lg bg-amber-500 text-white font-semibold text-[11px] shadow-sm flex items-center justify-center gap-1 transition';
    if (icon) icon.innerText = '✓';
    if (txt) txt.innerText = '正在框选拐点...';
  } else {
    btn.className = 'px-2 py-1.5 rounded-lg bg-slate-200/80 dark:bg-white/10 hover:bg-emerald-500/20 text-slate-700 dark:text-slate-200 text-[11px] font-semibold transition flex items-center justify-center gap-1';
    if (icon) icon.innerText = '⬚';
    if (txt) txt.innerText = '拉框框选拐点';
  }
}

function updateBatchDeleteButtonState(count) {
  const btn = document.getElementById('btnBatchDeleteNodes');
  const countTxt = document.getElementById('batchDeleteCountTxt');
  if (countTxt) countTxt.innerText = count;
  if (!btn) return;

  if (count > 0) {
    btn.disabled = false;
    btn.className = 'px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold text-[11px] shadow-md shadow-rose-500/20 transition flex items-center justify-center gap-1 cursor-pointer active:scale-95';
  } else {
    btn.disabled = true;
    btn.className = 'px-2 py-1.5 rounded-lg bg-slate-300 dark:bg-slate-700/50 text-slate-400 text-[11px] font-semibold transition flex items-center justify-center gap-1 cursor-not-allowed';
  }
}

// 执行批量删除拉框选中的拐点
function batchDeleteSelectedNodesUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const res = map.deleteSelectedNodes();
  if (res && res.success) {
    currentSplitState = null;
    if (typeof renderSplitSegmentsList === 'function') renderSplitSegmentsList([]);

    if (res.deletedEntireRiver) {
      clearRiverSelection();
      if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
      if (typeof buildRiverTableList === 'function') buildRiverTableList();
      persistRiversData('彻底删除水系要素');
    } else if (map.selectedRiver) {
      const lenInput = document.getElementById('editRiverLength');
      if (lenInput && map.selectedRiver.properties) {
        lenInput.value = map.selectedRiver.properties.length_km;
      }
      refreshRiverNodePanel(map.selectedRiver);
      persistRiversData('批量删除内部拐点');
    }
  }
}

// 裁切删除双击选中的微线段 (若为整河最后一条线段，联动彻底移除该河流)
function deleteSelectedSegmentUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const res = map.deleteSelectedSegment();
  // 🌟 立即隐藏微线段浮动操作卡片
  const segBox = document.getElementById('segmentSelectionBox');
  if (segBox) segBox.classList.add('hidden');

  if (res && res.success) {
    if (res.deletedEntireRiver) {
      clearRiverSelection();
      if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
      if (typeof buildRiverTableList === 'function') buildRiverTableList();
      persistRiversData('彻底删除河流微线段');
    } else if (map.selectedRiver) {
      const lenInput = document.getElementById('editRiverLength');
      if (lenInput && map.selectedRiver.properties) {
        lenInput.value = map.selectedRiver.properties.length_km;
      }
      refreshRiverNodePanel(map.selectedRiver);
      persistRiversData('删除微线段');
    }
  }
}

// 取消微线段选中
function cancelSelectedSegmentUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.selectedLineSegment = null;
  map.requestRender();
  const segBox = document.getElementById('segmentSelectionBox');
  if (segBox) segBox.classList.add('hidden');
}

// 一键顺向缝合复合多分段水系
function flattenRiverUI() {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) return;
  const res = map.flattenRiverToLineString(currentSelectedRiver);
  if (res.success) {
    document.getElementById('editRiverLength').value = currentSelectedRiver.properties.length_km;
    refreshRiverNodePanel(currentSelectedRiver);
    persistRiversData('顺向缝合水系');
  }
}

// ---------- 8.4 〰️ 河流水系曲线平滑与节点等距均匀重采样交互控制器 ----------
function toggleSmoothOptionsUI() {
  const panel = document.getElementById('smoothOptionsPanel');
  const arrow = document.getElementById('arrowSmoothOptions');
  if (!panel) return;
  const isHidden = panel.classList.contains('hidden');
  if (isHidden) {
    panel.classList.remove('hidden');
    if (arrow) arrow.innerText = '⚙️ 参数 ▴';
  } else {
    panel.classList.add('hidden');
    if (arrow) arrow.innerText = '⚙️ 参数 ▾';
  }
}

function onSmoothModeChanged(mode) {
  const row = document.getElementById('rowCustomSmoothSpacing');
  if (!row) return;
  if (mode === 'spacing') {
    row.classList.remove('hidden');
  } else {
    row.classList.add('hidden');
  }
}

// 执行曲线平滑（默认一键等距均匀平滑，严格等间距重构节点分布）
function smoothRiverGeometryUI(mode = 'keep') {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) {
    showToast('请先在地图中点击选中一条河流！', 'warning');
    return;
  }

  const res = map.smoothRiverFeature(currentSelectedRiver, {
    smoothLevel: 2,
    mode: mode
  });

  if (res.success) {
    // 同步更新右侧面板长度
    const lenInput = document.getElementById('editRiverLength');
    if (lenInput) lenInput.value = currentSelectedRiver.properties.length_km;

    // 刷新节点面板与撤销按钮
    refreshRiverNodePanel(currentSelectedRiver);

    // 触发自动防抖持久化保存
    persistRiversData(`平滑水系【${res.riverName}】并均匀化节点`);

    showToast(res.msg, 'success');
  } else {
    showToast(res.msg || '平滑曲线失败', 'error');
  }
}

// 执行高级自定义参数平滑
function executeAdvancedSmoothUI() {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) {
    showToast('请先在地图中点击选中一条河流！', 'warning');
    return;
  }

  const smoothLevel = parseInt(document.getElementById('selSmoothLevel')?.value || '2', 10);
  const mode = document.getElementById('selSmoothMode')?.value || 'keep';
  const spacing = parseFloat(document.getElementById('inputCustomSmoothSpacing')?.value || '1.0');

  const res = map.smoothRiverFeature(currentSelectedRiver, {
    smoothLevel: smoothLevel,
    mode: mode,
    targetSpacingKm: spacing
  });

  if (res.success) {
    const lenInput = document.getElementById('editRiverLength');
    if (lenInput) lenInput.value = currentSelectedRiver.properties.length_km;

    refreshRiverNodePanel(currentSelectedRiver);
    persistRiversData(`高级平滑水系【${res.riverName}】`);
    showToast(res.msg, 'success');
  } else {
    showToast(res.msg || '平滑曲线失败', 'error');
  }
}

// 撤销平滑，恢复原节点
function undoRiverSmoothUI() {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) return;

  const res = map.undoSmoothRiverFeature(currentSelectedRiver);
  if (res.success) {
    const lenInput = document.getElementById('editRiverLength');
    if (lenInput) lenInput.value = currentSelectedRiver.properties.length_km;

    refreshRiverNodePanel(currentSelectedRiver);
    persistRiversData('撤销水系平滑');
    showToast(res.msg, 'info');
  } else {
    showToast(res.msg || '撤销失败', 'warning');
  }
}

// 从河流端点延伸画图 (mode: 'start' | 'end')
function startExtendFromEndpoint(mode) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  if (!currentSelectedRiver) {
    showToast('请先在地图上选中一条需要延伸的河流要素！', 'warning');
    return;
  }
  map.startExtending(mode);
}

// 自定义画图：绘制全新河流
function startDrawNewRiver() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  // 展开右侧编辑器
  if (typeof AppState !== 'undefined' && !AppState.docks.right) {
    AppState.docks.right = true;
    applyDockLayout();
  }

  map.startExtending('new');
  showToast('✏️ 已激活【自定义画新水系模式】：请在遥感影像上逐个点击打点，双击或按回车完成！', 'info');
}

// 完成延伸绘制
function finishExtendDrawing() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.finishExtending();
}

// 取消延伸绘制
function cancelExtendDrawing() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.cancelExtending();
}

// 点击清单中的删除按钮删除节点
function deleteRiverNodeAt(segIndex, pointIndex) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const res = map.deleteRiverNode(segIndex, pointIndex);
  if (res.success) {
    showToast(`🗑️ 已成功删除第 ${pointIndex + 1} 号内部拐点！当前全长: ${map.selectedRiver.properties.length_km} km`, 'info');
    document.getElementById('editRiverLength').value = map.selectedRiver.properties.length_km;
    refreshRiverNodePanel(map.selectedRiver);
    persistRiversData('删除内部拐点');
  } else {
    showToast(res.msg, 'warning');
  }
}

// 注册地图引擎节点交互回调
window.onRiverNodeMoving = function(river, draggedNode) {
  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river && river.properties) {
    lenInput.value = river.properties.length_km;
  }
};

window.onRiverNodeMoved = function(river, movedNode) {
  if (!river) return;
  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river.properties) {
    lenInput.value = river.properties.length_km;
  }
  refreshRiverNodePanel(river);
  persistRiversData('拖拽微调节点');
  showToast(`📍 节点位移已更新！测地线全长校准为: ${river.properties.length_km} km`, 'info');
};

window.onRiverNodeDeleted = function(river, index, count) {
  if (!river) return;
  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river.properties) {
    lenInput.value = river.properties.length_km;
  }
  refreshRiverNodePanel(river);
  persistRiversData('删除内部拐点');
};

window.onNodesBoxSelectionChanged = function(count) {
  updateBatchDeleteButtonState(count);
};

window.onRiverSegmentSelected = function(segment) {
  const segBox = document.getElementById('segmentSelectionBox');
  const segLabel = document.getElementById('selectedSegmentLabel');
  if (segBox) segBox.classList.remove('hidden');
  if (segLabel && segment) {
    segLabel.innerText = `分段${segment.segIndex + 1}: #${segment.startIndex + 1} - #${segment.endIndex + 1}`;
  }
};

window.onRiverSegmentDeleted = function(river, meta) {
  const segBox = document.getElementById('segmentSelectionBox');
  if (segBox) segBox.classList.add('hidden');

  if (!river || (meta && meta.deletedEntireRiver)) {
    clearRiverSelection();
    if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
    if (typeof buildRiverTableList === 'function') buildRiverTableList();
    persistRiversData('彻底删除河流微线段');
    return;
  }
  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river.properties) {
    lenInput.value = river.properties.length_km;
  }
  refreshRiverNodePanel(river);
  persistRiversData('删除微线段');
};

// 🌟 单条河流彻底删除回调 (键盘 Delete 或删除按钮触发)
window.onRiverDeleted = function(riverOrId) {
  clearRiverSelection();
  if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
  if (typeof buildRiverTableList === 'function') buildRiverTableList();
  persistRiversData('彻底删除河流要素');
};

// 🌟 多条河流批量彻底删除回调
window.onRiversBulkDeleted = function(count) {
  clearRiverSelection();
  if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
  if (typeof buildRiverTableList === 'function') buildRiverTableList();
  persistRiversData(`批量彻底删除 ${count} 条河流`);
};

// 🌟 地图中央多选悬浮条【批量删除】按钮触发函数
function executeBulkDeleteRivers() {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.selectedRivers || map.selectedRivers.length === 0) {
    showToast('未选择任何待删除河流！', 'warning');
    return;
  }
  const count = map.selectedRivers.length;
  const names = map.selectedRivers.map(r => r.properties?.name || r.properties?.id).join('、');
  if (!confirm(`确认要从全流域水系中彻底删除所选的 ${count} 条河流【${names}】吗？删除后不可撤销。`)) return;

  map.removeSelectedRivers();
}

window.onRiverNodesBatchDeleted = function(river, count) {
  if (!river) return;
  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river.properties) {
    lenInput.value = river.properties.length_km;
  }
  refreshRiverNodePanel(river);
  persistRiversData('批量删除拐点');
};

window.onBoxSelectModeChanged = function(active) {
  updateBoxSelectModeButton(active);
};

window.onExtendModeStarted = function(mode, river) {
  const bar = document.getElementById('mapFloatingDrawBar');
  const title = document.getElementById('floatDrawStatusTitle');
  const countEl = document.getElementById('floatDrawNodeCount');
  const lenEl = document.getElementById('floatDrawLengthKm');

  if (bar) bar.classList.remove('hidden');

  const riverName = river?.properties?.name || '新水系';
  if (title) {
    if (mode === 'new') title.innerText = '✏️ 正在绘制全新水系：请在地图上单击打点';
    else if (mode === 'start') title.innerText = `🟢 正在从【${riverName}】源头延伸：单击追加拐点`;
    else if (mode === 'end') title.innerText = `🔴 正在从【${riverName}】汇口延伸：单击追加拐点`;
  }

  const map = window.digitalMap || digitalMap;
  const coords = map ? map.getCurrentRiverCoords(river) : [];
  if (countEl) countEl.innerText = coords ? coords.length : 0;
  if (lenEl) lenEl.innerText = river?.properties?.length_km || '0.0';
};

window.onRiverExtended = function(river, count) {
  const countEl = document.getElementById('floatDrawNodeCount');
  const lenEl = document.getElementById('floatDrawLengthKm');
  if (countEl) countEl.innerText = count;
  if (lenEl && river?.properties) lenEl.innerText = river.properties.length_km;

  const lenInput = document.getElementById('editRiverLength');
  if (lenInput && river?.properties) lenInput.value = river.properties.length_km;

  refreshRiverNodePanel(river);
};

window.onExtendModeFinished = function(river) {
  const bar = document.getElementById('mapFloatingDrawBar');
  if (bar) bar.classList.add('hidden');
  if (river) {
    routeRiverToRightPanel(river);
    persistRiversData('延伸绘制水系');
  }
};

window.onExtendModeCancelled = function() {
  const bar = document.getElementById('mapFloatingDrawBar');
  if (bar) bar.classList.add('hidden');
};

// ---------- 8.5 河流折线打断与子线段修剪删除前端控制器 ----------
let currentSplitState = null;

// 初始化/更新当前河流的打断分段列表
function initRiverSplitSession(feat) {
  const map = window.digitalMap || digitalMap;
  if (!map || !feat) return;

  currentSplitState = map.startRiverSplitSession(feat);
  renderSplitSegmentsList(currentSplitState ? currentSplitState.segments : []);
}

// 开启/关闭点击打断吸附模式
function toggleRiverSplitMode(forceState) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  if (!currentSelectedRiver) {
    showToast('请先在地图上点击选中一条需要编辑的水系线段！', 'warning');
    return;
  }

  const willBeActive = forceState !== undefined ? forceState : !map.isSplitMode;
  if (willBeActive) {
    map.enterSplitMode();
    document.getElementById('splitModeBtnTxt').innerText = '正在吸附 (点击打断)';
    document.getElementById('btnToggleSplitMode').className = 'px-2 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] shadow-sm flex items-center justify-center gap-1 transition';
    document.getElementById('splitModeFloatBanner').classList.remove('hidden');
    showToast('✂️ 打断模式已开启！请在选中的河流线上点击任意位置插入间断点', 'info');
  } else {
    map.exitSplitMode();
    document.getElementById('splitModeBtnTxt').innerText = '在地图上加间断点';
    document.getElementById('btnToggleSplitMode').className = 'px-2 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] shadow-sm flex items-center justify-center gap-1 transition';
    document.getElementById('splitModeFloatBanner').classList.add('hidden');
  }
}

window.onRiverSplitModeChanged = function(isActive) {
  if (!isActive) {
    const btnTxt = document.getElementById('splitModeBtnTxt');
    const btn = document.getElementById('btnToggleSplitMode');
    const banner = document.getElementById('splitModeFloatBanner');
    if (btnTxt) btnTxt.innerText = '在地图上加间断点';
    if (btn) btn.className = 'px-2 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-semibold text-[11px] shadow-sm flex items-center justify-center gap-1 transition';
    if (banner) banner.classList.add('hidden');
  }
};

// 50% 中点快捷打断
function splitRiverAtHalfRatio() {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) {
    showToast('请先选中一条河流！', 'warning');
    return;
  }
  const res = map.addBreakPointAtRatio(0.5);
  if (res) {
    currentSplitState = map.riverSplitState;
    renderSplitSegmentsList(currentSplitState.segments);
    showToast('✂️ 成功在河流中点处插入间断点，已切分为 2 个子河段！', 'success');
  } else {
    showToast('中点打断失败，请检查线段坐标点数是否充足。', 'error');
  }
}

// 地图点击打断后的实时回调
window.onRiverSplitUpdated = function(splitState) {
  currentSplitState = splitState;
  renderSplitSegmentsList(splitState.segments);
  showToast(`✂️ 成功添加间断点！当前已切分为 ${splitState.segments.length} 个子河段`, 'success');
};

// 渲染分段列表 (严格落实“不可全部删除”保护)
function renderSplitSegmentsList(segments) {
  const listEl = document.getElementById('splitSegmentsList');
  const badgeEl = document.getElementById('splitSegCountBadge');
  const statusTipEl = document.getElementById('splitStatusTip');
  const footerEl = document.getElementById('splitActionFooter');
  if (!listEl) return;

  const count = segments ? segments.length : 0;
  if (badgeEl) badgeEl.innerText = count + ' 段';

  if (count > 1) {
    if (statusTipEl) {
      statusTipEl.innerText = `已打断为 ${count} 个子段`;
      statusTipEl.className = 'text-[9px] text-blue-500 font-semibold';
    }
    if (footerEl) footerEl.classList.remove('hidden');
  } else {
    if (statusTipEl) {
      statusTipEl.innerText = '连续完整 (未打断)';
      statusTipEl.className = 'text-[9px] text-slate-400';
    }
    if (footerEl) footerEl.classList.add('hidden');
  }

  listEl.innerHTML = '';
  if (!segments || !segments.length) {
    listEl.innerHTML = '<div class="text-[10px] text-slate-400 py-1 text-center">暂无分段</div>';
    return;
  }

  segments.forEach((seg, idx) => {
    const item = document.createElement('div');
    item.className = 'p-1.5 rounded-lg bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-white/5 flex items-center justify-between gap-1 text-[11px] transition';

    // 🛑 核心红线逻辑：如果只剩 1 段，禁用删除按钮，防止全部删除！
    const isDeleteDisabled = segments.length <= 1;

    item.innerHTML = `
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold text-white shrink-0 shadow-sm" style="background:${seg.color || '#38bdf8'}">${idx + 1}</span>
        <div class="min-w-0">
          <span class="font-bold text-slate-800 dark:text-slate-100 truncate">${seg.name}</span>
          <span class="text-[10px] text-slate-400 font-mono ml-1">${seg.length_km} km</span>
          <span class="text-[9px] text-slate-400 font-mono">(${seg.coords.length}点)</span>
        </div>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="locateSegmentCoords(${idx})" class="p-1 rounded hover:bg-blue-500/10 text-blue-500 text-[10px]" title="在地图上居中高亮该段">
          👁️
        </button>
        <button type="button" onclick="deleteRiverSubSegment('${seg.id}')" 
          ${isDeleteDisabled ? 'disabled title="⚠️ 核心保护：不能全部删除！水系要素必须至少保留一段有效矢量线段"' : 'title="删除此多余线段"'} 
          class="px-1.5 py-0.5 rounded text-[10px] font-medium transition flex items-center gap-0.5 ${isDeleteDisabled ? 'opacity-30 cursor-not-allowed bg-slate-200 dark:bg-slate-700 text-slate-400' : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 active:scale-95'}">
          <span>🗑️ 删除</span>
        </button>
      </div>
    `;
    listEl.appendChild(item);
  });
}

// 删除某个多余子线段 (带不可全部删除的防御逻辑)
function deleteRiverSubSegment(segId) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const res = map.deleteRiverSegment(segId);
  if (!res.success) {
    // 触发安全保护弹窗或 Toast
    showToast(res.msg, 'warning');
    return;
  }

  currentSplitState = map.riverSplitState;
  renderSplitSegmentsList(res.segments);

  // 同步更新属性表单中的测地长度
  if (currentSelectedRiver) {
    document.getElementById('editRiverLength').value = currentSelectedRiver.properties.length_km;
  }

  showToast(`🗑️ 已成功裁剪删除多余段！当前剩余 ${res.remainingCount} 段有效水系线段`, 'info');
}

// 在地图上聚焦定位某个分段
function locateSegmentCoords(idx) {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSplitState || !currentSplitState.segments[idx]) return;
  const coords = currentSplitState.segments[idx].coords;
  if (!coords.length) return;
  const mid = coords[Math.floor(coords.length / 2)];
  map.flyTo(mid[0], mid[1], Math.max(map.zoomFloat, 2.2));
}

// 确认并持久化保存修剪结果
function commitRiverSplit() {
  const map = window.digitalMap || digitalMap;
  if (!map || !currentSelectedRiver) return;

  const feat = map.commitRiverSplitSession();
  if (feat) {
    const splitCount = feat._lastSplitCount || 1;
    delete feat._lastSplitCount;
    currentSplitState = null;
    toggleRiverSplitMode(false);
    renderSplitSegmentsList([]);

    // 更新表单长度
    document.getElementById('editRiverLength').value = feat.properties.length_km;

    // 持久化保存
    persistRiversData(`拆分修剪河流【${feat.properties.name || feat.properties.id}】`);
    if (splitCount > 1) {
      showToast(`🎉 已将河流拆分为 ${splitCount} 条独立水系线段，现可分别点击各自编辑属性！`, 'success');
    } else {
      showToast(`🎉 成功保存矢量线段修剪成果！最新有效长度: ${feat.properties.length_km} km`, 'success');
    }
    buildRiverTableList();
  }
}

// 放弃修剪并恢复原貌
function cancelRiverSplit() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  map.cancelRiverSplitSession();
  currentSplitState = null;
  toggleRiverSplitMode(false);
  renderSplitSegmentsList([]);

  if (currentSelectedRiver) {
    document.getElementById('editRiverLength').value = currentSelectedRiver.properties.length_km;
  }
  showToast('已放弃修剪，已恢复原始折线几何状态。', 'info');
}

// 属性实时所见即所得动态预览 (修改属性时，地图即刻响应渲染)
function liveUpdateRiver(prop, val) {
  if (!currentSelectedRiver) return;
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const numProps = ['order', 'width', 'length_km', 'flow_rate_m3s', 'velocity_ms', 'salinity_g_l', 'eco_flow_ratio', 'loss_rate_pct'];
  if (numProps.includes(prop)) {
    val = parseFloat(val);
  }
  if (!currentSelectedRiver.properties) currentSelectedRiver.properties = {};
  currentSelectedRiver.properties[prop] = val;

  // 显式锁定该河流已拥有用户个性化设置
  if (prop === 'width') {
    currentSelectedRiver.properties.custom_width = true;
    const singlePreview = document.getElementById('preview_single_river_line');
    if (singlePreview) singlePreview.style.height = `${Math.max(1, Math.min(16, val))}px`;
  }
  if (prop === 'color') {
    currentSelectedRiver.properties.custom_color = true;
    const singlePreview = document.getElementById('preview_single_river_line');
    if (singlePreview) singlePreview.style.backgroundColor = val;
  }

  const id = currentSelectedRiver.properties.id || currentSelectedRiver.id;
  map.updateRiverProperties(id, currentSelectedRiver.properties);

  // 自动防抖增量直写服务器磁盘 (仅几百字节，防止用户微调后未手动点击保存而丢失)
  const targetProps = { ...currentSelectedRiver.properties };
  clearTimeout(window.__riverAutoPatchTimer);
  window.__riverAutoPatchTimer = setTimeout(() => {
    window.WEFEStorageService?.patchFeatureOnServer('river_network', id, targetProps);
  }, 500);
}

// 显隐可见性切换所见即所得动态预览 (修改显隐时，地图即刻响应显隐并更新拾取索引)
window.liveUpdateRiverVisibility = function(isChecked) {
  if (!currentSelectedRiver) return;
  if (!currentSelectedRiver.properties) currentSelectedRiver.properties = {};
  currentSelectedRiver.properties.visible = isChecked;
  currentSelectedRiver.properties.custom_visible = isChecked;

  const visBadge = document.getElementById('riverVisibleBadge');
  if (visBadge) {
    visBadge.innerText = isChecked ? '图面可见' : '已隐藏';
    visBadge.className = isChecked 
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-500 font-semibold';
  }

  const map = window.digitalMap || digitalMap;
  if (map) {
    const id = currentSelectedRiver.properties.id || currentSelectedRiver.id;
    map.updateRiverProperties(id, { visible: isChecked, custom_visible: isChecked });
    map.saveRiversToStorage();
    window.WEFEStorageService?.patchFeatureOnServer('river_network', id, { visible: isChecked, custom_visible: isChecked });
  }

  // 实时联动刷新左侧水系分级面板中的隐藏水系统计与恢复抽屉！
  if (typeof updateHiddenRiversUI === 'function') {
    updateHiddenRiversUI();
  }

  const riverName = currentSelectedRiver.properties?.name || currentSelectedRiver.properties?.id || '该水系';
  if (!isChecked) {
    showToast(`已隐藏【${riverName}】！如需恢复，可在左侧【水系分级样式】中点击【👁️ 恢复隐藏】随时重新显示。`, 'info');
  } else {
    showToast(`已恢复【${riverName}】图面显示！`, 'success');
  }
};

function liveUpdateRiverWidth(val) {
  const num = parseFloat(val);
  if (isNaN(num) || num <= 0) return;
  const valTxt = document.getElementById('riverWidthVal');
  if (valTxt) valTxt.innerText = num.toFixed(1) + ' px';
  const singlePreview = document.getElementById('preview_single_river_line');
  if (singlePreview) singlePreview.style.height = `${Math.max(1, Math.min(16, num))}px`;
  liveUpdateRiver('width', num);
}

function setRiverPresetColor(col) {
  document.getElementById('editRiverColor').value = col;
  const singlePreview = document.getElementById('preview_single_river_line');
  if (singlePreview) singlePreview.style.backgroundColor = col;
  liveUpdateRiver('color', col);
}

function autoComputeRiverLength() {
  if (!currentSelectedRiver) return;
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const realLen = map.calculateGeodesicLengthKm(currentSelectedRiver);
  document.getElementById('editRiverLength').value = realLen;
  liveUpdateRiver('length_km', realLen);
  showToast(`已通过 WGS84 测地线重新精密量算该河段真实长度: ${realLen} km`, 'success');
}

function centerOnCurrentRiver() {
  if (!currentSelectedRiver) return;
  const map = window.digitalMap || digitalMap;
  if (map) map.centerOnRiver(currentSelectedRiver);
}

function deleteCurrentRiver() {
  if (!currentSelectedRiver) return;
  const name = currentSelectedRiver.properties.name || currentSelectedRiver.properties.id;
  if (!confirm(`确认要从全流域水系网络中彻底删除【${name}】吗？`)) return;

  const map = window.digitalMap || digitalMap;
  if (map) {
    const id = currentSelectedRiver.properties.id || currentSelectedRiver.id;
    map.removeRiver(id);
    clearRiverSelection();
    if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
    if (typeof buildRiverTableList === 'function') buildRiverTableList();
    persistRiversData(`删除河流【${name}】`);
    showToast(`已成功移除河流【${name}】！`, 'success');
  }
}

// ---------- 8.9 🌊 ECMWF GloFAS v4 (5km) 精准断面主槽吸附 + GRDC 实测分月偏差校正原生矢量 SVG 模块 ----------
let currentGlofasData = null;
let currentGlofasUnit = 'flow';      // 'flow' (m³/s) | 'volume' (亿m³)
let currentGlofasMode = 'annual';    // 'annual' | 'monthly' | 'forecast'
let currentGlofasUseBiasCorr = true; // 是否启用 GRDC 实测分月偏差校正
let currentGlofasRefGrdc = 'auto';   // 'auto' | 'none' | 具体站号
let currentGlofasClickCoord = null;  // 当前断面精确坐标
let glofasFetchSeq = 0;

const GLOFAS_SVG_NS = 'http://www.w3.org/2000/svg';
const GLOFAS_FONT_EN = '"Times New Roman", Times, serif';
const GLOFAS_FONT_MIX = '"Times New Roman", "Songti SC", "SimSun", "STSong", "Noto Serif CJK SC", serif';
const GLOFAS_SEC_PER_YEAR_E8 = (365.25 * 86400) / 1e8;
const GLOFAS_DAYS_IN_MONTH = [31, 28.25, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function glofasSvgEl(tag, attrs = {}, text = null) {
  const el = document.createElementNS(GLOFAS_SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  if (text !== null) el.textContent = text;
  return el;
}

function glofasConvert(q, unit, mode, month1to12 = 1) {
  const v = Number(q);
  if (!isFinite(v)) return 0;
  if (unit === 'flow' || mode === 'forecast') return v;
  if (mode === 'annual') return v * GLOFAS_SEC_PER_YEAR_E8;
  const days = GLOFAS_DAYS_IN_MONTH[Math.max(0, Math.min(11, (month1to12 || 1) - 1))];
  return (v * days * 86400) / 1e8;
}

function glofasFormatNum(v) {
  if (!isFinite(v)) return '--';
  if (Math.abs(v) >= 1000) return Math.round(v).toLocaleString();
  if (Math.abs(v) >= 100) return v.toFixed(1);
  return v.toFixed(2);
}

function glofasNiceScale(rawMax, targetIntervals = 4) {
  const safeMax = Math.max(Number(rawMax) || 0, 1e-4);
  const rough = safeMax / targetIntervals;
  const mag = Math.pow(10, Math.floor(Math.log10(rough)));
  const norm = rough / mag;
  const niceNorm = norm <= 1 ? 1 : (norm <= 2 ? 2 : (norm <= 2.5 ? 2.5 : (norm <= 5 ? 5 : 10)));
  const step = niceNorm * mag;
  const maxTick = Math.ceil(safeMax / step) * step;
  const ticks = [];
  for (let v = 0; v <= maxTick + step * 1e-6; v += step) ticks.push(Number(v.toFixed(6)));
  return { maxTick, step, ticks };
}

function glofasExtractMidCoord(feat) {
  const geom = feat?.geometry;
  if (!geom || !geom.coordinates) return null;
  let line = null;
  if (geom.type === 'LineString') {
    line = geom.coordinates;
  } else if (geom.type === 'MultiLineString' && geom.coordinates.length > 0) {
    // 选取点数最多的主干线段中点
    line = geom.coordinates.reduce((a, b) => (b.length > a.length ? b : a), geom.coordinates[0]);
  }
  if (!line || !line.length) return null;
  const mid = line[Math.floor(line.length / 2)];
  return { lon: Number(mid[0]), lat: Number(mid[1]) };
}

function glofasPalette() {
  const isDark = document.documentElement.classList.contains('dark');
  if (isDark) {
    return { frame: '#CBD5E1', axisTitle: '#F1F5F9', tickText: '#E2E8F0', line: '#38BDF8', node: '#38BDF8', band: 'rgba(56, 189, 248, 0.20)' };
  }
  return { frame: '#000000', axisTitle: '#000000', tickText: '#000000', line: '#0B3BFF', node: '#0B3BFF', band: 'rgba(11, 59, 255, 0.14)' };
}

function attachGlofasHover(container, svg, points, pad, plotW, plotH, lineColor) {
  if (!points.length) return;
  const vLine = glofasSvgEl('line', {
    x1: 0, y1: pad.t, x2: 0, y2: pad.t + plotH,
    stroke: lineColor, 'stroke-width': 0.9, 'stroke-dasharray': '3,2',
    opacity: 0, 'pointer-events': 'none'
  });
  const dot = glofasSvgEl('circle', {
    cx: 0, cy: 0, r: 4.2, fill: lineColor, stroke: '#FFFFFF', 'stroke-width': 1.5,
    opacity: 0, 'pointer-events': 'none'
  });
  svg.appendChild(vLine);
  svg.appendChild(dot);

  const tip = document.createElement('div');
  tip.className = 'hidden pointer-events-none absolute z-20 px-2 py-1 rounded-md shadow-lg border text-[10px] whitespace-nowrap leading-tight bg-slate-900/95 text-white border-white/15';
  tip.style.fontFamily = GLOFAS_FONT_MIX;
  container.appendChild(tip);

  const hit = glofasSvgEl('rect', {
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

    const tipW = tip.offsetWidth || 105;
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

function refreshGlofasRiverChart() {
  const container = document.getElementById('glofasRiverChart');
  if (!container || !currentGlofasData) return;

  const activeCls = 'px-1.5 py-0.5 rounded font-bold bg-blue-600 text-white transition';
  const idleCls = 'px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 hover:bg-blue-500/20 transition';
  const setCls = (id, on) => { const el = document.getElementById(id); if (el) el.className = on ? activeCls : idleCls; };
  setCls('btnGlofasUnitFlow', currentGlofasUnit === 'flow');
  setCls('btnGlofasUnitVol', currentGlofasUnit === 'volume');
  setCls('btnGlofasModeAnnual', currentGlofasMode === 'annual');
  setCls('btnGlofasModeMonthly', currentGlofasMode === 'monthly');
  setCls('btnGlofasModeForecast', currentGlofasMode === 'forecast');

  const d = currentGlofasData;
  const bc = d.bias_correction && d.bias_correction.enabled ? d.bias_correction : null;
  const useCorr = !!(bc && currentGlofasUseBiasCorr);
  const effUnit = currentGlofasMode === 'forecast' ? 'flow' : currentGlofasUnit;
  const unitLabel = effUnit === 'volume' ? '亿m³' : 'm³/s';
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };

  // 更新位置定位卡片（点击坐标 + 主槽吸附网格 + 偏移距离）
  const cLat = isFinite(d.click_lat) ? Number(d.click_lat).toFixed(3) : '--';
  const cLon = isFinite(d.click_lon) ? Number(d.click_lon).toFixed(3) : '--';
  const gLat = isFinite(d.grid_lat) ? Number(d.grid_lat).toFixed(3) : '--';
  const gLon = isFinite(d.grid_lon) ? Number(d.grid_lon).toFixed(3) : '--';
  setTxt('glofasClickCoordTxt', `${cLat}°N, ${cLon}°E`);
  setTxt('glofasSnapCoordTxt', `${gLat}°N, ${gLon}°E${d.elevation_m != null ? ` (高程 ${Math.round(d.elevation_m)}m)` : ''}`);
  setTxt('glofasSnapDistBadge', d.snap_offset_km > 0 ? `主槽吸附 ${d.snap_offset_km}km` : '像元正中');

  // 同步地图上的断面吸附点与参考水文站连线标记
  const map = window.digitalMap || (typeof digitalMap !== 'undefined' ? digitalMap : null);
  if (map) {
    map.glofasSampleMarker = {
      clickLat: Number(d.click_lat),
      clickLon: Number(d.click_lon),
      gridLat: Number(d.grid_lat),
      gridLon: Number(d.grid_lon),
      snapOffsetKm: Number(d.snap_offset_km || 0),
      showRefLink: !!useCorr,
      refLat: bc ? Number(bc.ref_lat) : NaN,
      refLon: bc ? Number(bc.ref_lon) : NaN,
      refDistKm: bc ? bc.ref_dist_km : null,
      refName: bc ? (bc.ref_name_zh || bc.ref_name || bc.ref_grdc_no) : ''
    };
    map.requestRender();
  }

  // 更新 GRDC 偏差校正信息条、用户自选参考站下拉框与透明 NSE / R² / PBIAS 对比
  const biasBar = document.getElementById('glofasBiasBar');
  if (biasBar) {
    biasBar.classList.remove('hidden');
    const chk = document.getElementById('chkGlofasBiasCorr');
    if (chk) chk.checked = currentGlofasUseBiasCorr;

    const sel = document.getElementById('glofasRefStationSelect');
    const cands = Array.isArray(d.candidate_refs) ? d.candidate_refs : [];
    if (sel) {
      sel.innerHTML = '';
      const optAuto = document.createElement('option');
      optAuto.value = 'auto';
      optAuto.textContent = `自动最近同量级站 (≤${d.max_auto_radius_km || 80}km)`;
      sel.appendChild(optAuto);

      cands.forEach((c) => {
        const opt = document.createElement('option');
        opt.value = c.grdc_no;
        const labelName = c.name_zh ? `${c.name_zh}` : c.name;
        const riverTag = c.same_river ? '·同河' : '';
        const magTag = c.same_magnitude ? '' : '·跨量级';
        opt.textContent = `${labelName} (${c.dist_km}km · ${c.mean_q}m³/s${riverTag}${magTag})`;
        sel.appendChild(opt);
      });

      const optNone = document.createElement('option');
      optNone.value = 'none';
      optNone.textContent = '停用参考站 (仅原始 GloFAS)';
      sel.appendChild(optNone);

      const hasCur = Array.from(sel.options).some((o) => o.value === currentGlofasRefGrdc);
      sel.value = hasCur ? currentGlofasRefGrdc : 'auto';
    }

    if (bc) {
      const refLabel = bc.ref_name_zh ? `${bc.ref_name_zh} (${bc.ref_dist_km}km)` : `#${bc.ref_grdc_no} (${bc.ref_dist_km}km)`;
      const modeTag = bc.mode === 'manual' ? '自选' : '自动';
      setTxt('glofasRefStationBadge', `${modeTag}: ${refLabel}`);
      const mRaw = bc.metrics_raw || {};
      const mCor = bc.metrics_corrected || {};
      const fmtM = (v, suffix = '') => (v === null || v === undefined ? '--' : `${v}${suffix}`);
      setTxt(
        'glofasMetricsLine',
        `重叠${bc.overlap_span}: PBIAS ${fmtM(mRaw.pbias, '%')}→${fmtM(mCor.pbias, '%')} · NSE ${fmtM(mRaw.nse)}→${fmtM(mCor.nse)} · R²=${fmtM(mCor.r2)}`
      );
    } else {
      setTxt('glofasRefStationBadge', currentGlofasRefGrdc === 'none' ? '已停用' : '无≤80km自动站');
      setTxt(
        'glofasMetricsLine',
        currentGlofasRefGrdc === 'none'
          ? '已切换为未校正原始 GloFAS 序列。'
          : (cands.length > 0
              ? `80km 内无同量级自动参考站（160km 内有 ${cands.length} 个候选站，可从上方下拉框自选）。`
              : '160km 内暂无带 1984+ 重叠实测数据的参考站，保持原始 GloFAS 数据。')
      );
    }
  }

  const activeMeanQ = useCorr ? bc.corr_mean_q : d.mean_q;
  const activeTrend = useCorr ? bc.corr_trend_per_decade : d.trend_per_decade;
  const meanVal = effUnit === 'volume' ? (activeMeanQ * GLOFAS_SEC_PER_YEAR_E8) : activeMeanQ;
  const meanUnit = effUnit === 'volume' ? '亿m³/a' : 'm³/s';
  setTxt('glofasMeanQ', `${glofasFormatNum(meanVal)} ${meanUnit}${useCorr ? ' (已校正)' : ''}`);
  const trVal = effUnit === 'volume' ? (activeTrend * GLOFAS_SEC_PER_YEAR_E8) : activeTrend;
  setTxt('glofasTrendBadge', `${trVal >= 0 ? '+' : ''}${trVal.toFixed(2)} ${unitLabel}·10a⁻¹`);
  const snapTxt = d.snap_offset_km > 0 ? ` · 主槽吸附${d.snap_offset_km}km` : '';
  setTxt('glofasGridInfo', `断面 ${Number(d.grid_lat).toFixed(2)}°N, ${Number(d.grid_lon).toFixed(2)}°E${snapTxt}`);

  let series = [];
  let yAxisTitle = '';
  let chartTitle = '';
  if (currentGlofasMode === 'annual') {
    series = (d.annual_series || []).map((r) => {
      const rawV = glofasConvert(r.obs_q, effUnit, 'annual', 1);
      const corV = r.corr_q != null ? glofasConvert(r.corr_q, effUnit, 'annual', 1) : rawV;
      const refV = r.ref_obs_q != null ? glofasConvert(r.ref_obs_q, effUnit, 'annual', 1) : null;
      return {
        xVal: r.year, label: String(r.year), rawQ: r.obs_q, rawVal: rawV,
        val: useCorr ? corV : rawV, refVal: useCorr ? refV : null,
        tipTitle: `${r.year} 年`
      };
    });
    yAxisTitle = effUnit === 'volume' ? '年径流量（亿m³）' : '年均流量（m³/s）';
    chartTitle = `🌊 GloFAS v4 ${useCorr ? '实测校正' : '原始'}年径流 (${unitLabel})`;
  } else if (currentGlofasMode === 'monthly') {
    series = (d.monthly_recent || []).map((r, i) => {
      const rawV = glofasConvert(r.q, effUnit, 'monthly', r.month);
      const corV = r.corr_q != null ? glofasConvert(r.corr_q, effUnit, 'monthly', r.month) : rawV;
      return {
        xVal: i, label: r.date, rawQ: r.q, rawVal: rawV,
        val: useCorr ? corV : rawV, refVal: null,
        tipTitle: r.date
      };
    });
    yAxisTitle = effUnit === 'volume' ? '月径流量（亿m³）' : '月均流量（m³/s）';
    chartTitle = `🌊 GloFAS v4 ${useCorr ? '实测校正' : '原始'}月度径流 (${unitLabel})`;
  } else {
    series = (d.forecast_series || []).map((r, i) => ({
      xVal: i, label: r.date, rawQ: r.q, rawVal: r.q,
      val: (useCorr && r.corr_q != null) ? r.corr_q : r.q,
      p25: (useCorr && r.corr_p25 != null) ? r.corr_p25 : r.p25,
      p75: (useCorr && r.corr_p75 != null) ? r.corr_p75 : r.p75,
      refVal: null,
      tipTitle: `${r.date} 预报`
    }));
    yAxisTitle = '预报流量（m³/s）';
    chartTitle = `🌊 GloFAS v4 ${useCorr ? '实测校正' : '原始'}未来90天预报 (m³/s)`;
  }
  setTxt('glofasChartTitle', chartTitle);

  container.innerHTML = '';
  if (!series.length) {
    container.innerHTML = '<div class="w-full h-full flex items-center justify-center text-[11px] text-slate-400">该河段暂无 GloFAS 网格数据</div>';
    return;
  }

  const allY = series.map((s) => s.val);
  if (useCorr) {
    series.forEach((s) => {
      allY.push(s.rawVal);
      if (s.refVal != null) allY.push(s.refVal);
    });
  }
  if (currentGlofasMode === 'forecast') {
    series.forEach((s) => { if (s.p75 != null) allY.push(s.p75); });
  }
  const maxObs = Math.max(...series.map((s) => s.val));
  const minObs = Math.min(...series.map((s) => s.val));
  setTxt('glofasMaxMin', `峰 ${glofasFormatNum(maxObs)} / 谷 ${glofasFormatNum(minObs)} ${unitLabel}`);

  const w = container.clientWidth || 320;
  const h = container.clientHeight || 144;
  const pal = glofasPalette();
  const pad = { l: 54, r: 10, t: 10, b: 22 };
  const plotW = Math.max(40, w - pad.l - pad.r);
  const plotH = Math.max(40, h - pad.t - pad.b);

  const svg = glofasSvgEl('svg', {
    xmlns: GLOFAS_SVG_NS, width: w, height: h, viewBox: `0 0 ${w} ${h}`,
    class: 'w-full h-full block overflow-visible'
  });

  // 1. 纵轴轴题 (中文宋体 + 英文数字 Times New Roman)
  const yMid = pad.t + plotH / 2;
  svg.appendChild(glofasSvgEl('text', {
    x: 13, y: yMid, transform: `rotate(-90 13 ${yMid})`,
    'text-anchor': 'middle', 'dominant-baseline': 'middle',
    fill: pal.axisTitle, 'font-size': '10.5', 'font-family': GLOFAS_FONT_MIX
  }, yAxisTitle));

  // 2. Y 轴整洁刻度与朝内短刻度
  const yScale = glofasNiceScale(Math.max(...allY, 0.1) * 1.08, 4);
  const toY = (v) => pad.t + plotH - (v / yScale.maxTick) * plotH;
  yScale.ticks.forEach((v) => {
    const y = Math.round(toY(v)) + 0.5;
    if (v > 0 && v < yScale.maxTick) {
      svg.appendChild(glofasSvgEl('line', { x1: pad.l + 0.5, y1: y, x2: pad.l + 4.5, y2: y, stroke: pal.frame, 'stroke-width': 1 }));
    }
    const lbl = Math.abs(v) < 1e-9 ? '0' : (yScale.step >= 1 ? String(Math.round(v)) : (yScale.step >= 0.1 ? v.toFixed(1) : v.toFixed(2)));
    svg.appendChild(glofasSvgEl('text', {
      x: pad.l - 5, y, 'text-anchor': 'end', 'dominant-baseline': 'middle',
      fill: pal.tickText, 'font-size': '10', 'font-family': GLOFAS_FONT_EN
    }, lbl));
  });

  // 3. X 轴刻度
  let toX;
  const xTicks = [];
  if (currentGlofasMode === 'annual' && series.length > 1) {
    const minY = Math.min(...series.map((s) => s.xVal));
    const maxY = Math.max(...series.map((s) => s.xVal));
    const span = Math.max(1, maxY - minY);
    const xMin = minY - span * 0.03, xMax = maxY + span * 0.03;
    toX = (s) => pad.l + ((s.xVal - xMin) / (xMax - xMin)) * plotW;
    const step = [5, 10, 20].find((st) => span / st <= 5) || 10;
    for (let yr = Math.ceil(minY / step) * step; yr <= maxY; yr += step) {
      xTicks.push({ x: pad.l + ((yr - xMin) / (xMax - xMin)) * plotW, label: String(yr) });
    }
  } else {
    toX = (_s, idx) => pad.l + (series.length > 1 ? (idx / (series.length - 1)) * plotW : plotW / 2);
    [0, Math.floor(series.length / 2), series.length - 1].forEach((idx) => {
      if (series[idx]) xTicks.push({ x: toX(series[idx], idx), label: series[idx].label });
    });
  }
  xTicks.forEach((tk) => {
    const xx = Math.round(tk.x) + 0.5;
    svg.appendChild(glofasSvgEl('line', { x1: xx, y1: pad.t + plotH + 0.5, x2: xx, y2: pad.t + plotH - 3.5, stroke: pal.frame, 'stroke-width': 1 }));
    svg.appendChild(glofasSvgEl('text', {
      x: tk.x, y: pad.t + plotH + 13, 'text-anchor': 'middle',
      fill: pal.tickText, 'font-size': '10', 'font-family': GLOFAS_FONT_EN
    }, tk.label));
  });

  // 4. 预报模式绘制 25%–75% 集合预报不确定性区间带
  if (currentGlofasMode === 'forecast') {
    const upper = [], lower = [];
    series.forEach((s, idx) => {
      if (s.p25 != null && s.p75 != null) {
        const x = toX(s, idx).toFixed(2);
        upper.push(`${x},${toY(s.p75).toFixed(2)}`);
        lower.unshift(`${x},${toY(s.p25).toFixed(2)}`);
      }
    });
    if (upper.length > 2) {
      svg.appendChild(glofasSvgEl('polygon', { points: [...upper, ...lower].join(' '), fill: pal.band }));
    }
  }

  // 5. 若启用实测偏差校正，先用浅灰细虚线叠加原始 GloFAS 模拟曲线作对照
  if (useCorr) {
    const rawPoly = series.map((s, idx) => `${toX(s, idx).toFixed(2)},${toY(s.rawVal).toFixed(2)}`).join(' ');
    svg.appendChild(glofasSvgEl('polyline', {
      points: rawPoly, fill: 'none', stroke: '#94A3B8', 'stroke-width': 1.0,
      'stroke-dasharray': '3,2', opacity: 0.75
    }));
  }

  // 6. 主矢量折线与实心点
  const pts = series.map((s, idx) => {
    const rawLine = useCorr ? `<div class="text-[9px] text-slate-300">原始 GloFAS: ${glofasFormatNum(s.rawVal)} ${unitLabel}</div>` : '';
    const refLine = s.refVal != null ? `<div class="text-[9px] text-rose-300">GRDC 实测: ${glofasFormatNum(s.refVal)} ${unitLabel}</div>` : '';
    const fcstLine = (s.p25 != null && s.p75 != null) ? `<div class="text-[9px] text-slate-300">P25–P75: ${glofasFormatNum(s.p25)}–${glofasFormatNum(s.p75)}</div>` : '';
    return {
      x: toX(s, idx),
      y: toY(s.val),
      refY: s.refVal != null ? toY(s.refVal) : null,
      tooltipHtml: `<div class="font-bold text-cyan-300">${s.tipTitle}</div><div>${useCorr ? '校正值' : 'GloFAS'}: ${glofasFormatNum(s.val)} ${unitLabel}</div>${rawLine}${refLine}${fcstLine}`
    };
  });
  svg.appendChild(glofasSvgEl('polyline', {
    points: pts.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' '),
    fill: 'none', stroke: pal.line, 'stroke-width': 1.4, 'stroke-linejoin': 'round'
  }));
  if (currentGlofasMode === 'annual') {
    pts.forEach((p) => {
      svg.appendChild(glofasSvgEl('circle', { cx: p.x.toFixed(2), cy: p.y.toFixed(2), r: 2.2, fill: pal.node }));
      // 叠加参考 GRDC 站重叠期实测点（红橙色实心小点，直观可见校正贴合度）
      if (p.refY != null) {
        svg.appendChild(glofasSvgEl('circle', { cx: p.x.toFixed(2), cy: p.refY.toFixed(2), r: 2.0, fill: '#E11D48', opacity: 0.85 }));
      }
    });
  }

  // 7. 四边封闭纯黑细框压顶
  svg.appendChild(glofasSvgEl('rect', {
    x: pad.l + 0.5, y: pad.t + 0.5, width: plotW, height: plotH,
    fill: 'none', stroke: pal.frame, 'stroke-width': 1.1, 'pointer-events': 'none'
  }));

  container.appendChild(svg);
  attachGlofasHover(container, svg, pts, pad, plotW, plotH, pal.line);
}
window.refreshGlofasRiverChart = refreshGlofasRiverChart;

window.switchGlofasUnit = function(u) { currentGlofasUnit = u; refreshGlofasRiverChart(); };
window.switchGlofasMode = function(m) { currentGlofasMode = m; refreshGlofasRiverChart(); };
window.toggleGlofasBiasCorrection = function(checked) { currentGlofasUseBiasCorr = !!checked; refreshGlofasRiverChart(); };

window.onGlofasRefStationChange = function(refVal) {
  currentGlofasRefGrdc = refVal || 'auto';
  if (currentGlofasRefGrdc !== 'none') {
    currentGlofasUseBiasCorr = true;
  }
  if (currentSelectedRiver && currentGlofasClickCoord) {
    loadGlofasRiverTelemetry(currentSelectedRiver, currentGlofasClickCoord, currentGlofasRefGrdc);
  }
};

function resetGlofasRiverUI(feat, clickCoord = null) {
  ++glofasFetchSeq;
  currentGlofasData = null;
  currentGlofasRefGrdc = 'auto';
  const coord = (clickCoord && isFinite(clickCoord.lat) && isFinite(clickCoord.lon))
    ? clickCoord
    : glofasExtractMidCoord(feat);
  currentGlofasClickCoord = coord;

  const map = window.digitalMap || (typeof digitalMap !== 'undefined' ? digitalMap : null);
  if (map && map.glofasSampleMarker) {
    map.glofasSampleMarker = null;
    map.requestRender();
  }

  const idleBox = document.getElementById('glofasIdleBox');
  const contentWrap = document.getElementById('glofasContentWrap');
  const biasBar = document.getElementById('glofasBiasBar');
  const btn = document.getElementById('btnTriggerGlofasLoad');
  const coordTxt = document.getElementById('glofasIdleCoordTxt');
  const chartContainer = document.getElementById('glofasRiverChart');

  if (idleBox) idleBox.classList.remove('hidden');
  if (contentWrap) contentWrap.classList.add('hidden');
  if (biasBar) biasBar.classList.add('hidden');
  if (chartContainer) chartContainer.innerHTML = '';
  if (btn) btn.disabled = false;
  if (coordTxt) {
    coordTxt.innerText = coord
      ? `${coord.lat.toFixed(3)}°N, ${coord.lon.toFixed(3)}°E`
      : '--';
  }
}

window.triggerGlofasRiverLoad = function() {
  if (!currentSelectedRiver) return;
  const coord = currentGlofasClickCoord || window._lastRiverClickCoord || glofasExtractMidCoord(currentSelectedRiver);
  loadGlofasRiverTelemetry(currentSelectedRiver, coord);
};

async function loadGlofasRiverTelemetry(feat, clickCoord = null, refGrdcOverride = null) {
  const idleBox = document.getElementById('glofasIdleBox');
  const contentWrap = document.getElementById('glofasContentWrap');
  if (idleBox) idleBox.classList.add('hidden');
  if (contentWrap) contentWrap.classList.remove('hidden');

  const container = document.getElementById('glofasRiverChart');
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.innerText = v; };
  const coord = (clickCoord && isFinite(clickCoord.lat) && isFinite(clickCoord.lon))
    ? clickCoord
    : glofasExtractMidCoord(feat);
  if (!coord) {
    if (container) container.innerHTML = '<div class="w-full h-full flex items-center justify-center text-[11px] text-slate-400">无法提取河段坐标</div>';
    return;
  }
  if (!refGrdcOverride) {
    currentGlofasRefGrdc = 'auto';
  }
  currentGlofasClickCoord = coord;
  const refParam = refGrdcOverride || currentGlofasRefGrdc || 'auto';

  const mySeq = ++glofasFetchSeq;
  const rName = feat?.properties?.name || '';
  setTxt('glofasMeanQ', '主槽吸附与校正中...');
  setTxt('glofasTrendBadge', '--');
  setTxt('glofasMaxMin', '--');
  setTxt('glofasClickCoordTxt', `${coord.lat.toFixed(3)}°N, ${coord.lon.toFixed(3)}°E`);
  setTxt('glofasSnapCoordTxt', '探测 3×3 主槽像元...');
  setTxt('glofasSnapDistBadge', '探测中');
  if (container) {
    container.innerHTML = '<div class="w-full h-full flex items-center justify-center text-[11px] text-slate-400">⏳ 正在吸附主河道像元并计算实测偏差校正...</div>';
  }
  try {
    const resp = await fetch(`/api/glofas_river?lat=${coord.lat.toFixed(4)}&lon=${coord.lon.toFixed(4)}&river=${encodeURIComponent(rName)}&snap=1&ref_grdc=${encodeURIComponent(refParam)}`);
    if (mySeq !== glofasFetchSeq) return;
    if (!resp.ok) {
      let errDetail = '';
      try {
        const errBody = await resp.json();
        errDetail = errBody?.message || '';
      } catch (_) {}
      throw new Error(errDetail ? `HTTP ${resp.status}: ${errDetail}` : `HTTP ${resp.status}`);
    }
    currentGlofasData = await resp.json();
    refreshGlofasRiverChart();
  } catch (e) {
    if (mySeq !== glofasFetchSeq) return;
    console.warn('[GloFAS] 拉取失败:', e);
    setTxt('glofasMeanQ', '暂不可用');
    const msg = String(e?.message || '');
    const isRateLimit = msg.includes('429') || msg.includes('Too Many Requests');
    const tipText = isRateLimit
      ? 'Open-Meteo 公共接口请求频次受限 (429)，请约 1 分钟后重试'
      : 'GloFAS 实时查询超时，请稍后重试';
    if (container) {
      container.innerHTML = `<div class="w-full h-full flex flex-col items-center justify-center gap-1.5 text-[11px] text-slate-400 text-center px-2"><span>${tipText}</span><button type="button" onclick="triggerGlofasRiverLoad()" class="px-2 py-0.5 rounded bg-blue-600 hover:bg-blue-500 text-white text-[10px] font-semibold">🔄 重试加载</button></div>`;
    }
  }
}

window.exportGlofasSvg = function() {
  const svg = document.querySelector('#glofasRiverChart svg');
  if (!svg || !currentGlofasData) return;
  const clone = svg.cloneNode(true);
  const w = clone.getAttribute('width') || 320, h = clone.getAttribute('height') || 144;
  clone.insertBefore(glofasSvgEl('rect', { x: 0, y: 0, width: w, height: h, fill: '#FFFFFF' }), clone.firstChild);
  clone.querySelectorAll('[pointer-events="all"]').forEach((n) => n.remove());
  const str = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
  const url = URL.createObjectURL(new Blob([str], { type: 'image/svg+xml;charset=utf-8' }));
  const rName = (currentSelectedRiver?.properties?.name || 'river').replace(/[\\/:*?"<>|\s]+/g, '_');
  const a = document.createElement('a');
  a.href = url;
  a.download = `GloFAS_v4_${rName}_${currentGlofasMode}.svg`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};

window.exportCurrentGlofasData = function() {
  if (!currentGlofasData) return;
  const d = currentGlofasData;
  const rName = currentSelectedRiver?.properties?.name || '河段';
  const lines = [
    '# ECMWF GloFAS v4 (Open-Meteo Flood API) 河段径流导出',
    `河流名称,${rName}`,
    `GloFAS 5km网格中心,${d.grid_lat}°N ${d.grid_lon}°E`,
    `数据来源,${d.source}`,
    ''
  ];
  if (d.annual_series?.length) {
    lines.push('# 一、历年年均径流 (1984-至今)');
    lines.push('年份,原始GloFAS流量(m³/s),GRDC校正后流量(m³/s),参考站GRDC实测(m³/s)');
    d.annual_series.forEach((r) => lines.push(`${r.year},${r.obs_q},${r.corr_q ?? ''},${r.ref_obs_q ?? ''}`));
    lines.push('');
  }
  if (d.forecast_series?.length) {
    lines.push('# 二、未来90天洪旱集合预报');
    lines.push('日期,原始预报(m³/s),GRDC校正预报(m³/s),校正P25(m³/s),校正P75(m³/s)');
    d.forecast_series.forEach((r) => lines.push(`${r.date},${r.q},${r.corr_q ?? ''},${r.corr_p25 ?? r.p25 ?? ''},${r.corr_p75 ?? r.p75 ?? ''}`));
  }
  const url = URL.createObjectURL(new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `GloFAS_v4_${rName.replace(/[\\/:*?"<>|\s]+/g, '_')}.csv`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  if (typeof showToast === 'function') showToast(`✅ 已导出河段 GloFAS v4 径流数据 (${a.download})`, 'success');
};

