/**
 * @file water_style_panel.js
 * @description 流域水系 1~5 级配置、数字输入框线宽控制、隐藏河流检测抽屉与一键恢复
 */

// ---------- 4.0 🌊 流域水系分级显隐与河流湖泊属性控制台前端逻辑 ----------
function initWaterSystemStylesUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  // 动态真实统计各级别与数据源要素总数
  const levelCounts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let totalCount = 0;
  let r1Count = 0;
  let r2Count = 0;
  if (map.geoData && map.geoData.rivers && map.geoData.rivers.features) {
    map.geoData.rivers.features.forEach(f => {
      const o = f.properties?.order || 4;
      levelCounts[o] = (levelCounts[o] || 0) + 1;
      totalCount++;
      if (f.properties?.dataset === 'rivers1') r1Count++;
      if (f.properties?.dataset === 'rivers2') r2Count++;
    });
  }

  const totalBadge = document.getElementById('totalRiversCountBadge');
  if (totalBadge) {
    totalBadge.innerText = `${totalCount.toLocaleString()} 条`;
  }

  // 同步数据源过滤按钮高亮
  updateDatasetFilterButtons(map.riverDatasetFilter || 'all');

  // 1. 渲染 1~5 级河流交互列表 (包含样式与水文/环境数据属性双维度)
  const container = document.getElementById('riverLevelControlList');
  if (container && map.riverLevelStyles) {
    container.innerHTML = '';
    
    Object.keys(map.riverLevelStyles).forEach(lvlKey => {
      const lvl = parseInt(lvlKey, 10);
      const style = map.riverLevelStyles[lvl];
      const attrs = (map.riverLevelAttributes && map.riverLevelAttributes[lvl]) || {
        flow_rate_m3s: 100, velocity_ms: 1.0, salinity_g_l: 1.0, water_quality: 'Ⅲ类', eco_flow_ratio: 20, loss_rate_pct: 5.0, function_type: '', management: '', custom_fields: {}
      };
      if (!style) return;

      const count = levelCounts[lvl] || 0;
      const card = document.createElement('div');
      card.className = 'p-2.5 rounded-xl bg-white/70 dark:bg-slate-800/70 border border-slate-200/60 dark:border-white/5 space-y-2 transition shadow-sm';
      
      // 构建自定义扩展字段的小徽章标签
      const customKeys = attrs.custom_fields ? Object.keys(attrs.custom_fields) : [];
      let customFieldsHtml = '';
      if (customKeys.length > 0) {
        customFieldsHtml = customKeys.map(k => `
          <div class="flex items-center justify-between py-0.5 px-1.5 rounded bg-slate-100 dark:bg-white/5 text-[9px] font-mono">
            <span class="text-slate-500">${k}: <b class="text-slate-800 dark:text-slate-200">${attrs.custom_fields[k]}</b></span>
            <button type="button" onclick="removeCustomFieldFromLevelUI(${lvl}, '${k}')" class="text-rose-500 hover:text-rose-400 font-bold ml-1">✕</button>
          </div>
        `).join('');
      }

      card.innerHTML = `
        <!-- 头部：显隐勾选、级别名称与要素数量 -->
        <div class="flex items-center justify-between">
          <label class="flex items-center gap-1.5 cursor-pointer select-none">
            <input type="checkbox" id="chk_level_${lvl}" ${style.visible ? 'checked' : ''} onchange="onRiverLevelVisibilityChange(${lvl}, this.checked)" class="accent-cyan-500 rounded">
            <span class="font-bold text-xs text-slate-800 dark:text-white">${style.name}</span>
          </label>
          <div class="flex items-center gap-1.5">
            <span class="text-[9px] font-mono text-cyan-600 dark:text-cyan-400 font-bold bg-cyan-500/10 px-1.5 py-0.2 rounded">${count.toLocaleString()}</span>
            <button type="button" onclick="toggleLevelAttrPanel(${lvl})" class="text-[10px] text-cyan-600 dark:text-cyan-400 hover:text-cyan-500 font-semibold flex items-center gap-0.5" title="属性">
              <span id="txt_toggle_attr_${lvl}">属性</span>
              <span id="arrow_toggle_attr_${lvl}">▾</span>
            </button>
          </div>
        </div>

        <!-- 显示样式配置行: 线宽输入框、颜色与线形预览 (摒弃滑块，采用精准数字输入框) -->
        <div class="flex items-center justify-between gap-2 pt-0.5">
          <div class="flex items-center gap-1.5">
            <span class="text-[10px] text-slate-500 dark:text-slate-400 font-medium shrink-0">线宽</span>
            <div class="relative flex items-center">
              <input type="number" id="input_level_width_${lvl}" min="0.1" max="20.0" step="0.1" value="${Number(style.width).toFixed(1)}" oninput="onRiverLevelWidthChange(${lvl}, this.value)" class="w-20 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-900 border border-slate-300 dark:border-white/10 text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400 outline-none focus:border-cyan-500 pr-6 text-left">
              <span class="absolute right-1.5 text-[10px] text-slate-400 font-mono pointer-events-none">px</span>
            </div>
          </div>
          <div class="flex items-center gap-2 shrink-0">
            <input type="color" id="picker_level_color_${lvl}" value="${style.color}" oninput="onRiverLevelColorChange(${lvl}, this.value)" class="w-6 h-6 rounded border border-slate-300 dark:border-slate-600 cursor-pointer bg-transparent" title="修改颜色">
            <div id="preview_level_line_${lvl}" class="w-10 rounded-full transition-all border border-black/10 dark:border-white/10 shadow-inner" style="height: ${Math.max(1, Math.min(16, Number(style.width)))}px; background-color: ${style.color};" title="线宽预览"></div>
          </div>
        </div>

        <!-- 📊 折叠区: 该级别河流专属数据属性 -->
        <div id="level_attr_panel_${lvl}" class="hidden pt-2 border-t border-slate-200/60 dark:border-white/10 space-y-2 bg-slate-50/50 dark:bg-slate-900/40 p-2 rounded-lg">
          <div class="flex items-center justify-between pb-1 border-b border-slate-200/40 dark:border-white/5">
            <span class="text-[10px] font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <span>${style.name} 属性</span>
            </span>
          </div>

          <!-- 流量与流速 -->
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <div>
              <div class="text-slate-400">流量 (m³/s)</div>
              <input type="number" step="1" id="attr_flow_${lvl}" value="${attrs.flow_rate_m3s}" oninput="onRiverAttrInputChange(${lvl}, 'flow_rate_m3s', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-cyan-600 dark:text-cyan-400 outline-none focus:border-cyan-500">
            </div>
            <div>
              <div class="text-slate-400">流速 (m/s)</div>
              <input type="number" step="0.1" id="attr_vel_${lvl}" value="${attrs.velocity_ms}" oninput="onRiverAttrInputChange(${lvl}, 'velocity_ms', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-800 dark:text-white outline-none focus:border-cyan-500">
            </div>
          </div>

          <!-- 矿化度与水质目标 -->
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <div>
              <div class="text-slate-400">矿化度 (g/L)</div>
              <input type="number" step="0.05" id="attr_sal_${lvl}" value="${attrs.salinity_g_l}" oninput="onRiverAttrInputChange(${lvl}, 'salinity_g_l', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs font-mono font-bold text-amber-600 dark:text-amber-400 outline-none focus:border-amber-500">
            </div>
            <div>
              <div class="text-slate-400">水质目标</div>
              <select id="attr_wq_${lvl}" onchange="onRiverAttrInputChange(${lvl}, 'water_quality', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-[11px] text-slate-800 dark:text-white outline-none focus:border-cyan-500">
                <option value="Ⅰ类" ${attrs.water_quality === 'Ⅰ类' ? 'selected' : ''}>Ⅰ类</option>
                <option value="Ⅱ类" ${attrs.water_quality === 'Ⅱ类' ? 'selected' : ''}>Ⅱ类</option>
                <option value="Ⅲ类" ${attrs.water_quality === 'Ⅲ类' ? 'selected' : ''}>Ⅲ类</option>
                <option value="Ⅳ类" ${attrs.water_quality === 'Ⅳ类' ? 'selected' : ''}>Ⅳ类</option>
                <option value="Ⅴ类" ${attrs.water_quality === 'Ⅴ类' ? 'selected' : ''}>Ⅴ类</option>
              </select>
            </div>
          </div>

          <!-- 生态基流保障率与沿程损失率 -->
          <div class="grid grid-cols-2 gap-1.5 text-[10px]">
            <div>
              <div class="text-slate-400">生态基流率 (%)</div>
              <input type="number" step="1" id="attr_eco_${lvl}" value="${attrs.eco_flow_ratio}" oninput="onRiverAttrInputChange(${lvl}, 'eco_flow_ratio', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs font-mono text-emerald-600 dark:text-emerald-400 outline-none focus:border-emerald-500">
            </div>
            <div>
              <div class="text-slate-400">蒸发损失 (%/100km)</div>
              <input type="number" step="0.1" id="attr_loss_${lvl}" value="${attrs.loss_rate_pct}" oninput="onRiverAttrInputChange(${lvl}, 'loss_rate_pct', this.value)" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs font-mono text-slate-800 dark:text-white outline-none focus:border-cyan-500">
            </div>
          </div>

          <!-- 主导功能用途与管理调度机构 -->
          <div class="space-y-1 text-[10px]">
            <div>
              <span class="text-slate-400">功能定位</span>
              <input type="text" id="attr_func_${lvl}" value="${attrs.function_type || ''}" oninput="onRiverAttrInputChange(${lvl}, 'function_type', this.value)" placeholder="功能用途" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-white outline-none focus:border-cyan-500">
            </div>
            <div>
              <span class="text-slate-400">管理机构</span>
              <input type="text" id="attr_mgmt_${lvl}" value="${attrs.management || ''}" oninput="onRiverAttrInputChange(${lvl}, 'management', this.value)" placeholder="管理调度机构" class="w-full px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 text-xs text-slate-800 dark:text-white outline-none focus:border-cyan-500">
            </div>
          </div>

          <!-- 自定义扩展属性字段动态容器 -->
          <div class="space-y-1 pt-1 border-t border-slate-200/40 dark:border-white/5">
            <div class="flex items-center justify-between text-[10px]">
              <span class="text-slate-400">附加字段 (${customKeys.length})</span>
              <button type="button" onclick="showAddLevelCustomFieldPrompt(${lvl})" class="text-cyan-600 dark:text-cyan-400 hover:underline font-bold text-[9px] flex items-center gap-0.5">
                <span>➕ 增加</span>
              </button>
            </div>
            <div id="level_custom_fields_box_${lvl}" class="space-y-1">
              ${customFieldsHtml || '<div class="text-[9px] text-slate-400 italic">暂无扩展字段</div>'}
            </div>
          </div>

          <!-- 批量赋予按键与重置按键 -->
          <div class="pt-1.5 flex items-center justify-between gap-1.5">
            <button type="button" onclick="resetSingleLevelAttributesUI(${lvl})" class="px-2 py-1 rounded text-[10px] text-slate-500 hover:text-slate-700 dark:hover:text-slate-300">
              <span>🔄 推荐值</span>
            </button>
            <button type="button" id="btn_apply_level_${lvl}" onclick="batchApplyLevelAttributesUI(${lvl})" class="flex-1 py-1 px-2 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white font-bold text-xs shadow-sm flex items-center justify-center gap-1 transition">
              <span>⚡️ 批量应用 (${count.toLocaleString()})</span>
            </button>
          </div>
        </div>
      `;
      container.appendChild(card);
    });
  }

  // 2. 渲染策略单选框状态同步
  if (map.riverStyleMode) {
    const radios = document.getElementsByName('riverStyleModeRadio');
    radios.forEach(r => {
      r.checked = (r.value === map.riverStyleMode);
    });
  }

  // 3. 湖泊属性控件数据回填
  if (map.lakeStyle) {
    const chkVis = document.getElementById('chkLakeVisible');
    if (chkVis) chkVis.checked = map.lakeStyle.visible !== false;

    const pickFill = document.getElementById('pickerLakeFillColor');
    const txtFill = document.getElementById('lakeFillColorTxt');
    if (pickFill) pickFill.value = map.lakeStyle.fillColor || '#2B83BA';
    if (txtFill) txtFill.innerText = map.lakeStyle.fillColor || '#2B83BA';

    const sliderOp = document.getElementById('sliderLakeOpacity');
    const txtOp = document.getElementById('lakeOpacityTxt');
    const opVal = Math.round((map.lakeStyle.fillOpacity ?? 0.45) * 100);
    if (sliderOp) sliderOp.value = opVal;
    if (txtOp) txtOp.innerText = opVal + '%';

    const pickStroke = document.getElementById('pickerLakeStrokeColor');
    const txtStroke = document.getElementById('lakeStrokeColorTxt');
    if (pickStroke) pickStroke.value = map.lakeStyle.strokeColor || '#38BDF8';
    if (txtStroke) txtStroke.innerText = map.lakeStyle.strokeColor || '#38BDF8';

    const sliderSW = document.getElementById('sliderLakeStrokeWidth');
    const txtSW = document.getElementById('lakeStrokeWidthTxt');
    const swVal = map.lakeStyle.strokeWidth || 1.4;
    if (sliderSW) sliderSW.value = swVal;
    if (txtSW) txtSW.innerText = Number(swVal).toFixed(1) + ' px';

    const chkLabel = document.getElementById('chkLakeLabel');
    if (chkLabel) chkLabel.checked = map.lakeStyle.showLabel !== false;
  }

  // 3.5 冰川样式与属性控件回填
  if (map.glacierStyle) {
    const chkGVis = document.getElementById('chkGlacierVisible');
    if (chkGVis) chkGVis.checked = map.glacierStyle.visible !== false && map.layers?.glaciers !== false;

    const pickGFill = document.getElementById('pickerGlacierFillColor');
    const txtGFill = document.getElementById('glacierFillColorTxt');
    if (pickGFill) pickGFill.value = map.glacierStyle.fillColor || '#BAE6FD';
    if (txtGFill) txtGFill.innerText = map.glacierStyle.fillColor || '#BAE6FD';

    const sliderGOp = document.getElementById('sliderGlacierOpacity');
    const txtGOp = document.getElementById('glacierOpacityTxt');
    const gOpVal = Math.round((map.glacierStyle.fillOpacity ?? 0.45) * 100);
    if (sliderGOp) sliderGOp.value = gOpVal;
    if (txtGOp) txtGOp.innerText = gOpVal + '%';

    const pickGStroke = document.getElementById('pickerGlacierStrokeColor');
    const txtGStroke = document.getElementById('glacierStrokeColorTxt');
    if (pickGStroke) pickGStroke.value = map.glacierStyle.strokeColor || '#38BDF8';
    if (txtGStroke) txtGStroke.innerText = map.glacierStyle.strokeColor || '#38BDF8';

    const sliderGSW = document.getElementById('sliderGlacierStrokeWidth');
    const txtGSW = document.getElementById('glacierStrokeWidthTxt');
    const gSwVal = map.glacierStyle.strokeWidth ?? 0.9;
    if (sliderGSW) sliderGSW.value = gSwVal;
    if (txtGSW) txtGSW.innerText = Number(gSwVal).toFixed(1) + ' px';

    const sliderGArea = document.getElementById('sliderGlacierMinArea');
    const txtGArea = document.getElementById('glacierMinAreaTxt');
    const gAreaVal = Number(map.glacierStyle.minAreaKm2 || 0);
    if (sliderGArea) sliderGArea.value = gAreaVal;
    if (txtGArea) txtGArea.innerText = gAreaVal > 0 ? `≥ ${gAreaVal} km²` : '全部';

    const inpGMelt = document.getElementById('inputGlacierMeltFactor');
    if (inpGMelt) inpGMelt.value = map.glacierStyle.meltFactor ?? 4.5;
  }

  // 4. 动态检测并刷新隐藏水系恢复控制卡片
  updateHiddenRiversUI();

  // 5. 同步快捷显示按钮高亮状态
  updateQuickFilterButtonsState();
}

// ---------- 4.1 👁️ 隐藏河流检测、清单抽屉与一键恢复前端交互逻辑 ----------
function updateHiddenRiversUI() {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.getHiddenRivers) return;

  const hiddenList = map.getHiddenRivers();
  const count = hiddenList.length;

  // 1. 刷新批量维护工具栏上的隐藏数字小徽章
  const badgeToolbar = document.getElementById('hiddenRiversCountBadgeToolbar');
  if (badgeToolbar) {
    if (count > 0) {
      badgeToolbar.classList.remove('hidden');
      badgeToolbar.innerText = count.toLocaleString();
    } else {
      badgeToolbar.classList.add('hidden');
    }
  }

  // 2. 刷新隐藏河流提示控制盒
  const box = document.getElementById('hiddenRiversControlBox');
  const countNotice = document.getElementById('hiddenRiversNoticeCount');
  const drawer = document.getElementById('hiddenRiversListDrawer');

  if (box) {
    if (count > 0) {
      box.classList.remove('hidden');
      if (countNotice) countNotice.innerText = `${count.toLocaleString()} 条`;
    } else {
      box.classList.add('hidden');
      if (drawer) drawer.classList.add('hidden');
    }
  }

  // 3. 若抽屉当前展开，实时填充渲染隐藏河流条目
  if (drawer && !drawer.classList.contains('hidden')) {
    renderHiddenRiversDrawerContent(hiddenList);
  }
}

function toggleHiddenRiversDrawerUI() {
  const drawer = document.getElementById('hiddenRiversListDrawer');
  const txtToggle = document.getElementById('txtToggleHiddenDrawer');
  if (!drawer) return;

  const isHidden = drawer.classList.contains('hidden');
  if (isHidden) {
    drawer.classList.remove('hidden');
    if (txtToggle) txtToggle.innerText = '收起清单 ▴';
    const map = window.digitalMap || digitalMap;
    if (map && map.getHiddenRivers) {
      renderHiddenRiversDrawerContent(map.getHiddenRivers());
    }
  } else {
    drawer.classList.add('hidden');
    if (txtToggle) txtToggle.innerText = '展开清单 ▾';
  }
}

function renderHiddenRiversDrawerContent(hiddenList) {
  const drawer = document.getElementById('hiddenRiversListDrawer');
  if (!drawer) return;
  drawer.innerHTML = '';

  if (!hiddenList || hiddenList.length === 0) {
    drawer.innerHTML = '<div class="text-center py-1 text-slate-400 italic">当前全流域无任何隐藏河流</div>';
    return;
  }

  // 最多展示前 80 条，性能保护
  const displayItems = hiddenList.slice(0, 80);
  displayItems.forEach(item => {
    const row = document.createElement('div');
    row.className = 'flex items-center justify-between p-1.5 rounded bg-white/80 dark:bg-slate-800/80 border border-amber-500/20 hover:border-amber-500/40 transition';
    const lenTxt = item.length_km ? `${item.length_km}km` : '';
    const levelBadge = `<span class="px-1 py-0.2 rounded text-[9px] font-mono font-bold" style="background:${item.color}20; color:${item.color};">${item.order}级</span>`;
    
    row.innerHTML = `
      <div class="flex items-center gap-1.5 min-w-0 pr-1">
        <span class="w-2 h-2 rounded-full shrink-0" style="background:${item.color};"></span>
        <span class="font-bold text-slate-800 dark:text-slate-100 truncate text-[11px]" title="${item.name}">${item.name}</span>
        ${levelBadge}
        <span class="text-[9px] text-slate-400 font-mono">${lenTxt}</span>
      </div>
      <div class="flex items-center gap-1 shrink-0">
        <button type="button" onclick="restoreSingleHiddenRiverUI('${item.id}')" class="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 dark:text-amber-300 font-semibold text-[10px] transition flex items-center gap-0.5" title="恢复图面显示并高亮定位">
          <span>👁️ 显示</span>
        </button>
      </div>
    `;
    drawer.appendChild(row);
  });

  if (hiddenList.length > 80) {
    const moreDiv = document.createElement('div');
    moreDiv.className = 'text-[9px] text-slate-400 text-center py-0.5';
    moreDiv.innerText = `...及更多 ${hiddenList.length - 80} 条已隐藏河流`;
    drawer.appendChild(moreDiv);
  }
}

// 恢复单条河流的可见性并高亮定位
function restoreSingleHiddenRiverUI(riverId) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const feat = map.restoreRiverVisibility(riverId, true);
  if (feat) {
    updateHiddenRiversUI();
    persistRiversData(`恢复水系【${feat.properties.name || feat.id}】图面可见性`);
    showToast(`🎉 成功恢复【${feat.properties.name || feat.id}】的图面显示并定位！`, 'success');
  }
}

// 一键恢复全流域所有被隐藏河流
function restoreAllHiddenRiversUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const res = map.restoreAllHiddenRivers();
  // 重新对勾选框打勾
  if (map.riverLevelStyles) {
    Object.keys(map.riverLevelStyles).forEach(lvl => {
      const chk = document.getElementById(`chk_level_${lvl}`);
      if (chk) chk.checked = true;
    });
  }

  updateHiddenRiversUI();
  persistRiversData('一键恢复所有隐藏水系');

  if (res.restoredCount > 0) {
    showToast(`🎉 成功恢复全部 ${res.restoredCount.toLocaleString()} 条隐藏水系的图面可见性！`, 'success');
  } else {
    showToast('全流域水系均已处于显示状态，无须恢复', 'info');
  }
}

function setRiverDatasetFilterUI(filter) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setRiverDatasetFilter(filter);
  updateDatasetFilterButtons(filter);
  const nameMap = {
    all: '全部水系 (区域 + 全球)',
    rivers1: '仅加载 rivers1 (中亚主水网)',
    rivers2: '仅加载 rivers2 (骨干命名水系)',
    global_ne10m: '仅加载 全球1-2级水系 (Natural Earth 10m)'
  };
  showToast(`已切换水系图层数据源: ${nameMap[filter] || filter}`, 'info');
}

function updateDatasetFilterButtons(filter) {
  const bAll = document.getElementById('btnFilterDsAll');
  const bR1 = document.getElementById('btnFilterDsR1');
  const bR2 = document.getElementById('btnFilterDsR2');
  const bGlobal = document.getElementById('btnFilterDsGlobal');
  if (!bAll || !bR1 || !bR2) return;

  const activeClass = 'px-2 py-0.5 rounded text-[10px] font-bold bg-cyan-600 text-white shadow-sm transition';
  const inactiveClass = 'px-2 py-0.5 rounded text-[10px] bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:bg-cyan-500/20 transition';

  bAll.className = (filter === 'all') ? activeClass : inactiveClass;
  bR1.className = (filter === 'rivers1') ? activeClass : inactiveClass;
  bR2.className = (filter === 'rivers2') ? activeClass : inactiveClass;
  if (bGlobal) bGlobal.className = (filter === 'global_ne10m') ? activeClass : inactiveClass;
}

function onRiverLevelVisibilityChange(order, visible) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setRiverLevelVisibility(order, visible);
  if (typeof updateHiddenRiversUI === 'function') {
    updateHiddenRiversUI();
  }
  updateQuickFilterButtonsState();
}

function updateQuickFilterButtonsState() {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.riverLevelStyles) return;
  const bAll = document.getElementById('btnQuickFilterAll');
  const b12 = document.getElementById('btnQuickFilter12');
  const b13 = document.getElementById('btnQuickFilter13');
  if (!bAll || !b12 || !b13) return;

  const activeClass = 'px-2 py-0.5 rounded-md bg-cyan-600 text-white font-medium text-[10px] shadow-sm hover:bg-cyan-500 transition';
  const inactiveClass = 'px-2 py-0.5 rounded-md bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-slate-300 font-medium text-[10px] hover:bg-cyan-500/20 transition';

  const s = map.riverLevelStyles;
  const v = {
    1: s[1]?.visible !== false,
    2: s[2]?.visible !== false,
    3: s[3]?.visible !== false,
    4: s[4]?.visible !== false,
    5: s[5]?.visible !== false
  };

  const isAll = v[1] && v[2] && v[3] && v[4] && v[5];
  const is12 = v[1] && v[2] && !v[3] && !v[4] && !v[5];
  const is13 = v[1] && v[2] && v[3] && !v[4] && !v[5];

  bAll.className = isAll ? activeClass : inactiveClass;
  b12.className = is12 ? activeClass : inactiveClass;
  b13.className = is13 ? activeClass : inactiveClass;
}

function onRiverLevelWidthChange(order, width) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const val = parseFloat(width);
  if (isNaN(val) || val <= 0) return;
  map.setRiverLevelWidth(order, val);
  const input = document.getElementById(`input_level_width_${order}`);
  if (input && document.activeElement !== input) {
    input.value = val.toFixed(1);
  }
  const preview = document.getElementById(`preview_level_line_${order}`);
  if (preview) preview.style.height = `${Math.max(1, Math.min(16, val))}px`;
}

function onRiverLevelColorChange(order, color) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setRiverLevelColor(order, color);
  const preview = document.getElementById(`preview_level_line_${order}`);
  if (preview) preview.style.backgroundColor = color;
}

function onRiverStyleModeChange(mode) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setRiverStyleMode(mode);
}

function quickFilterRiverLevels(type) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  if (type === 'all') {
    map.setAllRiverLevelsVisibility(true);
  } else if (type === 'main12') {
    map.setRiverLevelVisibility(1, true);
    map.setRiverLevelVisibility(2, true);
    map.setRiverLevelVisibility(3, false);
    map.setRiverLevelVisibility(4, false);
    map.setRiverLevelVisibility(5, false);
  } else if (type === 'main13') {
    map.setRiverLevelVisibility(1, true);
    map.setRiverLevelVisibility(2, true);
    map.setRiverLevelVisibility(3, true);
    map.setRiverLevelVisibility(4, false);
    map.setRiverLevelVisibility(5, false);
  }
  initWaterSystemStylesUI();
}

// 展开/收起指定级别河流的数据属性配置面板
function toggleLevelAttrPanel(lvl) {
  const panel = document.getElementById(`level_attr_panel_${lvl}`);
  const arrow = document.getElementById(`arrow_toggle_attr_${lvl}`);
  if (!panel) return;
  const isHidden = panel.classList.contains('hidden');
  if (isHidden) {
    panel.classList.remove('hidden');
    if (arrow) arrow.innerText = '▴';
  } else {
    panel.classList.add('hidden');
    if (arrow) arrow.innerText = '▾';
  }
}

// 实时修改并记忆某个级别的某项数据属性
function onRiverAttrInputChange(lvl, key, val) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  let parsedVal = val;
  if (key === 'flow_rate_m3s' || key === 'velocity_ms' || key === 'salinity_g_l' || key === 'eco_flow_ratio' || key === 'loss_rate_pct') {
    parsedVal = parseFloat(val);
  }
  map.setRiverLevelAttribute(lvl, key, parsedVal);
}

// 弹窗为某个级别增加自定义附加字段
function showAddLevelCustomFieldPrompt(lvl) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const key = prompt(`请输入要为 ${lvl} 级河流添加的自定义属性字段名 (例如: 年径流量亿方 annual_runoff_bcm):`);
  if (!key || !key.trim()) return;
  const val = prompt(`请输入【${key.trim()}】的基准数值或文本描述 (例如: 18.5):`, "10.0");
  if (val === null) return;
  
  map.setRiverLevelCustomField(lvl, key.trim(), val.trim());
  initWaterSystemStylesUI();
  // 保持当前面板展开
  setTimeout(() => toggleLevelAttrPanel(lvl), 50);
  showToast(`已成功为 ${lvl} 级河流添加自定义字段【${key.trim()}】`, 'success');
}

// 移除某个级别的自定义附加字段
function removeCustomFieldFromLevelUI(lvl, key) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.removeRiverLevelCustomField(lvl, key);
  initWaterSystemStylesUI();
  setTimeout(() => toggleLevelAttrPanel(lvl), 50);
  showToast(`已移除 ${lvl} 级河流的字段【${key}】`, 'info');
}

// 批量应用某个级别的数据属性到该级别的所有要素中
async function batchApplyLevelAttributesUI(lvl) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  const btn = document.getElementById(`btn_apply_level_${lvl}`);
  const originalText = btn ? btn.innerHTML : '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '<span>⏳ 正在批量写入要素与持久化...</span>';
  }

  try {
    const res = await map.batchApplyLevelAttributesToFeatures(lvl, true);
    showToast(`🎉 成功将 ${lvl} 级河流数据属性批量赋予全部 ${res.updatedCount.toLocaleString()} 条要素！已自动写入服务端持久化！`, 'success');
    
    // 如果当前右侧正选中的河流属于该级别，同步刷新右侧表单
    if (currentSelectedRiver && Number(currentSelectedRiver.properties?.order || 4) === lvl) {
      window.routeRiverToRightPanel(currentSelectedRiver);
    }
  } catch (e) {
    console.error('批量赋予数据属性失败:', e);
    showToast('批量赋予数据属性时发生异常，请查看控制台', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = originalText;
    }
  }
}

// 全局一键将所有 1~5 级数据属性规范化赋予全量 5,491 条河流要素
async function batchApplyAllRiverAttributesUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  if (!confirm('确认要将 1~5 级的标准与自定义数据属性，一键全量批量赋予全流域所有 5,491 条河流要素并保存到磁盘吗？')) return;

  showToast('正在全量执行水系数据属性批量写入...', 'info');
  try {
    const res = await map.batchApplyAllLevelsAttributesToFeatures(true);
    showToast(`🎉 全流域水系规范化完成！共为 ${res.totalUpdated.toLocaleString()} 条要素成功赋予水文环境数据属性，已永久写回磁盘！`, 'success');
    if (currentSelectedRiver) {
      window.routeRiverToRightPanel(currentSelectedRiver);
    }
  } catch (e) {
    console.error('全量批量赋予属性失败:', e);
    showToast('全量批量赋予属性失败', 'error');
  }
}

// 手动持久化保存水系全量 GeoJSON 到服务端磁盘
async function saveAllRiversToServerUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;

  showToast('正在向服务端 /api/save_rivers 持久化写回水系数据与分级配置...', 'info');
  if (typeof map.saveWaterStylesToStorage === 'function') map.saveWaterStylesToStorage();
  if (typeof map.normalizeRiverFeaturesWithLevelStyles === 'function') map.normalizeRiverFeaturesWithLevelStyles();
  if (typeof map.saveRiversToStorage === 'function') map.saveRiversToStorage();

  const ok = await map.persistRiversToServer();
  if (ok) {
    showToast('💾 水系全量矢量数据与分级定义已成功永久持久化保存到服务器磁盘！', 'success');
  } else {
    showToast('持久化保存失败，请检查服务状态', 'error');
  }
}

// 恢复某个级别的推荐数据属性
function resetSingleLevelAttributesUI(lvl) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.resetRiverLevelAttributes(lvl);
  initWaterSystemStylesUI();
  setTimeout(() => toggleLevelAttrPanel(lvl), 50);
  showToast(`已恢复 ${lvl} 级河流的科学推荐数据属性`, 'info');
}

// 恢复全级别水系样式与推荐数据属性
function resetRiverLevelStylesAndAttrsUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.resetRiverLevelStyles();
  map.resetRiverLevelAttributes();
  initWaterSystemStylesUI();
  showToast('已全面恢复水系 1~5 级推荐显示样式与标准数据属性模板', 'info');
}

function resetRiverLevelStylesUI() {
  resetRiverLevelStylesAndAttrsUI();
}

function onLakeVisibilityChange(visible) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setLakeStyle({ visible: !!visible });
}

function onLakeFillColorInput(color) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setLakeStyle({ fillColor: color });
  const txt = document.getElementById('lakeFillColorTxt');
  if (txt) txt.innerText = color;
}

function onLakeOpacityInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const op = Math.max(0.05, Math.min(1.0, parseInt(val, 10) / 100));
  map.setLakeStyle({ fillOpacity: op });
  const txt = document.getElementById('lakeOpacityTxt');
  if (txt) txt.innerText = val + '%';
}

function onLakeStrokeColorInput(color) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setLakeStyle({ strokeColor: color });
  const txt = document.getElementById('lakeStrokeColorTxt');
  if (txt) txt.innerText = color;
}

function onLakeStrokeWidthInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  const w = parseFloat(val);
  map.setLakeStyle({ strokeWidth: w });
  const txt = document.getElementById('lakeStrokeWidthTxt');
  if (txt) txt.innerText = w.toFixed(1) + ' px';
}

function onLakeLabelChange(show) {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.setLakeStyle({ showLabel: !!show });
}

function resetLakeStyleUI() {
  const map = window.digitalMap || digitalMap;
  if (!map) return;
  map.resetLakeStyle();
  initWaterSystemStylesUI();
  showToast('已恢复天然湖泊默认水体样式', 'info');
}

// ---------- 冰川样式与融雪属性控制 ----------
function onGlacierVisibilityChange(visible) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  map.setGlacierStyle({ visible: !!visible });
  const chkLayer = document.getElementById('layerGlaciers');
  if (chkLayer) chkLayer.checked = !!visible;
  if (!visible && typeof closeGlacierInspector === 'function') closeGlacierInspector();
  window.WEFEUserStateSync?.scheduleSave({ layers: { ...map.layers } });
}

function onGlacierFillColorInput(color) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  map.setGlacierStyle({ fillColor: color });
  const txt = document.getElementById('glacierFillColorTxt');
  if (txt) txt.innerText = color;
}

function onGlacierOpacityInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  const op = Math.max(0.05, Math.min(1.0, parseInt(val, 10) / 100));
  map.setGlacierStyle({ fillOpacity: op });
  const txt = document.getElementById('glacierOpacityTxt');
  if (txt) txt.innerText = val + '%';
}

function onGlacierStrokeColorInput(color) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  map.setGlacierStyle({ strokeColor: color });
  const txt = document.getElementById('glacierStrokeColorTxt');
  if (txt) txt.innerText = color;
}

function onGlacierStrokeWidthInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  const w = parseFloat(val);
  map.setGlacierStyle({ strokeWidth: w });
  const txt = document.getElementById('glacierStrokeWidthTxt');
  if (txt) txt.innerText = w.toFixed(1) + ' px';
}

function onGlacierMinAreaInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  const minA = parseInt(val, 10) || 0;
  map.setGlacierStyle({ minAreaKm2: minA });
  const txt = document.getElementById('glacierMinAreaTxt');
  if (txt) txt.innerText = minA > 0 ? `≥ ${minA} km²` : '全部';
}

function onGlacierMeltFactorInput(val) {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.setGlacierStyle) return;
  const mf = Math.max(0.5, Math.min(20.0, parseFloat(val) || 4.5));
  map.setGlacierStyle({ meltFactor: mf });
  if (typeof showToast === 'function') showToast(`冰川度日融雪因子已更新为 ${mf.toFixed(1)} mm/(d·℃)`, 'info');
}

function resetGlacierStyleUI() {
  const map = window.digitalMap || digitalMap;
  if (!map || !map.resetGlacierStyle) return;
  map.resetGlacierStyle();
  const chkLayer = document.getElementById('layerGlaciers');
  if (chkLayer) chkLayer.checked = true;
  initWaterSystemStylesUI();
  if (typeof showToast === 'function') showToast('已恢复默认冰川样式与属性', 'info');
}

// 空间尺度快速定位与飞越 (Spatial Scale Fly-To)
function flyToView(viewName) {
  if (!digitalMap) return;
  if (viewName === 'basin') {
    digitalMap.flyTo(65.0, 41.8, 1.0);
  } else if (viewName === 'upstream') {
    digitalMap.flyTo(71.5, 40.2, 2.0);
  } else if (viewName === 'midstream') {
    digitalMap.flyTo(71.2, 40.8, 2.6);
  } else if (viewName === 'downstream') {
    digitalMap.flyTo(60.2, 45.2, 2.1);
  }
}

function resetMapView() {
  if (digitalMap) digitalMap.flyTo(65.0, 41.8, 1.0);
}

function zoomMap(f) {
  if (digitalMap) digitalMap.zoomAt(f, digitalMap.width / 2, digitalMap.height / 2);
}

function toggleMapLayer(layer) {
  if (!digitalMap) return;
  const chk = document.getElementById('layer' + layer.charAt(0).toUpperCase() + layer.slice(1));
  if (!chk) return;
  const isVisible = chk.checked;

  if (layer === 'lakes') {
    digitalMap.layers.lakes = isVisible;
    if (isVisible) {
      if (window.BASIN_GEODATA_BUNDLE && window.BASIN_GEODATA_BUNDLE.central_asia_lakes) {
        digitalMap.geoData.lakes = window.BASIN_GEODATA_BUNDLE.central_asia_lakes;
        digitalMap.requestRender();
      } else {
        fetch('data/central_asia_lakes.geojson')
          .then(res => res.json())
          .then(data => {
            if (!window.BASIN_GEODATA_BUNDLE) window.BASIN_GEODATA_BUNDLE = {};
            window.BASIN_GEODATA_BUNDLE.central_asia_lakes = data;
            if (digitalMap.layers.lakes) {
              digitalMap.geoData.lakes = data;
              digitalMap.requestRender();
            }
          })
          .catch(err => console.error('加载湖泊数据失败:', err));
      }
    } else {
      digitalMap.geoData.lakes = null;
      digitalMap.requestRender();
    }
  }
  if (layer === 'cities') {
    digitalMap.layers.cities = isVisible;
    digitalMap.geoData.cities = isVisible ? window.BASIN_GEODATA_BUNDLE.central_asia_cities : null;
  }
  if (layer === 'grdcStations') {
    digitalMap.layers.grdcStations = isVisible;
    if (isVisible) {
      if (window.BASIN_GEODATA_BUNDLE && window.BASIN_GEODATA_BUNDLE.grdc_stations) {
        digitalMap.geoData.grdcStations = window.BASIN_GEODATA_BUNDLE.grdc_stations;
        digitalMap.requestRender();
      } else {
        fetch('/api/grdc_stations')
          .then(res => res.json())
          .then(fc => {
            if (window.BASIN_GEODATA_BUNDLE) window.BASIN_GEODATA_BUNDLE.grdc_stations = fc;
            if (digitalMap.layers.grdcStations) {
              digitalMap.geoData.grdcStations = fc;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else {
      digitalMap.geoData.grdcStations = null;
      digitalMap.requestRender();
    }
  }
  if (layer === 'countries') {
    digitalMap.layers.countries = isVisible;
    digitalMap.geoData.countries = isVisible ? window.BASIN_GEODATA_BUNDLE.central_asia_countries : null;
  }
  if (layer === 'subBasins') {
    digitalMap.layers.subBasins = isVisible;
    digitalMap.geoData.subBasins = isVisible ? window.BASIN_GEODATA_BUNDLE.sub_basins : null;
  }
  if (layer === 'boundary') {
    digitalMap.layers.boundary = isVisible;
    digitalMap.geoData.boundary = isVisible ? window.BASIN_GEODATA_BUNDLE.basin_boundary : null;
  }
  if (layer === 'rivers') {
    digitalMap.layers.rivers = isVisible;
    digitalMap.geoData.rivers = isVisible ? window.BASIN_GEODATA_BUNDLE.river_network : null;
  }
  if (layer === 'irrigation') {
    digitalMap.layers.irrigation = isVisible;
    digitalMap.geoData.irrigation = isVisible ? window.BASIN_GEODATA_BUNDLE.irrigation_districts : null;
  }
  if (layer === 'nodes') {
    digitalMap.layers.nodes = isVisible;
    digitalMap.geoData.nodes = isVisible ? window.BASIN_GEODATA_BUNDLE.hydraulic_nodes : null;
  }
  if (layer === 'aral') {
    digitalMap.layers.aralSea = isVisible;
    digitalMap.geoData.aralSea = isVisible ? window.BASIN_GEODATA_BUNDLE.aral_sea_multi_epochs : null;
  }
  if (layer === 'particles') {
    digitalMap.layers.particles = isVisible;
    digitalMap.particles.forEach(p => p.size = isVisible ? (1.2 + Math.random() * 1.6) : 0);
  }
  if (layer === 'faoDams') {
    digitalMap.layers.faoDams = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.faoDams) {
        fetch('data/fao_dams.geojson?v=20261207_v9')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.faoDams = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeFaoDamInspector === 'function') {
      closeFaoDamInspector();
    }
  }
  if (layer === 'hydropower') {
    digitalMap.layers.hydropower = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.hydropower) {
        fetch('data/hydropower_plants.geojson?v=20261207_v23')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.hydropower = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeHydropowerInspector === 'function') {
      closeHydropowerInspector();
    }
  }
  if (layer === 'glaciers') {
    digitalMap.layers.glaciers = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.glaciers) {
        fetch('data/glaciers.geojson?v=20261207_v13')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.glaciers = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeGlacierInspector === 'function') {
      closeGlacierInspector();
    }
  }
  if (layer === 'renewables') {
    digitalMap.layers.renewables = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.renewables) {
        if (typeof showToast === 'function') showToast('正在加载全球 16,009 座光伏/风电电站...', 'info');
        fetch('data/renewable_plants.geojson?v=20261207_v13')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.renewables = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeRenewableInspector === 'function') {
      closeRenewableInspector();
    }
  }
  if (layer === 'waterQuality') {
    digitalMap.layers.waterQuality = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.waterQuality) {
        fetch('data/water_quality_stations.geojson?v=20261207_v22')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.waterQuality = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeWaterQualityInspector === 'function') {
      closeWaterQualityInspector();
    }
  }
  if (layer === 'earthquakes') {
    digitalMap.layers.earthquakes = isVisible;
    if (isVisible) {
      if (!digitalMap.geoData.earthquakes) {
        fetch('data/earthquakes.geojson?v=20261207_v16')
          .then(res => res.ok ? res.json() : null)
          .then(data => {
            if (data && Array.isArray(data.features)) {
              digitalMap.geoData.earthquakes = data;
              digitalMap.requestRender();
            }
          })
          .catch(() => {});
      }
    } else if (typeof closeEarthquakeInspector === 'function') {
      closeEarthquakeInspector();
    }
  }
  if (layer === 'playas') {
    digitalMap.layers.playas = isVisible;
    if (isVisible && !digitalMap.geoData.playas) {
      fetch('data/playas.geojson?v=20261207_v16')
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && Array.isArray(data.features)) {
            digitalMap.geoData.playas = data;
            digitalMap.requestRender();
          }
        })
        .catch(() => {});
    }
  }
  if (layer === 'transboundaryBasins') {
    digitalMap.layers.transboundaryBasins = isVisible;
    if (isVisible && !digitalMap.geoData.transboundaryBasins) {
      fetch('data/transboundary_basins.geojson?v=20261208_v31')
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && Array.isArray(data.features)) {
            digitalMap.geoData.transboundaryBasins = data;
            digitalMap.requestRender();
          }
        })
        .catch(() => {});
    } else if (!isVisible && typeof closeTransboundaryInspector === 'function') {
      closeTransboundaryInspector();
    }
  }
  if (layer === 'transboundaryAquifers') {
    digitalMap.layers.transboundaryAquifers = isVisible;
    if (isVisible && !digitalMap.geoData.transboundaryAquifers) {
      fetch('data/transboundary_aquifers.geojson?v=20261208_v38')
        .then(res => res.ok ? res.json() : null)
        .then(data => {
          if (data && Array.isArray(data.features)) {
            digitalMap.geoData.transboundaryAquifers = data;
            digitalMap.requestRender();
          }
        })
        .catch(() => {});
    } else if (!isVisible && typeof closeTransboundaryInspector === 'function') {
      closeTransboundaryInspector();
    }
  }
  digitalMap.requestRender();
  window.WEFEUserStateSync?.scheduleSave({ layers: { ...digitalMap.layers } });
}

// 底图模式切换 (支持多源遥感、水网地名、地形地貌)
function setBaseMap(mode) {
  if (!digitalMap) return;
  digitalMap.setBaseMapMode(mode);
}

// 独立水系地名与国界注记图层开关
function toggleAnnotationOverlay(checked) {
  if (!digitalMap) return;
  digitalMap.setAnnotationOverlay(checked);
  window.WEFEUserStateSync?.scheduleSave({ ui: { annotationOverlay: !!checked } });
}

const FAO_RASTER_FALLBACK_LABELS = {
  'fao_gmia_pct': {
    short: '🌾 灌溉耕地占比',
    name: '灌溉耕地占比 (GMIA v5)',
    unit: '%',
    year: 'c.2005 (2000–2008)',
    source: 'UN FAO AQUAMAPS GMIA v5',
    resolution: '~10 km',
    domains: ['agriculture', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'greens', min: 0, max: 80, filter_min: 0.5, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_gw_irrig_pct': {
    short: '💧 地下水灌溉占比',
    name: '地下水灌溉占比 (AQUASTAT)',
    unit: '%',
    year: 'c.2005 (2000–2008)',
    source: 'UN FAO AQUASTAT (PIASG)',
    resolution: '~8 km',
    domains: ['groundwater', 'agriculture', 'overview'],
    primaryDomain: 'groundwater',
    defaultStyle: { palette_id: 'blues_gw', min: 0, max: 100, filter_min: 0.5, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_aeti': {
    short: '☁️ 实际蒸散发 AETI',
    name: '年均实际蒸散发 AETI (2018–2024)',
    unit: 'mm/年',
    year: '2018–2024',
    source: 'UN FAO Water / WaPOR',
    resolution: '~1 km',
    domains: ['ecology', 'climate', 'overview'],
    primaryDomain: 'ecology',
    defaultStyle: { palette_id: 'ylgnbu', min: 0, max: 1000, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_et0': {
    short: '☀️ 潜在蒸散发 ET₀',
    name: '多年平均潜在蒸散发 ET₀',
    unit: 'mm/年',
    year: '1961–1990',
    source: 'UN FAO AQUASTAT (RET)',
    resolution: '~20 km',
    domains: ['climate', 'overview'],
    primaryDomain: 'climate',
    defaultStyle: { palette_id: 'ylorrd', min: 400, max: 2200, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_precip': {
    short: '🌧️ 多年平均降水',
    name: '多年平均降水量 (CRU CL 2.0)',
    unit: 'mm/年',
    year: '1961–1990',
    source: 'UN FAO AQUASTAT (PREC)',
    resolution: '~20 km',
    domains: ['climate', 'overview'],
    primaryDomain: 'climate',
    defaultStyle: { palette_id: 'precip', min: 0, max: 2500, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_aridity': {
    short: '🏜️ 干旱指数 P/ET₀',
    name: '干旱指数 (Aridity Index, P/ET₀)',
    unit: 'P/ET₀',
    year: '1961–1990',
    source: 'UN FAO AQUASTAT (ARDT)',
    resolution: '~20 km',
    domains: ['ecology', 'climate', 'overview'],
    primaryDomain: 'ecology',
    defaultStyle: { palette_id: 'aridity', min: 0.0, max: 1.5, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_salinity_hwsd': {
    short: '🧂 土壤盐渍化',
    name: '土壤盐渍化限制等级 (HWSD v1.2)',
    unit: '等级',
    year: '2012 (HWSD v1.2)',
    source: 'UN FAO HWSD v1.2 (SQ5)',
    resolution: '~10 km',
    domains: ['agriculture', 'ecology', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'ylorrd', min: 1.0, max: 4.0, filter_min: 1.1, invert: false, smooth: false, opacity: 0.72 }
  },
  'fao_soil_ph': {
    short: '🧪 土壤酸碱度',
    name: '表层土壤酸碱度 pH (HWSD v1.2)',
    unit: 'pH',
    year: '2012 (HWSD v1.2)',
    source: 'UN FAO HWSD v1.2 (T_PH_H2O)',
    resolution: '~5 km',
    domains: ['agriculture', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'spectral', min: 4.5, max: 9.0, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_cotton_yield': {
    short: '🌿 棉花单产',
    name: '棉花潜在单产 (GAEZ v4)',
    unit: 't/ha',
    year: '1981–2010',
    source: 'UN FAO GAEZ v4 (ycHi_cot)',
    resolution: '~9 km',
    domains: ['agriculture', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'greens', min: 0.0, max: 1.5, filter_min: 0.02, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_wheat_yield': {
    short: '🌾 小麦单产',
    name: '小麦实际单产 (GAEZ v4, 2010)',
    unit: 't/ha',
    year: '2010',
    source: 'UN FAO GAEZ v4 (whe_2010_yld)',
    resolution: '~9 km',
    domains: ['agriculture', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'greens', min: 0.0, max: 8.0, filter_min: 0.05, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_water_stress': {
    short: '🚨 水资源压力',
    name: '全球水资源压力指数 (SDG 6.4.2)',
    unit: '%',
    year: '2015–2020',
    source: 'UN FAO GDVI / SDG 6.4.2',
    resolution: '~5 km',
    domains: ['discharge', 'wefe', 'overview'],
    primaryDomain: 'discharge',
    defaultStyle: { palette_id: 'ylorrd', min: 0.0, max: 100.0, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'ca_gwsa_trend': {
    short: '💧 中亚地下水变化',
    name: '中亚地下水储量变化 (0.1° GWSA)',
    unit: 'cm',
    year: '2000–2024',
    source: 'Figshare 33059351 (0.1° GWSA)',
    resolution: '~10 km',
    domains: ['groundwater', 'overview'],
    primaryDomain: 'groundwater',
    defaultStyle: { palette_id: 'rdbu', min: -120, max: 120, filter_min: null, invert: false, smooth: true, opacity: 0.78 }
  },
  'ca_irrig_pressure': {
    short: '🚨 中亚灌溉压力',
    name: '中亚农田灌溉压力占比',
    unit: '%',
    year: '2000–2024',
    source: 'Figshare 33176570 (CA Farmland)',
    resolution: '~10 km',
    domains: ['agriculture', 'groundwater', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'ylorrd', min: 0, max: 30, filter_min: 0.1, invert: false, smooth: true, opacity: 0.78 }
  },
  'ca_etc_trend': {
    short: '🌾 需水趋势 ETc',
    name: '中亚作物蒸散需水趋势 (ETc)',
    unit: 'mm/yr',
    year: '2000–2024',
    source: 'Figshare 33176570 (2000–2024)',
    resolution: '~10 km',
    domains: ['agriculture', 'climate', 'overview'],
    primaryDomain: 'agriculture',
    defaultStyle: { palette_id: 'ylorrd', min: -5, max: 8, filter_min: null, invert: false, smooth: true, opacity: 0.78 }
  },
  'ca_vpd_trend': {
    short: '🌡️ 中亚 VPD 趋势',
    name: '中亚水汽压差 25年增旱趋势 (VPD)',
    unit: 'kPa',
    year: '2000–2024',
    source: 'Figshare 33176570 (2000–2024)',
    resolution: '~10 km',
    domains: ['climate', 'ecology', 'overview'],
    primaryDomain: 'climate',
    defaultStyle: { palette_id: 'ylorrd', min: -0.1, max: 0.5, filter_min: null, invert: false, smooth: true, opacity: 0.78 }
  },
  'fao_gsoc': {
    short: '🌱 土壤有机碳',
    name: '表层土壤有机碳储量 (GSOC v1.5)',
    unit: 't C/ha',
    year: '2018 (v1.5)',
    source: 'UN FAO GSP GSOCmap v1.5',
    resolution: '~1 km',
    domains: ['ecology', 'wefe', 'overview'],
    primaryDomain: 'ecology',
    defaultStyle: { palette_id: 'ylgnbu', min: 0.0, max: 150.0, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  },
  'fao_temp_hist': {
    short: '🌡️ 历史平均气温',
    name: '历史多年平均气温 (1981–2010)',
    unit: '°C',
    year: '1981–2010',
    source: 'UN FAO GAEZ v4 (CRUTS32)',
    resolution: '~9 km',
    domains: ['climate', 'overview'],
    primaryDomain: 'climate',
    defaultStyle: { palette_id: 'spectral', min: -15.0, max: 30.0, filter_min: null, invert: true, smooth: true, opacity: 0.72 }
  },
  'fao_temp_2050': {
    short: '🔥 2050s 气温预测',
    name: '2050s 升温预测 (RCP 8.5)',
    unit: '°C',
    year: '2041–2070 (2050s)',
    source: 'UN FAO GAEZ v4 (RCP8.5 2050s)',
    resolution: '~9 km',
    domains: ['climate', 'overview'],
    primaryDomain: 'climate',
    defaultStyle: { palette_id: 'spectral', min: -15.0, max: 32.0, filter_min: null, invert: true, smooth: true, opacity: 0.72 }
  }
};

const DOMAIN_RASTER_META = {
  overview: {
    title: '🌐 全球与中亚专题网格总控 (18 套)',
    subtitle: '全流域/全球实测水土、中亚地下水储量、农田灌溉压力与气候空间场',
    keys: [
      'ca_gwsa_trend', 'ca_irrig_pressure', 'ca_etc_trend', 'ca_vpd_trend',
      'fao_gmia_pct', 'fao_gw_irrig_pct', 'fao_salinity_hwsd', 'fao_soil_ph',
      'fao_cotton_yield', 'fao_wheat_yield', 'fao_water_stress', 'fao_gsoc',
      'fao_aeti', 'fao_et0', 'fao_precip', 'fao_aridity', 'fao_temp_hist', 'fao_temp_2050'
    ]
  },
  discharge: {
    title: '🌊 水系与水资源压力网格 (UN FAO)',
    subtitle: '点击加载全球 SDG 6.4.2 淡水取用压力分布',
    keys: ['fao_water_stress']
  },
  groundwater: {
    title: '💧 地下水储量变化与灌溉网格',
    subtitle: '中亚 0.1° 地下水储量异常 (2000–2024) 与全球 8km 灌溉依赖度',
    keys: ['ca_gwsa_trend', 'fao_gw_irrig_pct', 'ca_irrig_pressure']
  },
  agriculture: {
    title: '🌾 农业、灌溉压力与作物单产网格',
    subtitle: '中亚灌溉压力/需水趋势、全球灌溉占比、盐渍/pH 与棉花/小麦单产',
    keys: ['ca_irrig_pressure', 'ca_etc_trend', 'fao_gmia_pct', 'fao_gw_irrig_pct', 'fao_salinity_hwsd', 'fao_soil_ph', 'fao_cotton_yield', 'fao_wheat_yield']
  },
  ecology: {
    title: '🌿 生态蒸散、碳汇与盐渍干旱网格',
    subtitle: '土壤有机碳 GSOC、实际蒸散 AETI、干旱指数与中亚 VPD 增旱趋势',
    keys: ['fao_gsoc', 'fao_aeti', 'fao_aridity', 'fao_salinity_hwsd', 'ca_vpd_trend']
  },
  climate: {
    title: '🌦️ 水热气候、VPD 趋势与未来预测网格',
    subtitle: '降水、ET₀/AETI、中亚 25年 VPD/ETc 趋势及 1981–2010 / 2050s 气温场',
    keys: ['ca_vpd_trend', 'ca_etc_trend', 'fao_precip', 'fao_et0', 'fao_aeti', 'fao_aridity', 'fao_temp_hist', 'fao_temp_2050']
  },
  wefe: {
    title: '🤝 WEFE 协同压力与碳汇网格 (UN FAO)',
    subtitle: '全球水资源压力 SDG 6.4.2 与土壤有机碳储量分布',
    keys: ['fao_water_stress', 'fao_gsoc']
  }
};

function _isCatalogRasterKey(key) {
  return Boolean(key && (key.startsWith('fao_') || key.startsWith('ca_') || key.startsWith('global_')));
}

function _getLayerMetaMerged(key) {
  const cat = (typeof digitalMap !== 'undefined' && digitalMap?.faoRasterCatalog?.layers?.[key]) || null;
  const fb = FAO_RASTER_FALLBACK_LABELS[key] || {};
  return {
    key,
    name: cat?.name || fb.name || key,
    short_name: cat?.short_name || fb.short || key,
    unit: cat?.unit || fb.unit || '',
    year: cat?.year || fb.year || '',
    source: cat?.source || fb.source || 'UN FAO',
    resolution: cat?.resolution || fb.resolution || '',
    coverage: cat?.coverage || fb.coverage || '全球陆地 (60°S–80°N)',
    description: cat?.description || fb.description || '',
    stats: cat?.stats || null,
    domains: cat?.domains || fb.domains || ['overview'],
    decimals: cat?.decimals !== undefined ? cat.decimals : 1,
    default_style: cat?.default_style || fb.defaultStyle || { palette_id: 'viridis', min: 0, max: 100, filter_min: null, invert: false, smooth: true, opacity: 0.72 }
  };
}

function updateTopNavRasterDots(activeKey) {
  const allDomains = ['overview', 'discharge', 'groundwater', 'agriculture', 'ecology', 'climate', 'wefe'];
  allDomains.forEach(dom => {
    const dot = document.getElementById('domainRasterDot_' + dom);
    if (dot) dot.classList.add('hidden');
  });
  if (!activeKey || activeKey === 'none') return;
  const meta = _getLayerMetaMerged(activeKey);
  (meta.domains || []).forEach(dom => {
    if (dom === 'overview') return;
    const dot = document.getElementById('domainRasterDot_' + dom);
    if (dot) dot.classList.remove('hidden');
  });
}

function renderDomainRasterPanel(domain) {
  const slot = document.getElementById('domainRasterPanel_' + domain);
  const cfg = DOMAIN_RASTER_META[domain];
  if (!slot || !cfg) return;

  const activeKey = (typeof digitalMap !== 'undefined' && digitalMap?.activeRaster) ? digitalMap.activeRaster : 'none';
  const catalogLayers = (typeof digitalMap !== 'undefined' && digitalMap?.faoRasterCatalog?.layers) || null;

  // 优先从 catalog 中按 domains 筛选，否则使用兜底列表
  let keys = cfg.keys;
  if (catalogLayers) {
    const matched = Object.keys(catalogLayers).filter(k => (catalogLayers[k].domains || []).includes(domain));
    if (matched.length > 0) keys = matched;
  }

  const isActiveHere = _isCatalogRasterKey(activeKey);
  const activeBelongsHere = isActiveHere && keys.includes(activeKey);
  const activeMeta = isActiveHere ? _getLayerMetaMerged(activeKey) : null;
  const rawEntry = (isActiveHere && typeof digitalMap !== 'undefined') ? digitalMap?.faoRawCache?.get(activeKey) : null;

  const btnsHtml = keys.map(k => {
    const m = _getLayerMetaMerged(k);
    const isSelected = activeKey === k;
    const btnCls = isSelected
      ? 'flex-1 min-w-0 px-2 py-1.5 rounded-l-lg text-left bg-cyan-600 text-white shadow-sm border border-cyan-500 transition flex items-center justify-between gap-1'
      : 'flex-1 min-w-0 px-2 py-1.5 rounded-l-lg text-left bg-white/80 dark:bg-slate-800/70 hover:bg-cyan-500/15 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-white/10 transition flex items-center justify-between gap-1';
    const infoBtnCls = isSelected
      ? 'px-1.5 rounded-r-lg bg-cyan-700 hover:bg-cyan-800 text-cyan-100 border border-l-0 border-cyan-500 transition flex items-center justify-center shrink-0 text-[11px]'
      : 'px-1.5 rounded-r-lg bg-slate-100/90 dark:bg-slate-800/90 hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-600 dark:hover:text-cyan-300 border border-l-0 border-slate-200/80 dark:border-white/10 transition flex items-center justify-center shrink-0 text-[11px]';
    const subCls = isSelected ? 'text-cyan-100' : 'text-slate-400';
    const badge = isSelected ? '<span class="text-[9px] font-bold bg-white/20 px-1 py-0.5 rounded shrink-0">✓</span>' : `<span class="text-[9px] font-mono ${subCls} shrink-0">${m.unit}</span>`;
    return `
      <div class="flex items-stretch min-w-0">
        <button type="button" onclick="setActiveRaster('${k}')" class="${btnCls}">
          <div class="min-w-0">
            <div class="text-[11px] font-semibold truncate">${m.short_name}</div>
            <div class="text-[9px] ${subCls} truncate">${[m.year, m.resolution].filter(Boolean).join(' · ') || m.source}</div>
          </div>
          ${badge}
        </button>
        <button type="button" onclick="openRasterInfoModal('${k}')" class="${infoBtnCls}" title="查看数据介绍与来源">ⓘ</button>
      </div>
    `;
  }).join('');

  let controlsHtml = '';
  if (isActiveHere && activeMeta) {
    const style = (typeof digitalMap !== 'undefined' && typeof digitalMap.getFaoLayerStyle === 'function')
      ? digitalMap.getFaoLayerStyle(activeKey)
      : activeMeta.default_style;
    const palettes = (typeof window !== 'undefined' && window.FAO_COLOR_PALETTES) || {};
    const palOptions = Object.values(palettes).map(p =>
      `<option value="${p.id}" ${p.id === style.palette_id ? 'selected' : ''}>${p.name}</option>`
    ).join('');
    const gradCss = (typeof window.getFaoPaletteGradientCss === 'function')
      ? window.getFaoPaletteGradientCss(style.palette_id, style.invert)
      : 'linear-gradient(to right, #440154, #21918c, #fde725)';
    const filterVal = (style.filter_min !== null && style.filter_min !== undefined && style.filter_min !== '') ? style.filter_min : '';
    const opPct = Math.round((style.opacity ?? 0.72) * 100);
    const loadStateBadge = rawEntry?.loaded
      ? '<span class="text-[9px] text-emerald-500 font-mono">● 已就绪</span>'
      : '<span class="text-[9px] text-amber-500 font-mono animate-pulse">◌ 解码中…</span>';

    controlsHtml = `
      <div class="pt-2 border-t border-slate-200/70 dark:border-white/10 space-y-2 text-[10px]">
        <div class="flex items-center justify-between gap-1">
          <span class="font-bold text-slate-700 dark:text-slate-200 truncate">🎛️ 属性调节 · ${activeBelongsHere ? activeMeta.short_name : activeMeta.name}</span>
          <div class="flex items-center gap-1.5 shrink-0">
            ${loadStateBadge}
            <button type="button" onclick="resetActiveFaoRasterStyle('${activeKey}')" class="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 hover:bg-cyan-500/20 text-slate-600 dark:text-slate-300 text-[9px] transition" title="恢复该图层默认参数">↺ 恢复默认</button>
          </div>
        </div>

        <!-- 1. 不透明度 -->
        <div class="flex items-center gap-2">
          <span class="text-slate-500 dark:text-slate-400 w-12 shrink-0">透明度</span>
          <input type="range" min="0.1" max="1.0" step="0.05" value="${style.opacity ?? 0.72}"
            oninput="onDomainRasterStyleChange('${activeKey}', 'opacity', this.value, this)"
            class="flex-1 h-1 accent-cyan-500 cursor-pointer">
          <span id="domainOpVal_${domain}" class="font-mono text-cyan-600 dark:text-cyan-400 w-8 text-right shrink-0">${opPct}%</span>
        </div>

        <!-- 2. 色带与反转 -->
        <div class="space-y-1">
          <div class="flex items-center gap-1.5">
            <span class="text-slate-500 dark:text-slate-400 w-12 shrink-0">色带</span>
            <select onchange="onDomainRasterStyleChange('${activeKey}', 'palette_id', this.value)"
              class="flex-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded px-1.5 py-0.5 text-[10px] text-slate-700 dark:text-slate-200 outline-none focus:border-cyan-500">
              ${palOptions}
            </select>
            <button type="button" onclick="onDomainRasterStyleChange('${activeKey}', 'invert', ${!style.invert})"
              class="px-2 py-0.5 rounded border text-[9px] font-semibold transition shrink-0 ${style.invert ? 'bg-amber-500 text-white border-amber-500' : 'bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300 border-transparent hover:border-cyan-500/40'}">
              ⇄ 反转
            </button>
          </div>
          <div class="h-1.5 w-full rounded-full shadow-inner border border-black/10 dark:border-white/10" style="background: ${gradCss}"></div>
        </div>

        <!-- 3. 数值映射范围 (Min ~ Max) -->
        <div class="flex items-center gap-1.5">
          <span class="text-slate-500 dark:text-slate-400 w-12 shrink-0">值域</span>
          <input type="number" step="any" value="${style.min}"
            onchange="onDomainRasterStyleChange('${activeKey}', 'min', this.value)"
            class="w-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono text-center text-slate-700 dark:text-slate-200 outline-none focus:border-cyan-500" title="色带最小值">
          <span class="text-slate-400">~</span>
          <input type="number" step="any" value="${style.max}"
            onchange="onDomainRasterStyleChange('${activeKey}', 'max', this.value)"
            class="w-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono text-center text-slate-700 dark:text-slate-200 outline-none focus:border-cyan-500" title="色带最大值">
          <span class="text-[9px] font-mono text-slate-400 truncate">${activeMeta.unit}</span>
        </div>

        <!-- 4. 低值过滤 & 平滑开关 -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-1.5">
            <span class="text-slate-500 dark:text-slate-400 w-12 shrink-0">隐藏 ≤</span>
            <input type="number" step="any" placeholder="不过滤" value="${filterVal}"
              onchange="onDomainRasterStyleChange('${activeKey}', 'filter_min', this.value)"
              class="w-20 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded px-1.5 py-0.5 text-[10px] font-mono text-center text-slate-700 dark:text-slate-200 outline-none focus:border-cyan-500" title="将小于等于此值的像元设为透明">
          </div>
          <label class="flex items-center gap-1 cursor-pointer text-slate-600 dark:text-slate-300 select-none">
            <input type="checkbox" ${style.smooth !== false ? 'checked' : ''}
              onchange="onDomainRasterStyleChange('${activeKey}', 'smooth', this.checked)"
              class="rounded text-cyan-600">
            <span>平滑插值</span>
          </label>
        </div>
      </div>
    `;
  }

  slot.innerHTML = `
    <div class="rounded-xl bg-slate-50/85 dark:bg-slate-900/65 border ${isActiveHere ? 'border-cyan-500/40' : 'border-slate-200/70 dark:border-white/[0.08]'} p-2.5 space-y-2 shadow-sm">
      <div class="flex items-center justify-between gap-1.5">
        <div class="min-w-0">
          <div class="text-xs font-bold text-slate-800 dark:text-white truncate">${cfg.title}</div>
          <div class="text-[9px] text-slate-400 truncate">${cfg.subtitle}</div>
        </div>
        ${isActiveHere ? `<button type="button" onclick="setActiveRaster('none')" class="px-2 py-0.5 rounded bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 text-[10px] font-semibold transition shrink-0">🚫 关闭叠加</button>` : '<span class="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-200/70 dark:bg-white/10 text-slate-500 dark:text-slate-400 shrink-0">全球 180°</span>'}
      </div>
      <div class="grid ${keys.length === 1 ? 'grid-cols-1' : 'grid-cols-2'} gap-1.5">
        ${btnsHtml}
      </div>
      ${controlsHtml}
    </div>
  `;
}

function refreshAllDomainRasterPanels() {
  Object.keys(DOMAIN_RASTER_META).forEach(dom => {
    renderDomainRasterPanel(dom);
  });
}

function onDomainRasterStyleChange(fieldKey, prop, rawVal, inputEl) {
  if (!digitalMap || typeof digitalMap.updateFaoLayerStyle !== 'function') return;
  const patch = {};
  if (prop === 'opacity') {
    const op = Math.max(0.1, Math.min(1.0, parseFloat(rawVal) || 0.72));
    patch.opacity = op;
    if (inputEl && inputEl.parentElement) {
      const span = inputEl.parentElement.querySelector('span[id^="domainOpVal_"]');
      if (span) span.innerText = Math.round(op * 100) + '%';
    }
    digitalMap.updateFaoLayerStyle(fieldKey, patch);
    return; // 滑动条拖动期间无需重建整张卡片 DOM，避免打断拖动
  } else if (prop === 'min' || prop === 'max') {
    const n = parseFloat(rawVal);
    if (isNaN(n)) return;
    patch[prop] = n;
  } else if (prop === 'filter_min') {
    patch.filter_min = (rawVal === '' || rawVal === null) ? null : parseFloat(rawVal);
  } else if (prop === 'invert' || prop === 'smooth') {
    patch[prop] = !!rawVal;
  } else {
    patch[prop] = rawVal;
  }
  digitalMap.updateFaoLayerStyle(fieldKey, patch);
  refreshAllDomainRasterPanels();
}

function resetActiveFaoRasterStyle(fieldKey) {
  if (!digitalMap || typeof digitalMap.resetFaoLayerStyle !== 'function') return;
  digitalMap.resetFaoLayerStyle(fieldKey);
  showToast('已恢复默认网格渲染属性', 'info');
}

function openActiveRasterSettings() {
  if (!digitalMap || !digitalMap.activeRaster || digitalMap.activeRaster === 'none') return;
  const key = digitalMap.activeRaster;
  const fb = FAO_RASTER_FALLBACK_LABELS[key];
  const meta = _getLayerMetaMerged(key);
  const targetDomain = fb?.primaryDomain || (meta.domains || []).find(d => d !== 'overview') || 'overview';
  if (typeof AppState !== 'undefined' && typeof applyDockLayout === 'function' && !AppState.docks.right) {
    AppState.docks.right = true;
    applyDockLayout();
  }
  if (typeof switchDomainView === 'function') {
    switchDomainView(targetDomain);
  }
}

// 科学物理栅格切换与图例更新 (支持 UN FAO 16-bit 全球网格与经典内置场)
function setActiveRaster(fieldKey, forceSet = false) {
  if (!digitalMap) return;
  if (forceSet) {
    digitalMap.activeRaster = fieldKey || 'none';
  } else if (!fieldKey || fieldKey === 'none' || digitalMap.activeRaster === fieldKey) {
    digitalMap.activeRaster = 'none';
  } else {
    digitalMap.activeRaster = fieldKey;
  }

  const activeKey = digitalMap.activeRaster;
  const legend = document.getElementById('dynamicColormapLegend');

  if (activeKey === 'none') {
    digitalMap.hoverPixelValue = null;
    if (legend) legend.classList.add('hidden');
  } else {
    if (_isCatalogRasterKey(activeKey) && typeof digitalMap.loadFaoRasterCatalog === 'function') {
      digitalMap.loadFaoRasterCatalog().then(() => {
        if (typeof digitalMap.ensureFaoRasterLoaded === 'function') {
          digitalMap.ensureFaoRasterLoaded(activeKey);
        }
        updateLegendWidget(activeKey);
        refreshAllDomainRasterPanels();
      });
    }
    if (legend) legend.classList.remove('hidden');
    updateLegendWidget(activeKey);
  }

  updateTopNavRasterDots(activeKey);
  refreshAllDomainRasterPanels();

  ['et', 'soil_moisture', 'salinity', 'dem'].forEach(k => {
    const btn = document.getElementById('btnRaster_' + k);
    if (btn) {
      if (k === activeKey) {
        btn.className = 'py-1 px-1 rounded bg-cyan-500/20 text-cyan-600 dark:text-cyan-300 border border-cyan-500/30 font-bold transition';
      } else {
        btn.className = 'py-1 px-1 rounded bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-slate-300 hover:text-cyan-500 transition';
      }
    }
  });

  if (!forceSet) {
    window.WEFEUserStateSync?.scheduleSave({ activeRaster: activeKey });
  }

  digitalMap.requestRender();
}

function setRasterOpacity(val) {
  if (!digitalMap) return;
  const num = parseFloat(val);
  if (!isNaN(num)) {
    digitalMap.rasterOpacity = Math.max(0.1, Math.min(1.0, num));
    if (_isCatalogRasterKey(digitalMap.activeRaster) && typeof digitalMap.updateFaoLayerStyle === 'function') {
      digitalMap.updateFaoLayerStyle(digitalMap.activeRaster, { opacity: digitalMap.rasterOpacity });
      return;
    }
  }
  window.WEFEUserStateSync?.scheduleSave({ ui: { rasterOpacity: digitalMap.rasterOpacity } });
  digitalMap.requestRender();
}

function updateLegendWidget(fieldKey) {
  const nameEl = document.getElementById('legendFieldName');
  const unitEl = document.getElementById('legendUnit');
  const minEl = document.getElementById('legendMin');
  const midEl = document.getElementById('legendMid');
  const maxEl = document.getElementById('legendMax');
  const bar = document.getElementById('legendColorBar');
  const srcEl = document.getElementById('legendSource');

  // 1. 优先读取 UN FAO / 中亚专题权威网格实时属性与目录元信息
  if (_isCatalogRasterKey(fieldKey)) {
    const meta = _getLayerMetaMerged(fieldKey);
    const style = (typeof digitalMap !== 'undefined' && typeof digitalMap.getFaoLayerStyle === 'function')
      ? digitalMap.getFaoLayerStyle(fieldKey)
      : meta.default_style;

    if (nameEl) nameEl.innerText = meta.name;
    if (unitEl) unitEl.innerText = `(${meta.unit})`;

    const vmin = Number(style.min);
    const vmax = Number(style.max);
    const vmid = (vmin + vmax) / 2;
    const dec = meta.decimals !== undefined ? Number(meta.decimals) : 1;
    const fmt = v => Number.isInteger(v) ? String(v) : v.toFixed(Math.min(dec, 2));

    if (minEl) minEl.innerText = fmt(vmin);
    if (midEl) midEl.innerText = fmt(vmid);
    if (maxEl) maxEl.innerText = fmt(vmax);

    if (bar && typeof window.getFaoPaletteGradientCss === 'function') {
      bar.style.background = window.getFaoPaletteGradientCss(style.palette_id, style.invert);
    }
    const filterNote = (style.filter_min !== null && style.filter_min !== undefined && style.filter_min !== '')
      ? ` · 过滤≤${style.filter_min}`
      : '';
    if (srcEl) srcEl.innerText = `${meta.year ? `年份 ${meta.year} · ` : ''}${meta.source} · ${meta.resolution}${filterNote}`;
    return;
  }

  // 2. 向后兼容旧版 BASIN_RASTER_FIELDS
  const fieldObj = window.BASIN_RASTER_FIELDS?.fields?.[fieldKey];
  if (!fieldObj) return;

  if (nameEl) nameEl.innerText = fieldObj.name;
  if (unitEl) unitEl.innerText = fieldObj.unit;
  if (minEl) minEl.innerText = fieldObj.range[0];
  if (midEl) midEl.innerText = Math.round((fieldObj.range[0] + fieldObj.range[1]) / 2);
  if (maxEl) maxEl.innerText = fieldObj.range[1];
  if (srcEl) srcEl.innerText = '';

  if (bar) {
    if (fieldObj.colormap === 'viridis') {
      bar.style.background = 'linear-gradient(to right, rgb(68,1,84), rgb(49,104,142), rgb(53,183,121), rgb(253,231,37))';
    } else if (fieldObj.colormap === 'ylgnbu') {
      bar.style.background = 'linear-gradient(to right, rgb(255,255,204), rgb(127,205,187), rgb(29,145,192), rgb(8,29,88))';
    } else if (fieldObj.colormap === 'spectral') {
      bar.style.background = 'linear-gradient(to right, rgb(43,131,186), rgb(171,221,164), rgb(254,201,128), rgb(215,25,28))';
    } else {
      bar.style.background = 'linear-gradient(to right, rgb(50,110,70), rgb(180,180,110), rgb(210,130,90), rgb(250,250,250))';
    }
  }
}

function _attachPanelDrag(box, handle, onEsc) {
  if (!box || !handle) return;
  let dragging = false, startX = 0, startY = 0, origL = 0, origT = 0;
  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('button')) return;
    dragging = true;
    const rect = box.getBoundingClientRect();
    startX = e.clientX;
    startY = e.clientY;
    origL = rect.left;
    origT = rect.top;
    box.style.right = 'auto';
    box.style.bottom = 'auto';
    box.style.left = origL + 'px';
    box.style.top = origT + 'px';
    e.preventDefault();
  });
  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const nx = Math.max(8, Math.min(window.innerWidth - 100, origL + (e.clientX - startX)));
    const ny = Math.max(48, Math.min(window.innerHeight - 60, origT + (e.clientY - startY)));
    box.style.left = nx + 'px';
    box.style.top = ny + 'px';
  });
  window.addEventListener('mouseup', () => { dragging = false; });
  if (typeof onEsc === 'function') {
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !box.classList.contains('hidden')) onEsc();
    });
  }
}

let _faoDamDragInit = false;

function initFaoDamPanelInteractions() {
  if (_faoDamDragInit) return;
  const box = document.getElementById('faoDamInspectorBox');
  const handle = document.getElementById('faoDamDragHandle');
  if (!box || !handle) return;
  _faoDamDragInit = true;
  _attachPanelDrag(box, handle, closeFaoDamInspector);
}

function closeFaoDamInspector() {
  const box = document.getElementById('faoDamInspectorBox');
  if (box) box.classList.add('hidden');
  if (typeof digitalMap !== 'undefined' && digitalMap && digitalMap.selectedFaoDam) {
    digitalMap.selectedFaoDam = null;
    digitalMap.requestRender();
  }
}

function _haversineKm(lon1, lat1, lon2, lat2) {
  const toRad = d => d * Math.PI / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371.0 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function _getDamScaleBadge(capHm3) {
  if (capHm3 === null || capHm3 === undefined) return '';
  if (capHm3 >= 1000) return 'I等 大(1)型枢纽';
  if (capHm3 >= 100) return 'II等 大(2)型水库';
  if (capHm3 >= 10) return 'III等 中型水库';
  return '小型水利工程';
}

function centerOnCurrentFaoDam() {
  if (!digitalMap || !digitalMap.selectedFaoDam?.geometry?.coordinates) return;
  const [lon, lat] = digitalMap.selectedFaoDam.geometry.coordinates;
  digitalMap.centerLon = lon;
  digitalMap.centerLat = lat;
  if ((digitalMap.zoomFloat || 6) < 7.5) {
    digitalMap.zoomFloat = 7.5;
    digitalMap.zoomLevel = 8;
  }
  digitalMap.requestRender();
}

function selectFaoDamById(damId) {
  if (!digitalMap || !digitalMap.geoData?.faoDams?.features) return;
  const target = digitalMap.geoData.faoDams.features.find(f => f.properties?.id === damId);
  if (!target) return;
  digitalMap.selectedFaoDam = target;
  if (target.geometry?.coordinates) {
    digitalMap.centerLon = target.geometry.coordinates[0];
    digitalMap.centerLat = target.geometry.coordinates[1];
  }
  digitalMap.requestRender();
  openFaoDamInspector(target);
}

function openFaoDamInspector(feat) {
  if (!feat) return;
  initFaoDamPanelInteractions();
  if (typeof closeHydropowerInspector === 'function') closeHydropowerInspector();
  if (typeof closeGlacierInspector === 'function') closeGlacierInspector();
  if (typeof closeRenewableInspector === 'function') closeRenewableInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();
  if (typeof window.clearRiverSelection === 'function') window.clearRiverSelection();
  if (typeof window.clearLakeSelection === 'function') window.clearLakeSelection();

  const p = feat.properties || {};
  const coords = (feat.geometry && feat.geometry.coordinates) || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  const box = document.getElementById('faoDamInspectorBox');
  if (!box) return;

  const titleEl = document.getElementById('faoDamTitle');
  const idEl = document.getElementById('faoDamIdBadge');
  const badgesEl = document.getElementById('faoDamBadges');
  const caEl = document.getElementById('faoDamCountryAdmin');
  const riverEl = document.getElementById('faoDamRiver');
  const basinEl = document.getElementById('faoDamBasin');
  const coordEl = document.getElementById('faoDamCoords');
  const capEl = document.getElementById('faoDamCapacity');
  const yaEl = document.getElementById('faoDamYearAge');
  const hEl = document.getElementById('faoDamHeight');
  const adEl = document.getElementById('faoDamAreaDepth');
  const sedEl = document.getElementById('faoDamSediment');
  const cityEl = document.getElementById('faoDamCity');
  const purpEl = document.getElementById('faoDamPurposes');
  const rankEl = document.getElementById('faoDamBasinRank');
  const lakeEl = document.getElementById('faoDamNearestLake');
  const gaugeEl = document.getElementById('faoDamNearestGauge');
  const regEl = document.getElementById('faoDamRegCoeff');
  const probeEl = document.getElementById('faoDamRasterProbe');
  const peersEl = document.getElementById('faoDamPeerDams');
  const notesEl = document.getElementById('faoDamNotesBox');
  const refsEl = document.getElementById('faoDamRefs');

  // 1. 中英双语标题
  if (titleEl) {
    const zh = p.name_zh || '';
    const en = p.alter_name ? `${p.name} / ${p.alter_name}` : (p.name || '水坝枢纽');
    titleEl.innerHTML = zh && zh !== en
      ? `<span>${zh}</span> <span class="text-[11px] font-normal text-slate-500 dark:text-slate-400">(${en})</span>`
      : en;
  }
  if (idEl) idEl.innerText = p.id || '--';

  if (badgesEl) {
    const chips = [];
    if (p.dam_status === 'planned') {
      chips.push(`<span class="px-1.5 py-0.5 rounded bg-red-500/20 text-red-700 dark:text-red-300 text-[9px] font-semibold">🚧 规划建设 (${p.planned_status || 'Planned'})</span>`);
    } else {
      chips.push(`<span class="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-700 dark:text-blue-300 text-[9px] font-semibold">✓ 已建大坝</span>`);
    }
    if (p.region) chips.push(`<span class="px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-white/10 text-slate-600 dark:text-slate-300 text-[9px] font-medium">${p.region}</span>`);
    const scaleLbl = _getDamScaleBadge(p.capacity_hm3);
    if (scaleLbl) chips.push(`<span class="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[9px] font-semibold">${scaleLbl}</span>`);
    if (p.mw_install) chips.push(`<span class="px-1.5 py-0.5 rounded bg-orange-500/20 text-orange-700 dark:text-orange-300 text-[9px] font-semibold">⚡ ${Number(p.mw_install).toLocaleString()} MW</span>`);
    const isShared = /shared|joint/i.test(`${p.admin || ''} ${p.notes || ''}`);
    if (isShared) chips.push(`<span class="px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 text-[9px] font-semibold">🌐 跨界共享</span>`);
    if (p.validated) chips.push(`<span class="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[9px] font-semibold">✓ FAO核验</span>`);
    if (p.coord_calibrated) chips.push(`<span class="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9px]">📍 实坝址校正</span>`);
    badgesEl.innerHTML = chips.join('');
  }

  // 2. 双语国家/河流/流域归属
  if (caEl) {
    const cTxt = p.country_zh ? `${p.country_zh} (${p.country || ''})` : (p.country || '');
    caEl.innerText = [cTxt, p.admin].filter(Boolean).join(' · ') || '--';
  }
  if (riverEl) {
    riverEl.innerText = p.river_zh && p.river_zh !== p.river ? `${p.river_zh} (${p.river})` : (p.river || '--');
  }
  if (basinEl) {
    const maj = p.maj_basin_zh ? `${p.maj_basin_zh}` : (p.maj_basin || '');
    const sub = p.sub_basin_zh && p.sub_basin !== p.maj_basin ? p.sub_basin_zh : (p.sub_basin && p.sub_basin !== p.maj_basin ? p.sub_basin : '');
    basinEl.innerText = [maj, sub].filter(Boolean).join(' / ') || '--';
  }
  if (coordEl) coordEl.innerText = `${lon.toFixed(4)}°E, ${lat.toFixed(4)}°N`;

  // 3. 工程规模与参数
  if (capEl) {
    if (p.capacity_hm3 !== null && p.capacity_hm3 !== undefined) {
      const yiM3 = p.capacity_hm3 / 100.0;
      const yiStr = yiM3 >= 10 ? yiM3.toFixed(1) : (yiM3 >= 0.1 ? yiM3.toFixed(2) : yiM3.toFixed(3));
      capEl.innerText = `${yiStr} 亿 m³`;
    } else if (p.mw_install) {
      capEl.innerText = `装机 ${Number(p.mw_install).toLocaleString()} MW`;
    } else {
      capEl.innerText = '--';
    }
  }
  if (yaEl) {
    if (p.dam_status === 'planned') {
      yaEl.innerText = `规划建设 (${p.planned_status || 'Planned'})`;
    } else if (p.completed) {
      const age = Math.max(0, new Date().getFullYear() - Number(p.completed));
      yaEl.innerText = `${p.completed} 年 (运行 ${age} 年)`;
    } else {
      yaEl.innerText = '已建成';
    }
  }
  if (hEl) {
    if (p.height_m) {
      const capPerM = (p.capacity_hm3 && p.height_m > 0) ? ` · ${((p.capacity_hm3 * 100) / p.height_m).toFixed(0)} 万 m³/m` : '';
      hEl.innerText = `${p.height_m} m${capPerM}`;
    } else {
      hEl.innerText = '--';
    }
  }
  if (adEl) {
    if (p.area_km2) {
      let depthTxt = '';
      if (p.capacity_hm3 && p.area_km2 > 0) {
        const estDepth = p.capacity_hm3 / p.area_km2;
        if (estDepth >= 0.5 && estDepth <= 300) {
          depthTxt = ` / 水深~${estDepth.toFixed(1)}m`;
        }
      }
      adEl.innerText = `${p.area_km2} km²${depthTxt}`;
    } else {
      adEl.innerText = '--';
    }
  }
  if (sedEl) sedEl.innerText = p.sediment ? `${p.sediment}` : '--';
  if (cityEl) cityEl.innerText = p.nearest_city || '--';

  if (purpEl) {
    const purps = Array.isArray(p.purposes) ? p.purposes : [];
    if (purps.length) {
      purpEl.innerHTML = purps.map(t =>
        `<span class="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/25 text-[10px] font-medium">${t}</span>`
      ).join('');
    } else {
      purpEl.innerHTML = '<span class="text-[10px] text-slate-400">未注明</span>';
    }
  }

  // 4. 同流域枢纽群排名与库容占比 + 上下游快捷切换
  const allDams = digitalMap?.geoData?.faoDams?.features || [];
  const groupKey = p.maj_basin || p.country || '';
  const peers = groupKey
    ? allDams.filter(d => (p.maj_basin ? d.properties?.maj_basin === p.maj_basin : d.properties?.country === p.country))
    : [];
  const sortedPeers = [...peers].sort((a, b) => (b.properties?.capacity_hm3 || 0) - (a.properties?.capacity_hm3 || 0));
  if (rankEl) {
    if (peers.length > 0) {
      const idx = sortedPeers.findIndex(d => d.properties?.id === p.id);
      const totalCap = peers.reduce((acc, d) => acc + (d.properties?.capacity_hm3 || 0), 0);
      const share = (totalCap > 0 && p.capacity_hm3) ? ` · 占${((p.capacity_hm3 / totalCap) * 100).toFixed(1)}%` : '';
      const scopeName = p.maj_basin_zh || p.country_zh || groupKey;
      rankEl.innerText = `${scopeName} 第 ${idx >= 0 ? idx + 1 : '-'}/${peers.length} 座${share}`;
    } else {
      rankEl.innerText = '';
    }
  }
  if (peersEl) {
    const otherPeers = sortedPeers.filter(d => d.properties?.id !== p.id && d.properties?.capacity_hm3).slice(0, 3);
    if (otherPeers.length > 0) {
      peersEl.innerHTML = `<div class="text-[9px] text-slate-400">同流域/区域大型枢纽快捷切换:</div><div class="flex flex-wrap gap-1">${otherPeers.map(d => {
        const dp = d.properties;
        const lbl = (dp.name_zh || dp.name).replace(/水坝$/, '');
        const dpYi = dp.capacity_hm3 / 100.0;
        const dpYiStr = dpYi >= 10 ? dpYi.toFixed(1) : (dpYi >= 0.1 ? dpYi.toFixed(2) : dpYi.toFixed(3));
        return `<button type="button" onclick="selectFaoDamById('${dp.id}')" class="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-800/80 hover:bg-amber-500/20 border border-slate-200 dark:border-white/10 text-[9px] text-slate-700 dark:text-slate-200 transition">${lbl} (${dpYiStr} 亿m³)</button>`;
      }).join('')}</div>`;
      peersEl.classList.remove('hidden');
    } else {
      peersEl.classList.add('hidden');
    }
  }

  // 5. 邻近水库/湖泊关联 (≤ 35 km, 一键查看卫星水位/面积)
  if (lakeEl) {
    const lakes = digitalMap?.geoData?.lakes?.features || [];
    let bestLake = null;
    let bestLakeKm = 99999;
    for (const lf of lakes) {
      const g = lf.geometry;
      if (!g || !g.coordinates) continue;
      const ring = g.type === 'Polygon' ? g.coordinates[0] : (g.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null);
      if (!ring || !ring.length) continue;
      // 取部分采样顶点最小距离快速估算
      const step = Math.max(1, Math.floor(ring.length / 24));
      for (let i = 0; i < ring.length; i += step) {
        const dKm = _haversineKm(lon, lat, ring[i][0], ring[i][1]);
        if (dKm < bestLakeKm) {
          bestLakeKm = dKm;
          bestLake = lf;
        }
      }
    }
    if (bestLake && bestLakeKm <= 35) {
      const lp = bestLake.properties || {};
      const lName = lp.name_zh || lp.name || '关联水库';
      window._currentDamLinkedLake = bestLake;
      lakeEl.innerHTML = `
        <span class="truncate">🌊 关联湖库: <strong class="text-slate-800 dark:text-white">${lName}</strong> (${bestLakeKm.toFixed(1)} km)</span>
        <button type="button" onclick="if(window._currentDamLinkedLake && window.routeLakeToRightPanel){ window.routeLakeToRightPanel(window._currentDamLinkedLake); }" class="px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[9px] font-semibold shrink-0 transition">卫星水位</button>
      `;
      lakeEl.classList.remove('hidden');
    } else {
      lakeEl.classList.add('hidden');
    }
  }

  // 6. 自动匹配最近 GRDC 实测水文站 & 计算库容-年径流调节系数 β
  if (gaugeEl) {
    const stations = digitalMap?.geoData?.grdcStations?.features || [];
    let bestSt = null;
    let bestKm = 99999;
    for (const st of stations) {
      if (!st.geometry?.coordinates) continue;
      const [slon, slat] = st.geometry.coordinates;
      const dKm = _haversineKm(lon, lat, slon, slat);
      if (dKm < bestKm) {
        bestKm = dKm;
        bestSt = st;
      }
    }
    if (bestSt && bestKm <= 200) {
      const sp = bestSt.properties || {};
      const sName = sp.name_zh ? `${sp.name_zh}` : (sp.station || sp.name || '实测站');
      const qMean = sp.mean_q_m3s || sp.mean_discharge || null;
      const qTxt = qMean ? ` · 均流 ${Number(qMean).toFixed(1)} m³/s` : '';
      window._currentNearestDamGauge = bestSt;
      gaugeEl.innerHTML = `
        <span class="truncate">📡 最近测站: <strong class="text-slate-800 dark:text-white">${sName}</strong> (${bestKm.toFixed(1)} km${qTxt})</span>
        <button type="button" onclick="if(window._currentNearestDamGauge && window.routeGrdcStationToRightPanel){ window.routeGrdcStationToRightPanel(window._currentNearestDamGauge); }" class="px-1.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[9px] font-semibold shrink-0 transition">查看径流</button>
      `;
      if (regEl && qMean && Number(qMean) > 0 && p.capacity_hm3) {
        const annualW_hm3 = Number(qMean) * 31.536; // 1 m3/s * 1 yr = 31.536 hm3
        const beta = p.capacity_hm3 / annualW_hm3;
        const regType = beta >= 1.0 ? '多年调节水库' : (beta >= 0.25 ? '年调节水库' : (beta >= 0.05 ? '季调节水库' : '径流式/日调节'));
        const annualW_yi = annualW_hm3 / 100.0;
        const annualStr = annualW_yi >= 10 ? annualW_yi.toFixed(1) : annualW_yi.toFixed(2);
        regEl.innerText = `📐 估算年径流 ${annualStr} 亿 m³ · 库容系数 β=${beta.toFixed(2)} (${regType})`;
        regEl.classList.remove('hidden');
      } else if (regEl) {
        regEl.classList.add('hidden');
      }
    } else {
      gaugeEl.innerText = '200 km 内暂无关联 GRDC 实测站';
      if (regEl) regEl.classList.add('hidden');
    }
  }

  // 7. 坝址网格实时物理值探针
  if (probeEl) {
    if (digitalMap && digitalMap.activeRaster && digitalMap.activeRaster !== 'none' && typeof digitalMap.getPixelValueAt === 'function') {
      const pv = digitalMap.getPixelValueAt(lon, lat);
      if (pv) {
        probeEl.innerText = `🌐 当前网格读数 · ${pv.name}: ${pv.value} ${pv.unit}`;
        probeEl.classList.remove('hidden');
      } else {
        probeEl.classList.add('hidden');
      }
    } else {
      probeEl.classList.add('hidden');
    }
  }

  if (notesEl) {
    if (p.notes) {
      notesEl.innerText = `备注: ${p.notes}`;
      notesEl.classList.remove('hidden');
    } else {
      notesEl.classList.add('hidden');
    }
  }

  if (refsEl) {
    const rTxt = [p.refer ? `Ref:${p.refer}` : '', p.other_ref ? `Other:${p.other_ref}` : ''].filter(Boolean).join(' · ');
    refsEl.innerText = rTxt || 'FAO WFS';
  }

  box.classList.remove('hidden');

  // 将水电站信息卡智能定位到鼠标点击/水电站符号附近，并自动避让视口边缘
  let ax = anchorX;
  let ay = anchorY;
  if ((ax === null || ay === null) && digitalMap && typeof digitalMap.lonLatToScreen === 'function') {
    const pt = digitalMap.lonLatToScreen(lon, lat);
    const rect = digitalMap.canvas ? digitalMap.canvas.getBoundingClientRect() : { left: 0, top: 0 };
    ax = rect.left + pt.x;
    ay = rect.top + pt.y;
  }
  if (typeof ax === 'number' && typeof ay === 'number' && !Number.isNaN(ax) && !Number.isNaN(ay)) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const boxW = box.offsetWidth || 384;
    const boxH = Math.min(box.offsetHeight || 460, vh * 0.82);
    const gap = 38;
    let left = ax + gap;
    if (left + boxW > vw - 12) {
      left = ax - boxW - gap;
    }
    left = Math.max(12, Math.min(vw - boxW - 12, left));
    let top = ay - Math.min(72, boxH * 0.22);
    top = Math.max(64, Math.min(vh - boxH - 12, top));
    box.style.right = 'auto';
    box.style.bottom = 'auto';
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }
}

// =========================================================================
// 全球水电站详情悬浮信息卡 (WRI Global Power Plant Database)
// =========================================================================

let _hydroPanelDragInit = false;

function initHydropowerPanelInteractions() {
  if (_hydroPanelDragInit) return;
  const box = document.getElementById('hydropowerInspectorBox');
  const header = document.getElementById('hydroInspectorHeader');
  if (!box || !header) return;
  _hydroPanelDragInit = true;
  _attachPanelDrag(box, header, closeHydropowerInspector);
}

function closeHydropowerInspector() {
  const box = document.getElementById('hydropowerInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap) {
    digitalMap.selectedHydropower = null;
    digitalMap.requestRender();
  }
}

function centerOnCurrentHydropower() {
  if (!digitalMap || !digitalMap.selectedHydropower || !digitalMap.selectedHydropower.geometry) return;
  const [lon, lat] = digitalMap.selectedHydropower.geometry.coordinates;
  digitalMap.centerLon = lon;
  digitalMap.centerLat = lat;
  if (digitalMap.zoomFloat < 6.5) digitalMap.zoomFloat = 6.5;
  digitalMap.requestRender();
}

function selectHydropowerById(hydroId) {
  if (!digitalMap || !digitalMap.geoData?.hydropower?.features) return;
  const target = digitalMap.geoData.hydropower.features.find(f => f.properties?.id === hydroId);
  if (!target) return;
  digitalMap.selectedHydropower = target;
  if (target.geometry?.coordinates) {
    digitalMap.centerLon = target.geometry.coordinates[0];
    digitalMap.centerLat = target.geometry.coordinates[1];
    if (digitalMap.zoomFloat < 6.2) digitalMap.zoomFloat = 6.2;
  }
  digitalMap.requestRender();
  openHydropowerInspector(target);
}

function _getHydroTierBadge(capMw) {
  const c = Number(capMw) || 0;
  if (c >= 1000) return { label: '特大型 (≥1000 MW)', cls: 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/30' };
  if (c >= 100) return { label: '大型 (100–1000 MW)', cls: 'bg-violet-500/20 text-violet-700 dark:text-violet-300 border-violet-500/30' };
  if (c >= 10) return { label: '中型 (10–100 MW)', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/25' };
  return { label: '小型 (<10 MW)', cls: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 border-slate-400/25' };
}

function openHydropowerInspector(feat, anchorX = null, anchorY = null) {
  if (!feat) return;
  initHydropowerPanelInteractions();
  if (typeof closeFaoDamInspector === 'function') closeFaoDamInspector();
  if (typeof closeGlacierInspector === 'function') closeGlacierInspector();
  if (typeof closeRenewableInspector === 'function') closeRenewableInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();
  if (typeof window.clearRiverSelection === 'function') window.clearRiverSelection();
  if (typeof window.clearLakeSelection === 'function') window.clearLakeSelection();

  const p = feat.properties || {};
  const coords = (feat.geometry && feat.geometry.coordinates) || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);
  const box = document.getElementById('hydropowerInspectorBox');
  if (!box) return;

  const titleEl = document.getElementById('hydroTitle');
  const subTitleEnEl = document.getElementById('hydroSubTitleEn');
  const idEl = document.getElementById('hydroIdBadge');
  const badgesEl = document.getElementById('hydroBadges');
  const countryEl = document.getElementById('hydroCountry');
  const ownerEl = document.getElementById('hydroOwner');
  const coordEl = document.getElementById('hydroCoords');
  const capEl = document.getElementById('hydroCapacity');
  const genLblEl = document.getElementById('hydroGenLabel');
  const genEl = document.getElementById('hydroGeneration');
  const utilEl = document.getElementById('hydroUtilHours');
  const commEl = document.getElementById('hydroCommYear');
  const seriesBox = document.getElementById('hydroSeriesBox');
  const seriesAvgEl = document.getElementById('hydroSeriesAvg');
  const seriesBarsEl = document.getElementById('hydroSeriesBars');
  const rankEl = document.getElementById('hydroCountryRank');
  const damEl = document.getElementById('hydroNearestDam');
  const lakeEl = document.getElementById('hydroNearestLake');
  const gaugeEl = document.getElementById('hydroNearestGauge');
  const peersEl = document.getElementById('hydroPeerPlants');
  const srcEl = document.getElementById('hydroSource');
  const urlEl = document.getElementById('hydroUrlLink');

  if (titleEl) {
    titleEl.innerText = p.name_zh || p.name || '水电站';
  }
  if (subTitleEnEl) {
    if (p.name && p.name !== p.name_zh) {
      subTitleEnEl.innerText = p.name;
      subTitleEnEl.classList.remove('hidden');
    } else {
      subTitleEnEl.innerText = '';
      subTitleEnEl.classList.add('hidden');
    }
  }
  if (idEl) idEl.innerText = p.id || '--';

  if (badgesEl) {
    const tier = _getHydroTierBadge(p.capacity_mw);
    const items = [
      `<span class="px-1.5 py-0.5 rounded border text-[9px] font-semibold ${tier.cls}">${tier.label}</span>`,
      `<span class="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-700 dark:text-cyan-300 border border-cyan-500/25 text-[9px]">💧 水力发电</span>`
    ];
    badgesEl.innerHTML = items.join('');
  }

  if (countryEl) {
    countryEl.innerText = p.country_zh && p.country && p.country_zh !== p.country
      ? `${p.country_zh} (${p.country})`
      : (p.country_zh || p.country || '--');
  }
  if (ownerEl) ownerEl.innerText = p.owner || '未注明';
  if (coordEl) coordEl.innerText = `${lon.toFixed(4)}°E, ${lat.toFixed(4)}°N`;

  // 装机容量
  if (capEl) {
    if (p.capacity_mw !== null && p.capacity_mw !== undefined) {
      const mw = Number(p.capacity_mw);
      capEl.innerText = mw >= 1000
        ? `${mw.toLocaleString()} MW (${(mw / 1000).toFixed(2)} GW)`
        : `${mw.toLocaleString()} MW`;
    } else {
      capEl.innerText = '--';
    }
  }

  // 年发电量
  if (genLblEl) {
    if (p.gen_year) {
      genLblEl.innerText = `年发电量 (${p.gen_year}${p.gen_is_est ? ' 估算' : ' 实测'})`;
    } else {
      genLblEl.innerText = '年发电量';
    }
  }
  if (genEl) {
    if (p.gen_gwh !== null && p.gen_gwh !== undefined) {
      const gwh = Number(p.gen_gwh);
      const yiKwh = (gwh / 100.0).toFixed(2);
      genEl.innerText = `${gwh.toLocaleString()} GWh (${yiKwh} 亿度)`;
    } else {
      genEl.innerText = '暂无记录';
    }
  }

  // 利用小时数与容量因子
  if (utilEl) {
    if (p.util_hours !== null && p.util_hours !== undefined) {
      const cf = Math.min(100, (Number(p.util_hours) / 8760) * 100);
      utilEl.innerText = `${Number(p.util_hours).toLocaleString()} h/yr (${cf.toFixed(1)}%)`;
    } else {
      utilEl.innerText = '--';
    }
  }

  // 投产年份
  if (commEl) {
    if (p.commissioning_year) {
      const age = Math.max(0, new Date().getFullYear() - Number(p.commissioning_year));
      commEl.innerText = `${p.commissioning_year} 年 (运行 ${age} 年)`;
    } else {
      commEl.innerText = '--';
    }
  }

  // 2013-2019 实测发电量序列条形图
  if (seriesBox && seriesBarsEl) {
    const series = p.gen_series;
    if (series && Object.keys(series).length >= 2) {
      const yrs = ['2013', '2014', '2015', '2016', '2017', '2018', '2019'];
      const vals = yrs.map(y => series[y] !== undefined ? Number(series[y]) : null);
      const validVals = vals.filter(v => v !== null);
      const maxVal = Math.max(...validVals, 1);
      const avgVal = validVals.reduce((a, b) => a + b, 0) / validVals.length;
      if (seriesAvgEl) seriesAvgEl.innerText = `均值 ${avgVal.toFixed(1)} GWh`;
      seriesBarsEl.innerHTML = yrs.map((y, idx) => {
        const v = vals[idx];
        const pct = v !== null ? Math.max(12, Math.round((v / maxVal) * 100)) : 8;
        const barCls = v !== null ? 'bg-emerald-500/80 dark:bg-emerald-400/80' : 'bg-slate-300/40 dark:bg-slate-700/40';
        const tip = v !== null ? `${y}: ${v} GWh` : `${y}: 无数据`;
        return `<div class="flex flex-col items-center justify-end h-full gap-0.5" title="${tip}">
          <div class="w-full rounded-t ${barCls}" style="height:${pct}%"></div>
          <span class="text-[8px] font-mono text-slate-400">${y.slice(2)}</span>
        </div>`;
      }).join('');
      seriesBox.classList.remove('hidden');
    } else {
      seriesBox.classList.add('hidden');
    }
  }

  // 同国排名与装机占比
  const allPlants = digitalMap?.geoData?.hydropower?.features || [];
  const sameCountry = p.country
    ? allPlants.filter(d => d.properties?.country === p.country)
    : [];
  const sortedCountry = [...sameCountry].sort((a, b) => (b.properties?.capacity_mw || 0) - (a.properties?.capacity_mw || 0));
  if (rankEl) {
    if (sameCountry.length > 0) {
      const idx = sortedCountry.findIndex(d => d.properties?.id === p.id);
      const totalMw = sameCountry.reduce((acc, d) => acc + (d.properties?.capacity_mw || 0), 0);
      const share = (totalMw > 0 && p.capacity_mw) ? ` · 占${((p.capacity_mw / totalMw) * 100).toFixed(1)}%` : '';
      rankEl.innerText = `${p.country_zh || p.country} 第 ${idx >= 0 ? idx + 1 : '-'}/${sameCountry.length} 座${share}`;
    } else {
      rankEl.innerText = '';
    }
  }

  if (peersEl) {
    const otherPeers = sortedCountry.filter(d => d.properties?.id !== p.id && d.properties?.capacity_mw).slice(0, 3);
    if (otherPeers.length > 0) {
      peersEl.innerHTML = `<div class="text-[9px] text-slate-400">同国主力水电站快捷切换:</div><div class="flex flex-wrap gap-1">${otherPeers.map(d => {
        const dp = d.properties;
        const lbl = (dp.name_zh || dp.name).replace(/水电站$/, '');
        return `<button type="button" onclick="selectHydropowerById('${dp.id}')" class="px-1.5 py-0.5 rounded bg-white/80 dark:bg-slate-800/80 hover:bg-purple-500/20 border border-slate-200 dark:border-white/10 text-[9px] text-slate-700 dark:text-slate-200 transition">${lbl} (${dp.capacity_mw}MW)</button>`;
      }).join('')}</div>`;
      peersEl.classList.remove('hidden');
    } else {
      peersEl.classList.add('hidden');
    }
  }

  // 关联 25 km 内 FAO 水坝
  if (damEl) {
    const dams = digitalMap?.geoData?.faoDams?.features || [];
    let bestDam = null;
    let bestDamKm = 99999;
    for (const df of dams) {
      if (!df.geometry?.coordinates) continue;
      const [dlon, dlat] = df.geometry.coordinates;
      const dKm = _haversineKm(lon, lat, dlon, dlat);
      if (dKm < bestDamKm) {
        bestDamKm = dKm;
        bestDam = df;
      }
    }
    if (bestDam && bestDamKm <= 25) {
      const dp = bestDam.properties || {};
      const dName = dp.name_zh || dp.name || '关联大坝';
      damEl.innerHTML = `
        <span class="truncate">🏗️ 关联水坝: <strong class="text-slate-800 dark:text-white">${dName}</strong> (${bestDamKm.toFixed(1)} km)</span>
        <button type="button" onclick="selectFaoDamById('${dp.id}')" class="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[9px] font-semibold shrink-0 transition">水坝档案</button>
      `;
      damEl.classList.remove('hidden');
    } else {
      damEl.classList.add('hidden');
    }
  }

  // 关联 35 km 内水库/湖泊
  if (lakeEl) {
    const lakes = digitalMap?.geoData?.lakes?.features || [];
    let bestLake = null;
    let bestLakeKm = 99999;
    for (const lf of lakes) {
      const g = lf.geometry;
      if (!g || !g.coordinates) continue;
      const ring = g.type === 'Polygon' ? g.coordinates[0] : (g.type === 'MultiPolygon' ? g.coordinates[0]?.[0] : null);
      if (!ring || !ring.length) continue;
      const step = Math.max(1, Math.floor(ring.length / 24));
      for (let i = 0; i < ring.length; i += step) {
        const dKm = _haversineKm(lon, lat, ring[i][0], ring[i][1]);
        if (dKm < bestLakeKm) {
          bestLakeKm = dKm;
          bestLake = lf;
        }
      }
    }
    if (bestLake && bestLakeKm <= 35) {
      const lp = bestLake.properties || {};
      const lName = lp.name_zh || lp.name || '关联水库';
      window._currentHydroLinkedLake = bestLake;
      lakeEl.innerHTML = `
        <span class="truncate">🌊 关联湖库: <strong class="text-slate-800 dark:text-white">${lName}</strong> (${bestLakeKm.toFixed(1)} km)</span>
        <button type="button" onclick="if(window._currentHydroLinkedLake && window.routeLakeToRightPanel){ window.routeLakeToRightPanel(window._currentHydroLinkedLake); }" class="px-1.5 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-[9px] font-semibold shrink-0 transition">卫星水位</button>
      `;
      lakeEl.classList.remove('hidden');
    } else {
      lakeEl.classList.add('hidden');
    }
  }

  // 关联 150 km 内最近 GRDC 实测水文站
  if (gaugeEl) {
    const stations = digitalMap?.geoData?.grdcStations?.features || [];
    let bestSt = null;
    let bestKm = 99999;
    for (const st of stations) {
      if (!st.geometry?.coordinates) continue;
      const [slon, slat] = st.geometry.coordinates;
      const dKm = _haversineKm(lon, lat, slon, slat);
      if (dKm < bestKm) {
        bestKm = dKm;
        bestSt = st;
      }
    }
    if (bestSt && bestKm <= 150) {
      const sp = bestSt.properties || {};
      const sName = sp.name_zh ? `${sp.name_zh}` : (sp.station || sp.name || '实测站');
      const qMean = sp.mean_q_m3s || sp.mean_discharge || null;
      const qTxt = qMean ? ` · 均流 ${Number(qMean).toFixed(1)} m³/s` : '';
      window._currentNearestHydroGauge = bestSt;
      gaugeEl.innerHTML = `
        <span class="truncate">📡 最近测站: <strong class="text-slate-800 dark:text-white">${sName}</strong> (${bestKm.toFixed(1)} km${qTxt})</span>
        <button type="button" onclick="if(window._currentNearestHydroGauge && window.routeGrdcStationToRightPanel){ window.routeGrdcStationToRightPanel(window._currentNearestHydroGauge); }" class="px-1.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[9px] font-semibold shrink-0 transition">查看径流</button>
      `;
    } else {
      gaugeEl.innerText = '150 km 内暂无关联 GRDC 实测站';
    }
  }

  if (srcEl) srcEl.innerText = p.source ? `WRI GPPDB · ${p.source}` : 'WRI Global Power Plant DB';
  if (urlEl) {
    if (p.url && /^https?:\/\//i.test(p.url)) {
      urlEl.href = p.url;
      urlEl.classList.remove('hidden');
    } else {
      urlEl.classList.add('hidden');
    }
  }

  box.classList.remove('hidden');

  // 定位到锚点附近并避让视口边缘
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

function _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat) {
  let ax = anchorX;
  let ay = anchorY;
  if ((ax === null || ay === null) && digitalMap && typeof digitalMap.lonLatToScreen === 'function') {
    const pt = digitalMap.lonLatToScreen(lon, lat);
    const rect = digitalMap.canvas ? digitalMap.canvas.getBoundingClientRect() : { left: 0, top: 0 };
    ax = rect.left + pt.x;
    ay = rect.top + pt.y;
  }
  if (typeof ax === 'number' && typeof ay === 'number' && !Number.isNaN(ax) && !Number.isNaN(ay)) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    const boxW = box.offsetWidth || 360;
    const boxH = Math.min(box.offsetHeight || 420, vh * 0.82);
    const gap = 38;
    let left = ax + gap;
    if (left + boxW > vw - 12) left = ax - boxW - gap;
    left = Math.max(12, Math.min(vw - boxW - 12, left));
    let top = ay - Math.min(72, boxH * 0.22);
    top = Math.max(64, Math.min(vh - boxH - 12, top));
    box.style.right = 'auto';
    box.style.bottom = 'auto';
    box.style.left = `${Math.round(left)}px`;
    box.style.top = `${Math.round(top)}px`;
  }
}

// =========================================================================
// 全球山地冰川编目悬浮信息卡
// =========================================================================

let _glacierDragInit = false;

function closeGlacierInspector() {
  const box = document.getElementById('glacierInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap && digitalMap.selectedGlacier) {
    digitalMap.selectedGlacier = null;
    digitalMap.requestRender();
  }
}

function openGlacierInspector(feat, anchorX = null, anchorY = null) {
  if (!feat) return;
  const box = document.getElementById('glacierInspectorBox');
  const header = document.getElementById('glacierInspectorHeader');
  if (!box) return;
  if (!_glacierDragInit && header) {
    _glacierDragInit = true;
    _attachPanelDrag(box, header, closeGlacierInspector);
  }
  if (typeof closeFaoDamInspector === 'function') closeFaoDamInspector();
  if (typeof closeHydropowerInspector === 'function') closeHydropowerInspector();
  if (typeof closeRenewableInspector === 'function') closeRenewableInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();

  const p = feat.properties || {};
  const cent = p.centroid || [0, 0];
  const lon = Number(cent[0] || 0);
  const lat = Number(cent[1] || 0);

  const titleEl = document.getElementById('glacierTitle');
  const subEl = document.getElementById('glacierSubTitleEn');
  const areaEl = document.getElementById('glacierArea');
  const volEl = document.getElementById('glacierVolumeEst');
  const regEl = document.getElementById('glacierRegion');
  const coordEl = document.getElementById('glacierCoords');
  const idEl = document.getElementById('glacierIdBadge');
  const hydroEl = document.getElementById('glacierHydroLink');

  if (titleEl) titleEl.innerText = p.name_zh || p.name || '山地冰川';
  if (subEl) subEl.innerText = (p.name && p.name !== p.name_zh) ? p.name : '';
  const areaKm2 = Number(p.area_km2 || 0);
  if (areaEl) areaEl.innerText = `${areaKm2.toLocaleString()} km²`;
  if (volEl) {
    // 基于 Bahr et al. 经验公式 V ≈ 0.034 * A^1.36 (km³) 估算冰储量水当量 (亿 m³)
    const volKm3 = 0.034 * Math.pow(Math.max(0.01, areaKm2), 1.36);
    const yiM3 = volKm3 * 10 * 0.9; // 冰密度 ~0.9
    volEl.innerText = `~${yiM3 >= 10 ? yiM3.toFixed(1) : yiM3.toFixed(2)} 亿 m³`;
  }
  if (regEl) regEl.innerText = p.region_zh || '--';
  if (coordEl) coordEl.innerText = `${lon.toFixed(3)}°E, ${lat.toFixed(3)}°N`;
  if (idEl) idEl.innerText = p.id || '--';

  if (hydroEl) {
    const hydros = digitalMap?.geoData?.hydropower?.features || [];
    let bestH = null, bestKm = 99999;
    for (const hf of hydros) {
      if (!hf.geometry?.coordinates) continue;
      const dKm = _haversineKm(lon, lat, hf.geometry.coordinates[0], hf.geometry.coordinates[1]);
      if (dKm < bestKm) { bestKm = dKm; bestH = hf; }
    }
    if (bestH && bestKm <= 120) {
      const hp = bestH.properties || {};
      hydroEl.innerHTML = `
        <span class="truncate">⚡ 下游最近水电站: <strong class="text-slate-800 dark:text-white">${hp.name_zh || hp.name}</strong> (${bestKm.toFixed(0)} km)</span>
        <button type="button" onclick="selectHydropowerById('${hp.id}')" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-[9px] font-semibold shrink-0 transition">查看电站</button>
      `;
      hydroEl.classList.remove('hidden');
    } else {
      hydroEl.classList.add('hidden');
    }
  }

  box.classList.remove('hidden');
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

// =========================================================================
// 全球光伏与风电新能源电站悬浮信息卡
// =========================================================================

let _renDragInit = false;

function closeRenewableInspector() {
  const box = document.getElementById('renewableInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap && digitalMap.selectedRenewable) {
    digitalMap.selectedRenewable = null;
    digitalMap.requestRender();
  }
}

function openRenewableInspector(feat, anchorX = null, anchorY = null) {
  if (!feat) return;
  const box = document.getElementById('renewableInspectorBox');
  const header = document.getElementById('renewableInspectorHeader');
  if (!box) return;
  if (!_renDragInit && header) {
    _renDragInit = true;
    _attachPanelDrag(box, header, closeRenewableInspector);
  }
  if (typeof closeFaoDamInspector === 'function') closeFaoDamInspector();
  if (typeof closeHydropowerInspector === 'function') closeHydropowerInspector();
  if (typeof closeGlacierInspector === 'function') closeGlacierInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();

  const p = feat.properties || {};
  const coords = feat.geometry?.coordinates || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);

  const titleEl = document.getElementById('renTitle');
  const subEl = document.getElementById('renSubTitleEn');
  const idEl = document.getElementById('renIdBadge');
  const fuelEl = document.getElementById('renFuelBadge');
  const countryEl = document.getElementById('renCountry');
  const ownerEl = document.getElementById('renOwner');
  const coordEl = document.getElementById('renCoords');
  const capEl = document.getElementById('renCapacity');
  const genLblEl = document.getElementById('renGenLabel');
  const genEl = document.getElementById('renGeneration');
  const utilEl = document.getElementById('renUtilHours');
  const commEl = document.getElementById('renCommYear');
  const compEl = document.getElementById('renHydroComplement');
  const srcEl = document.getElementById('renSource');
  const urlEl = document.getElementById('renUrlLink');

  if (titleEl) titleEl.innerText = p.name_zh || p.name || '新能源电站';
  if (subEl) subEl.innerText = (p.name && p.name !== p.name_zh) ? p.name : '';
  if (idEl) idEl.innerText = p.id || '--';
  if (fuelEl) fuelEl.innerText = p.fuel === 'Solar' ? '☀️ 光伏发电' : '🌬️ 风力发电';
  if (countryEl) countryEl.innerText = p.country_zh ? `${p.country_zh} (${p.country})` : (p.country || '--');
  if (ownerEl) ownerEl.innerText = p.owner || '未注明';
  if (coordEl) coordEl.innerText = `${lon.toFixed(4)}°E, ${lat.toFixed(4)}°N`;

  if (capEl) capEl.innerText = p.capacity_mw !== null ? `${Number(p.capacity_mw).toLocaleString()} MW` : '--';
  if (genLblEl) genLblEl.innerText = p.gen_year ? `年发电量 (${p.gen_year}${p.gen_is_est ? ' 估算' : ' 实测'})` : '年发电量';
  if (genEl) genEl.innerText = p.gen_gwh !== null && p.gen_gwh !== undefined ? `${Number(p.gen_gwh).toLocaleString()} GWh` : '暂无记录';
  if (utilEl) utilEl.innerText = p.util_hours ? `${Number(p.util_hours).toLocaleString()} h/yr` : '--';
  if (commEl) commEl.innerText = p.commissioning_year ? `${p.commissioning_year} 年` : '--';

  // 水-风-光多能互补：检索 80 km 内最近水电站
  if (compEl) {
    const hydros = digitalMap?.geoData?.hydropower?.features || [];
    let bestH = null, bestKm = 99999;
    for (const hf of hydros) {
      if (!hf.geometry?.coordinates) continue;
      const dKm = _haversineKm(lon, lat, hf.geometry.coordinates[0], hf.geometry.coordinates[1]);
      if (dKm < bestKm) { bestKm = dKm; bestH = hf; }
    }
    if (bestH && bestKm <= 80) {
      const hp = bestH.properties || {};
      compEl.innerHTML = `
        <span class="truncate">⚡ 互补水电站: <strong class="text-slate-800 dark:text-white">${hp.name_zh || hp.name}</strong> (${bestKm.toFixed(1)} km)</span>
        <button type="button" onclick="selectHydropowerById('${hp.id}')" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-[9px] font-semibold shrink-0 transition">联动水电</button>
      `;
      compEl.classList.remove('hidden');
    } else {
      compEl.classList.add('hidden');
    }
  }

  if (srcEl) srcEl.innerText = p.source ? `WRI GPPDB · ${p.source}` : 'WRI Global Power Plant DB';
  if (urlEl) {
    if (p.url && /^https?:\/\//i.test(p.url)) { urlEl.href = p.url; urlEl.classList.remove('hidden'); }
    else { urlEl.classList.add('hidden'); }
  }

  box.classList.remove('hidden');
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

// =========================================================================
// 淡水质量监测站悬浮信息卡 (WQP)
// =========================================================================

let _wqDragInit = false;

function closeWaterQualityInspector() {
  const box = document.getElementById('waterQualityInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap && digitalMap.selectedWaterQuality) {
    digitalMap.selectedWaterQuality = null;
    digitalMap.requestRender();
  }
}

function openWaterQualityInspector(feat, anchorX = null, anchorY = null) {
  if (!feat) return;
  const box = document.getElementById('waterQualityInspectorBox');
  const header = document.getElementById('wqInspectorHeader');
  if (!box) return;
  if (!_wqDragInit && header) {
    _wqDragInit = true;
    _attachPanelDrag(box, header, closeWaterQualityInspector);
  }
  if (typeof closeFaoDamInspector === 'function') closeFaoDamInspector();
  if (typeof closeHydropowerInspector === 'function') closeHydropowerInspector();
  if (typeof closeGlacierInspector === 'function') closeGlacierInspector();
  if (typeof closeRenewableInspector === 'function') closeRenewableInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();

  const p = feat.properties || {};
  const coords = feat.geometry?.coordinates || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);

  const titleEl = document.getElementById('wqTitle');
  const subEl = document.getElementById('wqSubTitleEn');
  const idEl = document.getElementById('wqIdBadge');
  const typeEl = document.getElementById('wqTypeBadge');
  const orgEl = document.getElementById('wqOrg');
  const coordEl = document.getElementById('wqCoords');
  const dateEl = document.getElementById('wqDate');
  const ecEl = document.getElementById('wqEcTds');
  const phEl = document.getElementById('wqPh');
  const doEl = document.getElementById('wqDo');
  const tempEl = document.getElementById('wqTemp');
  const gaugeEl = document.getElementById('wqNearestGauge');
  const hucEl = document.getElementById('wqHucBadge');

  if (titleEl) titleEl.innerText = p.name_zh || p.name || '水质监测站';
  if (subEl) subEl.innerText = (p.name && p.name !== p.name_zh) ? p.name : '';
  if (idEl) idEl.innerText = p.id || '--';
  if (typeEl) typeEl.innerText = `💧 ${p.type_zh || p.type_en || '监测断面'}`;
  if (orgEl) orgEl.innerText = p.org || 'WQP';
  if (coordEl) coordEl.innerText = `${lon.toFixed(4)}°E, ${lat.toFixed(4)}°N`;
  if (dateEl) {
    const cntTxt = p.sample_count ? ` (共 ${p.sample_count} 次采样)` : '';
    dateEl.innerText = (p.latest_date || '历史站点') + cntTxt;
  }

  const m = p.metrics || {};
  if (ecEl) {
    if (m.ec_us_cm) {
      const tdsTxt = p.tds_est_mg_l ? ` (~${p.tds_est_mg_l} mg/L)` : '';
      ecEl.innerText = `${m.ec_us_cm.mean} µS/cm${tdsTxt}`;
    } else if (m.tds_mg_l) {
      ecEl.innerText = `实测 TDS ${m.tds_mg_l.mean} mg/L`;
    } else if (m.codmn_mg_l) {
      ecEl.innerText = `CODMn ${m.codmn_mg_l.mean} mg/L`;
    } else {
      ecEl.innerText = '暂无电导率';
    }
  }
  if (phEl) phEl.innerText = m.ph ? `${m.ph.mean} (最新 ${m.ph.latest})` : '暂无';
  if (doEl) {
    if (m.do_mg_l) doEl.innerText = `${m.do_mg_l.mean} mg/L`;
    else if (m.turbidity) doEl.innerText = `浊度 ${m.turbidity.mean} NTU`;
    else if (m.tss_mg_l) doEl.innerText = `TSS ${m.tss_mg_l.mean} mg/L`;
    else doEl.innerText = '暂无';
  }
  if (tempEl) {
    if (m.nh4n_mg_l) tempEl.innerText = `氨氮 ${m.nh4n_mg_l.mean} mg/L`;
    else if (m.temp_c) tempEl.innerText = `${m.temp_c.mean} °C`;
    else if (m.chloride_mg_l) tempEl.innerText = `Cl⁻ ${m.chloride_mg_l.mean} mg/L`;
    else if (m.sulfate_mg_l) tempEl.innerText = `SO₄²⁻ ${m.sulfate_mg_l.mean} mg/L`;
    else if (m.nitrate_mg_l) tempEl.innerText = `NO₃⁻ ${m.nitrate_mg_l.mean} mg/L`;
    else tempEl.innerText = '暂无';
  }
  if (hucEl) hucEl.innerText = p.huc8 ? `HUC8: ${p.huc8}` : 'WQP Station';

  if (gaugeEl) {
    const stations = digitalMap?.geoData?.grdcStations?.features || [];
    let bestSt = null, bestKm = 99999;
    for (const st of stations) {
      if (!st.geometry?.coordinates) continue;
      const dKm = _haversineKm(lon, lat, st.geometry.coordinates[0], st.geometry.coordinates[1]);
      if (dKm < bestKm) { bestKm = dKm; bestSt = st; }
    }
    if (bestSt && bestKm <= 150) {
      const sp = bestSt.properties || {};
      window._currentNearestWqGauge = bestSt;
      gaugeEl.innerHTML = `
        <span class="truncate">📡 邻近测站: <strong class="text-slate-800 dark:text-white">${sp.name_zh || sp.name}</strong> (${bestKm.toFixed(1)} km)</span>
        <button type="button" onclick="if(window._currentNearestWqGauge && window.routeGrdcStationToRightPanel){ window.routeGrdcStationToRightPanel(window._currentNearestWqGauge); }" class="px-1.5 py-0.5 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-[9px] font-semibold shrink-0 transition">查看径流</button>
      `;
      gaugeEl.classList.remove('hidden');
    } else {
      gaugeEl.classList.add('hidden');
    }
  }

  box.classList.remove('hidden');
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

if (typeof window !== 'undefined') {
  window.updateLegendWidget = updateLegendWidget;
  window.renderDomainRasterPanel = renderDomainRasterPanel;
  window.refreshAllDomainRasterPanels = refreshAllDomainRasterPanels;
  window.onDomainRasterStyleChange = onDomainRasterStyleChange;
  window.resetActiveFaoRasterStyle = resetActiveFaoRasterStyle;
  window.openActiveRasterSettings = openActiveRasterSettings;
  window.openRasterInfoModal = openRasterInfoModal;
  window.closeRasterInfoModal = closeRasterInfoModal;
  window.openTransboundaryInspector = openTransboundaryInspector;
  window.closeTransboundaryInspector = closeTransboundaryInspector;
  window.openFaoDamInspector = openFaoDamInspector;
  window.closeFaoDamInspector = closeFaoDamInspector;
  window.centerOnCurrentFaoDam = centerOnCurrentFaoDam;
  window.selectFaoDamById = selectFaoDamById;
  window.openHydropowerInspector = openHydropowerInspector;
  window.closeHydropowerInspector = closeHydropowerInspector;
  window.centerOnCurrentHydropower = centerOnCurrentHydropower;
  window.selectHydropowerById = selectHydropowerById;
  window.openGlacierInspector = openGlacierInspector;
  window.closeGlacierInspector = closeGlacierInspector;
  window.openRenewableInspector = openRenewableInspector;
  window.closeRenewableInspector = closeRenewableInspector;
  window.openWaterQualityInspector = openWaterQualityInspector;
  window.closeWaterQualityInspector = closeWaterQualityInspector;
  window.openEarthquakeInspector = openEarthquakeInspector;
  window.closeEarthquakeInspector = closeEarthquakeInspector;
}

function closeRasterInfoModal() {
  const modal = document.getElementById('rasterInfoModal');
  if (modal) modal.classList.add('hidden');
}

function openRasterInfoModal(fieldKey) {
  const modal = document.getElementById('rasterInfoModal');
  if (!modal || !fieldKey) return;
  const m = _getLayerMetaMerged(fieldKey);
  const setTxt = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.innerText = val;
  };
  setTxt('rasterInfoTitle', m.name);
  setTxt('rasterInfoSubtitle', m.short_name);
  setTxt('rasterInfoYear', m.year || '未标注');
  setTxt('rasterInfoResUnit', `${m.resolution || '--'} · ${m.unit || '--'}`);
  setTxt('rasterInfoCoverage', m.coverage || '全球陆地');
  setTxt('rasterInfoSource', m.source || '--');

  let statsStr = '--';
  if (m.stats && m.stats.min !== undefined) {
    const u = m.unit ? ` ${m.unit}` : '';
    statsStr = `最小 ${m.stats.min} / 中位 ${m.stats.p50} / 最大 ${m.stats.max}${u}`;
  }
  setTxt('rasterInfoStats', statsStr);
  setTxt('rasterInfoDesc', m.description || `${m.name}，数据来源：${m.source}，时间范围：${m.year || '--'}，空间分辨率：${m.resolution || '--'}。`);

  const loadBtn = document.getElementById('rasterInfoLoadBtn');
  if (loadBtn) {
    const isLoaded = typeof digitalMap !== 'undefined' && digitalMap?.activeRaster === fieldKey;
    loadBtn.innerText = isLoaded ? '已加载（点击关闭叠加）' : '加载到地图';
    loadBtn.onclick = () => {
      if (typeof setActiveRaster === 'function') setActiveRaster(fieldKey);
      closeRasterInfoModal();
    };
  }
  modal.classList.remove('hidden');
}

let _tbDragInit = false;

function closeTransboundaryInspector() {
  const box = document.getElementById('transboundaryInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap && digitalMap.selectedTransboundary) {
    digitalMap.selectedTransboundary = null;
    digitalMap.requestRender();
  }
}

function openTransboundaryInspector(feat, anchorX = null, anchorY = null) {
  const box = document.getElementById('transboundaryInspectorBox');
  if (!box || !feat) return;
  const header = document.getElementById('tbInspectorHeader');
  if (!_tbDragInit && header) {
    _tbDragInit = true;
    _attachPanelDrag(box, header, closeTransboundaryInspector);
  }
  const p = feat.properties || {};
  const kind = feat._tbKind || 'basin';
  const setTxt = (id, v) => {
    const el = document.getElementById(id);
    if (el) el.innerText = v;
  };

  let lon = 0, lat = 0;
  if (kind === 'proposedDam') {
    const c = feat.geometry?.coordinates || [0, 0];
    lon = Number(c[0] || 0); lat = Number(c[1] || 0);
    setTxt('tbTitle', p.name || '跨界规划大坝');
    setTxt('tbSubtitle', `🔶 跨界规划/在建水电大坝 · ${p.status || 'Planned'}`);
    setTxt('tbRow1Label', '所属跨界流域'); setTxt('tbRow1Val', p.basin || '--');
    setTxt('tbRow2Label', '所在国家 / 河流'); setTxt('tbRow2Val', `${p.country || '--'} · ${p.river || '--'}`);
    setTxt('tbRow3Label', '规划装机容量'); setTxt('tbRow3Val', p.mw ? `${Number(p.mw).toLocaleString()} MW` : '未公布');
    setTxt('tbRow4Label', '建设状态'); setTxt('tbRow4Val', p.status || 'Planned');
    setTxt('tbRow5Label', '坐标位置'); setTxt('tbRow5Val', `${lon.toFixed(3)}°E, ${lat.toFixed(3)}°N`);
  } else if (kind === 'aquifer') {
    const c = p.centroid || [0, 0];
    lon = Number(c[0] || 0); lat = Number(c[1] || 0);
    setTxt('tbTitle', p.name || '全球跨界含水层');
    setTxt('tbSubtitle', `🫧 跨界含水层 (${p.code || '--'}) · ${p.region || ''}`);
    setTxt('tbRow1Label', '共享国家'); setTxt('tbRow1Val', p.countries || '--');
    setTxt('tbRow2Label', '含水层类型'); setTxt('tbRow2Val', `${p.aq_type || '--'} (${p.aq_system || '--'})`);
    setTxt('tbRow3Label', '主要岩性'); setTxt('tbRow3Val', p.lithology || '--');
    setTxt('tbRow4Label', 'SDG 6.5.2 报告'); setTxt('tbRow4Val', p.report_sdg || '--');
    setTxt('tbRow5Label', '参考资料'); setTxt('tbRow5Val', p.ref || '--');
  } else {
    const c = p.centroid || [0, 0];
    lon = Number(c[0] || 0); lat = Number(c[1] || 0);
    setTxt('tbTitle', `${p.name || '国际跨界流域'} (${p.bcode || '--'})`);
    setTxt('tbSubtitle', `🌍 国际跨界河流流域 · ${p.num_riparians || '--'} 个沿岸国`);
    setTxt('tbRow1Label', '沿岸国家'); setTxt('tbRow1Val', p.riparian_countries || '--');
    setTxt('tbRow2Label', '水条约 / RBO 机构'); setTxt('tbRow2Val', `${p.treaty_count ?? 0} 项条约 · ${p.rbo_count ?? 0} 个 RBO`);
    setTxt('tbRow3Label', '已有 / 规划大坝'); setTxt('tbRow3Val', `已有 ${p.dams_exist ?? '--'} 座 · 规划 ${p.dams_planned ?? '--'} 座`);
    setTxt('tbRow4Label', '水政治紧张度 / 流域面积'); setTxt('tbRow4Val', `等级 ${p.hydropol_tension || '--'} · ${p.area_km2 ? Number(p.area_km2).toLocaleString() + ' km²' : '--'}`);
    setTxt('tbRow5Label', '2022 人口 / 径流'); setTxt('tbRow5Val', `${p.pop_2022 ? (Number(p.pop_2022)/1e6).toFixed(2) + ' 百万' : '--'} · 年径流 ${p.runoff || '--'}`);
  }
  setTxt('tbSourceFooter', `${p.year || ''} · ${p.source || ''}`);

  box.classList.remove('hidden');
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

// =========================================================================
// USGS M4.5+ 地震活动与高坝抗震联查悬浮信息卡
// =========================================================================

let _eqDragInit = false;

function closeEarthquakeInspector() {
  const box = document.getElementById('earthquakeInspectorBox');
  if (box) box.classList.add('hidden');
  if (digitalMap && digitalMap.selectedEarthquake) {
    digitalMap.selectedEarthquake = null;
    digitalMap.requestRender();
  }
}

function openEarthquakeInspector(feat, anchorX = null, anchorY = null) {
  if (!feat) return;
  const box = document.getElementById('earthquakeInspectorBox');
  const header = document.getElementById('eqInspectorHeader');
  if (!box) return;
  if (!_eqDragInit && header) {
    _eqDragInit = true;
    _attachPanelDrag(box, header, closeEarthquakeInspector);
  }
  if (typeof closeFaoDamInspector === 'function') closeFaoDamInspector();
  if (typeof closeHydropowerInspector === 'function') closeHydropowerInspector();
  if (typeof closeGlacierInspector === 'function') closeGlacierInspector();
  if (typeof closeRenewableInspector === 'function') closeRenewableInspector();
  if (typeof closeWaterQualityInspector === 'function') closeWaterQualityInspector();
  if (typeof window.closeGrdcStationInspector === 'function') window.closeGrdcStationInspector();

  const p = feat.properties || {};
  const coords = feat.geometry?.coordinates || [0, 0];
  const lon = Number(coords[0]);
  const lat = Number(coords[1]);

  const titleEl = document.getElementById('eqTitle');
  const subEl = document.getElementById('eqSubTitleEn');
  const magEl = document.getElementById('eqMagBadge');
  const depthEl = document.getElementById('eqDepthBadge');
  const timeEl = document.getElementById('eqTime');
  const coordEl = document.getElementById('eqCoords');
  const damEl = document.getElementById('eqNearestDam');
  const hydroEl = document.getElementById('eqNearestHydro');
  const urlEl = document.getElementById('eqUrlLink');

  if (titleEl) titleEl.innerText = p.place_zh || p.place || '地震事件';
  if (subEl) subEl.innerText = (p.place && p.place !== p.place_zh) ? p.place : '';
  if (magEl) magEl.innerText = `震级 M ${p.mag}`;
  if (depthEl) depthEl.innerText = p.depth_km !== null ? `震源深度 ${p.depth_km} km` : '深度 --';
  if (timeEl) timeEl.innerText = p.time_str || '--';
  if (coordEl) coordEl.innerText = `${lon.toFixed(4)}°E, ${lat.toFixed(4)}°N`;

  if (damEl) {
    const dams = digitalMap?.geoData?.faoDams?.features || [];
    let bestD = null, bestKm = 99999;
    for (const df of dams) {
      if (!df.geometry?.coordinates) continue;
      const dKm = _haversineKm(lon, lat, df.geometry.coordinates[0], df.geometry.coordinates[1]);
      if (dKm < bestKm) { bestKm = dKm; bestD = df; }
    }
    if (bestD && bestKm <= 150) {
      const dp = bestD.properties || {};
      damEl.innerHTML = `
        <span class="truncate">🏗️ 震区邻近水坝: <strong class="text-slate-800 dark:text-white">${dp.name_zh || dp.name}</strong> (${bestKm.toFixed(1)} km)</span>
        <button type="button" onclick="selectFaoDamById('${dp.id}')" class="px-1.5 py-0.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-[9px] font-semibold shrink-0 transition">抗震核查</button>
      `;
      damEl.classList.remove('hidden');
    } else {
      damEl.classList.add('hidden');
    }
  }

  if (hydroEl) {
    const hydros = digitalMap?.geoData?.hydropower?.features || [];
    let bestH = null, bestKm = 99999;
    for (const hf of hydros) {
      if (!hf.geometry?.coordinates) continue;
      const dKm = _haversineKm(lon, lat, hf.geometry.coordinates[0], hf.geometry.coordinates[1]);
      if (dKm < bestKm) { bestKm = dKm; bestH = hf; }
    }
    if (bestH && bestKm <= 150) {
      const hp = bestH.properties || {};
      hydroEl.innerHTML = `
        <span class="truncate">⚡ 震区邻近水电站: <strong class="text-slate-800 dark:text-white">${hp.name_zh || hp.name}</strong> (${bestKm.toFixed(1)} km)</span>
        <button type="button" onclick="selectHydropowerById('${hp.id}')" class="px-1.5 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-[9px] font-semibold shrink-0 transition">查看电站</button>
      `;
      hydroEl.classList.remove('hidden');
    } else {
      hydroEl.classList.add('hidden');
    }
  }

  if (urlEl) {
    if (p.url && /^https?:\/\//i.test(p.url)) { urlEl.href = p.url; urlEl.classList.remove('hidden'); }
    else { urlEl.classList.add('hidden'); }
  }

  box.classList.remove('hidden');
  _positionPopoverNearAnchor(box, anchorX, anchorY, lon, lat);
}

