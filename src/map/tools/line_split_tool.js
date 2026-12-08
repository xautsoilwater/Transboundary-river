/** * @file line_split_tool.js * @description 河流交互式折线打断、鼠标吸附投影、子线段修剪删除与动态预览工具 */
export const lineSplitToolMethods = {
  startRiverSplitSession(riverFeature) {
    if (!riverFeature) riverFeature = this.selectedRiver;
    if (!riverFeature) return null;

    const segs = this.getLineSegments(riverFeature.geometry);
    if (!segs || !segs.length) return null;

    // 展平主折线坐标
    const initialCoords = segs[0];
    if (initialCoords.length < 2) return null;

    const colors = ['#38BDF8', '#F59E0B', '#EC4899', '#10B981', '#A855F7', '#06B6D4', '#EAB308'];

    this.riverSplitState = {
      feature: riverFeature,
      originalCoords: JSON.parse(JSON.stringify(riverFeature.geometry.coordinates)),
      originalType: riverFeature.geometry.type,
      segments: [
        {
          id: 'seg_1',
          name: '分段 1',
          coords: JSON.parse(JSON.stringify(initialCoords)),
          color: colors[0],
          length_km: this.calculateCoordsLengthKm(initialCoords),
          pointCount: initialCoords.length
        }
      ],
      breakPoints: [],
      hoverSplitPoint: null
    };

    this.requestRender();
    return this.riverSplitState;
  },

  enterSplitMode() {
    if (!this.selectedRiver) return false;
    if (!this.riverSplitState) {
      this.startRiverSplitSession(this.selectedRiver);
    }
    this.isSplitMode = true;
    this.canvas.style.cursor = 'crosshair';
    this.requestRender();
    return true;
  },

  exitSplitMode() {
    this.isSplitMode = false;
    this.hoverSplitPoint = null;
    this.canvas.style.cursor = 'default';
    this.requestRender();
    if (window.onRiverSplitModeChanged) {
      window.onRiverSplitModeChanged(false);
    }
  },

  calculateCoordsLengthKm(coords) {
    if (!coords || coords.length < 2) return 0;
    let totalMeters = 0;
    const R = 6371000;
    for (let i = 0; i < coords.length - 1; i++) {
      const lon1 = coords[i][0] * Math.PI / 180;
      const lat1 = coords[i][1] * Math.PI / 180;
      const lon2 = coords[i+1][0] * Math.PI / 180;
      const lat2 = coords[i+1][1] * Math.PI / 180;
      const dLat = lat2 - lat1;
      const dLon = lon2 - lon1;
      const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
                Math.cos(lat1) * Math.cos(lat2) *
                Math.sin(dLon/2) * Math.sin(dLon/2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
      totalMeters += R * c;
    }
    return Math.round((totalMeters / 1000) * 10) / 10;
  },

  updateHoverSplitPoint(mx, my) {
    if (!this.riverSplitState || !this.riverSplitState.segments.length) {
      if (this.hoverSplitPoint) {
        this.hoverSplitPoint = null;
        this.requestRender();
      }
      return;
    }

    let minScreenDist = Infinity;
    let bestPoint = null;
    const tolerance = 24; // 像素级智能吸附阈值

    this.riverSplitState.segments.forEach((seg, sIdx) => {
      const coords = seg.coords;
      for (let i = 0; i < coords.length - 1; i++) {
        const p1 = this.lonLatToScreen(coords[i][0], coords[i][1]);
        const p2 = this.lonLatToScreen(coords[i+1][0], coords[i+1][1]);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) continue;

        let t = ((mx - p1.x) * dx + (my - p1.y) * dy) / lenSq;
        t = Math.max(0.01, Math.min(0.99, t));

        const projX = p1.x + t * dx;
        const projY = p1.y + t * dy;
        const dist = Math.hypot(mx - projX, my - projY);

        if (dist < minScreenDist && dist <= tolerance) {
          minScreenDist = dist;
          const exactLon = coords[i][0] + t * (coords[i+1][0] - coords[i][0]);
          const exactLat = coords[i][1] + t * (coords[i+1][1] - coords[i][1]);
          bestPoint = {
            screenX: projX,
            screenY: projY,
            lon: exactLon,
            lat: exactLat,
            segIdx: sIdx,
            lineIdx: i,
            t: t
          };
        }
      }
    });

    if (bestPoint || this.hoverSplitPoint) {
      this.hoverSplitPoint = bestPoint;
      this.requestRender();
    }
  },

  addBreakPoint(splitLon, splitLat) {
    if (!this.riverSplitState) return null;

    const colors = ['#38BDF8', '#F59E0B', '#EC4899', '#10B981', '#A855F7', '#06B6D4', '#EAB308', '#6366F1'];
    const segments = this.riverSplitState.segments;

    let bestSegIdx = -1;
    let bestLineIdx = -1;
    let bestT = 0;
    let minScreenDist = Infinity;

    const mouseScreen = this.lonLatToScreen(splitLon, splitLat);

    segments.forEach((seg, sIdx) => {
      const coords = seg.coords;
      for (let i = 0; i < coords.length - 1; i++) {
        const p1 = this.lonLatToScreen(coords[i][0], coords[i][1]);
        const p2 = this.lonLatToScreen(coords[i+1][0], coords[i+1][1]);
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const lenSq = dx * dx + dy * dy;
        if (lenSq === 0) continue;

        let t = ((mouseScreen.x - p1.x) * dx + (mouseScreen.y - p1.y) * dy) / lenSq;
        t = Math.max(0.01, Math.min(0.99, t));

        const projX = p1.x + t * dx;
        const projY = p1.y + t * dy;
        const dist = Math.hypot(mouseScreen.x - projX, mouseScreen.y - projY);

        if (dist < minScreenDist) {
          minScreenDist = dist;
          bestSegIdx = sIdx;
          bestLineIdx = i;
          bestT = t;
        }
      }
    });

    if (bestSegIdx === -1) return null;

    const targetSeg = segments[bestSegIdx];
    const c1 = targetSeg.coords[bestLineIdx];
    const c2 = targetSeg.coords[bestLineIdx + 1];

    // 插值计算间断点精确坐标
    const exactLon = c1[0] + bestT * (c2[0] - c1[0]);
    const exactLat = c1[1] + bestT * (c2[1] - c1[1]);
    const splitCoord = [Number(exactLon.toFixed(6)), Number(exactLat.toFixed(6))];

    // 核心切割：分割为前半段与后半段
    const partA_coords = targetSeg.coords.slice(0, bestLineIdx + 1).concat([splitCoord]);
    const partB_coords = [splitCoord].concat(targetSeg.coords.slice(bestLineIdx + 1));

    // 更新原分段为前半段
    targetSeg.coords = partA_coords;
    targetSeg.length_km = this.calculateCoordsLengthKm(partA_coords);
    targetSeg.pointCount = partA_coords.length;

    // 创建后半段新要素
    const newSeg = {
      id: 'seg_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
      name: `分段 ${segments.length + 1}`,
      coords: partB_coords,
      color: colors[segments.length % colors.length],
      length_km: this.calculateCoordsLengthKm(partB_coords),
      pointCount: partB_coords.length
    };

    segments.splice(bestSegIdx + 1, 0, newSeg);

    // 重新排序段名与色标
    segments.forEach((s, idx) => {
      s.name = `分段 ${idx + 1}`;
      s.color = colors[idx % colors.length];
    });

    // 记录打断点实体
    this.riverSplitState.breakPoints.push({
      id: 'bp_' + Date.now(),
      lon: exactLon,
      lat: exactLat
    });

    // 动态同步更新要素当前的 geometry 与属性
    this.applySegmentsToFeatureGeometry();
    this.requestRender();

    return {
      splitCoord,
      segments: this.riverSplitState.segments,
      breakPoints: this.riverSplitState.breakPoints
    };
  },

  addBreakPointAtRatio(ratio = 0.5) {
    if (!this.riverSplitState) {
      if (!this.selectedRiver) return null;
      this.startRiverSplitSession(this.selectedRiver);
    }
    const segments = this.riverSplitState.segments;
    if (!segments.length) return null;

    // 计算累计总长度
    let totalLen = 0;
    segments.forEach(s => totalLen += s.length_km);
    const targetDist = totalLen * ratio;

    let accum = 0;
    let targetSeg = null;
    let remainDist = 0;

    for (let s of segments) {
      if (accum + s.length_km >= targetDist) {
        targetSeg = s;
        remainDist = targetDist - accum;
        break;
      }
      accum += s.length_km;
    }

    if (!targetSeg || targetSeg.coords.length < 2) return null;

    // 寻找该段内的具体小线段
    const segRatio = Math.max(0.05, Math.min(0.95, remainDist / (targetSeg.length_km || 1)));
    const midIdx = Math.floor(targetSeg.coords.length * segRatio);
    const midCoord = targetSeg.coords[Math.max(1, Math.min(targetSeg.coords.length - 2, midIdx))];

    return this.addBreakPoint(midCoord[0], midCoord[1]);
  },

  deleteRiverSegment(segmentId) {
    if (!this.riverSplitState) return { success: false, msg: '未处于拆分会话中' };
    const segments = this.riverSplitState.segments;

    // 🛑 核心红线控制：不能全部删除，必须至少保留一段有效矢量线段
    if (segments.length <= 1) {
      return {
        success: false,
        msg: '⚠️ 核心保护：不能全部删除！水系要素必须至少保留一段有效矢量线段。若确实不再需要整条河流，请使用底部的「移除整条水系」功能。'
      };
    }

    const idx = segments.findIndex(s => s.id === segmentId);
    if (idx === -1) return { success: false, msg: '未找到指定线段' };

    const removed = segments.splice(idx, 1)[0];

    // 重新排序并分配颜色
    const colors = ['#38BDF8', '#F59E0B', '#EC4899', '#10B981', '#A855F7', '#06B6D4', '#EAB308'];
    segments.forEach((s, i) => {
      s.name = `分段 ${i + 1}`;
      s.color = colors[i % colors.length];
    });

    // 动态同步要素 geometry 与属性
    this.applySegmentsToFeatureGeometry();
    this.requestRender();

    return {
      success: true,
      removed,
      remainingCount: segments.length,
      segments: segments
    };
  },

  applySegmentsToFeatureGeometry() {
    if (!this.riverSplitState) return;
    const feat = this.riverSplitState.feature;
    const segments = this.riverSplitState.segments;
    if (!segments || !segments.length) return;

    if (segments.length === 1) {
      feat.geometry.type = 'LineString';
      feat.geometry.coordinates = segments[0].coords;
    } else {
      // 检查相邻两段首尾是否相连
      let isContinuous = true;
      for (let i = 0; i < segments.length - 1; i++) {
        const endPt = segments[i].coords[segments[i].coords.length - 1];
        const startPt = segments[i+1].coords[0];
        if (Math.hypot(endPt[0] - startPt[0], endPt[1] - startPt[1]) > 0.0001) {
          isContinuous = false;
          break;
        }
      }

      if (isContinuous) {
        // 首尾相连则平滑拼接为一个整体连续 LineString
        const merged = [];
        segments.forEach((s, idx) => {
          if (idx === 0) merged.push(...s.coords);
          else merged.push(...s.coords.slice(1));
        });
        feat.geometry.type = 'LineString';
        feat.geometry.coordinates = merged;
      } else {
        // 断开不相连时，规范化保留为 MultiLineString
        feat.geometry.type = 'MultiLineString';
        feat.geometry.coordinates = segments.map(s => s.coords);
      }
    }

    // 重新精密量算总测地长
    const totalLen = this.calculateGeodesicLengthKm(feat);
    feat.properties.length_km = totalLen;
    this.precomputeRivers();
  },

  commitRiverSplitSession() {
    if (!this.riverSplitState) return null;
    const feat = this.riverSplitState.feature;
    const segments = this.riverSplitState.segments || [];

    if (segments.length > 1 && feat && this.geoData?.rivers?.features) {
      // 将每段拆分为独立的 LineString Feature，使各段拥有独立属性与编辑生命周期
      const baseProps = feat.properties || {};
      const baseId = baseProps.id || `RIV-${Date.now()}`;
      const baseName = baseProps.name || '水系';

      feat.geometry = {
        type: 'LineString',
        coordinates: segments[0].coords
      };
      feat.properties.length_km = this.calculateGeodesicLengthKm(feat);

      const created = [];
      for (let i = 1; i < segments.length; i++) {
        const segCoords = segments[i].coords;
        if (!segCoords || segCoords.length < 2) continue;
        const propsCopy = JSON.parse(JSON.stringify(baseProps));
        const randSuffix = Math.random().toString(36).slice(2, 6).toUpperCase();
        propsCopy.id = `${baseId}-S${i + 1}-${randSuffix}`;
        propsCopy.name = `${baseName} (${i + 1}段)`;
        const newFeat = {
          type: 'Feature',
          properties: propsCopy,
          geometry: {
            type: 'LineString',
            coordinates: segCoords
          }
        };
        newFeat.properties.length_km = this.calculateGeodesicLengthKm(newFeat);
        created.push(newFeat);
      }

      if (created.length > 0) {
        const idx = this.geoData.rivers.features.indexOf(feat);
        if (idx >= 0) {
          this.geoData.rivers.features.splice(idx + 1, 0, ...created);
        } else {
          this.geoData.rivers.features.push(...created);
        }
        if (window.BASIN_GEODATA_BUNDLE?.river_network?.features && window.BASIN_GEODATA_BUNDLE.river_network.features !== this.geoData.rivers.features) {
          const bIdx = window.BASIN_GEODATA_BUNDLE.river_network.features.indexOf(feat);
          if (bIdx >= 0) {
            window.BASIN_GEODATA_BUNDLE.river_network.features.splice(bIdx + 1, 0, ...created);
          } else {
            window.BASIN_GEODATA_BUNDLE.river_network.features.push(...created);
          }
        }
      }
      feat._lastSplitCount = 1 + created.length;
    } else {
      this.applySegmentsToFeatureGeometry();
      if (feat) feat._lastSplitCount = 1;
    }

    this.riverSplitState = null;
    this.isSplitMode = false;
    this.hoverSplitPoint = null;
    this.canvas.style.cursor = 'default';
    this.precomputeRivers();
    this.requestRender();
    return feat;
  },

  cancelRiverSplitSession() {
    if (!this.riverSplitState) return;
    // 🌟 只有当真正添加了打断点并应用过临时几何结构时，才回滚到 originalCoords；若未加断点绝不盲目覆盖已编辑节点
    if (this.riverSplitState.breakPoints && this.riverSplitState.breakPoints.length > 0) {
      const feat = this.riverSplitState.feature;
      if (feat && feat.geometry && this.riverSplitState.originalCoords) {
        feat.geometry.type = this.riverSplitState.originalType;
        feat.geometry.coordinates = this.riverSplitState.originalCoords;
        feat.properties.length_km = this.calculateGeodesicLengthKm(feat);
      }
    }
    this.riverSplitState = null;
    this.isSplitMode = false;
    this.hoverSplitPoint = null;
    this.canvas.style.cursor = 'default';
    this.precomputeRivers();
    this.requestRender();
  },

  drawSplitEditingOverlay() {
    if (!this.riverSplitState) return;
    // 🌟 核心防误触保护：只有真正处于打断吸附模式 (isSplitMode) 或真正产生了多个子分段 (segments.length > 1) 或插入了打断点时，才绘制打断覆盖层！
    // 杜绝平时单选河流时以 7px 粗线覆盖正常地图，更杜绝遮挡节点编辑成果！
    if (!this.isSplitMode && (!this.riverSplitState.breakPoints || this.riverSplitState.breakPoints.length === 0) && (!this.riverSplitState.segments || this.riverSplitState.segments.length <= 1)) {
      return;
    }

    this.ctx.save();

    // 1. 各分段以高对比度颜色加粗绘制 (所见即所得区分各段)
    const segments = this.riverSplitState.segments;
    segments.forEach((seg, sIdx) => {
      if (!seg.coords || seg.coords.length < 2) return;
      const pts = seg.coords.map(c => this.lonLatToScreen(c[0], c[1]));

      // 宽发光底衬
      this.ctx.beginPath();
      pts.forEach((p, i) => i === 0 ? this.ctx.moveTo(p.x, p.y) : this.ctx.lineTo(p.x, p.y));
      this.ctx.strokeStyle = seg.color || '#38BDF8';
      this.ctx.lineWidth = 7.0;
      this.ctx.lineCap = 'round';
      this.ctx.lineJoin = 'round';
      this.ctx.shadowColor = seg.color || '#38BDF8';
      this.ctx.shadowBlur = 12;
      this.ctx.stroke();

      // 内芯亮白高光
      this.ctx.strokeStyle = '#FFFFFF';
      this.ctx.lineWidth = 2.0;
      this.ctx.stroke();

      // 在分段中点绘制段号徽章
      if (pts.length >= 2) {
        const midP = pts[Math.floor(pts.length / 2)];
        this.ctx.beginPath();
        this.ctx.arc(midP.x, midP.y, 8.5, 0, Math.PI * 2);
        this.ctx.fillStyle = seg.color || '#38BDF8';
        this.ctx.strokeStyle = '#FFFFFF';
        this.ctx.lineWidth = 1.6;
        this.ctx.fill();
        this.ctx.stroke();

        this.ctx.font = 'bold 9px Inter, sans-serif';
        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';
        this.ctx.fillText(String(sIdx + 1), midP.x, midP.y);
      }
    });

    // 2. 绘制所有已添加的间断点 (发光金色圆圈 + 剪刀图标)
    if (this.riverSplitState.breakPoints) {
      this.riverSplitState.breakPoints.forEach((bp, bpIdx) => {
        const pt = this.lonLatToScreen(bp.lon, bp.lat);
        this.ctx.beginPath();
        this.ctx.arc(pt.x, pt.y, 7, 0, Math.PI * 2);
        this.ctx.fillStyle = '#EF4444';
        this.ctx.strokeStyle = '#FFFFFF';
        this.ctx.lineWidth = 2.2;
        this.ctx.fill();
        this.ctx.stroke();

        this.ctx.font = 'bold 10px Inter, sans-serif';
        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.shadowColor = 'rgba(0,0,0,0.85)';
        this.ctx.shadowBlur = 4;
        this.ctx.textAlign = 'center';
        this.ctx.fillText(`✂️ 断点${bpIdx + 1}`, pt.x, pt.y - 12);
        this.ctx.shadowBlur = 0;
      });
    }

    // 3. 若正在吸附预览，绘制动态虚线十字与脉冲打断指示
    if (this.isSplitMode && this.hoverSplitPoint) {
      const hp = this.hoverSplitPoint;
      this.ctx.beginPath();
      this.ctx.arc(hp.screenX, hp.screenY, 10, 0, Math.PI * 2);
      this.ctx.fillStyle = 'rgba(239, 68, 68, 0.4)';
      this.ctx.fill();

      this.ctx.beginPath();
      this.ctx.arc(hp.screenX, hp.screenY, 5, 0, Math.PI * 2);
      this.ctx.fillStyle = '#EF4444';
      this.ctx.strokeStyle = '#FFFFFF';
      this.ctx.lineWidth = 2.0;
      this.ctx.fill();
      this.ctx.stroke();

      this.ctx.font = 'bold 11px Inter, sans-serif';
      this.ctx.fillStyle = '#EF4444';
      this.ctx.shadowColor = '#000000';
      this.ctx.shadowBlur = 4;
      this.ctx.textAlign = 'center';
      this.ctx.fillText('✂️ 点击添加间断点', hp.screenX, hp.screenY - 14);
      this.ctx.shadowBlur = 0;
    }

    this.ctx.restore();
  }
};
