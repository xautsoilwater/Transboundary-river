/** * @file node_edit_tool.js * @description 河流曲线节点圆圈渲染、显式节点编辑开关、节点拖拽、拉框多选删除、微线段双击裁切与延伸工具 */
export const nodeEditToolMethods = {
  getRiverSegments(targetRiver = null) {
    const river = targetRiver || this.extendingRiver || this.selectedRiver;
    if (!river || !river.geometry) return [];
    const geom = river.geometry;
    if (geom.type === 'LineString') {
      if (!Array.isArray(geom.coordinates)) geom.coordinates = [];
      return [{ segIndex: 0, coords: geom.coordinates }];
    }
    if (geom.type === 'MultiLineString') {
      if (!Array.isArray(geom.coordinates)) geom.coordinates = [];
      return geom.coordinates.map((c, idx) => ({ segIndex: idx, coords: c }));
    }
    return [];
  },

  getCurrentRiverCoords(targetRiver = null) {
    const segs = this.getRiverSegments(targetRiver);
    if (!segs || segs.length === 0) return null;
    // 默认返回节点数最多的子分段
    let best = segs[0];
    for (let i = 1; i < segs.length; i++) {
      if (segs[i].coords.length > best.coords.length) {
        best = segs[i];
      }
    }
    return best.coords;
  },

  pickRiverNode(mx, my, tolerance = 14) {
    const river = this.extendingRiver || this.selectedRiver;
    if (!river) return null;
    if (river.properties?.visible === false || river.properties?.custom_visible === false) return null;
    const segs = this.getRiverSegments(river);
    if (!segs || segs.length === 0) return null;

    let closest = null;
    let minDist = tolerance;

    segs.forEach(seg => {
      const coords = seg.coords;
      for (let i = 0; i < coords.length; i++) {
        const coord = coords[i];
        if (!coord || coord.length < 2) continue;
        const pt = this.lonLatToScreen(coord[0], coord[1]);
        const dist = Math.hypot(pt.x - mx, pt.y - my);
        if (dist < minDist) {
          minDist = dist;
          let type = 'interior';
          if (i === 0) type = 'start';
          else if (i === coords.length - 1) type = 'end';
          closest = {
            segIndex: seg.segIndex,
            pointIndex: i,
            key: `${seg.segIndex}_${i}`,
            type: type,
            lon: coord[0],
            lat: coord[1],
            screenX: pt.x,
            screenY: pt.y,
            dist: dist
          };
        }
      }
    });

    return closest;
  },

  pickRiverSegment(mx, my, tolerancePx = 14) {
    const river = this.selectedRiver;
    if (!river) return null;
    if (river.properties?.visible === false || river.properties?.custom_visible === false) return null;
    const segs = this.getRiverSegments(river);
    if (!segs || segs.length === 0) return null;

    let closestSeg = null;
    let minDistSq = tolerancePx * tolerancePx;

    segs.forEach(seg => {
      const coords = seg.coords;
      if (coords.length < 2) return;
      for (let i = 0; i < coords.length - 1; i++) {
        const p1 = this.lonLatToScreen(coords[i][0], coords[i][1]);
        const p2 = this.lonLatToScreen(coords[i + 1][0], coords[i + 1][1]);
        const distSq = this.distToSegmentSq(mx, my, p1.x, p1.y, p2.x, p2.y);
        if (distSq < minDistSq) {
          minDistSq = distSq;
          closestSeg = {
            segIndex: seg.segIndex,
            startIndex: i,
            endIndex: i + 1,
            key: `${seg.segIndex}_${i}_${i + 1}`,
            p1: coords[i],
            p2: coords[i + 1],
            screenP1: p1,
            screenP2: p2,
            dist: Math.sqrt(distSq)
          };
        }
      }
    });

    return closestSeg;
  },

  deleteRiverNode(segIndex = 0, pointIndex = 0) {
    const river = this.extendingRiver || this.selectedRiver;
    if (!river) return { success: false, msg: '未找到有效河流线要素' };
    const segs = this.getRiverSegments(river);
    const targetSeg = segs.find(s => s.segIndex === segIndex);
    if (!targetSeg) return { success: false, msg: '未找到对应子分段' };

    const coords = targetSeg.coords;
    // 严密安全底线：若该分段仅有2个端点且为唯一分段，严禁删除
    if (coords.length <= 2 && segs.length <= 1) {
      return { 
        success: false, 
        msg: '⚠️ 无法删除：河流多义线必须至少保留起点与终点 2 个控制端点！若需移除整条河流，请使用删除要素功能。' 
      };
    }

    if (pointIndex < 0 || pointIndex >= coords.length) {
      return { success: false, msg: '无效的节点索引' };
    }

    let removedCoord = null;
    if (coords.length <= 2 && segs.length > 1) {
      // 若该多分段中某个分段仅有2点被削删，安全移除该子分段
      if (river.geometry.type === 'MultiLineString') {
        river.geometry.coordinates.splice(segIndex, 1);
        if (river.geometry.coordinates.length === 1) {
          // 降级为 LineString
          river.geometry.type = 'LineString';
          river.geometry.coordinates = river.geometry.coordinates[0];
        }
      }
    } else {
      removedCoord = coords.splice(pointIndex, 1)[0];
    }

    if (river.properties) {
      river.properties.length_km = this.calculateGeodesicLengthKm(river);
    }
    this.activeHoverNode = null;
    this.draggedNode = null;
    this.selectedNodeKeys.delete(`${segIndex}_${pointIndex}`);
    this.precomputeRivers();
    this.requestRender();

    if (window.onRiverNodeDeleted) {
      window.onRiverNodeDeleted(river, pointIndex, coords.length);
    }

    return { 
      success: true, 
      remainingCount: coords.length,
      deletedCoord: removedCoord,
      msg: `已成功删除第 ${pointIndex + 1} 号拐点` 
    };
  },

  deleteSelectedSegment() {
    if (!this.selectedRiver || !this.selectedLineSegment) {
      return { success: false, msg: '当前未选中任何微线段' };
    }

    const { segIndex, startIndex, endIndex } = this.selectedLineSegment;
    const river = this.selectedRiver;
    const riverId = river.properties?.id || river.id;
    const segs = this.getRiverSegments(river);
    const targetSeg = segs.find(s => s.segIndex === segIndex);

    if (!targetSeg) {
      this.selectedLineSegment = null;
      return { success: false, msg: '线段所在分段不存在' };
    }

    const coords = targetSeg.coords;
    const totalPoints = coords.length;
    let deletedEntireRiver = false;

    // 1. 若当前子分段只有 2 个点（即该分段本身就是这唯一的一条微线段）
    if (totalPoints <= 2) {
      if (segs.length <= 1) {
        // 🔥 整条河流就只有这1个分段且只有2个控制点（即整条河流只有这唯一一条线段）
        // 既然用户双击了它并点击删除，物理语义就是彻底删除该河流要素！
        this.removeRiver(river);
        deletedEntireRiver = true;
      } else {
        // 多分段中移除此子分段
        if (river.geometry.type === 'MultiLineString') {
          river.geometry.coordinates.splice(segIndex, 1);
          if (river.geometry.coordinates.length === 0) {
            this.removeRiver(river);
            deletedEntireRiver = true;
          } else if (river.geometry.coordinates.length === 1) {
            river.geometry.type = 'LineString';
            river.geometry.coordinates = river.geometry.coordinates[0];
          }
        }
      }
    } else if (startIndex === 0) {
      // ✂️ 切除首段：删除点 0，原点 1 升级为新源头起点
      coords.shift();
    } else if (endIndex === totalPoints - 1) {
      // ✂️ 切除末段：删除末点，倒数第 2 点升级为新终点
      coords.pop();
    } else {
      // ✂️ 切除中间微线段：将当前分段裂变为两个独立子分段 [0 ... startIndex] 与 [endIndex ... L-1]
      const partA = coords.slice(0, startIndex + 1);
      const partB = coords.slice(endIndex);

      if (river.geometry.type === 'LineString') {
        river.geometry.type = 'MultiLineString';
        river.geometry.coordinates = [partA, partB];
      } else if (river.geometry.type === 'MultiLineString') {
        river.geometry.coordinates.splice(segIndex, 1, partA, partB);
      }
    }

    this.selectedLineSegment = null;
    this.activeHoverNode = null;
    this.draggedNode = null;
    if (this.selectedNodeKeys) this.selectedNodeKeys.clear();

    if (deletedEntireRiver) {
      this.selectedRiver = null;
      this.selectedFeature = null;
      this.precomputeRivers();
      this.requestRender();

      const info = `🗑️ 已彻底删除该河流线段（该河流已无其余线段，要素已彻底移除）！`;
      if (window.showToast) window.showToast(info, 'success');
      if (window.onRiverSegmentDeleted) {
        window.onRiverSegmentDeleted(null, { deletedEntireRiver: true, riverId });
      }
      return { success: true, deletedEntireRiver: true, riverId, msg: info };
    }

    river.properties.length_km = this.calculateGeodesicLengthKm(river);
    this.precomputeRivers();
    this.requestRender();

    const info = `✂️ 成功删除微线段！当前全长: ${river.properties.length_km} km`;
    if (window.showToast) window.showToast(info, 'success');
    if (window.onRiverSegmentDeleted) {
      window.onRiverSegmentDeleted(river, { deletedEntireRiver: false, riverId });
    }

    return { success: true, deletedEntireRiver: false, riverId, msg: info };
  },

  deleteSelectedNodes() {
    if (!this.selectedRiver || !this.selectedNodeKeys || this.selectedNodeKeys.size === 0) {
      return { success: false, msg: '未选择任何待删除节点' };
    }

    const river = this.selectedRiver;
    const riverId = river.properties?.id || river.id;
    const riverName = river.properties?.name || riverId;
    const segs = this.getRiverSegments(river);
    let totalAllPoints = 0;
    segs.forEach(s => totalAllPoints += (s.coords ? s.coords.length : 0));

    // 1. 若用户框选了整条河流的所有点（或框选点数 >= 全河总点数），彻底删除该河流！
    if (this.selectedNodeKeys.size >= totalAllPoints) {
      this.selectedNodeKeys.clear();
      this.removeRiver(river);
      this.riverSplitState = null;
      this.isSplitMode = false;
      this.precomputeRivers();
      this.requestRender();

      const msg = `🗑️ 已彻底删除整条河流【${riverName}】！`;
      if (window.showToast) window.showToast(msg, 'success');
      if (window.onRiverDeleted) window.onRiverDeleted(riverId);
      if (window.clearRiverSelection) window.clearRiverSelection();
      return { success: true, deletedEntireRiver: true, deletedCount: totalAllPoints, msg };
    }

    // 按分段组织待删除的 pointIndex Set
    const segGroups = new Map();
    this.selectedNodeKeys.forEach(key => {
      const parts = key.split('_');
      if (parts.length === 2) {
        const sIdx = parseInt(parts[0], 10);
        const pIdx = parseInt(parts[1], 10);
        if (!segGroups.has(sIdx)) segGroups.set(sIdx, new Set());
        segGroups.get(sIdx).add(pIdx);
      }
    });

    let totalDeleted = 0;
    const newSegCoordsList = [];

    // 逐个分段执行节点剔除 (未选中的保留，选中的剔除)
    segs.forEach(seg => {
      const sIdx = seg.segIndex;
      const deleteSet = segGroups.get(sIdx);
      const coords = seg.coords;

      if (!deleteSet || deleteSet.size === 0) {
        // 该分段没有节点被选中，完整保留
        if (coords.length >= 2) newSegCoordsList.push(coords);
        return;
      }

      // 提取未被选中的点序列
      const remainingCoords = [];
      for (let i = 0; i < coords.length; i++) {
        if (deleteSet.has(i)) {
          totalDeleted++;
        } else {
          remainingCoords.push(coords[i]);
        }
      }

      // 若该分段剩余有效点数 >= 2，则保留为有效折线；若不足 2 个点，则整个子分段自然消解
      if (remainingCoords.length >= 2) {
        newSegCoordsList.push(remainingCoords);
      }
    });

    // 检查剔除后整条河流是否还有有效分段
    if (newSegCoordsList.length === 0) {
      // 所有分段均已删空，彻底移除该河流要素
      this.selectedNodeKeys.clear();
      this.removeRiver(river);
      this.riverSplitState = null;
      this.isSplitMode = false;
      this.precomputeRivers();
      this.requestRender();

      const msg = `🗑️ 已彻底删除整条河流【${riverName}】（剩余有效控制点不足2个）！`;
      if (window.showToast) window.showToast(msg, 'success');
      if (window.onRiverDeleted) window.onRiverDeleted(riverId);
      if (window.clearRiverSelection) window.clearRiverSelection();
      return { success: true, deletedEntireRiver: true, deletedCount: totalDeleted, msg };
    }

    // 更新河流 geometry 结构 (自动在 LineString 与 MultiLineString 间规范维护)
    if (newSegCoordsList.length === 1) {
      river.geometry.type = 'LineString';
      river.geometry.coordinates = newSegCoordsList[0];
    } else {
      river.geometry.type = 'MultiLineString';
      river.geometry.coordinates = newSegCoordsList;
    }

    // 重新精密计算并更新实际长度
    river.properties.length_km = this.calculateGeodesicLengthKm(river);

    // 状态清理与打断会话同步更新（彻底杜绝过时打断数据覆写恢复原样！）
    this.selectedNodeKeys.clear();
    this.activeHoverNode = null;
    this.draggedNode = null;
    this.riverSplitState = null;
    this.isSplitMode = false;

    this.precomputeRivers();
    this.requestRender();

    const msg = `🗑️ 成功批量删除 ${totalDeleted} 个节点！当前全长: ${river.properties.length_km} km`;
    if (window.showToast) window.showToast(msg, 'success');
    if (window.onRiverNodesBatchDeleted) window.onRiverNodesBatchDeleted(river, totalDeleted);
    if (window.onNodesBoxSelectionChanged) window.onNodesBoxSelectionChanged(0);

    return { success: totalDeleted > 0, deletedCount: totalDeleted, deletedEntireRiver: false, msg };
  },

  toggleBoxSelectMode(forceState = null) {
    this.boxSelectMode = forceState !== null ? forceState : !this.boxSelectMode;
    this.canvas.style.cursor = this.boxSelectMode ? 'crosshair' : 'default';
    this.requestRender();
    if (window.showToast) {
      window.showToast(this.boxSelectMode ? '🔲 已开启拉框框选模式：按住鼠标左键拖动画框即可批量选中节点！' : '已退出拉框模式', 'info');
    }
    if (window.onBoxSelectModeChanged) {
      window.onBoxSelectModeChanged(this.boxSelectMode);
    }
  },

  setNodeEditingEnabled(enabled) {
    this.enableNodeEditing = !!enabled;
    if (!this.enableNodeEditing) {
      this.activeHoverNode = null;
      this.draggedNode = null;
      this.boxSelectMode = false;
      this.isBoxSelecting = false;
      this.selectedLineSegment = null;
      if (this.selectedNodeKeys) this.selectedNodeKeys.clear();
      if (this.canvas) this.canvas.style.cursor = 'default';
    }
    this.requestRender();
    return this.enableNodeEditing;
  },

  startExtending(mode = 'end') {
    this.enableNodeEditing = true;
    if (mode === 'new') {
      const newId = 'river_custom_' + Date.now().toString(36);
      const newFeature = {
        type: 'Feature',
        id: newId,
        geometry: {
          type: 'LineString',
          coordinates: []
        },
        properties: {
          id: newId,
          name: '自定义水系 ' + (this.geoData.rivers.features.length + 1),
          order: 3,
          basin: '咸海流域',
          length_km: 0,
          color: '#38BDF8',
          width: 2.5,
          flow_rate_m3s: 10.0,
          salinity_g_l: 1.0,
          isCustom: true
        }
      };
      this.geoData.rivers.features.push(newFeature);
      this.selectedRiver = newFeature;
      this.extendingRiver = newFeature;
      this.extendMode = 'new';
    } else {
      if (!this.selectedRiver) {
        if (window.showToast) window.showToast('请先在地图上选中一条河流，再执行端点延伸！', 'warning');
        return;
      }
      this.extendingRiver = this.selectedRiver;
      this.extendMode = mode; // 'start' | 'end'
    }

    if (this.isSplitMode) this.exitSplitMode();
    this.canvas.style.cursor = 'crosshair';
    this.requestRender();

    if (window.onExtendModeStarted) {
      window.onExtendModeStarted(this.extendMode, this.extendingRiver);
    }
  },

  finishExtending() {
    if (!this.extendingRiver) return;

    const coords = this.getCurrentRiverCoords(this.extendingRiver);
    const river = this.extendingRiver;
    const mode = this.extendMode;

    if (mode === 'new' && (!coords || coords.length < 2)) {
      // 若自定义绘制的新河流少于2个点，视为放弃新建
      const idx = this.geoData.rivers.features.indexOf(river);
      if (idx !== -1) {
        this.geoData.rivers.features.splice(idx, 1);
      }
      this.selectedRiver = null;
      if (window.showToast) window.showToast('已取消新建：水系多义线至少需要 2 个坐标点', 'info');
    } else {
      if (river.properties) {
        river.properties.length_km = this.calculateGeodesicLengthKm(river);
      }
      this.precomputeRivers();
      this.selectedRiver = river;
      if (window.showToast) {
        window.showToast(`✅ 成功完成水系延伸与拓扑闭合！当前总节点数: ${coords ? coords.length : 0}，全长: ${river.properties.length_km} km`, 'success');
      }
    }

    this.extendMode = null;
    this.extendingRiver = null;
    this.extendMouseLonLat = null;
    this.canvas.style.cursor = 'default';
    this.requestRender();

    if (window.onExtendModeFinished) {
      window.onExtendModeFinished(this.selectedRiver);
    }
  },

  cancelExtending() {
    if (this.extendMode === 'new' && this.extendingRiver) {
      const idx = this.geoData.rivers.features.indexOf(this.extendingRiver);
      if (idx !== -1) {
        this.geoData.rivers.features.splice(idx, 1);
      }
      this.selectedRiver = null;
    }
    this.extendMode = null;
    this.extendingRiver = null;
    this.extendMouseLonLat = null;
    this.canvas.style.cursor = 'default';
    this.requestRender();

    if (window.showToast) window.showToast('已退出延伸绘制模式', 'info');
    if (window.onExtendModeCancelled) window.onExtendModeCancelled();
  },

  drawSelectionMarquee() {
    if (!this.isBoxSelecting || !this.boxSelectStart || !this.boxSelectCurrent) return;
    const x1 = this.boxSelectStart.x;
    const y1 = this.boxSelectStart.y;
    const x2 = this.boxSelectCurrent.x;
    const y2 = this.boxSelectCurrent.y;

    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const width = Math.abs(x2 - x1);
    const height = Math.abs(y2 - y1);

    this.ctx.save();
    // 半透明青蓝背景
    this.ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
    this.ctx.fillRect(minX, minY, width, height);

    // 虚线描边
    this.ctx.strokeStyle = '#38BDF8';
    this.ctx.lineWidth = 1.5;
    this.ctx.setLineDash([6, 4]);
    this.ctx.strokeRect(minX, minY, width, height);
    this.ctx.setLineDash([]);

    // 选中角标 HUD
    const selCount = this.selectedNodeKeys.size;
    const tagText = `⬚ 已框选 ${selCount} 个拐点 (按 Delete 批量删除)`;
    this.ctx.font = 'bold 11px Inter, sans-serif';
    const tw = this.ctx.measureText(tagText).width;
    this.ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    this.ctx.fillRect(minX, minY - 22, tw + 14, 20);
    this.ctx.strokeStyle = '#38BDF8';
    this.ctx.lineWidth = 1;
    this.ctx.strokeRect(minX, minY - 22, tw + 14, 20);

    this.ctx.fillStyle = '#FFFFFF';
    this.ctx.textAlign = 'left';
    this.ctx.textBaseline = 'middle';
    this.ctx.fillText(tagText, minX + 7, minY - 11);

    this.ctx.restore();
  },

  drawRiverNodesOverlay() {
    const river = this.extendingRiver || this.selectedRiver;
    if (!river) return;
    if (river.properties?.visible === false || river.properties?.custom_visible === false) return;

    const segs = this.getRiverSegments(river);
    if (!segs || segs.length === 0) return;

    this.ctx.save();

    // 8.1 节点图层由 drawRiverNetwork 负责主流线精准保真渲染，此处专注节点、端点与交互线段高亮
    // (杜绝多重叠加外衬导致的线宽失真)

    // 8.2 🌟 绘制双击选中的微线段 (亮绯红发光粗实线 + 剪刀裁切删除提示)
    if (this.selectedLineSegment) {
      const seg = this.selectedLineSegment;
      const p1 = this.lonLatToScreen(seg.p1[0], seg.p1[1]);
      const p2 = this.lonLatToScreen(seg.p2[0], seg.p2[1]);

      // 外光晕
      this.ctx.beginPath();
      this.ctx.moveTo(p1.x, p1.y);
      this.ctx.lineTo(p2.x, p2.y);
      this.ctx.strokeStyle = 'rgba(239, 68, 68, 0.45)';
      this.ctx.lineWidth = 10;
      this.ctx.stroke();

      // 内亮线
      this.ctx.beginPath();
      this.ctx.moveTo(p1.x, p1.y);
      this.ctx.lineTo(p2.x, p2.y);
      this.ctx.strokeStyle = '#EF4444';
      this.ctx.lineWidth = 4.0;
      this.ctx.stroke();

      // 中点注记
      const midX = (p1.x + p2.x) / 2;
      const midY = (p1.y + p2.y) / 2;
      const segTip = '✂️ 选中微线段 · 按 Delete 键裁切删除';
      this.ctx.font = 'bold 11px Inter, sans-serif';
      const tipW = this.ctx.measureText(segTip).width;
      this.ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
      this.ctx.beginPath();
      this.ctx.roundRect(midX - tipW / 2 - 8, midY - 24, tipW + 16, 20, 4);
      this.ctx.fill();
      this.ctx.strokeStyle = '#EF4444';
      this.ctx.lineWidth = 1.2;
      this.ctx.stroke();
      this.ctx.fillStyle = '#EF4444';
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';
      this.ctx.fillText(segTip, midX, midY - 14);
    }

    // 8.3 绘制正在延伸的随动橡皮筋虚线
    if (this.extendMode && this.extendMouseLonLat) {
      const primaryCoords = this.getCurrentRiverCoords(river);
      let anchorCoord = null;
      if (this.extendMode === 'start' && primaryCoords && primaryCoords.length > 0) {
        anchorCoord = primaryCoords[0];
      } else if ((this.extendMode === 'end' || this.extendMode === 'new') && primaryCoords && primaryCoords.length > 0) {
        anchorCoord = primaryCoords[primaryCoords.length - 1];
      }

      const mousePt = this.lonLatToScreen(this.extendMouseLonLat.lon, this.extendMouseLonLat.lat);

      if (anchorCoord) {
        const anchorPt = this.lonLatToScreen(anchorCoord[0], anchorCoord[1]);
        this.ctx.beginPath();
        this.ctx.moveTo(anchorPt.x, anchorPt.y);
        this.ctx.lineTo(mousePt.x, mousePt.y);
        this.ctx.setLineDash([7, 5]);
        this.ctx.strokeStyle = '#F59E0B';
        this.ctx.lineWidth = 2.5;
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      }

      // 在鼠标位置绘制动态延伸准星
      this.ctx.beginPath();
      this.ctx.arc(mousePt.x, mousePt.y, 7, 0, Math.PI * 2);
      this.ctx.fillStyle = 'rgba(245, 158, 11, 0.4)';
      this.ctx.fill();
      this.ctx.strokeStyle = '#FFFFFF';
      this.ctx.lineWidth = 2.0;
      this.ctx.stroke();

      this.ctx.font = 'bold 11px Inter, sans-serif';
      this.ctx.fillStyle = '#F59E0B';
      this.ctx.shadowColor = 'rgba(0,0,0,0.9)';
      this.ctx.shadowBlur = 4;
      this.ctx.textAlign = 'left';
      this.ctx.fillText('✏️ 单击追加拐点 | 回车/双击完成', mousePt.x + 12, mousePt.y + 4);
      this.ctx.shadowBlur = 0;
    }

    // 8.4 逐个分段绘制所有控制节点
    segs.forEach(seg => {
      const coords = seg.coords;
      if (!coords || coords.length === 0) return;

      coords.forEach((coord, idx) => {
        const pt = this.lonLatToScreen(coord[0], coord[1]);
        const isStart = idx === 0;
        const isEnd = idx === coords.length - 1;
        const key = `${seg.segIndex}_${idx}`;
        const isBoxSelected = this.selectedNodeKeys.has(key);
        const isHover = this.activeHoverNode && this.activeHoverNode.segIndex === seg.segIndex && this.activeHoverNode.pointIndex === idx;
        const isDragged = this.draggedNode && this.draggedNode.segIndex === seg.segIndex && this.draggedNode.pointIndex === idx;

        if (isStart) {
          // 🟢 起点 (源头)：亮翠绿色外光晕与醒目标识
          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, isHover || isDragged ? 12 : 9, 0, Math.PI * 2);
          this.ctx.fillStyle = 'rgba(16, 185, 129, 0.35)';
          this.ctx.fill();

          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, 6.5, 0, Math.PI * 2);
          this.ctx.fillStyle = '#10B981';
          this.ctx.strokeStyle = '#FFFFFF';
          this.ctx.lineWidth = 2.4;
          this.ctx.fill();
          this.ctx.stroke();

          // 绘制白色小内芯
          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, 2.0, 0, Math.PI * 2);
          this.ctx.fillStyle = '#FFFFFF';
          this.ctx.fill();

          // 徽章标签
          this.ctx.font = 'bold 10px Inter, sans-serif';
          this.ctx.fillStyle = '#10B981';
          this.ctx.shadowColor = 'rgba(0,0,0,0.85)';
          this.ctx.shadowBlur = 4;
          this.ctx.textAlign = 'center';
          this.ctx.fillText(segs.length > 1 ? `🟢 源头 (${seg.segIndex + 1})` : '🟢 源头', pt.x, pt.y - 12);
          this.ctx.shadowBlur = 0;

        } else if (isEnd) {
          // 🔴 终点 (汇口)：亮绯红色外光晕与醒目标识
          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, isHover || isDragged ? 12 : 9, 0, Math.PI * 2);
          this.ctx.fillStyle = 'rgba(239, 68, 68, 0.35)';
          this.ctx.fill();

          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, 6.5, 0, Math.PI * 2);
          this.ctx.fillStyle = '#EF4444';
          this.ctx.strokeStyle = '#FFFFFF';
          this.ctx.lineWidth = 2.4;
          this.ctx.fill();
          this.ctx.stroke();

          // 绘制白色小内芯
          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, 2.0, 0, Math.PI * 2);
          this.ctx.fillStyle = '#FFFFFF';
          this.ctx.fill();

          // 徽章标签
          this.ctx.font = 'bold 10px Inter, sans-serif';
          this.ctx.fillStyle = '#EF4444';
          this.ctx.shadowColor = 'rgba(0,0,0,0.85)';
          this.ctx.shadowBlur = 4;
          this.ctx.textAlign = 'center';
          this.ctx.fillText(segs.length > 1 ? `🔴 汇口 (${seg.segIndex + 1})` : '🔴 汇口', pt.x, pt.y - 12);
          this.ctx.shadowBlur = 0;

        } else {
          // ⚪ 内部控制拐点：亮白色高精小圆点 (若拉框选中则呈金黄色发光)
          const radius = isHover || isDragged || isBoxSelected ? 6.5 : 4.2;
          
          if (isBoxSelected) {
            // 拉框选中金黄发光外环
            this.ctx.beginPath();
            this.ctx.arc(pt.x, pt.y, radius + 5, 0, Math.PI * 2);
            this.ctx.fillStyle = 'rgba(245, 158, 11, 0.45)';
            this.ctx.fill();
            this.ctx.strokeStyle = '#F59E0B';
            this.ctx.lineWidth = 1.5;
            this.ctx.stroke();
          } else if (isHover || isDragged) {
            this.ctx.beginPath();
            this.ctx.arc(pt.x, pt.y, radius + 4, 0, Math.PI * 2);
            this.ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
            this.ctx.fill();
          }

          this.ctx.beginPath();
          this.ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
          this.ctx.fillStyle = isBoxSelected ? '#F59E0B' : (isHover || isDragged ? '#38BDF8' : '#FFFFFF');
          this.ctx.strokeStyle = isBoxSelected ? '#78350F' : '#0F172A';
          this.ctx.lineWidth = 2.0;
          this.ctx.fill();
          this.ctx.stroke();
        }

        // 8.5 悬停或拖拽气泡浮动卡 (HUD 实时反馈)
        if (isHover || isDragged) {
          const tipText = isDragged 
            ? `📍 经度: ${coord[0].toFixed(5)}°  纬度: ${coord[1].toFixed(5)}°`
            : (isStart 
                ? '🟢 源头起点 · 🖱️拖动调位 · 单击可延伸' 
                : (isEnd 
                    ? '🔴 汇口终点 · 🖱️拖动调位 · 单击可延伸' 
                    : (isBoxSelected
                        ? `⬚ 已框选拐点 #${idx + 1} · 按 Delete 批量删除`
                        : `⚪ 拐点 #${idx + 1} · 🖱️拖动调位 · ⌫/右键删除`)));
          
          this.ctx.font = 'bold 11px Inter, sans-serif';
          const textW = this.ctx.measureText(tipText).width;
          const boxX = pt.x - textW / 2 - 8;
          const boxY = pt.y + 14;

          this.ctx.fillStyle = 'rgba(15, 23, 42, 0.9)';
          this.ctx.beginPath();
          this.ctx.roundRect(boxX, boxY, textW + 16, 22, 5);
          this.ctx.fill();
          this.ctx.strokeStyle = isDragged ? '#F59E0B' : (isStart ? '#10B981' : (isEnd ? '#EF4444' : (isBoxSelected ? '#F59E0B' : '#38BDF8')));
          this.ctx.lineWidth = 1.2;
          this.ctx.stroke();

          this.ctx.fillStyle = '#FFFFFF';
          this.ctx.textAlign = 'center';
          this.ctx.textBaseline = 'middle';
          this.ctx.fillText(tipText, pt.x, boxY + 11);
        }
      });
    });

    this.ctx.restore();
  }
};
