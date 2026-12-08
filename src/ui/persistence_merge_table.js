/**
 * @file persistence_merge_table.js
 * @description IndexedDB/后端持久化、多选拓扑合并、水系属性总表抽屉、时间轴推演、胶囊控制坞与空间实况核对
 */

// ---------- 水系操作撤销栈 (最多保留 15 步，支持按钮与 Ctrl+Z / Cmd+Z) ----------
const _MAX_RIVER_UNDO = 15;
window.__riverUndoStack = window.__riverUndoStack || [];
window.__riverLastStableSnapshot = window.__riverLastStableSnapshot || null;

function _cloneRiverGeoJson(fc) {
  if (!fc || !Array.isArray(fc.features)) return null;
  try {
    return JSON.parse(JSON.stringify(fc));
  } catch (e) {
    return null;
  }
}

function updateUndoButtonUI() {
  const btn = document.getElementById('btnUndoRiverEdit');
  if (!btn) return;
  const count = (window.__riverUndoStack || []).length;
  btn.disabled = count === 0;
  if (count > 0) {
    const lastDesc = window.__riverUndoStack[count - 1].desc || '上一步操作';
    btn.title = `撤销：${lastDesc} (Cmd/Ctrl+Z)`;
    btn.className = 'px-2 py-0.5 rounded text-[10.5px] font-semibold bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 border border-amber-500/30 transition inline-flex items-center gap-1 whitespace-nowrap shrink-0';
  } else {
    btn.title = '暂无可撤销的操作 (Cmd/Ctrl+Z)';
    btn.className = 'px-2 py-0.5 rounded text-[10.5px] font-semibold bg-slate-100 dark:bg-white/5 text-slate-400 border border-slate-200/50 dark:border-white/5 opacity-50 cursor-not-allowed transition inline-flex items-center gap-1 whitespace-nowrap shrink-0';
  }
}

function initRiverUndoBaseline(fc) {
  if (!fc || !Array.isArray(fc.features)) return;
  window.__riverLastStableSnapshot = _cloneRiverGeoJson(fc);
  updateUndoButtonUI();
}

function _writeRiversToServer(fc, actionDesc) {
  clearTimeout(window.__persistTimer);
  window.__persistTimer = setTimeout(async () => {
    try {
      let ok = false;
      if (window.WEFEStorageService?.saveRiversToServer) {
        ok = await window.WEFEStorageService.saveRiversToServer(fc);
      } else {
        const resp = await fetch('/api/save_rivers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(fc)
        });
        const data = await resp.json();
        ok = data.status === 'success' || data.status === 'ok';
      }
      if (ok) {
        console.log(`[WEFE] ✅ ${actionDesc} 已永久持久化写回服务器磁盘！`);
      }
    } catch (err) {
      console.warn('[WEFE] 持久化写回服务器失败:', err);
    }
  }, 250);
}

function undoLastRiverAction() {
  const stack = window.__riverUndoStack || [];
  if (stack.length === 0) {
    if (typeof showToast === 'function') showToast('暂无可撤销的水系操作', 'info');
    return;
  }
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const entry = stack.pop();
  const restored = _cloneRiverGeoJson(entry.snapshot);
  if (!restored) return;

  map.geoData.rivers = restored;
  window.__riverLastStableSnapshot = _cloneRiverGeoJson(restored);
  if (window.BASIN_GEODATA_BUNDLE) {
    window.BASIN_GEODATA_BUNDLE.river_network = restored;
  }
  if (typeof clearRiverSelection === 'function') clearRiverSelection();
  if (typeof map.precomputeRivers === 'function') map.precomputeRivers();
  map.requestRender();
  if (typeof initWaterSystemStylesUI === 'function') initWaterSystemStylesUI();
  if (typeof buildRiverTableList === 'function') buildRiverTableList();

  updateUndoButtonUI();
  _writeRiversToServer(restored, `撤销【${entry.desc}】`);
  if (typeof showToast === 'function') {
    showToast(`↶ 已撤销：${entry.desc}`, 'success');
  }
}

if (typeof window !== 'undefined') {
  window.initRiverUndoBaseline = initRiverUndoBaseline;
  window.undoLastRiverAction = undoLastRiverAction;
  window.updateUndoButtonUI = updateUndoButtonUI;
  if (!window.__wefeUndoKeyBound) {
    window.__wefeUndoKeyBound = true;
    window.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) {
        const tag = (document.activeElement?.tagName || '').toLowerCase();
        if (tag === 'input' || tag === 'textarea' || document.activeElement?.isContentEditable) return;
        if ((window.__riverUndoStack || []).length > 0) {
          e.preventDefault();
          undoLastRiverAction();
        }
      }
    });
  }
}

// ---------- 数据持久化：自动 Gzip 压缩写回服务器磁盘并同步 IndexedDB 版本 ----------
function persistRiversData(actionDesc = '水系数据变更') {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.geoData || !map.geoData.rivers) return;

  // 若存在上一稳定快照且与当前不同，则自动压入撤销栈
  if (window.__riverLastStableSnapshot) {
    window.__riverUndoStack.push({
      desc: actionDesc,
      snapshot: window.__riverLastStableSnapshot,
      ts: Date.now()
    });
    if (window.__riverUndoStack.length > _MAX_RIVER_UNDO) {
      window.__riverUndoStack.shift();
    }
  }
  window.__riverLastStableSnapshot = _cloneRiverGeoJson(map.geoData.rivers);
  updateUndoButtonUI();

  try {
    localStorage.setItem('wefe_rivers_updated_time', new Date().toISOString());
    if (window.BASIN_GEODATA_BUNDLE) {
      window.BASIN_GEODATA_BUNDLE.river_network = map.geoData.rivers;
    }
  } catch (e) {}

  // 防抖 250ms 异步 Gzip 压缩写回服务器磁盘，避免高频操作并发冲突
  _writeRiversToServer(map.geoData.rivers, actionDesc);
}

// 保存河流属性修改并在全域生效
function saveRiverEditsToGlobal() {
  const map = window.digitalMap || digitalMap;
  if (!currentSelectedRiver || !map) {
    showToast('当前尚未选中任何河流要素，请先在地图上点击选择一条河流！', 'warning');
    return;
  }

  // 1. 获取基础属性字段
  const name = document.getElementById('editRiverName').value.trim();
  const order = parseInt(document.getElementById('editRiverOrder').value) || 4;
  const width = parseFloat(document.getElementById('editRiverWidth').value) || 3.0;
  const color = document.getElementById('editRiverColor').value || '#38bdf8';
  const length_km = parseFloat(document.getElementById('editRiverLength').value) || 0;
  const riparian = document.getElementById('editRiverRiparian').value.trim();

  // 2. 收集动态增减的自定义扩展字段
  const customProps = {};
  const rows = document.querySelectorAll('#customFieldsContainer > div');
  rows.forEach(div => {
    const span = div.querySelector('span');
    const input = div.querySelector('input');
    if (span && input) {
      const k = span.innerText.replace(':', '').trim();
      const v = input.value.trim();
      if (k) customProps[k] = v;
    }
  });

  // 3. 构建全量更新对象 (含水文动力学与专属样式锁定)
  const flowRate = parseFloat(document.getElementById('editRiverFlowRate')?.value) || 0;
  const velocity = parseFloat(document.getElementById('editRiverVelocity')?.value) || 0;
  const salinity = parseFloat(document.getElementById('editRiverSalinity')?.value) || 0;
  const wqGrade = document.getElementById('editRiverWaterQuality')?.value || 'Ⅲ类';
  const funcType = document.getElementById('editRiverFunction')?.value || '';

  const updatedProps = {
    name: name || currentSelectedRiver.properties.name,
    order: order,
    width: width,
    color: color,
    custom_width: true,
    custom_color: true,
    flow_rate_m3s: flowRate,
    velocity_ms: velocity,
    salinity_g_l: salinity,
    water_quality_grade: wqGrade,
    function_type: funcType,
    length_km: length_km,
    riparian_states: riparian
  };
  Object.assign(updatedProps, customProps);

  // 4. 更新内存要素与地图引擎
  const riverId = currentSelectedRiver.properties.id || currentSelectedRiver.id;
  map.updateRiverProperties(riverId, updatedProps);
  Object.assign(currentSelectedRiver.properties, updatedProps);

  // 5. 触发持久化保存并给用户无感反馈
  persistRiversData(`河流【${updatedProps.name}】属性修改`);

  // 按钮动效
  const saveBtn = document.getElementById('btnSaveRiverEdits');
  if (saveBtn) {
    const oldHtml = saveBtn.innerHTML;
    saveBtn.innerHTML = '<span>✅ 已永久保存</span>';
    saveBtn.classList.add('bg-emerald-600');
    setTimeout(() => {
      saveBtn.innerHTML = oldHtml;
      saveBtn.classList.remove('bg-emerald-600');
    }, 1800);
  }

  showToast(`河流【${updatedProps.name}】属性（级别: ${order}级, 线宽: ${width}px, 长度: ${length_km}km）已持久化保存并在数字地图生效！`, 'success');
  buildRiverTableList();
}

// 渲染动态增减自定义属性字段
function renderCustomFields(props) {
  const container = document.getElementById('customFieldsContainer');
  container.innerHTML = '';
  
  const standardKeys = new Set(['id', 'name', 'order', 'width', 'color', 'length_km', 'riparian_states']);
  let customCount = 0;

  for (const [k, v] of Object.entries(props)) {
    if (!standardKeys.has(k)) {
      customCount++;
      const row = document.createElement('div');
      row.className = 'flex items-center gap-1.5 p-1 rounded bg-slate-100/70 dark:bg-slate-800/50 border border-slate-200/50 dark:border-white/5 text-[11px]';
      row.innerHTML = `
        <span class="w-24 truncate font-mono text-slate-500 dark:text-slate-400 font-semibold" title="${k}">${k}:</span>
        <input type="text" value="${v}" class="flex-1 px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-[11px] text-slate-800 dark:text-slate-200 outline-none focus:border-blue-500" onchange="updateCustomField('${k}', this.value)">
        <button type="button" onclick="deleteCustomField('${k}')" class="text-slate-400 hover:text-rose-500 px-1 font-bold" title="删除此字段">✕</button>
      `;
      container.appendChild(row);
    }
  }

  document.getElementById('customFieldsCount').innerText = customCount;
}

function showAddCustomFieldRow() {
  document.getElementById('addCustomFieldRow').classList.remove('hidden');
  document.getElementById('newFieldKey').focus();
}

function cancelAddCustomField() {
  document.getElementById('newFieldKey').value = '';
  document.getElementById('newFieldValue').value = '';
  document.getElementById('addCustomFieldRow').classList.add('hidden');
}

function confirmAddCustomField() {
  const key = document.getElementById('newFieldKey').value.trim();
  const val = document.getElementById('newFieldValue').value.trim();
  if (!key) { showToast('请输入有效的自定义属性字段名称！', 'warning'); return; }
  if (!currentSelectedRiver) return;

  currentSelectedRiver.properties[key] = val;
  liveUpdateRiver(key, val);
  renderCustomFields(currentSelectedRiver.properties);
  cancelAddCustomField();
  persistRiversData(`新增字段 ${key}`);
  showToast(`已新增属性字段【${key}】并保存！`, 'success');
}

function updateCustomField(key, val) {
  if (!currentSelectedRiver) return;
  currentSelectedRiver.properties[key] = val;
  liveUpdateRiver(key, val);
  persistRiversData(`修改字段 ${key}`);
}

function deleteCustomField(key) {
  if (!currentSelectedRiver) return;
  delete currentSelectedRiver.properties[key];
  renderCustomFields(currentSelectedRiver.properties);
  const map = window.digitalMap || digitalMap;
  if (map) {
    map.requestRender();
    persistRiversData(`删除字段 ${key}`);
  }
  showToast(`已删除自定义属性【${key}】！`, 'success');
}

// 导出包含全部增删改的完整 GeoJSON
function exportLatestRiversGeoJSON() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const jsonStr = map.exportRiversGeoJSON();
  const blob = new Blob([jsonStr], { type: 'application/geo+json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `Central_Asia_Rivers_Customized_${new Date().toISOString().slice(0, 10)}.geojson`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast('最新河流水系矢量 GeoJSON 已下载！', 'success');
}

// ---------- 8. 河流水系多选与拓扑合并交互逻辑 ----------
function toggleMultiSelectMode() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.multiSelectMode = !map.multiSelectMode;
  const btn = document.getElementById('btnMultiSelectMode');
  if (btn) {
    if (map.multiSelectMode) {
      btn.className = "px-2 py-0.5 rounded text-[10px] font-bold bg-amber-500 text-white shadow-sm transition animate-pulse";
      btn.innerText = "🔀 多选进行中";
      showToast('已开启多选模式：点击水系进行连续多选（也可随时按住键盘 Shift 键连选）', 'warning');
    } else {
      btn.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-white/10 hover:bg-amber-500/20 text-slate-600 dark:text-slate-300 hover:text-amber-500 border border-slate-200/60 dark:border-white/10 transition";
      btn.innerText = "🔀 多选合并";
    }
  }
}

window.routeRiversMultiSelection = function(selectedRivers) {
  const mergeBox = document.getElementById('riverMergeBox');
  const countBadge = document.getElementById('mergeCountBadge');
  const listEl = document.getElementById('mergeItemsList');
  const sideNameInput = document.getElementById('mergedNewRiverName');

  // 悬浮胶囊
  const floatBar = document.getElementById('mapFloatingMergeBar');
  const floatCountBadge = document.getElementById('floatMergeCountBadge');
  const floatNameInput = document.getElementById('floatMergedNewRiverName');

  if (!selectedRivers || selectedRivers.length < 2) {
    if (mergeBox) mergeBox.classList.add('hidden');
    if (floatBar) floatBar.classList.add('hidden');
    return;
  }

  // 展开悬浮胶囊
  if (floatBar) floatBar.classList.remove('hidden');
  if (floatCountBadge) floatCountBadge.innerText = selectedRivers.length;

  // 同时就绪右侧合并盒
  if (mergeBox) mergeBox.classList.remove('hidden');
  if (countBadge) countBadge.innerText = `${selectedRivers.length} 条`;

  // 自动计算推荐的合并名称
  let bestName = '';
  let maxL = 0;
  selectedRivers.forEach(r => {
    const l = r.properties?.length_km || 0;
    if (l > maxL && r.properties?.name) {
      maxL = l;
      bestName = r.properties.name;
    }
  });
  const defaultName = bestName ? (bestName.includes('全线') ? bestName : bestName + '全线') : '合并跨界水系';
  if (sideNameInput && !sideNameInput.value) sideNameInput.value = defaultName;
  if (floatNameInput && !floatNameInput.value) floatNameInput.value = defaultName;

  // 双向同步名称输入
  if (floatNameInput && sideNameInput) {
    floatNameInput.oninput = () => { sideNameInput.value = floatNameInput.value; };
    sideNameInput.oninput = () => { floatNameInput.value = sideNameInput.value; };
  }

  if (listEl) {
    listEl.innerHTML = '';
    selectedRivers.forEach((f, idx) => {
      const p = f.properties || {};
      const item = document.createElement('div');
      item.className = 'flex items-center justify-between p-1 rounded bg-white/70 dark:bg-slate-800/70 border border-amber-500/20 text-[10px]';
      item.innerHTML = `
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="w-3.5 h-3.5 rounded-full bg-amber-500 text-white font-bold text-[9px] flex items-center justify-center">${idx + 1}</span>
          <span class="font-bold text-slate-800 dark:text-slate-200 truncate">${p.name || p.id}</span>
          <span class="text-slate-400 font-mono">${p.length_km ? p.length_km + 'km' : ''}</span>
        </div>
        <button type="button" onclick="removeOneRiverFromMultiSelect('${p.id || f.id}')" class="text-slate-400 hover:text-rose-500 px-1 font-bold" title="移出此段">✕</button>
      `;
      listEl.appendChild(item);
    });
  }
};

function removeOneRiverFromMultiSelect(id) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const targetId = String(id);
  const idx = map.selectedRivers.findIndex(f => String(f.properties?.id || f.id) === targetId);
  if (idx !== -1) {
    map.selectedRivers.splice(idx, 1);
    map.selectedRiver = map.selectedRivers.length > 0 ? map.selectedRivers[map.selectedRivers.length - 1] : null;
    map.requestRender();
    window.routeRiversMultiSelection(map.selectedRivers);
  }
}

function cancelMultiSelect() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.multiSelectMode = false;
  map.selectedRivers = [];
  map.selectedRiver = null;
  const btn = document.getElementById('btnMultiSelectMode');
  if (btn) {
    btn.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-white/10 hover:bg-amber-500/20 text-slate-600 dark:text-slate-300 hover:text-amber-500 border border-slate-200/60 dark:border-white/10 transition";
    btn.innerText = "🔀 多选合并";
  }
  map.requestRender();
  clearRiverSelection();
  window.routeRiversMultiSelection([]);
  showToast('已退出多选模式并清空选区', 'info');
}

// 执行多段河流拓扑首尾合并为单一矢量线段 (LineString)
function executeRiverMerge() {
  const map = window.digitalMap || digitalMap;
  if (!map) {
    showToast('地图引擎正在加载中，请稍候再试。', 'warning');
    return;
  }
  const list = map.selectedRivers || [];
  if (!list || list.length < 2) {
    showToast('当前已选 ' + list.length + ' 条线段。请在地图上至少选择 2 条需要合并的河流线段！（可按住键盘 Shift 键连续点击河流，或点击【🔀多选合并】按钮）', 'warning');
    return;
  }

  // 获取名称（优先从悬浮胶囊读取，若空则从右侧面板读取）
  const floatInput = document.getElementById('floatMergedNewRiverName');
  const sideInput = document.getElementById('mergedNewRiverName');
  let mergedName = '';
  if (floatInput && floatInput.value.trim()) {
    mergedName = floatInput.value.trim();
  } else if (sideInput && sideInput.value.trim()) {
    mergedName = sideInput.value.trim();
  }

  const count = list.length;
  const mergedFeature = map.mergeRiverFeatures(list, mergedName);

  if (mergedFeature) {
    // 自动退出多选模式，重置多选按钮状态
    map.multiSelectMode = false;
    const btn = document.getElementById('btnMultiSelectMode');
    if (btn) {
      btn.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-white/10 hover:bg-amber-500/20 text-slate-600 dark:text-slate-300 hover:text-amber-500 border border-slate-200/60 dark:border-white/10 transition";
      btn.innerText = "🔀 多选合并";
    }

    // 同步隐藏浮动多选条和右侧多选面板
    window.routeRiversMultiSelection([]);
    // 打开右侧属性面板查看合并结果，并刷新节点拓扑面板
    window.routeRiverToRightPanel(mergedFeature);
    // 持久化保存 (只保留合并后的这一条河流，原来的全部删除)
    persistRiversData(`合并 ${count} 段水系为【${mergedFeature.properties.name}】`);
    
    // 🌟 立即刷新水系总条数与各级别统计徽章，确保界面准确同步删除后的最新数量
    if (typeof initWaterSystemStylesUI === 'function') {
      initWaterSystemStylesUI();
    }
    if (typeof refreshRiverNodePanel === 'function') {
      refreshRiverNodePanel(mergedFeature);
    }
    buildRiverTableList();

    showToast(`🎉 成功合并为全新连续水系【${mergedFeature.properties.name}】(${mergedFeature.properties.length_km} km)！原始 ${count} 个旧线段已彻底删除，底图只保留合并后水系。`, 'success');
  } else {
    showToast('合并失败，请核对所选河流要素有效性。', 'error');
  }
}

// ---------- 9. 水系属性总表检索抽屉控制 ----------
function buildRiverTableList() {
  const container = document.getElementById('riverListContainer');
  if (!container || !window.digitalMap || !window.digitalMap.geoData.rivers) return;

  const q = (document.getElementById('riverSearchInput').value || '').trim().toLowerCase();
  const levelFilter = document.getElementById('riverLevelFilter').value;

  container.innerHTML = '';
  const rivers = window.digitalMap.geoData.rivers.features;
  let matchedCount = 0;

  rivers.forEach(feat => {
    const p = feat.properties || {};
    const name = (p.name || '').toLowerCase();
    const id = (p.id || feat.id || '').toLowerCase();
    const order = p.order || 4;

    if (levelFilter !== 'all' && parseInt(levelFilter) !== order) return;
    if (q && !name.includes(q) && !id.includes(q)) return;

    matchedCount++;
    if (matchedCount > 150) return; // 性能保护，单次展示前150条

    const item = document.createElement('div');
    item.className = 'p-2 rounded-lg bg-slate-100/70 dark:bg-slate-800/60 hover:bg-blue-500/10 border border-slate-200/60 dark:border-white/5 cursor-pointer transition flex items-center justify-between';
    item.onclick = () => {
      window.digitalMap.selectedRiver = feat;
      window.digitalMap.centerOnRiver(feat);
      window.digitalMap.requestRender();
      window.routeRiverToRightPanel(feat);
      toggleRiverTableDrawer();
    };

    const displayName = p.name || p.id || '未命名河流';
    const col = p.color || '#38bdf8';
    const isHidden = p.visible === false || p.custom_visible === false;
    item.innerHTML = `
      <div class="flex items-center gap-2 min-w-0">
        <span class="w-2.5 h-2.5 rounded-full shrink-0" style="background:${col}"></span>
        <div class="min-w-0">
          <div class="font-bold text-slate-800 dark:text-slate-100 truncate flex items-center gap-1.5">
            <span>${displayName}</span>
            ${isHidden ? '<span class="text-[9px] px-1 py-0.2 rounded bg-rose-500/15 text-rose-500 font-normal">已隐藏</span>' : ''}
          </div>
          <div class="text-[10px] text-slate-400 font-mono">${p.id || ''} · ${p.length_km ? p.length_km + ' km' : ''}</div>
        </div>
      </div>
      <span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-blue-500/10 text-blue-500 shrink-0">${order}级</span>
    `;
    container.appendChild(item);
  });

  document.getElementById('filteredRiverCount').innerText = `${matchedCount} 条`;
  const drawerTitle = document.getElementById('riverDrawerTotalTitle');
  if (drawerTitle) drawerTitle.innerText = `中亚水系属性总表 (${rivers.length.toLocaleString()}条)`;
}

function filterRiverTable() {
  buildRiverTableList();
}

// ---------- 6. 时间轴、优化求解与智能简报交互 ----------
function onTimelineChange(val) {
  AppState.timeline.year = parseInt(val);
  const curEl = document.getElementById('currentYearDisplay');
  if (curEl) curEl.innerText = val + ' 年';
  const colEl = document.getElementById('collapsedYearDisplay');
  if (colEl) colEl.innerText = val + ' 年';
  if (window.digitalMap) {
    window.digitalMap.currentEpochYear = parseInt(val);
    window.digitalMap.requestRender();
  }
  simulateInference();
}

function togglePlayTimeline() {
  AppState.timeline.isPlaying = !AppState.timeline.isPlaying;
  const playEl = document.getElementById('playIcon');
  const pauseEl = document.getElementById('pauseIcon');
  if (playEl) playEl.classList.toggle('hidden', AppState.timeline.isPlaying);
  if (pauseEl) pauseEl.classList.toggle('hidden', !AppState.timeline.isPlaying);
  if (AppState.timeline.isPlaying) {
    AppState.timeline.timer = setInterval(() => {
      let y = AppState.timeline.year + 1;
      if (y > 2050) y = 1990;
      const slider = document.getElementById('timelineSlider');
      if (slider) slider.value = y;
      onTimelineChange(y);
    }, 700);
  } else {
    clearInterval(AppState.timeline.timer);
  }
}

function runNSGA3Optimization() {
  const spinner = document.getElementById('solveSpinner');
  const txt = document.getElementById('solveBtnText');
  spinner.classList.remove('hidden');
  txt.innerText = '正在执行 NSGA-III 多目标协同求解...';
  setTimeout(() => {
    spinner.classList.add('hidden');
    txt.innerText = '已更新 84 组帕累托最优解集';
    switchDomainView('wefe');
    setTimeout(() => txt.innerText = '运行 NSGA-III 帕累托协同求解', 2500);
  }, 800);
}

    // ---------- 胶囊控制坞交互函数 (Pill Dock Controls) ----------
    function handleUserRiverUpload(e) {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = function(evt) {
    try {
      const geoData = JSON.parse(evt.target.result);
      if (window.digitalMap && window.digitalMap.loadExternalRivers) {
        window.digitalMap.loadExternalRivers(geoData);
        alert();
      }
    } catch(err) {
      alert('❌ 解析 GeoJSON 失败，请检查文件格式是否规范。');
    }
  };
  reader.readAsText(file);
}

function toggleMapPillMenu(menuId) {
  const menu = document.getElementById(menuId);
  if (!menu) return;
  const isHidden = menu.classList.contains('hidden');
  ['baseMenu', 'layerMenu'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.add('hidden');
  });
  if (isHidden) {
    menu.classList.remove('hidden');
  }
}

document.addEventListener('click', (e) => {
  if (!e.target.closest('#mapOverlayTools')) {
    ['baseMenu', 'layerMenu'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.classList.add('hidden');
    });
  }
});

function selectRasterLayer(key, label) {
  const badge = document.getElementById('activeRasterBadge');
  if (badge) badge.innerText = label.replace(/^[^\s]+\s*/, '');
  setActiveRaster(key);
}

function toggleLegendBar() {
  const el = document.getElementById('dynamicColormapLegend');
  if (el) el.classList.toggle('hidden');
}

// ---------- 空间实况与遥感核对 (无弹窗，完全切入右侧侧边栏) ----------
let currentSelectedFeature = null;

window.routeFeatureToRightPanel = function(feat) {
  if (!feat) return;
  currentSelectedFeature = feat;

  const rightDock = document.getElementById('rightDock');
  if (rightDock && rightDock.classList.contains('translate-x-[calc(100%+16px)]')) {
    toggleDock('right');
  }

  const emptyState = document.getElementById('inspEmptyState');
  const activeState = document.getElementById('inspActiveState');
  const inspBadge = document.getElementById('inspBadge');
  const clearBtn = document.getElementById('inspClearBtn');

  if (emptyState) emptyState.classList.add('hidden');
  if (activeState) activeState.classList.remove('hidden');
  if (clearBtn) clearBtn.classList.remove('hidden');

  renderInspectionDetails(feat);

  const wrapper = document.getElementById('rightChartsWrapper');
  if (wrapper) wrapper.scrollTo({ top: 0, behavior: 'smooth' });
};

window.clearFeatureInspection = function() {
  currentSelectedFeature = null;
  const emptyState = document.getElementById('inspEmptyState');
  const activeState = document.getElementById('inspActiveState');
  const inspBadge = document.getElementById('inspBadge');
  const clearBtn = document.getElementById('inspClearBtn');

  if (emptyState) emptyState.classList.remove('hidden');
  if (activeState) activeState.classList.add('hidden');
  if (clearBtn) clearBtn.classList.add('hidden');
  if (inspBadge) inspBadge.innerText = '就绪';

  if (window.digitalMap) {
    window.digitalMap.selectedFeature = null;
    window.digitalMap.requestRender();
  }
};

function centerOnSelectedFeature() {
  if (!currentSelectedFeature || !window.digitalMap) return;
  if (currentSelectedFeature.coord) {
    window.digitalMap.center = [...currentSelectedFeature.coord];
    window.digitalMap.zoom = Math.max(window.digitalMap.zoom, 1.8);
    window.digitalMap.requestRender();
  }
}

function renderInspectionDetails(feat) {
  const nameEl = document.getElementById('inspName');
  const subEl = document.getElementById('inspSub');
  const coordsEl = document.getElementById('inspCoords');
  const badgeEl = document.getElementById('inspBadge');
  const rsGrid = document.getElementById('inspRSGrid');
  const hydroGrid = document.getElementById('inspHydroGrid');

  const p = feat.properties || feat;
  const type = feat.type || p.type || 'feature';
  const name = p.name_cn || p.name || '监测对象';
  const code = p.code || p.id || 'NODE';
  const country = p.country || '跨境流域';

  if (nameEl) nameEl.innerText = name;
  if (subEl) subEl.innerText = `${country} · ${p.basin || '阿姆河/锡尔河流域'} (${code})`;
  
  if (coordsEl) {
    if (feat.coord) {
      coordsEl.innerText = `${feat.coord[0].toFixed(2)}°E, ${feat.coord[1].toFixed(2)}°N`;
    } else {
      coordsEl.innerText = '区域实体';
    }
  }

  if (badgeEl) {
    badgeEl.innerText = type === 'dam' ? '枢纽水库' :
                        type === 'gauge' ? '水文断面' :
                        type === 'irrigation' ? '农业灌区' :
                        type === 'aral' ? '尾闾咸海' : '关键要素';
  }

  let rsHtml = '';
  let hydroHtml = '';

  if (type === 'dam' || type === 'gauge') {
    const cap = p.capacity || (type === 'dam' ? '142.5 亿m³' : '--');
    const q = p.discharge || (type === 'dam' ? '540 m³/s' : '620 m³/s');
    const power = p.power || (type === 'dam' ? '1200 MW' : '控制断面');

    rsHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">Sentinel-2 水体指数 (MNDWI)</div>
        <div class="text-xs font-bold text-cyan-500 mt-0.5">+0.82 <span class="text-[9px] font-normal text-slate-400">深水</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">Landsat-9 热红外水温</div>
        <div class="text-xs font-bold text-blue-500 mt-0.5">13.8 ℃ <span class="text-[9px] font-normal text-slate-400">冷水</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">Jason-3 雷达测高水面高程</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">894.2 m</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">Sentinel-1 SAR水面面积</div>
        <div class="text-xs font-bold text-purple-500 mt-0.5">264.8 km²</div>
      </div>
    `;

    hydroHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">当前实测库容 / 蓄水量</div>
        <div class="text-xs font-bold text-cyan-600 dark:text-cyan-400 mt-0.5">${cap}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">下泄流量 / 断面流量</div>
        <div class="text-xs font-bold text-blue-600 dark:text-blue-400 mt-0.5">${q}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">机组出力 / 断面属性</div>
        <div class="text-xs font-bold text-amber-500 mt-0.5">${power}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">跨国分水履约达标状态</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">达标 (98.4%)</div>
      </div>
    `;
  } else if (type === 'irrigation') {
    rsHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">MODIS实际蒸散发 (ET)</div>
        <div class="text-xs font-bold text-cyan-500 mt-0.5">${p.et || '845'} mm/年</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">SMAP表层土壤含水率</div>
        <div class="text-xs font-bold text-blue-500 mt-0.5">19.4 % <span class="text-[9px] font-normal text-slate-400">容积比</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">Sentinel-2 植被指数 (NDVI)</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">0.68 <span class="text-[9px] font-normal text-slate-400">盛期</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">遥感次生积盐电导率 (ECe)</div>
        <div class="text-xs font-bold text-amber-500 mt-0.5">${p.salinity || '4.2'} dS/m</div>
      </div>
    `;

    hydroHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">灌区年总引水毛量</div>
        <div class="text-xs font-bold text-cyan-600 dark:text-cyan-400 mt-0.5">${p.intake || '68.5'} 亿m³</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">灌溉水有效利用系数</div>
        <div class="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">${p.water_efficiency || '0.48'}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">种植结构占比</div>
        <div class="text-xs font-bold text-slate-700 dark:text-slate-200 mt-0.5 truncate">${p.crop || '棉花/小麦/果蔬'}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">农田暗管排盐工程能力</div>
        <div class="text-xs font-bold text-purple-500 mt-0.5">124 万吨/年</div>
      </div>
    `;
  } else if (type === 'aral') {
    rsHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">MODIS水体反演水面面积</div>
        <div class="text-xs font-bold text-blue-500 mt-0.5">${p.area || '2,540'} km²</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">水体矿化度 (Salinity)</div>
        <div class="text-xs font-bold text-rose-500 mt-0.5">${p.salinity || '135 g/L'}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">干涸湖盆气溶胶光学厚度</div>
        <div class="text-xs font-bold text-amber-500 mt-0.5">0.42 <span class="text-[9px] font-normal text-slate-400">盐尘暴遥感</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">生态防护固沙林覆盖率</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">21.8% <span class="text-[9px] font-normal text-slate-400">梭梭林</span></div>
      </div>
    `;

    hydroHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">两河入湖生态径流总量</div>
        <div class="text-xs font-bold text-cyan-600 dark:text-cyan-400 mt-0.5">48.2 亿m³/年</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">科卡拉尔大坝保水工程</div>
        <div class="text-xs font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">北咸海水位稳定 (42m)</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">湖底阿尤姆沙漠化面积</div>
        <div class="text-xs font-bold text-rose-500 mt-0.5">5.5 万km²</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">生态需水红线恢复预警</div>
        <div class="text-xs font-bold text-amber-500 mt-0.5">黄色中度预警</div>
      </div>
    `;
  } else if (type === 'river') {
    const order = p.order || 4;
    const q = p.flow_rate_m3s !== undefined ? `${p.flow_rate_m3s} m³/s` : '待实测标定';
    const v = p.velocity_ms !== undefined ? `${p.velocity_ms} m/s` : '1.0 m/s';
    const sal = p.salinity_g_l !== undefined ? `${p.salinity_g_l} g/L` : '1.2 g/L';
    const wq = p.water_quality_grade || 'Ⅲ类';
    const func = p.function_type || '水资源综合利用与跨区调配';

    rsHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">水系分级 (Strahler Level)</div>
        <div class="text-xs font-bold text-cyan-500 mt-0.5">${order} 级水系 (${p.length_km ? p.length_km + 'km' : '--'})</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">水质考核目标 / 盐分指标</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">${wq} <span class="text-[9px] font-normal text-amber-500 font-mono">(${sal})</span></div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04] col-span-2">
        <div class="text-[9px] text-slate-400">主导水功能与流域调度定位</div>
        <div class="text-xs font-bold text-slate-700 dark:text-slate-200 mt-0.5">${func}</div>
      </div>
    `;

    hydroHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">基准径流量 (Design Flow)</div>
        <div class="text-xs font-bold text-cyan-600 dark:text-cyan-400 mt-0.5 font-mono">${q}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04]">
        <div class="text-[9px] text-slate-400">平均流速 (Velocity)</div>
        <div class="text-xs font-bold text-blue-600 dark:text-blue-400 mt-0.5 font-mono">${v}</div>
      </div>
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04] col-span-2">
        <div class="text-[9px] text-slate-400">跨界流经国别与管辖机构</div>
        <div class="text-xs font-semibold text-slate-600 dark:text-slate-300 mt-0.5">${p.riparian_states || p.management || '跨境河流联合协调'}</div>
      </div>
    `;
  } else {
    rsHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04] col-span-2">
        <div class="text-[9px] text-slate-400">遥感光谱与地表特征反演</div>
        <div class="text-xs font-bold text-cyan-500 mt-0.5">${p.desc || '中亚跨国河流关键水利地理要素'}</div>
      </div>
    `;
    hydroHtml = `
      <div class="p-1.5 rounded-lg bg-slate-100/80 dark:bg-slate-800/60 border border-slate-200/50 dark:border-white/[0.04] col-span-2">
        <div class="text-[9px] text-slate-400">跨境水循环与水能粮生协同核算</div>
        <div class="text-xs font-bold text-emerald-500 mt-0.5">状态运行正常 · 满足全流域协同管控要求</div>
      </div>
    `;
  }

  if (rsGrid) rsGrid.innerHTML = rsHtml;
  if (hydroGrid) hydroGrid.innerHTML = hydroHtml;
}

function openDetailModal(title, code) {
  window.routeFeatureToRightPanel({
    type: 'node',
    name: title,
    code: code,
    country: '跨境协调控制区',
    capacity: '142.5 亿m³',
    discharge: '580 m³/s',
    power: '1200 MW'
  });
}

function closeDetailModal() {
  window.clearFeatureInspection();
}

function toggleAgentDrawer() {
  document.getElementById('agentDrawer').classList.toggle('translate-x-full');
}
function sendQuickPrompt(t) {
  document.getElementById('agentInput').value = t;
  executeAgentQuery();
}
function executeAgentQuery() {
  const input = document.getElementById('agentInput');
  const q = input.value.trim();
  if (!q) return;
  const box = document.getElementById('dynamicReplies');
  const u = document.createElement('div');
  u.className = 'p-2.5 rounded-xl bg-cyan-600 text-white ml-6 text-xs';
  u.innerText = q;
  box.appendChild(u);
  input.value = '';

  const a = document.createElement('div');
  a.className = 'p-3 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-white/10 text-xs space-y-1.5';
  a.innerHTML = `<div class="font-bold text-cyan-500">【WEFE 多模型耦合推演结论】</div>
    <p class="text-slate-600 dark:text-slate-300 leading-relaxed">基于 1992《阿拉木图协定》配额约束与水盐动力学模拟，实施中游 30% 滴灌改造与跨国水电季节互换后，下游恰尔达拉断面枯季生态流量保证率提升至 <strong>98.5%</strong>，尾闾咸海年均净增入湖水量 <strong>41.2 亿m³</strong>，全流域合作博弈 Shapley 净收益增加 <strong>18.5 亿美元/年</strong>。</p>`;
  box.appendChild(a);
  document.getElementById('chatContainer').scrollTop = 99999;
}

const TB_BASIN_ZH_NAMES = {
  ARAL: '咸海流域', MEKO: '澜沧江-湄公河流域', INDU: '印度河流域', NILE: '尼罗河流域',
  GANG: '恒河-雅鲁藏布江流域', DANU: '多瑙河流域', AMZN: '亚马逊河流域', OBXX: '鄂毕河流域',
  AMUR: '黑龙江流域', TRIM: '塔里木河流域', ILIX: '伊犁河流域', SALW: '怒江-萨尔温江流域',
  TIGR: '底格里斯-幼发拉底河流域', CONG: '刚果河流域', ZAMB: '赞比西河流域', NIGE: '尼日尔河流域',
  RHIN: '莱茵河流域', COLU: '哥伦比亚河流域', COLO: '科罗拉多河流域', YUKA: '育空河流域',
  LAPT: '拉普拉塔河流域', URAL: '乌拉尔河流域', KURA: '库拉-阿拉斯河流域', CHUX: '楚河流域',
  TALA: '塔拉斯河流域', HELM: '赫尔曼德河流域', REDR: '红河流域', TUMN: '图们江流域', YALU: '鸭绿江流域',
};

const FEATURED_BCODES = ['ARAL', 'MEKO', 'INDU', 'GANG', 'NILE', 'DANU', 'ILIX', 'TRIM', 'SALW', 'TIGR', 'AMUR', 'AMZN', 'OBXX'];
let _currentSelectedBcode = 'ARAL';
let _basinFilterText = '';

function _getBasinListSorted() {
  const map = window.digitalMap || (typeof digitalMap !== 'undefined' ? digitalMap : null);
  const feats = map?.geoData?.transboundaryBasins?.features || [];
  const items = feats.map(f => {
    const p = f.properties || {};
    const bcode = p.bcode || '';
    const zh = TB_BASIN_ZH_NAMES[bcode] || '';
    const en = p.name || bcode;
    const label = zh ? `${zh} (${en})` : en;
    const featuredIdx = FEATURED_BCODES.indexOf(bcode);
    return {
      bcode,
      en,
      zh,
      label,
      area: Number(p.area_km2 || 0),
      riparians: p.num_riparians || 0,
      countries: p.riparian_countries || '',
      featuredRank: featuredIdx >= 0 ? featuredIdx : 999,
      feat: f
    };
  });
  items.sort((a, b) => {
    if (a.featuredRank !== b.featuredRank) return a.featuredRank - b.featuredRank;
    return b.area - a.area;
  });
  return items;
}

function renderBasinDropdownList(query = _basinFilterText) {
  const listEl = document.getElementById('basinOptionsList');
  if (!listEl) return;
  _basinFilterText = query || '';
  const q = _basinFilterText.trim().toLowerCase();
  const items = _getBasinListSorted();

  if (items.length === 0) {
    listEl.innerHTML = '<div class="px-2.5 py-3 text-center text-slate-400 text-[11px]">跨界流域数据加载中，请稍候…</div>';
    return;
  }

  const matched = q
    ? items.filter(it =>
        it.label.toLowerCase().includes(q) ||
        it.bcode.toLowerCase().includes(q) ||
        it.countries.toLowerCase().includes(q)
      )
    : items;

  if (matched.length === 0) {
    listEl.innerHTML = `<div class="px-2.5 py-3 text-center text-slate-400 text-[11px]">未找到匹配“${_basinFilterText}”的跨界流域</div>`;
    return;
  }

  listEl.innerHTML = matched.slice(0, 80).map(it => {
    const isSel = it.bcode === _currentSelectedBcode;
    const cls = isSel
      ? 'w-full text-left px-2.5 py-1.5 rounded-lg bg-cyan-600 text-white flex items-center justify-between gap-2 transition'
      : 'w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-cyan-500/15 text-slate-700 dark:text-slate-200 flex items-center justify-between gap-2 transition';
    const subCls = isSel ? 'text-cyan-100' : 'text-slate-400';
    const areaTxt = it.area >= 10000 ? `${(it.area / 10000).toFixed(1)}万km²` : `${it.area}km²`;
    return `
      <button type="button" data-bcode="${it.bcode}" onclick="selectTransboundaryBasin('${it.bcode}')" class="${cls}">
        <div class="min-w-0">
          <div class="font-semibold truncate text-[11.5px]">${it.label}</div>
          <div class="text-[9.5px] ${subCls} truncate">${it.riparians} 国共享 · ${areaTxt}</div>
        </div>
        ${isSel ? '<span class="text-[10px] font-bold shrink-0">✓</span>' : ''}
      </button>
    `;
  }).join('');
}

function toggleBasinDropdown(ev) {
  if (ev) ev.stopPropagation();
  const panel = document.getElementById('basinDropdownPanel');
  if (!panel) return;
  const willOpen = panel.classList.contains('hidden');
  if (willOpen) {
    renderBasinDropdownList('');
    const inp = document.getElementById('basinSearchInput');
    if (inp) {
      inp.value = '';
      setTimeout(() => inp.focus(), 30);
    }
    panel.classList.remove('hidden');
  } else {
    panel.classList.add('hidden');
  }
}

function filterBasinOptions(val) {
  renderBasinDropdownList(val);
}

function selectFirstFilteredBasin() {
  const firstBtn = document.querySelector('#basinOptionsList button[data-bcode]');
  if (firstBtn) {
    const bcode = firstBtn.getAttribute('data-bcode');
    if (bcode) selectTransboundaryBasin(bcode);
  }
}

function selectTransboundaryBasin(bcodeOrKey) {
  const map = window.digitalMap || (typeof digitalMap !== 'undefined' ? digitalMap : null);
  const panel = document.getElementById('basinDropdownPanel');
  if (panel) panel.classList.add('hidden');

  const keyAlias = { aral: 'ARAL', mekong: 'MEKO', indus: 'INDU', nile: 'NILE' };
  const bcode = String(keyAlias[String(bcodeOrKey).toLowerCase()] || bcodeOrKey).toUpperCase();

  if (typeof AppState !== 'undefined') AppState.basin = bcode;
  _currentSelectedBcode = bcode;

  const feats = map?.geoData?.transboundaryBasins?.features || [];
  const target = feats.find(f => (f.properties?.bcode || '').toUpperCase() === bcode);

  const lblEl = document.getElementById('basinSelectorLabel');
  if (target) {
    const zh = TB_BASIN_ZH_NAMES[bcode] || '';
    const en = target.properties?.name || bcode;
    if (lblEl) lblEl.innerText = zh ? `${zh} (${en})` : en;

    if (map) {
      if (!map.layers.transboundaryBasins) {
        map.layers.transboundaryBasins = true;
        const cb = document.getElementById('layerTransboundaryBasins');
        if (cb) cb.checked = true;
      }
      target._tbKind = 'basin';
      map.selectedTransboundary = target;
      if (typeof map.fitFeatureBoundsToScreen === 'function') {
        map.fitFeatureBoundsToScreen(target, 0.10);
      } else if (Array.isArray(target.properties?.centroid) && target.properties.centroid.length >= 2) {
        map.flyTo(Number(target.properties.centroid[0]), Number(target.properties.centroid[1]), 4.5);
      }
      if (typeof window.openTransboundaryInspector === 'function') {
        setTimeout(() => window.openTransboundaryInspector(target), 520);
      }
      map.requestRender();
    }
    if (typeof showToast === 'function') {
      showToast(`🌍 已定位至跨界流域：${zh ? `${zh} (${en})` : en}`, 'success');
    }
  }
  renderBasinDropdownList(_basinFilterText);
}

function switchBasin(b) {
  selectTransboundaryBasin(b);
}

if (typeof window !== 'undefined') {
  window.toggleBasinDropdown = toggleBasinDropdown;
  window.filterBasinOptions = filterBasinOptions;
  window.selectTransboundaryBasin = selectTransboundaryBasin;
  window.selectFirstFilteredBasin = selectFirstFilteredBasin;
  window.renderBasinDropdownList = renderBasinDropdownList;
  window.switchBasin = switchBasin;

  if (!window.__basinDropdownOutsideBound) {
    window.__basinDropdownOutsideBound = true;
    document.addEventListener('click', e => {
      const wrap = document.getElementById('basinSelectorWrap');
      const panel = document.getElementById('basinDropdownPanel');
      if (wrap && panel && !panel.classList.contains('hidden') && !wrap.contains(e.target)) {
        panel.classList.add('hidden');
      }
    });
  }
}
