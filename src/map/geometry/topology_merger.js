/** * @file topology_merger.js * @description 大地测地线长度计算、河流属性更新、多选拓扑首尾贪心缝合与 MultiLineString 单线化算子 */
export const topologyMergerMethods = {
  calculateGeodesicLengthKm(feat) {
    if (!feat || !feat.geometry) return 0;
    const segs = this.getLineSegments(feat.geometry);
    let totalKm = 0;
    const R = 6371.0;
    segs.forEach(coords => {
      for (let i = 0; i < coords.length - 1; i++) {
        const [lon1, lat1] = coords[i];
        const [lon2, lat2] = coords[i + 1];
        const dLat = (lat2 - lat1) * Math.PI / 180.0;
        const dLon = (lon2 - lon1) * Math.PI / 180.0;
        const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                  Math.cos(lat1 * Math.PI / 180.0) * Math.cos(lat2 * Math.PI / 180.0) *
                  Math.sin(dLon / 2) * Math.sin(dLon / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        totalKm += R * c;
      }
    });
    return Math.round(totalKm * 10) / 10;
  },

  updateRiverProperties(id, newProps) {
    if (!this.geoData.rivers || !this.geoData.rivers.features) return false;
    const targetId = String(id);
    const feat = this.geoData.rivers.features.find(f => String(f.properties?.id || f.id) === targetId);
    if (!feat) return false;
    
    Object.assign(feat.properties, newProps);
    if (this.selectedRiver && String(this.selectedRiver.properties?.id || this.selectedRiver.id) === targetId) {
      Object.assign(this.selectedRiver.properties, newProps);
    }
    if (this.selectedRivers && this.selectedRivers.length) {
      this.selectedRivers.forEach(r => {
        if (String(r.properties?.id || r.id) === targetId) {
          Object.assign(r.properties, newProps);
        }
      });
    }
    
    this.requestRender();
    return true;
  },

  removeRiver(idOrRiver) {
    if (!this.geoData.rivers || !this.geoData.rivers.features) return false;
    const feats = this.geoData.rivers.features;
    let idx = -1;
    if (typeof idOrRiver === 'object' && idOrRiver !== null) {
      idx = feats.indexOf(idOrRiver);
    }
    if (idx === -1) {
      const targetId = String(typeof idOrRiver === 'object' && idOrRiver !== null ? (idOrRiver.properties?.id || idOrRiver.id) : idOrRiver);
      idx = feats.findIndex(f => f === idOrRiver || String(f.properties?.id || f.id) === targetId);
    }
    if (idx !== -1) {
      const removed = feats.splice(idx, 1)[0];
      const targetId = String(removed.properties?.id || removed.id);
      if (this.selectedRiver === removed || String(this.selectedRiver?.properties?.id || this.selectedRiver?.id) === targetId) {
        this.selectedRiver = null;
        this.selectedFeature = null;
      }
      if (this.selectedRivers && this.selectedRivers.length) {
        this.selectedRivers = this.selectedRivers.filter(r => r !== removed && String(r.properties?.id || r.id) !== targetId);
      }
      this.precomputeRivers();
      this.requestRender();
      return true;
    }
    return false;
  },

  removeSelectedRivers() {
    if (!this.selectedRivers || this.selectedRivers.length === 0) {
      if (this.selectedRiver) {
        return this.removeRiver(this.selectedRiver);
      }
      return false;
    }
    const riversToDelete = [...this.selectedRivers];
    let deletedCount = 0;
    riversToDelete.forEach(r => {
      if (this.removeRiver(r)) {
        deletedCount++;
      }
    });
    this.selectedRivers = [];
    this.selectedRiver = null;
    this.selectedFeature = null;
    this.precomputeRivers();
    this.requestRender();

    if (window.onRiversBulkDeleted) {
      window.onRiversBulkDeleted(deletedCount);
    }
    if (window.clearRiverSelection) {
      window.clearRiverSelection();
    }
    if (window.showToast) {
      window.showToast(`🗑️ 已成功彻底删除 ${deletedCount} 条选中水系！`, 'success');
    }
    return deletedCount > 0;
  },

  centerOnRiver(feat) {
    if (!feat || !feat.geometry) return;
    const segs = this.getLineSegments(feat.geometry);
    if (!segs.length || !segs[0].length) return;
    
    // 计算包围盒中心
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    segs.forEach(coords => {
      coords.forEach(([lon, lat]) => {
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      });
    });
    
    const centerLon = (minLon + maxLon) / 2;
    const centerLat = (minLat + maxLat) / 2;
    this.flyTo(centerLon, centerLat, Math.max(1.8, this.zoomFloat));
  },

  mergeRiverFeatures(selectedFeatures, mergedName = '') {
    if (!selectedFeatures || selectedFeatures.length < 2) {
      return null;
    }

    // 1. 抽取所有线段坐标
    const segments = [];
    selectedFeatures.forEach(feat => {
      const segs = this.getLineSegments(feat.geometry);
      segs.forEach(s => {
        if (s && s.length >= 2) segments.push([...s]);
      });
    });

    if (segments.length === 0) return null;

    // 2. 贪心首尾缝合：寻找距离当前终点/起点最近的线段拼接，自动处理流向翻转与跨断面顺接
    let currentLine = [...segments[0]];
    const remaining = segments.slice(1);

    while (remaining.length > 0) {
      const curHead = currentLine[0];
      const curTail = currentLine[currentLine.length - 1];

      let bestIdx = -1;
      let bestDist = Infinity;
      let bestAction = null; // 'append', 'reverse_append', 'prepend', 'reverse_prepend'

      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        const segHead = seg[0];
        const segTail = seg[seg.length - 1];

        const d_tail_head = Math.hypot(curTail[0] - segHead[0], curTail[1] - segHead[1]);
        const d_tail_tail = Math.hypot(curTail[0] - segTail[0], curTail[1] - segTail[1]);
        const d_head_tail = Math.hypot(curHead[0] - segTail[0], curHead[1] - segTail[1]);
        const d_head_head = Math.hypot(curHead[0] - segHead[0], curHead[1] - segHead[1]);

        if (d_tail_head < bestDist) { bestDist = d_tail_head; bestIdx = i; bestAction = 'append'; }
        if (d_tail_tail < bestDist) { bestDist = d_tail_tail; bestIdx = i; bestAction = 'reverse_append'; }
        if (d_head_tail < bestDist) { bestDist = d_head_tail; bestIdx = i; bestAction = 'prepend'; }
        if (d_head_head < bestDist) { bestDist = d_head_head; bestIdx = i; bestAction = 'reverse_prepend'; }
      }

      // 无论断面是否有间隙，总是选择欧氏距离最近的拓扑方式顺向缝合成一条完整矢量折线
      const bestSeg = remaining.splice(bestIdx, 1)[0];
      const toAppend = (bestAction === 'append' || bestAction === 'prepend') ? bestSeg : bestSeg.slice().reverse();

      if (bestAction === 'append' || bestAction === 'reverse_append') {
        // 若端点距离在 0.002 度 (约 200m) 内，平滑吸附缝合并剔除重复首点
        const curT = currentLine[currentLine.length - 1];
        const nextH = toAppend[0];
        if (Math.hypot(curT[0] - nextH[0], curT[1] - nextH[1]) < 0.002) {
          toAppend[0] = [curT[0], curT[1]];
          currentLine = currentLine.concat(toAppend.slice(1));
        } else {
          currentLine = currentLine.concat(toAppend);
        }
      } else {
        // 前插
        const curH = currentLine[0];
        const prevT = toAppend[toAppend.length - 1];
        if (Math.hypot(curH[0] - prevT[0], curH[1] - prevT[1]) < 0.002) {
          toAppend[toAppend.length - 1] = [curH[0], curH[1]];
          currentLine = toAppend.slice(0, -1).concat(currentLine);
        } else {
          currentLine = toAppend.concat(currentLine);
        }
      }
    }

    // 3. 构建 100% 连续且具备完整端点与拐点拓扑的单一矢量折线 (LineString)
    const finalGeometry = { type: 'LineString', coordinates: currentLine };

    // 4. 继承并合并各线段属性
    let primaryFeat = selectedFeatures[0];
    let maxLen = 0;
    selectedFeatures.forEach(f => {
      const len = f.properties?.length_km || 0;
      if (len > maxLen || (f.properties?.name && !primaryFeat.properties?.name)) {
        maxLen = len;
        primaryFeat = f;
      }
    });

    const newProps = Object.assign({}, primaryFeat.properties || {});
    const newId = 'RIV-MERGED-' + Math.random().toString(36).substring(2, 7).toUpperCase();
    newProps.id = newId;
    if (mergedName && mergedName.trim()) {
      newProps.name = mergedName.trim();
    } else if (!newProps.name) {
      newProps.name = '合并水系-' + newId;
    }
    // 水系级别取最高级别 (数字越小级别越高)
    newProps.order = Math.min(...selectedFeatures.map(f => f.properties?.order || 4));
    newProps.width = Math.max(...selectedFeatures.map(f => f.properties?.width || 3.0), 3.0);

    const mergedFeature = {
      type: 'Feature',
      id: newId,
      properties: newProps,
      geometry: finalGeometry
    };

    // 基于 WGS84 测地线计算缝合后的真实公里数
    mergedFeature.properties.length_km = this.calculateGeodesicLengthKm(mergedFeature);

    // 5. 🌟 数据集原子彻底更新：100% 物理清除被合并的原始各线段，只保留新合并后的这一条河流！
    const selectedSet = new Set(selectedFeatures);
    const selectedIds = new Set(selectedFeatures.map(f => String(f.properties?.id || f.id || '')).filter(Boolean));

    // 提取待删除要素的首尾坐标几何指纹 (正反双向)
    const selectedSignatures = new Set();
    selectedFeatures.forEach(f => {
      const segs = this.getLineSegments(f.geometry);
      if (segs && segs.length && segs[0].length >= 2) {
        const c = segs[0];
        const pStart = c[0];
        const pEnd = c[c.length - 1];
        const s1 = `${pStart[0].toFixed(5)},${pStart[1].toFixed(5)}->${pEnd[0].toFixed(5)},${pEnd[1].toFixed(5)}`;
        const s2 = `${pEnd[0].toFixed(5)},${pEnd[1].toFixed(5)}->${pStart[0].toFixed(5)},${pStart[1].toFixed(5)}`;
        selectedSignatures.add(s1);
        selectedSignatures.add(s2);
      }
    });

    const beforeCount = this.geoData.rivers.features.length;
    this.geoData.rivers.features = this.geoData.rivers.features.filter(f => {
      // 1. 内存指针引用直判 (O(1) 绝对匹配)
      if (selectedSet.has(f)) return false;
      // 2. 有效 ID 匹配 (排除空字符串干扰)
      const fid = String(f.properties?.id || f.id || '');
      if (fid && selectedIds.has(fid)) return false;
      // 3. 几何端点坐标特征指纹匹配 (杜绝克隆对象残留)
      const segs = this.getLineSegments(f.geometry);
      if (segs && segs.length && segs[0].length >= 2) {
        const c = segs[0];
        const pStart = c[0];
        const pEnd = c[c.length - 1];
        const s1 = `${pStart[0].toFixed(5)},${pStart[1].toFixed(5)}->${pEnd[0].toFixed(5)},${pEnd[1].toFixed(5)}`;
        if (selectedSignatures.has(s1)) return false;
      }
      return true;
    });

    // 仅保留合并后的新河流线段在数据集顶部
    this.geoData.rivers.features.unshift(mergedFeature);
    const deletedCount = beforeCount - (this.geoData.rivers.features.length - 1);
    console.log(`[BasinMap] 合并操作已彻底删除 ${deletedCount} 条原始线段，仅保留新合并要素: ${mergedFeature.properties.name}`);

    // 6. 状态重置为只选中合并后的新要素，彻底退出多选模式，清理打断会话残留
    this.multiSelectMode = false;
    this.riverSplitState = null;
    this.isSplitMode = false;
    this.enableNodeEditing = false;
    this.activeHoverNode = null;
    this.draggedNode = null;
    this.selectedRivers = [mergedFeature];
    this.selectedRiver = mergedFeature;

    // 平滑聚焦居中定位至合并后的完整河流全貌
    this.centerOnRiver(mergedFeature);
    this.precomputeRivers();
    this.requestRender();

    console.log(`[BasinMap] 成功将 ${selectedFeatures.length} 个线段合并为新要素: ${mergedFeature.properties.name} (${mergedFeature.properties.length_km} km)`);
    return mergedFeature;
  },

  flattenRiverToLineString(river = null) {
    const target = river || this.selectedRiver;
    if (!target || !target.geometry || target.geometry.type !== 'MultiLineString') {
      return { success: false, msg: '当前要素不是复合多分段河流' };
    }

    const rawSegs = target.geometry.coordinates.filter(c => Array.isArray(c) && c.length >= 2);
    if (rawSegs.length === 0) return { success: false, msg: '没有有效分段' };

    // 贪心首尾欧氏距离排序拼接
    const remaining = [...rawSegs];
    const merged = [...remaining.shift()];

    while (remaining.length > 0) {
      const curHead = merged[0];
      const curTail = merged[merged.length - 1];
      let bestDist = Infinity;
      let bestIdx = -1;
      let bestMode = 'tail_head'; // 'tail_head' | 'tail_tail' | 'head_head' | 'head_tail'

      for (let i = 0; i < remaining.length; i++) {
        const seg = remaining[i];
        const segHead = seg[0];
        const segTail = seg[seg.length - 1];

        const d_th = Math.hypot(curTail[0] - segHead[0], curTail[1] - segHead[1]);
        const d_tt = Math.hypot(curTail[0] - segTail[0], curTail[1] - segTail[1]);
        const d_hh = Math.hypot(curHead[0] - segHead[0], curHead[1] - segHead[1]);
        const d_ht = Math.hypot(curHead[0] - segTail[0], curHead[1] - segTail[1]);

        if (d_th < bestDist) { bestDist = d_th; bestIdx = i; bestMode = 'tail_head'; }
        if (d_tt < bestDist) { bestDist = d_tt; bestIdx = i; bestMode = 'tail_tail'; }
        if (d_hh < bestDist) { bestDist = d_hh; bestIdx = i; bestMode = 'head_head'; }
        if (d_ht < bestDist) { bestDist = d_ht; bestIdx = i; bestMode = 'head_tail'; }
      }

      if (bestIdx !== -1) {
        const seg = remaining.splice(bestIdx, 1)[0];
        if (bestMode === 'tail_head') {
          merged.push(...seg);
        } else if (bestMode === 'tail_tail') {
          merged.push(...seg.slice().reverse());
        } else if (bestMode === 'head_head') {
          merged.unshift(...seg.slice().reverse());
        } else if (bestMode === 'head_tail') {
          merged.unshift(...seg);
        }
      } else {
        break;
      }
    }

    target.geometry.type = 'LineString';
    target.geometry.coordinates = merged;
    target.properties.length_km = this.calculateGeodesicLengthKm(target);
    this.selectedNodeKeys.clear();
    this.selectedLineSegment = null;
    this.precomputeRivers();
    this.requestRender();

    const msg = `🔗 成功顺向缝合！转为连续单一水系，共计 ${merged.length} 个节点，全长: ${target.properties.length_km} km`;
    if (window.showToast) window.showToast(msg, 'success');
    return { success: true, count: merged.length, msg };
  }
};
