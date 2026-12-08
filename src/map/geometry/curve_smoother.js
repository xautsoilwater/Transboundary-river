/** * @file curve_smoother.js * @description 向心 Catmull-Rom 样条曲线平滑与严格等弧长二分重采样纯数学算子 */
export const curveSmootherMethods = {
  smoothRiverCoordinates(coords, options = {}) {
    if (!coords || coords.length < 3) return coords;

    const smoothLevel = options.smoothLevel !== undefined ? Number(options.smoothLevel) : 2; // 0: 不平滑仅均匀采样, 1: 轻微, 2: 标准, 3: 深度
    const mode = options.mode || 'keep'; // 'keep'(保持原总数均匀), 'auto'(自适应), 'spacing'(指定间距), 'ratio'(比例)
    const targetSpacingKm = options.targetSpacingKm ? Number(options.targetSpacingKm) : null;
    const ratio = options.ratio ? Number(options.ratio) : 1.0;

    const n = coords.length;
    const R = 6371.0;

    // 两点间球面大圆距离 (km)
    const haversineKm = (p1, p2) => {
      const dLat = (p2[1] - p1[1]) * Math.PI / 180.0;
      const dLon = (p2[0] - p1[0]) * Math.PI / 180.0;
      const lat1Rad = p1[1] * Math.PI / 180.0;
      const lat2Rad = p2[1] * Math.PI / 180.0;
      const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
                Math.cos(lat1Rad) * Math.cos(lat2Rad) *
                Math.sin(dLon / 2) * Math.sin(dLon / 2);
      const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
      return R * c;
    };

    // 1. 保形加权平滑滤波 (两端端点绝对保持原位不动，中间点三点加权滤波去毛刺)
    let filtered = coords.map(c => [c[0], c[1]]);
    for (let iter = 0; iter < smoothLevel; iter++) {
      const nextPts = [filtered[0]]; // 起点（源头）绝对固定
      for (let i = 1; i < n - 1; i++) {
        const w0 = 0.25, w1 = 0.5, w2 = 0.25;
        const lon = w0 * filtered[i - 1][0] + w1 * filtered[i][0] + w2 * filtered[i + 1][0];
        const lat = w0 * filtered[i - 1][1] + w1 * filtered[i][1] + w2 * filtered[i + 1][1];
        nextPts.push([lon, lat]);
      }
      nextPts.push(filtered[n - 1]); // 终点（汇口）绝对固定
      filtered = nextPts;
    }

    // 2. 向心 Catmull-Rom 样条微元细分插值 (生成高密度超平滑骨架)
    const extPts = [
      [2 * filtered[0][0] - filtered[1][0], 2 * filtered[0][1] - filtered[1][1]],
      ...filtered,
      [2 * filtered[n - 1][0] - filtered[n - 2][0], 2 * filtered[n - 1][1] - filtered[n - 2][1]]
    ];

    const densePts = [];
    const subdivisions = 16;
    for (let i = 1; i < extPts.length - 2; i++) {
      const p0 = extPts[i - 1];
      const p1 = extPts[i];
      const p2 = extPts[i + 1];
      const p3 = extPts[i + 2];

      for (let step = 0; step < subdivisions; step++) {
        const t = step / subdivisions;
        const t2 = t * t;
        const t3 = t2 * t;

        const f0 = -0.5 * t3 + t2 - 0.5 * t;
        const f1 = 1.5 * t3 - 2.5 * t2 + 1.0;
        const f2 = -1.5 * t3 + 2.0 * t2 + 0.5 * t;
        const f3 = 0.5 * t3 - 0.5 * t2;

        const lon = f0 * p0[0] + f1 * p1[0] + f2 * p2[0] + f3 * p3[0];
        const lat = f0 * p0[1] + f1 * p1[1] + f2 * p2[1] + f3 * p3[1];
        densePts.push([lon, lat]);
      }
    }
    densePts.push(filtered[n - 1]);

    // 3. 计算微线段累积弧长 (Cumulative Arc Length)
    const cumDist = [0.0];
    let totalLengthKm = 0.0;
    for (let i = 0; i < densePts.length - 1; i++) {
      const d = haversineKm(densePts[i], densePts[i + 1]);
      totalLengthKm += d;
      cumDist.push(totalLengthKm);
    }

    if (totalLengthKm <= 0.0001) return coords;

    // 4. 计算目标均匀节点总数 M
    let targetCount = n;
    if (mode === 'spacing' && targetSpacingKm && targetSpacingKm > 0) {
      targetCount = Math.max(3, Math.round(totalLengthKm / targetSpacingKm) + 1);
    } else if (mode === 'ratio') {
      targetCount = Math.max(3, Math.round(n * ratio));
    } else if (mode === 'auto') {
      const avgD = totalLengthKm / Math.max(1, n - 1);
      let optSpacing = avgD;
      if (avgD < 0.2) optSpacing = 0.3;
      else if (avgD > 10.0) optSpacing = 5.0;
      targetCount = Math.max(5, Math.min(2500, Math.round(totalLengthKm / optSpacing) + 1));
    } else {
      // 默认 'keep'：完全保留原节点总数，但节点在整条曲线上 100% 严格等距分布！
      targetCount = Math.max(3, n);
    }

    // 5. 严格等弧长均匀重采样 (Arc-Length Equidistant Resampling)
    const stepS = totalLengthKm / (targetCount - 1);
    const resampled = [coords[0]]; // 起点（源头）绝对 100% 原始吻合

    let searchIdx = 0;
    for (let k = 1; k < targetCount - 1; k++) {
      const targetS = k * stepS;
      while (searchIdx < cumDist.length - 2 && cumDist[searchIdx + 1] < targetS) {
        searchIdx++;
      }
      const segSpan = cumDist[searchIdx + 1] - cumDist[searchIdx];
      if (segSpan > 1e-9) {
        const r = (targetS - cumDist[searchIdx]) / segSpan;
        const lon = densePts[searchIdx][0] + r * (densePts[searchIdx + 1][0] - densePts[searchIdx][0]);
        const lat = densePts[searchIdx][1] + r * (densePts[searchIdx + 1][1] - densePts[searchIdx][1]);
        resampled.push([Number(lon.toFixed(6)), Number(lat.toFixed(6))]);
      } else {
        resampled.push([Number(densePts[searchIdx][0].toFixed(6)), Number(densePts[searchIdx][1].toFixed(6))]);
      }
    }

    resampled.push(coords[n - 1]); // 终点（汇口）绝对 100% 原始吻合
    return resampled;
  },

  smoothRiverFeature(riverOrId, options = {}) {
    let river = null;
    if (typeof riverOrId === 'object' && riverOrId !== null) {
      river = riverOrId;
    } else if (this.geoData?.rivers?.features) {
      const targetId = String(riverOrId);
      river = this.geoData.rivers.features.find(f => String(f.properties?.id || f.id) === targetId);
    }
    if (!river || !river.geometry) return { success: false, msg: '未找到有效的河流要素' };

    // 1. 深度备份当前几何，用于撤销
    river._smoothBackup = {
      geometry: JSON.parse(JSON.stringify(river.geometry)),
      length_km: river.properties?.length_km || 0
    };

    let originalPointsCount = 0;
    let newPointsCount = 0;

    // 2. 区分 LineString 与 MultiLineString 分段执行
    if (river.geometry.type === 'LineString') {
      const rawCoords = river.geometry.coordinates;
      originalPointsCount = rawCoords.length;
      const smoothed = this.smoothRiverCoordinates(rawCoords, options);
      river.geometry.coordinates = smoothed;
      newPointsCount = smoothed.length;
    } else if (river.geometry.type === 'MultiLineString') {
      const segList = river.geometry.coordinates;
      const newSegs = [];
      segList.forEach(rawSeg => {
        originalPointsCount += rawSeg.length;
        const smoothed = this.smoothRiverCoordinates(rawSeg, options);
        newSegs.push(smoothed);
        newPointsCount += smoothed.length;
      });
      river.geometry.coordinates = newSegs;
    }

    // 3. 重新精确计算测地线长度 (km)
    const newLenKm = this.calculateGeodesicLengthKm(river);
    if (!river.properties) river.properties = {};
    river.properties.length_km = newLenKm;

    // 4. 清理微线段选中与拉框缓存，触发重绘与河流拓扑重构
    this.selectedNodeKeys.clear();
    this.selectedLineSegment = null;
    this.riverSplitState = null;
    this.isSplitMode = false;

    this.precomputeRivers();
    this.requestRender();

    const avgSpacingKm = newPointsCount > 1 ? (newLenKm / (newPointsCount - 1)).toFixed(2) : '0';
    const stats = {
      success: true,
      river,
      riverName: river.properties.name || river.properties.id || '未命名河流',
      originalPoints: originalPointsCount,
      newPoints: newPointsCount,
      lengthKm: newLenKm,
      avgSpacingKm,
      msg: `〰️ 成功完成曲线平滑！节点已均匀分布为 ${newPointsCount} 个 (平均间距 ${avgSpacingKm} km)，全长 ${newLenKm} km`
    };

    if (window.onRiverSmoothed) {
      window.onRiverSmoothed(river, stats);
    }

    return stats;
  },

  undoSmoothRiverFeature(riverOrId) {
    let river = null;
    if (typeof riverOrId === 'object' && riverOrId !== null) {
      river = riverOrId;
    } else if (this.geoData?.rivers?.features) {
      const targetId = String(riverOrId);
      river = this.geoData.rivers.features.find(f => String(f.properties?.id || f.id) === targetId);
    }
    if (!river || !river._smoothBackup) return { success: false, msg: '没有可撤销的平滑历史记录' };

    river.geometry = JSON.parse(JSON.stringify(river._smoothBackup.geometry));
    river.properties.length_km = river._smoothBackup.length_km || this.calculateGeodesicLengthKm(river);
    delete river._smoothBackup;

    this.selectedNodeKeys.clear();
    this.selectedLineSegment = null;
    this.precomputeRivers();
    this.requestRender();

    if (window.onRiverSmoothUndone) {
      window.onRiverSmoothUndone(river);
    }

    return { success: true, river, msg: '↩ 已成功撤销曲线平滑，恢复原节点分布！' };
  }
};
