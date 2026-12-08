/** * @file lake_layer.js * @description 重点湖泊与大型水库多边形拾取、定位及双模态水体形态自适应注记引擎图层 */
export const lakeLayerMethods = {
  pickLake(mx, my) {
    if (!this.geoData.lakes || !this.geoData.lakes.features || this.layers.lakes === false) return null;
    
    // 逆投影鼠标点击坐标至经纬度 (lon, lat)
    const lonLat = this.screenToLonLat(mx, my);
    const cLon = lonLat.lon;
    const cLat = lonLat.lat;

    const pointInPoly = (px, py, ring) => {
      let inside = false;
      const len = ring.length;
      for (let i = 0, j = len - 1; i < len; j = i++) {
        const xi = ring[i][0], yi = ring[i][1];
        const xj = ring[j][0], yj = ring[j][1];
        const intersect = ((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    };

    const candidates = [];

    for (const feat of this.geoData.lakes.features) {
      if (!feat.geometry) continue;
      const props = feat.properties || {};
      const bbox = props.bbox; // [minLon, minLat, maxLon, maxLat]
      if (bbox) {
        // 加 0.02 度安全外扩快速过滤
        if (cLon < bbox[0] - 0.02 || cLon > bbox[2] + 0.02 || cLat < bbox[1] - 0.02 || cLat > bbox[3] + 0.02) {
          continue;
        }
      }

      const type = feat.geometry.type;
      const coords = feat.geometry.coordinates;
      const polygons = type === 'MultiPolygon' ? coords : (type === 'Polygon' ? [coords] : []);

      let hit = false;
      for (const poly of polygons) {
        if (!poly || !poly.length) continue;
        const outerRing = poly[0];
        if (outerRing.length < 3) continue;

        if (pointInPoly(cLon, cLat, outerRing)) {
          // 检查是否有内环 (湖心岛/无水洞穴)
          let inHole = false;
          for (let h = 1; h < poly.length; h++) {
            if (pointInPoly(cLon, cLat, poly[h])) {
              inHole = true;
              break;
            }
          }
          if (!inHole) {
            hit = true;
            break;
          }
        }
      }

      if (hit) {
        candidates.push(feat);
      }
    }

    if (!candidates.length) return null;

    // 多个水体命中时（例如嵌套大湖中的库汊），优先聚焦命中面积更小更精细的水体
    candidates.sort((a, b) => (a.properties?.area_sqkm || 0) - (b.properties?.area_sqkm || 0));
    return candidates[0];
  },

  centerOnLake(feat) {
    if (!feat || !feat.geometry) return;
    const props = feat.properties || {};
    const bbox = props.bbox;
    let targetLon, targetLat;

    if (bbox && bbox.length === 4) {
      targetLon = (bbox[0] + bbox[2]) / 2;
      targetLat = (bbox[1] + bbox[3]) / 2;
    } else {
      const coords = feat.geometry.coordinates;
      const pt = feat.geometry.type === 'MultiPolygon' ? coords[0][0][0] : coords[0][0];
      targetLon = pt[0];
      targetLat = pt[1];
    }

    const area = props.area_sqkm || 100;
    let targetZoom = 7.5;
    if (area > 10000) targetZoom = 5.2;
    else if (area > 2000) targetZoom = 6.2;
    else if (area > 500) targetZoom = 7.0;
    else if (area > 50) targetZoom = 8.0;
    else targetZoom = 9.2;

    this.centerLon = targetLon;
    this.centerLat = targetLat;
    this.zoomFloat = targetZoom;
    this.zoomLevel = Math.round(targetZoom);
    this.requestRender();
  },

  drawLakes() {
    if (!this.geoData.lakes || !this.geoData.lakes.features) return;
    if (this.lakeStyle && !this.lakeStyle.visible) return;
    this.ctx.save();

    const lakeFill = this.hexToRgba(this.lakeStyle?.fillColor || '#2B83BA', this.lakeStyle?.fillOpacity ?? 0.45);
    const strokeCol = this.lakeStyle?.strokeColor || '#38BDF8';
    const strokeW = Math.max(0.2, this.lakeStyle?.strokeWidth || 1.4);
    const showLabel = this.lakeStyle?.showLabel ?? true;

    // 1. 计算当前视口经纬度范围 (带轻量安全 buffer 缓冲)
    const topLeft = this.screenToLonLat(0, 0);
    const bottomRight = this.screenToLonLat(this.width, this.height);
    const viewMinLon = Math.min(topLeft.lon, bottomRight.lon) - 0.25;
    const viewMaxLon = Math.max(topLeft.lon, bottomRight.lon) + 0.25;
    const viewMinLat = Math.min(topLeft.lat, bottomRight.lat) - 0.25;
    const viewMaxLat = Math.max(topLeft.lat, bottomRight.lat) + 0.25;

    // 2. 细节层次 (LOD) 控制: 远景下跳过微小水体提升性能与清晰度
    const zoom = this.zoomFloat;
    const minRenderArea = zoom < 4.5 ? 3.0 : (zoom < 6.0 ? 0.4 : 0.0);
    // 注记门槛随缩放自适应：远景注记大湖，放大后注记中型与小型水库
    const minLabelArea = zoom < 4.8 ? 120 : (zoom < 6.2 ? 30 : 8);

    const labelCandidates = [];

    // 辅助几何函数：射线法判定点在多边形内部
    const isPointInRing = (px, py, ring) => {
      let inside = false;
      const len = ring.length;
      for (let i = 0, j = len - 1; i < len; j = i++) {
        const xi = ring[i].x, yi = ring[i].y;
        const xj = ring[j].x, yj = ring[j].y;
        const intersect = ((yi > py) !== (yj > py)) &&
          (px < (xj - xi) * (py - yi) / (yj - yi) + xi);
        if (intersect) inside = !inside;
      }
      return inside;
    };

    // 辅助几何函数：点到多边形边界的最小距离 (安全水深半径)
    const distToRing = (px, py, ring) => {
      let minDist = Infinity;
      const len = ring.length;
      for (let i = 0; i < len - 1; i++) {
        const x1 = ring[i].x, y1 = ring[i].y;
        const x2 = ring[i+1].x, y2 = ring[i+1].y;
        const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
        let d;
        if (l2 === 0) {
          d = Math.hypot(px - x1, py - y1);
        } else {
          let t = Math.max(0, Math.min(1, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2));
          d = Math.hypot(px - (x1 + t * (x2 - x1)), py - (y1 + t * (y2 - y1)));
        }
        if (d < minDist) minDist = d;
      }
      return minDist;
    };

    this.geoData.lakes.features.forEach(feat => {
      if (!feat.geometry) return;
      const props = feat.properties || {};
      const area = props.area_sqkm || 0;

      // 面积层级过滤
      if (area < minRenderArea) return;

      // 视口外包矩形相交剔除
      const bbox = props.bbox;
      if (bbox) {
        if (bbox[2] < viewMinLon || bbox[0] > viewMaxLon || bbox[3] < viewMinLat || bbox[1] > viewMaxLat) {
          return;
        }
      }

      const type = feat.geometry.type;
      const coords = feat.geometry.coordinates;
      const polygons = type === 'MultiPolygon' ? coords : (type === 'Polygon' ? [coords] : []);

      const featId = props.id || feat.id;
      const isSelected = this.selectedLake && ((this.selectedLake.properties?.id || this.selectedLake.id) === featId);

      // 支持单个湖泊定制填充色与透明度、岸线色与线宽
      const lakeSingleFill = props.fillColor || props.custom_fillColor;
      const lakeSingleOpacity = props.fillOpacity !== undefined ? props.fillOpacity : props.custom_fillOpacity;
      let curFill = lakeSingleFill 
        ? this.hexToRgba(lakeSingleFill, lakeSingleOpacity ?? (this.lakeStyle?.fillOpacity ?? 0.45))
        : lakeFill;
      let curStroke = props.strokeColor || props.custom_strokeColor || strokeCol;
      let curStrokeW = (props.strokeWidth !== undefined ? Number(props.strokeWidth) : (props.custom_strokeWidth !== undefined ? Number(props.custom_strokeWidth) : strokeW));

      if (isSelected) {
        // 选中高亮状态：清透明亮水面覆盖与高饱和金黄/亮青外发光双轨轮廓
        curFill = 'rgba(14, 165, 233, 0.65)';
        curStroke = '#F59E0B';
        curStrokeW = Math.max(3.2, curStrokeW * 2.2);
      }

      let largestRingPts = null;
      let largestRingArea = -1;

      polygons.forEach(poly => {
        if (!poly || !poly.length) return;
        const ring = poly[0];
        if (ring.length < 3) return;

        const screenPts = [];
        this.ctx.beginPath();
        for (let i = 0; i < ring.length; i++) {
          const pt = this.lonLatToScreen(ring[i][0], ring[i][1]);
          screenPts.push(pt);
          if (i === 0) this.ctx.moveTo(pt.x, pt.y);
          else this.ctx.lineTo(pt.x, pt.y);
        }
        this.ctx.closePath();

        if (isSelected) {
          this.ctx.shadowColor = '#F59E0B';
          this.ctx.shadowBlur = 10;
        }

        // 湖泊水体半透明动态填充
        this.ctx.fillStyle = curFill;
        this.ctx.fill();

        // 水岸线光晕描边
        this.ctx.strokeStyle = curStroke;
        this.ctx.lineWidth = curStrokeW;
        this.ctx.stroke();

        if (isSelected) {
          this.ctx.shadowBlur = 0;
        }

        if (showLabel && (area > minLabelArea || isSelected)) {
          if (ring.length > largestRingArea) {
            largestRingArea = ring.length;
            largestRingPts = screenPts;
          }
        }
      });

      // 收集重点湖泊注记候选 (要求规范名称，排除无名水体)
      const rawName = props.name || props.custom_name;
      const featShowLabel = props.show_label !== false && props.custom_show_label !== false;
      if (showLabel && featShowLabel && largestRingPts && largestRingPts.length >= 4 && rawName && typeof rawName === 'string') {
        const cleanName = rawName.trim().replace(/^💧\s*/, '');
        if (cleanName && cleanName !== '中亚天然湖泊' && cleanName !== '无名湖泊/水体' && cleanName !== 'null') {
          // 快速计算外包盒
          let minX = 9999, maxX = -9999, minY = 9999, maxY = -9999;
          for (let i = 0; i < largestRingPts.length; i++) {
            const p = largestRingPts[i];
            if (p.x < minX) minX = p.x;
            if (p.x > maxX) maxX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.y > maxY) maxY = p.y;
          }

          const boxW = maxX - minX;
          const boxH = maxY - minY;
          const unifiedFontSize = this.getWaterAnnotationFontSize();
          const minRequiredSpan = cleanName.length * unifiedFontSize;

          // 🌟 核心要求 3：若湖泊在当前屏幕上的包围盒尺寸过小、不足以容纳文字，必须放大到一定尺寸能容纳字体后再显示
          if (maxX >= 20 && minX <= this.width - 20 && maxY >= 20 && minY <= this.height - 20 && 
              Math.max(boxW, boxH) >= minRequiredSpan * 1.15 && Math.min(boxW, boxH) >= unifiedFontSize * 1.1) {
            labelCandidates.push({
              name: cleanName,
              area: area,
              screenRing: largestRingPts,
              box: { minX, maxX, minY, maxY, boxW, boxH }
            });
          }
        }
      }
    });

    // 3. 🌟 专业地图学水库湖泊形态自适应注记引擎 (Lake Shape-Aware Curved & Visual-Pole Cartographic Engine)
    if (labelCandidates.length > 0) {
      // 权威弯曲狭长湖泊中轴骨架脊线大地坐标配置库 (Sinuous Spine Presets)
      const LAKE_CURVED_SPINES = {
        '巴尔喀什湖': [
          [74.00, 45.75], [74.24, 46.05], [74.48, 46.30], [74.72, 46.45],
          [74.96, 46.56], [75.20, 46.61], [75.44, 46.60], [75.68, 46.63],
          [75.92, 46.66], [76.16, 46.66], [76.40, 46.64], [76.64, 46.61],
          [76.88, 46.58], [77.12, 46.55], [77.36, 46.56], [77.60, 46.54],
          [77.84, 46.51], [78.08, 46.46], [78.32, 46.45], [78.56, 46.50],
          [78.80, 46.55]
        ],
        '艾达尔库尔湖': [
          [66.85, 40.85], [67.15, 40.92], [67.50, 40.98], [67.85, 41.05], [68.20, 41.08]
        ]
      };

      // 按面积从大到小排序，优先呈现大湖大库
      labelCandidates.sort((a, b) => b.area - a.area);

      const labeledRecords = []; // 空间排他记录 [{ name, x, y, radius }]
      const unifiedFontSize = this.getWaterAnnotationFontSize();
      const charWidth = unifiedFontSize; // 宋体汉字单字基准宽，严格与统一字号对齐

      labelCandidates.forEach(cand => {
        const { name, area, screenRing, box } = cand;
        const charCount = name.length;
        if (charCount === 0) return;

        // 同名湖库视口内只标 1 处，杜绝碎面重复标注
        if (labeledRecords.some(r => r.name === name)) return;

        // -----------------------------------------------------------------
        // 模态 A: 弯曲/狭长型水体沿中轴骨架脊线舒展注记 (Curved Spine Labeling)
        // -----------------------------------------------------------------
        let spineCoords = LAKE_CURVED_SPINES[name];

        // 若无预置骨架，检测几何长宽比是否高度狭长 (aspectRatio >= 1.7) 且面积显著
        if (!spineCoords && box) {
          const ratio = Math.max(box.boxW, box.boxH) / Math.max(1, Math.min(box.boxW, box.boxH));
          if (ratio >= 2.0 && area >= 80) {
            // 通用横向/主轴条带中心采样骨架
            const isHoriz = box.boxW >= box.boxH;
            const sliceCount = 10;
            const autoSpine = [];
            for (let s = 1; s < sliceCount; s++) {
              const t = s / sliceCount;
              if (isHoriz) {
                const sx = box.minX + t * box.boxW;
                // 垂直探针寻找水体中点
                let minY = Infinity, maxY = -Infinity;
                for (let sy = box.minY; sy <= box.maxY; sy += 4) {
                  if (isPointInRing(sx, sy, screenRing)) {
                    if (sy < minY) minY = sy;
                    if (sy > maxY) maxY = sy;
                  }
                }
                if (maxY > minY) {
                  const my = (minY + maxY) / 2;
                  const ll = this.screenToLonLat(sx, my);
                  autoSpine.push([ll.lon, ll.lat]);
                }
              } else {
                const sy = box.minY + t * box.boxH;
                let minX = Infinity, maxX = -Infinity;
                for (let sx = box.minX; sx <= box.maxX; sx += 4) {
                  if (isPointInRing(sx, sy, screenRing)) {
                    if (sx < minX) minX = sx;
                    if (sx > maxX) maxX = sx;
                  }
                }
                if (maxX > minX) {
                  const mx = (minX + maxX) / 2;
                  const ll = this.screenToLonLat(mx, sy);
                  autoSpine.push([ll.lon, ll.lat]);
                }
              }
            }
            if (autoSpine.length >= 4) {
              spineCoords = autoSpine;
            }
          }
        }

        if (spineCoords && spineCoords.length >= 2) {
          // 投影骨架点至屏幕像素空间
          const rawSpine = spineCoords.map(coord => this.lonLatToScreen(coord[0], coord[1]));

          // 严格字框边界内含判定：中心点 + 四角外包盒全部严格落在湖泊多边形内部
          const halfW = charWidth * 0.48 + 1.5;
          const halfH = unifiedFontSize * 0.48 + 1.0;
          const isCharBoxInside = (cx_p, cy_p) => {
            return isPointInRing(cx_p, cy_p, screenRing) &&
                   isPointInRing(cx_p - halfW, cy_p - halfH, screenRing) &&
                   isPointInRing(cx_p + halfW, cy_p - halfH, screenRing) &&
                   isPointInRing(cx_p - halfW, cy_p + halfH, screenRing) &&
                   isPointInRing(cx_p + halfW, cy_p + halfH, screenRing);
          };

          // 1. 沿原始骨架进行高密度重采样，并在每个点法向微调至水域中心，同时提取屏幕内最长的“连续安全宽阔弧段”
          const densePts = [];
          for (let i = 0; i < rawSpine.length - 1; i++) {
            const p0 = rawSpine[i];
            const p1 = rawSpine[i + 1];
            const segLen = Math.hypot(p1.x - p0.x, p1.y - p0.y);
            const steps = Math.max(1, Math.ceil(segLen / 12));
            const dx = segLen > 1e-4 ? (p1.x - p0.x) / segLen : 1;
            const dy = segLen > 1e-4 ? (p1.y - p0.y) / segLen : 0;
            const nx = -dy, ny = dx; // 垂直法向量

            for (let s = 0; s < steps; s++) {
              const t = s / steps;
              let px = p0.x + t * (p1.x - p0.x);
              let py = p0.y + t * (p1.y - p0.y);

              // 若在当前可视区内，沿着法线方向寻找水体截面居中点
              if (px >= 15 && px <= this.width - 15 && py >= 15 && py <= this.height - 15) {
                let bestX = px, bestY = py;
                let bestD = isPointInRing(px, py, screenRing) ? distToRing(px, py, screenRing) : -1;
                const searchSpan = Math.max(24, unifiedFontSize * 2.5);
                for (let off = -searchSpan; off <= searchSpan; off += 4) {
                  const tx = px + nx * off;
                  const ty = py + ny * off;
                  if (isPointInRing(tx, ty, screenRing)) {
                    const d = distToRing(tx, ty, screenRing);
                    if (d > bestD) {
                      bestD = d;
                      bestX = tx;
                      bestY = ty;
                    }
                  }
                }
                const safe = isCharBoxInside(bestX, bestY);
                densePts.push({ x: bestX, y: bestY, safe });
              } else {
                densePts.push({ x: px, y: py, safe: false });
              }
            }
          }

          // 提取最长连续 safe === true 的弧段
          let bestRun = [];
          let curRun = [];
          for (let i = 0; i < densePts.length; i++) {
            if (densePts[i].safe) {
              curRun.push(densePts[i]);
            } else {
              if (curRun.length > bestRun.length) bestRun = curRun;
              curRun = [];
            }
          }
          if (curRun.length > bestRun.length) bestRun = curRun;

          if (bestRun.length >= 2) {
            const segLens = [];
            const cumLens = [0];
            let totalSpineLen = 0;
            for (let i = 0; i < bestRun.length - 1; i++) {
              const d = Math.hypot(bestRun[i+1].x - bestRun[i].x, bestRun[i+1].y - bestRun[i].y);
              segLens.push(d);
              totalSpineLen += d;
              cumLens.push(totalSpineLen);
            }

            // 核心门槛：有效安全弧段必须足以容纳全文字宽
            const minRequiredSpineLen = charCount * unifiedFontSize * 1.15;
            if (totalSpineLen >= minRequiredSpineLen) {
              // 弧长参数化采样函数
              const sampleSpineAtDist = (dist) => {
                const clamped = Math.max(0, Math.min(totalSpineLen, dist));
                for (let i = 0; i < segLens.length; i++) {
                  if (clamped >= cumLens[i] && clamped <= cumLens[i+1]) {
                    const segL = segLens[i];
                    const t = segL > 1e-4 ? (clamped - cumLens[i]) / segL : 0;
                    const p0 = bestRun[i];
                    const p1 = bestRun[i+1];
                    const x = p0.x + t * (p1.x - p0.x);
                    const y = p0.y + t * (p1.y - p0.y);
                    let dx = p1.x - p0.x;
                    let dy = p1.y - p0.y;
                    let ang = Math.atan2(dy, dx);
                    if (Math.cos(ang) < 0) ang += Math.PI;
                    while (ang > Math.PI) ang -= 2 * Math.PI;
                    while (ang < -Math.PI) ang += 2 * Math.PI;
                    ang = Math.max(-0.75, Math.min(0.75, ang));
                    return { x, y, angle: ang };
                  }
                }
                const last = bestRun[bestRun.length - 1];
                return { x: last.x, y: last.y, angle: 0 };
              };

              // 沿有效弧段充分舒展分散排布（优先占据有效弧长的 78%，逐级微调保障不越界）
              let charPlacements = null;
              const spanRatios = [0.78, 0.68, 0.58, 0.48, 0.38];
              for (const ratio of spanRatios) {
                const maxSpan = Math.max(0, totalSpineLen - charWidth);
                const targetSpan = Math.min(maxSpan, Math.max((charCount - 1) * (charWidth + 4), totalSpineLen * ratio));
                const tryStart = (totalSpineLen - targetSpan) / 2;
                const stepDist = charCount > 1 ? targetSpan / (charCount - 1) : 0;

                const candidates = [];
                let allInside = true;
                for (let i = 0; i < charCount; i++) {
                  const charDist = charCount > 1 ? (tryStart + i * stepDist) : (totalSpineLen / 2);
                  const pos = sampleSpineAtDist(charDist);
                  if (!isCharBoxInside(pos.x, pos.y)) {
                    allInside = false;
                    break;
                  }
                  candidates.push({
                    char: name[i],
                    x: pos.x,
                    y: pos.y,
                    angle: pos.angle
                  });
                }
                if (allInside && candidates.length === charCount) {
                  charPlacements = candidates;
                  break;
                }
              }

              if (charPlacements) {
                const midP = charPlacements[Math.floor(charCount / 2)];
                labeledRecords.push({ name, x: midP.x, y: midP.y, radius: totalSpineLen * 0.35 });

                const fontSize = unifiedFontSize;
                this.ctx.font = `italic normal ${fontSize}px "SimSun", "Songti SC", "STSong", "Songti", "NSimSun", "Noto Serif CJK SC", serif`;
                this.ctx.textAlign = 'center';
                this.ctx.textBaseline = 'middle';

                for (let i = 0; i < charPlacements.length; i++) {
                  const cp = charPlacements[i];

                  // 极细白色晶莹微描边 (Text Halo: 2.4px 半透明白色，与水系河流完全一致)
                  this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
                  this.ctx.lineWidth = 2.4;
                  this.ctx.lineJoin = 'round';
                  this.ctx.miterLimit = 2;
                  this.ctx.strokeText(cp.char, cp.x, cp.y);

                  // 纯正深水蓝宋体 (与水系天然河流完全一致: #1D4ED8)
                  this.ctx.fillStyle = '#1D4ED8';
                  this.ctx.fillText(cp.char, cp.x, cp.y);
                }
                return; // 模态 A 渲染完毕，直接完成该湖泊
              }
            }
          }
        }

        // -----------------------------------------------------------------
        // 模态 B: 紧凑型/圆形湖泊深水腹地内核点平展注记 (Pole of Inaccessibility)
        // -----------------------------------------------------------------
        let cx = 0, cy = 0, signedArea = 0;
        const ringLen = screenRing.length;
        for (let i = 0; i < ringLen - 1; i++) {
          const x0 = screenRing[i].x, y0 = screenRing[i].y;
          const x1 = screenRing[i+1].x, y1 = screenRing[i+1].y;
          const a = x0 * y1 - x1 * y0;
          signedArea += a;
          cx += (x0 + x1) * a;
          cy += (y0 + y1) * a;
        }
        signedArea *= 0.5;
        if (Math.abs(signedArea) > 1e-4) {
          cx /= (6 * signedArea);
          cy /= (6 * signedArea);
        } else {
          cx = (box.minX + box.maxX) / 2;
          cy = (box.minY + box.maxY) / 2;
        }

        let bestPole = { x: cx, y: cy, maxDist: -1 };
        if (isPointInRing(cx, cy, screenRing)) {
          bestPole.maxDist = distToRing(cx, cy, screenRing);
        }

        // 9x9 网格探针寻找最大内接球圆心（深水腹地）
        const stepX = box.boxW / 9;
        const stepY = box.boxH / 9;
        for (let gx = box.minX + stepX * 0.5; gx < box.maxX; gx += stepX) {
          for (let gy = box.minY + stepY * 0.5; gy < box.maxY; gy += stepY) {
            if (isPointInRing(gx, gy, screenRing)) {
              const d = distToRing(gx, gy, screenRing);
              if (d > bestPole.maxDist) {
                bestPole = { x: gx, y: gy, maxDist: d };
              }
            }
          }
        }

        // 核心要求：若水深内接圆半径无法安全容纳半字高度，不注记
        if (bestPole.maxDist < unifiedFontSize * 0.58) return;
        if (bestPole.x < 25 || bestPole.x > this.width - 25 || bestPole.y < 25 || bestPole.y > this.height - 25) return;

        const nearConflict = labeledRecords.some(r => Math.hypot(r.x - bestPole.x, r.y - bestPole.y) < Math.max(50, r.radius + bestPole.maxDist * 0.4));
        if (nearConflict) return;

        // 计算主惯性轴走向
        let ixx = 0, iyy = 0, ixy = 0;
        for (let i = 0; i < ringLen; i++) {
          const dx = screenRing[i].x - bestPole.x;
          const dy = screenRing[i].y - bestPole.y;
          ixx += dx * dx;
          iyy += dy * dy;
          ixy += dx * dy;
        }
        const deltaInertia = Math.sqrt((ixx - iyy) * (ixx - iyy) + 4 * ixy * ixy);
        const l1 = (ixx + iyy + deltaInertia) / 2;
        const l2 = Math.max(1e-4, (ixx + iyy - deltaInertia) / 2);
        const aspectRatio = Math.sqrt(l1 / l2);

        let primaryAngle = 0;
        if (aspectRatio >= 1.35) {
          primaryAngle = 0.5 * Math.atan2(2 * ixy, ixx - iyy);
          let ux = Math.cos(primaryAngle);
          let uy = Math.sin(primaryAngle);
          if (ux < 0 || (Math.abs(ux) < 0.15 && uy < 0)) {
            ux = -ux;
            uy = -uy;
          }
          primaryAngle = Math.max(-0.61, Math.min(0.61, Math.atan2(uy, ux)));
        }

        // 严格字框边界内含判定：每个字的中心点 + 四角外包盒全部必须严格落在湖泊多边形内部
        const halfW = charWidth * 0.48 + 1.5;
        const halfH = unifiedFontSize * 0.48 + 1.0;
        const isCharBoxInside = (cx_p, cy_p) => {
          return isPointInRing(cx_p, cy_p, screenRing) &&
                 isPointInRing(cx_p - halfW, cy_p - halfH, screenRing) &&
                 isPointInRing(cx_p + halfW, cy_p - halfH, screenRing) &&
                 isPointInRing(cx_p - halfW, cy_p + halfH, screenRing) &&
                 isPointInRing(cx_p + halfW, cy_p + halfH, screenRing);
        };

        // 先尝试主惯性轴方向，若超出边界则尝试水平方向 (0 弧度)
        const angleCandidates = primaryAngle !== 0 ? [primaryAngle, 0] : [0];
        let finalPlacements = null;

        for (const tryAngle of angleCandidates) {
          const dirX = Math.cos(tryAngle);
          const dirY = Math.sin(tryAngle);

          // 沿尝试方向探测穿过 bestPole 的最大安全水体弦长 [negBound, posBound]
          let posBound = 0;
          let negBound = 0;
          const maxProbe = Math.max(box.boxW, box.boxH);
          for (let d = 4; d <= maxProbe; d += 4) {
            if (isCharBoxInside(bestPole.x + dirX * d, bestPole.y + dirY * d)) {
              posBound = d;
            } else {
              break;
            }
          }
          for (let d = 4; d <= maxProbe; d += 4) {
            if (isCharBoxInside(bestPole.x - dirX * d, bestPole.y - dirY * d)) {
              negBound = d;
            } else {
              break;
            }
          }

          const chordCenterOffset = (posBound - negBound) / 2;
          const midX = bestPole.x + dirX * chordCenterOffset;
          const midY = bestPole.y + dirY * chordCenterOffset;
          const safeChordSpan = posBound + negBound; // 首尾字中心可覆盖的最大安全总跨度

          // 按湖泊实际弦长充分舒展分散排布，如超界则逐级收紧至紧凑
          const minCompactSpan = (charCount - 1) * charWidth;
          if (safeChordSpan >= minCompactSpan) {
            const maxComfortSpan = Math.min(safeChordSpan * 0.85, (charCount - 1) * charWidth * 3.2);
            const trySpans = [
              maxComfortSpan,
              maxComfortSpan * 0.8,
              maxComfortSpan * 0.6,
              maxComfortSpan * 0.4,
              minCompactSpan
            ];

            for (const trySpan of trySpans) {
              if (trySpan < minCompactSpan - 1e-3) continue;
              const stepDist = charCount > 1 ? trySpan / (charCount - 1) : 0;
              const placements = [];
              let allSubInside = true;
              for (let i = 0; i < charCount; i++) {
                const offset = charCount > 1 ? (-trySpan / 2 + i * stepDist) : 0;
                const cx_i = midX + dirX * offset;
                const cy_i = midY + dirY * offset;
                if (!isCharBoxInside(cx_i, cy_i)) {
                  allSubInside = false;
                  break;
                }
                placements.push({ x: cx_i, y: cy_i });
              }
              if (allSubInside) {
                finalPlacements = placements;
                break;
              }
            }
          }
          if (finalPlacements) break;
        }

        // 若无论如何调整都存在字体超出湖泊矢量边界，则直接不显示！
        if (!finalPlacements) return;

        labeledRecords.push({ name, x: bestPole.x, y: bestPole.y, radius: bestPole.maxDist });

        const fontSize = unifiedFontSize;
        this.ctx.font = `italic normal ${fontSize}px "SimSun", "Songti SC", "STSong", "Songti", "NSimSun", "Noto Serif CJK SC", serif`;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'middle';

        for (let i = 0; i < charCount; i++) {
          const charX = finalPlacements[i].x;
          const charY = finalPlacements[i].y;

          this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          this.ctx.lineWidth = 2.4;
          this.ctx.lineJoin = 'round';
          this.ctx.miterLimit = 2;
          this.ctx.strokeText(name[i], charX, charY);

          this.ctx.fillStyle = '#1D4ED8';
          this.ctx.fillText(name[i], charX, charY);
        }
      });
    }

    this.ctx.restore();
  }
};
