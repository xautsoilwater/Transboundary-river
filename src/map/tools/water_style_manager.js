/** * @file water_style_manager.js * @description 水系 1~5 级显隐/线宽/颜色/水文属性批量透传、隐藏水系检测与恢复、持久化导出管理器 */
export const waterStyleManagerMethods = {
  setRiverDatasetFilter(filter = 'all') {
    this.riverDatasetFilter = (filter === 'rivers1' || filter === 'rivers2' || filter === 'global_ne10m') ? filter : 'all';
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  setRiverLevelVisibility(order, visible) {
    const lvl = Number(order);
    if (this.riverLevelStyles[lvl]) {
      this.riverLevelStyles[lvl].visible = !!visible;

      // 🌟 核心：全量同步更新该级别所有河流要素的 visible 和 custom_visible 属性！
      if (this.geoData?.rivers?.features) {
        this.geoData.rivers.features.forEach(feat => {
          if (Number(feat.properties?.order || 4) === lvl) {
            if (!feat.properties) feat.properties = {};
            feat.properties.visible = !!visible;
            feat.properties.custom_visible = !!visible;
            if (visible) {
              delete feat.properties.is_manually_hidden;
            }
          }
        });
      }

      // 🌟 若用户取消了该级别的勾选，检查是否有属于该未勾选级别的河流正处于选中状态；若有，立即取消选中！
      if (!visible) {
        let needClearSingle = false;
        if (this.selectedRiver) {
          const rOrder = Number(this.selectedRiver.properties?.order) || 4;
          if (rOrder === lvl) {
            this.selectedRiver = null;
            needClearSingle = true;
          }
        }
        if (this.selectedRivers && this.selectedRivers.length > 0) {
          this.selectedRivers = this.selectedRivers.filter(r => (Number(r.properties?.order) || 4) !== lvl);
          if (this.selectedRivers.length === 0 && needClearSingle) {
            if (window.clearRiverSelection) window.clearRiverSelection();
          }
          if (window.routeRiversMultiSelection) {
            window.routeRiversMultiSelection(this.selectedRivers);
          }
        } else if (needClearSingle) {
          if (window.clearRiverSelection) window.clearRiverSelection();
        }
      }

      this.saveWaterStylesToStorage();
      this.saveRiversToStorage();
      this.requestRender();
    }
  },

  setRiverLevelWidth(order, width) {
    const lvl = Number(order);
    const parsedWidth = Math.max(0.4, Math.min(16.0, Number(width)));
    if (this.riverLevelStyles[lvl]) {
      this.riverLevelStyles[lvl].width = parsedWidth;

      // 🌟 核心：全量同步更新所有属于该级别的河流矢量数据属性！
      if (this.geoData?.rivers?.features) {
        this.geoData.rivers.features.forEach(feat => {
          if (Number(feat.properties?.order || 4) === lvl) {
            if (!feat.properties) feat.properties = {};
            feat.properties.width = parsedWidth;
            feat.properties.custom_width = false; // 遵从分级统一定义
          }
        });
      }

      // 如果当前选中的河流属于该级别，同步更新选中态并联动右侧编辑器
      if (this.selectedRiver && Number(this.selectedRiver.properties?.order || 4) === lvl) {
        if (!this.selectedRiver.properties) this.selectedRiver.properties = {};
        this.selectedRiver.properties.width = parsedWidth;
        this.selectedRiver.properties.custom_width = false;
        const editW = document.getElementById('editRiverWidth');
        const txtW = document.getElementById('riverWidthVal');
        if (editW) editW.value = parsedWidth;
        if (txtW) txtW.innerText = parsedWidth.toFixed(1) + ' px';
        const singlePreview = document.getElementById('preview_single_river_line');
        if (singlePreview) singlePreview.style.height = `${Math.max(1, Math.min(16, parsedWidth))}px`;
      }

      this.saveWaterStylesToStorage();
      this.saveRiversToStorage();
      this.requestRender();
    }
  },

  setRiverLevelColor(order, color) {
    const lvl = Number(order);
    if (this.riverLevelStyles[lvl]) {
      this.riverLevelStyles[lvl].color = color;

      // 🌟 核心：全量同步更新所有属于该级别的河流矢量数据属性！
      if (this.geoData?.rivers?.features) {
        this.geoData.rivers.features.forEach(feat => {
          if (Number(feat.properties?.order || 4) === lvl) {
            if (!feat.properties) feat.properties = {};
            feat.properties.color = color;
            feat.properties.custom_color = false; // 遵从分级统一定义
          }
        });
      }

      // 如果当前选中的河流属于该级别，同步更新选中态并联动右侧编辑器
      if (this.selectedRiver && Number(this.selectedRiver.properties?.order || 4) === lvl) {
        if (!this.selectedRiver.properties) this.selectedRiver.properties = {};
        this.selectedRiver.properties.color = color;
        this.selectedRiver.properties.custom_color = false;
        const editCol = document.getElementById('editRiverColor');
        if (editCol) editCol.value = color;
        const singlePreview = document.getElementById('preview_single_river_line');
        if (singlePreview) singlePreview.style.backgroundColor = color;
      }

      this.saveWaterStylesToStorage();
      this.saveRiversToStorage();
      this.requestRender();
    }
  },

  setRiverStyleMode(mode) {
    this.riverStyleMode = mode === 'level_base' ? 'level_base' : 'level_override';
    if (this.riverStyleMode === 'level_override') {
      this.normalizeRiverFeaturesWithLevelStyles();
      this.saveRiversToStorage();
    }
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  setAllRiverLevelsVisibility(visible) {
    Object.keys(this.riverLevelStyles).forEach(lvl => {
      this.riverLevelStyles[lvl].visible = !!visible;
    });
    if (this.geoData?.rivers?.features) {
      this.geoData.rivers.features.forEach(feat => {
        if (!feat.properties) feat.properties = {};
        feat.properties.visible = !!visible;
        feat.properties.custom_visible = !!visible;
        if (visible) {
          delete feat.properties.is_manually_hidden;
        }
      });
    }
    if (!visible && window.clearRiverSelection) {
      window.clearRiverSelection();
    }
    this.saveWaterStylesToStorage();
    this.saveRiversToStorage();
    this.requestRender();
  },

  getHiddenRivers() {
    if (!this.geoData?.rivers?.features) return [];
    const hiddenList = [];
    this.geoData.rivers.features.forEach(feat => {
      const order = Number(feat.properties?.order || 4);
      const lvlStyle = this.riverLevelStyles ? this.riverLevelStyles[order] : null;
      const isLevelHidden = lvlStyle && lvlStyle.visible === false;
      const isIndividuallyHidden = (lvlStyle && lvlStyle.visible !== false) && (feat.properties?.visible === false || feat.properties?.custom_visible === false);

      if (isLevelHidden || isIndividuallyHidden) {
        hiddenList.push({
          feature: feat,
          id: feat.properties?.id || feat.id,
          name: feat.properties?.name || '未命名河流',
          order: order,
          orderName: lvlStyle ? lvlStyle.name : `${order}级河流`,
          length_km: feat.properties?.length_km || 0,
          color: feat.properties?.color || (lvlStyle ? lvlStyle.color : '#38BDF8'),
          isIndividuallyHidden,
          isLevelHidden
        });
      }
    });
    return hiddenList;
  },

  restoreRiverVisibility(riverOrId, centerAndSelect = true) {
    if (!this.geoData?.rivers?.features) return null;
    const targetId = typeof riverOrId === 'object' && riverOrId !== null
      ? String(riverOrId.properties?.id || riverOrId.id)
      : String(riverOrId);

    const feat = this.geoData.rivers.features.find(f => String(f.properties?.id || f.id) === targetId);
    if (!feat) return null;

    if (!feat.properties) feat.properties = {};
    feat.properties.visible = true;
    feat.properties.custom_visible = true;

    // 若该河流所属的整个级别当前处于隐藏状态，同步开启该级别的显示，确保河流能在图面正常绘制
    const order = Number(feat.properties.order || 4);
    if (this.riverLevelStyles && this.riverLevelStyles[order] && this.riverLevelStyles[order].visible === false) {
      this.riverLevelStyles[order].visible = true;
    }

    this.saveWaterStylesToStorage();
    this.saveRiversToStorage();
    this.requestRender();

    if (centerAndSelect) {
      this.selectedRiver = feat;
      this.centerOnRiver(feat);
      this.requestRender();
      if (window.routeRiverToRightPanel) {
        window.routeRiverToRightPanel(feat);
      }
    }

    if (window.onRiverVisibilityRestored) {
      window.onRiverVisibilityRestored(feat);
    }

    return feat;
  },

  restoreAllHiddenRivers() {
    if (!this.geoData?.rivers?.features) return { restoredCount: 0, totalCount: 0 };
    let restoredCount = 0;

    // 1. 恢复所有 1~5 级河流的分级开关
    if (this.riverLevelStyles) {
      Object.keys(this.riverLevelStyles).forEach(lvl => {
        this.riverLevelStyles[lvl].visible = true;
      });
    }

    // 2. 遍历全量河流要素，解除所有单条个别隐藏
    this.geoData.rivers.features.forEach(feat => {
      const isIndividuallyHidden = feat.properties?.visible === false || feat.properties?.custom_visible === false;
      if (isIndividuallyHidden) {
        restoredCount++;
      }
      if (!feat.properties) feat.properties = {};
      feat.properties.visible = true;
      feat.properties.custom_visible = true;
    });

    this.saveWaterStylesToStorage();
    this.saveRiversToStorage();
    this.requestRender();

    if (window.onAllHiddenRiversRestored) {
      window.onAllHiddenRiversRestored(restoredCount);
    }

    return {
      restoredCount,
      totalCount: this.geoData.rivers.features.length
    };
  },

  resetRiverLevelStyles() {
    Object.keys(this.riverLevelStyles).forEach(lvl => {
      const item = this.riverLevelStyles[lvl];
      item.visible = true;
      item.width = item.defaultWidth;
      item.color = item.defaultColor;
    });
    this.riverStyleMode = 'level_override';
    this.normalizeRiverFeaturesWithLevelStyles();
    this.saveWaterStylesToStorage();
    this.saveRiversToStorage();
    this.requestRender();
  },

  setLakeStyle(newStyle = {}) {
    Object.assign(this.lakeStyle, newStyle);
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  resetLakeStyle() {
    this.lakeStyle.visible = true;
    this.lakeStyle.fillColor = this.lakeStyle.defaultFillColor;
    this.lakeStyle.fillOpacity = this.lakeStyle.defaultFillOpacity;
    this.lakeStyle.strokeColor = this.lakeStyle.defaultStrokeColor;
    this.lakeStyle.strokeWidth = this.lakeStyle.defaultStrokeWidth;
    this.lakeStyle.showLabel = true;
    this.lakeStyle.minLabelArea = 300;
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  setGlacierStyle(newStyle = {}) {
    if (!this.glacierStyle) this.glacierStyle = {};
    Object.assign(this.glacierStyle, newStyle);
    if (newStyle.visible !== undefined && this.layers) {
      this.layers.glaciers = !!newStyle.visible;
    }
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  resetGlacierStyle() {
    if (!this.glacierStyle) return;
    this.glacierStyle.visible = true;
    this.glacierStyle.fillColor = this.glacierStyle.defaultFillColor || '#BAE6FD';
    this.glacierStyle.fillOpacity = this.glacierStyle.defaultFillOpacity ?? 0.45;
    this.glacierStyle.strokeColor = this.glacierStyle.defaultStrokeColor || '#38BDF8';
    this.glacierStyle.strokeWidth = this.glacierStyle.defaultStrokeWidth ?? 0.9;
    this.glacierStyle.minAreaKm2 = this.glacierStyle.defaultMinAreaKm2 ?? 0;
    this.glacierStyle.meltFactor = this.glacierStyle.defaultMeltFactor ?? 4.5;
    if (this.layers) this.layers.glaciers = true;
    this.saveWaterStylesToStorage();
    this.requestRender();
  },

  saveWaterStylesToStorage(skipCloud = false) {
    try {
      const payload = {
        riverLevelStyles: this.riverLevelStyles,
        riverStyleMode: this.riverStyleMode,
        riverDatasetFilter: this.riverDatasetFilter || 'all',
        lakeStyle: this.lakeStyle,
        glacierStyle: this.glacierStyle,
        riverLevelAttributes: this.riverLevelAttributes
      };
      localStorage.setItem('wefe_water_system_styles', JSON.stringify(payload));
      if (!skipCloud && typeof window !== 'undefined' && window.WEFEUserStateSync) {
        window.WEFEUserStateSync.scheduleSave({ waterStyles: payload });
      }
    } catch (e) {
      console.warn('保存水系自定义样式与数据属性失败:', e);
    }
  },

  loadWaterStylesFromStorage() {
    try {
      const cached = localStorage.getItem('wefe_water_system_styles');
      if (!cached) return;
      const parsed = JSON.parse(cached);
      if (parsed.riverLevelStyles) {
        Object.keys(parsed.riverLevelStyles).forEach(lvl => {
          if (this.riverLevelStyles[lvl]) {
            Object.assign(this.riverLevelStyles[lvl], parsed.riverLevelStyles[lvl]);
          }
        });
      }
      if (parsed.riverStyleMode) this.riverStyleMode = parsed.riverStyleMode;
      if (parsed.riverDatasetFilter) this.riverDatasetFilter = parsed.riverDatasetFilter;
      if (parsed.lakeStyle) Object.assign(this.lakeStyle, parsed.lakeStyle);
      if (parsed.glacierStyle && this.glacierStyle) Object.assign(this.glacierStyle, parsed.glacierStyle);
      if (parsed.riverLevelAttributes) {
        Object.keys(parsed.riverLevelAttributes).forEach(lvl => {
          if (this.riverLevelAttributes[lvl]) {
            Object.assign(this.riverLevelAttributes[lvl], parsed.riverLevelAttributes[lvl]);
          }
        });
      }
    } catch (e) {
      console.warn('读取水系自定义样式与数据属性本地缓存失败:', e);
    }
  },

  getRiverLevelAttributes(order) {
    const lvl = Number(order);
    return this.riverLevelAttributes[lvl] ? JSON.parse(JSON.stringify(this.riverLevelAttributes[lvl])) : null;
  },

  setRiverLevelAttribute(order, key, value) {
    const lvl = Number(order);
    if (!this.riverLevelAttributes[lvl]) return;
    this.riverLevelAttributes[lvl][key] = value;
    this.saveWaterStylesToStorage();
  },

  updateRiverLevelAttributes(order, newAttrs) {
    const lvl = Number(order);
    if (!this.riverLevelAttributes[lvl] || !newAttrs) return;
    Object.assign(this.riverLevelAttributes[lvl], newAttrs);
    this.saveWaterStylesToStorage();
  },

  setRiverLevelCustomField(order, key, value) {
    const lvl = Number(order);
    if (!this.riverLevelAttributes[lvl]) return;
    if (!this.riverLevelAttributes[lvl].custom_fields) {
      this.riverLevelAttributes[lvl].custom_fields = {};
    }
    this.riverLevelAttributes[lvl].custom_fields[key] = value;
    this.saveWaterStylesToStorage();
  },

  removeRiverLevelCustomField(order, key) {
    const lvl = Number(order);
    if (!this.riverLevelAttributes[lvl] || !this.riverLevelAttributes[lvl].custom_fields) return;
    delete this.riverLevelAttributes[lvl].custom_fields[key];
    this.saveWaterStylesToStorage();
  },

  resetRiverLevelAttributes(order = null) {
    if (order !== null && order !== undefined) {
      const lvl = Number(order);
      if (this.defaultRiverLevelAttributes[lvl]) {
        this.riverLevelAttributes[lvl] = JSON.parse(JSON.stringify(this.defaultRiverLevelAttributes[lvl]));
      }
    } else {
      this.riverLevelAttributes = JSON.parse(JSON.stringify(this.defaultRiverLevelAttributes));
    }
    this.saveWaterStylesToStorage();
  },

  async batchApplyLevelAttributesToFeatures(order, persistServer = true) {
    const lvl = Number(order);
    const attrs = this.riverLevelAttributes[lvl];
    if (!attrs) return { updatedCount: 0, totalLevelCount: 0, serverSaved: false };

    if (!this.geoData || !this.geoData.rivers || !this.geoData.rivers.features) {
      return { updatedCount: 0, totalLevelCount: 0, serverSaved: false };
    }

    let count = 0;
    const lvlStyle = this.riverLevelStyles ? this.riverLevelStyles[lvl] : null;

    this.geoData.rivers.features.forEach(feat => {
      const featLvl = Number(feat.properties?.order || 4);
      if (featLvl === lvl) {
        if (!feat.properties) feat.properties = {};
        feat.properties.flow_rate_m3s = Number(attrs.flow_rate_m3s);
        feat.properties.velocity_ms = Number(attrs.velocity_ms);
        feat.properties.salinity_g_l = Number(attrs.salinity_g_l);
        feat.properties.water_quality_grade = attrs.water_quality || 'Ⅲ类';
        feat.properties.eco_flow_ratio = Number(attrs.eco_flow_ratio);
        feat.properties.loss_rate_pct = Number(attrs.loss_rate_pct);
        feat.properties.function_type = attrs.function_type || '';
        feat.properties.management = attrs.management || '';
        
        // 同步赋予本级最新设定的线宽与颜色，并重置个性标记
        if (lvlStyle) {
          feat.properties.width = Number(lvlStyle.width);
          feat.properties.color = lvlStyle.color;
          feat.properties.custom_width = false;
          feat.properties.custom_color = false;
        }

        // 注入自定义扩展字段
        if (attrs.custom_fields && Object.keys(attrs.custom_fields).length > 0) {
          if (!feat.properties.custom_fields) feat.properties.custom_fields = {};
          Object.assign(feat.properties.custom_fields, attrs.custom_fields);
          Object.assign(feat.properties, attrs.custom_fields);
        }
        count++;
      }
    });

    // 1. 本地 IndexedDB 缓存更新
    this.saveRiversToStorage();

    // 2. 服务端文件持久化 (river_network.geojson + geodata_bundle.js)
    let serverSaved = false;
    if (persistServer) {
      serverSaved = await this.persistRiversToServer();
    }
    this.precomputeRivers();
    this.requestRender();
    return { updatedCount: count, totalLevelCount: count, serverSaved };
  },

  async batchApplyAllLevelsAttributesToFeatures(persistServer = true) {
    if (!this.geoData || !this.geoData.rivers || !this.geoData.rivers.features) {
      return { totalUpdated: 0, levelStats: {}, serverSaved: false };
    }

    const levelStats = {};
    let totalUpdated = 0;

    [1, 2, 3, 4, 5].forEach(lvl => {
      const res = this.batchApplyLevelAttributesToFeaturesSync(lvl);
      levelStats[lvl] = res.count;
      totalUpdated += res.count;
    });

    this.saveRiversToStorage();

    let serverSaved = false;
    if (persistServer) {
      serverSaved = await this.persistRiversToServer();
    }
    this.precomputeRivers();
    this.requestRender();
    return { totalUpdated, levelStats, serverSaved };
  },

  batchApplyLevelAttributesToFeaturesSync(order) {
    const lvl = Number(order);
    const attrs = this.riverLevelAttributes[lvl];
    const lvlStyle = this.riverLevelStyles ? this.riverLevelStyles[lvl] : null;
    if (!attrs || !this.geoData?.rivers?.features) return { count: 0 };

    let count = 0;
    this.geoData.rivers.features.forEach(feat => {
      const featLvl = Number(feat.properties?.order || 4);
      if (featLvl === lvl) {
        if (!feat.properties) feat.properties = {};
        feat.properties.flow_rate_m3s = Number(attrs.flow_rate_m3s);
        feat.properties.velocity_ms = Number(attrs.velocity_ms);
        feat.properties.salinity_g_l = Number(attrs.salinity_g_l);
        feat.properties.water_quality_grade = attrs.water_quality || 'Ⅲ类';
        feat.properties.eco_flow_ratio = Number(attrs.eco_flow_ratio);
        feat.properties.loss_rate_pct = Number(attrs.loss_rate_pct);
        feat.properties.function_type = attrs.function_type || '';
        feat.properties.management = attrs.management || '';

        if (lvlStyle) {
          feat.properties.width = Number(lvlStyle.width);
          feat.properties.color = lvlStyle.color;
          feat.properties.custom_width = false;
          feat.properties.custom_color = false;
        }
        
        if (attrs.custom_fields && Object.keys(attrs.custom_fields).length > 0) {
          if (!feat.properties.custom_fields) feat.properties.custom_fields = {};
          Object.assign(feat.properties.custom_fields, attrs.custom_fields);
          Object.assign(feat.properties, attrs.custom_fields);
        }
        count++;
      }
    });
    return { count };
  },

  getRiverLevelFeatureStats(order) {
    const lvl = Number(order);
    let count = 0;
    let totalLenKm = 0;
    let assignedCount = 0;
    if (this.geoData?.rivers?.features) {
      this.geoData.rivers.features.forEach(f => {
        if (Number(f.properties?.order || 4) === lvl) {
          count++;
          totalLenKm += (f.properties?.length_km || 0);
          if (f.properties?.flow_rate_m3s !== undefined || f.properties?.salinity_g_l !== undefined) {
            assignedCount++;
          }
        }
      });
    }
    return {
      level: lvl,
      count,
      totalLenKm: Math.round(totalLenKm * 10) / 10,
      assignedCount,
      assignedRate: count > 0 ? Math.round((assignedCount / count) * 100) : 0
    };
  },

  saveRiversToStorage() {
    // 已由服务端增量 Patch + IndexedDB 镜像版本号统一托管，避免在前端滞留旧副本覆盖服务端最新成果
    try {
      if (typeof window !== 'undefined' && window.BASIN_GEODATA_BUNDLE && this.geoData?.rivers) {
        window.BASIN_GEODATA_BUNDLE.river_network = this.geoData.rivers;
      }
    } catch(e) {}
  },

  async persistRiversToServer() {
    try {
      if (!this.geoData || !this.geoData.rivers) return false;
      if (typeof window !== 'undefined' && window.WEFEStorageService?.saveRiversToServer) {
        return await window.WEFEStorageService.saveRiversToServer(this.geoData.rivers);
      }
      const resp = await fetch('/api/save_rivers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.geoData.rivers)
      });
      const res = await resp.json();
      return res.status === 'success' || res.status === 'ok';
    } catch (e) {
      console.warn('[BasinMap] 持久化保存至服务端异常:', e);
      return false;
    }
  },

  exportRiversGeoJSON() {
    return JSON.stringify(this.geoData.rivers, null, 2);
  }
};
