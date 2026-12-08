/** * @file river_layer.js * @description 1~5 级河网矢量分级渲染、流场粒子动画与沿河道曲率排布文字注记图层 */
export const riverLayerMethods = {
  normalizeRiverFeaturesWithLevelStyles() {
    if (!this.geoData?.rivers?.features || !this.riverLevelStyles) return;
    this.geoData.rivers.features.forEach(feat => {
      const lvl = Number(feat.properties?.order || 4);
      const lvlStyle = this.riverLevelStyles[lvl];
      if (lvlStyle) {
        if (!feat.properties) feat.properties = {};
        const isLvlVisible = lvlStyle.visible !== false;
        if (this.riverStyleMode !== 'level_base') {
          feat.properties.width = Number(lvlStyle.width);
          feat.properties.color = lvlStyle.color;
          feat.properties.visible = isLvlVisible;
          feat.properties.custom_visible = isLvlVisible;
          feat.properties.custom_width = false;
          feat.properties.custom_color = false;
        } else {
          // 在个性配色模式下，也必须同步级别的可见性并净化旧脏数据
          feat.properties.visible = isLvlVisible;
          if (isLvlVisible && feat.properties.custom_visible === false && !feat.properties.is_manually_hidden) {
            feat.properties.custom_visible = true;
          }
        }
      }
    });
  },

  getLineSegments(geometry) {
    if (!geometry) return [];
    if (geometry.type === 'LineString') {
      return [geometry.coordinates];
    } else if (geometry.type === 'MultiLineString') {
      return geometry.coordinates;
    }
    return [];
  },

  precomputeRivers() {
    this.riverPolylines = [];
    if (!this.geoData.rivers || !this.geoData.rivers.features) return;

    // 智能选取重要干流与支流作为粒子轨道 (优先 order<=3 或有名字的干流)
    const candidates = [];
    this.geoData.rivers.features.forEach(feat => {
      const segs = this.getLineSegments(feat.geometry);
      segs.forEach(coords => {
        if (coords.length < 3) return;
        let totalLength = 0;
        const segLengths = [];
        for (let i = 0; i < coords.length - 1; i++) {
          const dist = Math.hypot(coords[i+1][0] - coords[i][0], coords[i+1][1] - coords[i][1]);
          segLengths.push(dist);
          totalLength += dist;
        }
        if (totalLength > 0.05) {
          candidates.push({
            id: feat.properties.id,
            name: feat.properties.name || '',
            order: feat.properties.order || 4,
            coords: coords,
            totalLength: totalLength,
            segLengths: segLengths
          });
        }
      });
    });

    // 按长度和级别排序，保留前 80 条骨干河流作为粒子流动载体
    candidates.sort((a, b) => {
      if (a.order !== b.order) return a.order - b.order;
      return b.totalLength - a.totalLength;
    });

    this.riverPolylines = candidates.slice(0, 80);
  },

  initParticles() {
    this.particles = [];
    for (let i = 0; i < this.numParticles; i++) {
      this.particles.push({
        riverIdx: Math.floor(Math.random() * 5),
        t: Math.random(),
        speed: 0.0015 + Math.random() * 0.002,
        lateral: (Math.random() - 0.5) * 5,
        size: 1.4 + Math.random() * 1.8
      });
    }
  },

  drawRiverNetwork() {
    if (!this.geoData.rivers || !this.geoData.rivers.features) return;
    
    const zoom = this.zoom;

    // 1. 批量绘制水网流线 (支持 LineString & MultiLineString，严格遵从用户自定义分级显示与样式)
    this.geoData.rivers.features.forEach(feat => {
      // 🌟 数据源过滤 (全部 / 仅 rivers1 / 仅 rivers2)
      if (this.riverDatasetFilter && this.riverDatasetFilter !== 'all') {
        const ds = feat.properties.dataset;
        if (ds && ds !== this.riverDatasetFilter) return;
      }

      // 🌟 单条河流自身的可见性控制：不可见时绝不在地图上绘制流线！
      if (feat.properties?.visible === false || feat.properties?.custom_visible === false) return;

      const order = feat.properties.order || 4;
      const lvlStyle = this.riverLevelStyles ? (this.riverLevelStyles[order] || this.riverLevelStyles[4]) : null;

      // 🌟 用户自定义分级显示开关：若该级别的 visible === false，绝不显示该级别水系！
      if (lvlStyle && lvlStyle.visible === false) return;

      const segs = this.getLineSegments(feat.geometry);
      if (!segs.length) return;

      // 🌟 核心高灵敏度线宽与色彩响应逻辑：
      // 判断当前河流是否正在被选中编辑，或被用户显式定制了属性
      const featId = feat.properties.id || feat.id;
      const isMultiSelected = this.selectedRivers && this.selectedRivers.some(f => (f.properties.id || f.id) === featId);
      const isSelected = isMultiSelected || (this.selectedRiver && (this.selectedRiver.properties.id === featId || this.selectedRiver.id === featId));
      const multiIdx = this.selectedRivers ? this.selectedRivers.findIndex(f => (f.properties.id || f.id) === featId) : -1;

      // 1. 基准线宽 baseWidth 确定：
      // 优先级：
      // A. 当前正处于选中编辑状态 (isSelected)：采用正在编辑的实时线宽 (this.selectedRiver)
      // B. 仅在明确开启“个性配色”模式 (this.riverStyleMode === 'level_base') 且要素标记 custom_width === true 时：采用个性定制线宽
      // C. 其余所有情况（包括默认的“按级统一”模式）：100% 绝对强制遵从分级定义 lvlStyle.width！
      let baseWidth;
      if (isSelected && this.selectedRiver?.properties?.width !== undefined) {
        baseWidth = Number(this.selectedRiver.properties.width);
      } else if (this.riverStyleMode === 'level_base' && feat.properties.custom_width === true && feat.properties.width !== undefined) {
        baseWidth = Number(feat.properties.width);
      } else {
        baseWidth = lvlStyle ? Number(lvlStyle.width) : (Number(feat.properties.width) || 2.0);
      }

      // 2. 基准色彩 baseColor 确定：
      // 优先级：
      // A. 当前正处于选中编辑状态 (isSelected)：采用正在编辑的实时色彩 (this.selectedRiver)
      // B. 仅在明确开启“个性配色”模式 (this.riverStyleMode === 'level_base') 且要素标记 custom_color === true 时：采用个性定制色彩
      // C. 其余所有情况（包括默认的“按级统一”模式）：100% 绝对强制遵从分级定义 lvlStyle.color！
      let baseColor;
      if (isSelected && this.selectedRiver?.properties?.color) {
        baseColor = this.selectedRiver.properties.color;
      } else if (this.riverStyleMode === 'level_base' && feat.properties.custom_color === true && feat.properties.color) {
        baseColor = feat.properties.color;
      } else {
        baseColor = lvlStyle ? lvlStyle.color : (feat.properties.color || '#38bdf8');
      }

      // 🌟 核心保真线宽与色彩响应逻辑：
      // 100% 忠实物理像素宽度，绝对不擅自乘缩放因子，让用户设置的数值、预览条与画布完全 1:1 匹配！
      const width = Math.max(0.4, Number(baseWidth) || 2.0);
      const color = baseColor || '#38bdf8';

      segs.forEach(coords => {
        if (coords.length < 2) return;
        
        // 快速视口包围盒粗筛
        let minX = 9999, minY = 9999, maxX = -9999, maxY = -9999;
        const screenPts = coords.map(c => {
          const pt = this.lonLatToScreen(c[0], c[1]);
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
          return pt;
        });

        // 视口外剔除
        if (maxX < 0 || minX > this.width || maxY < 0 || minY > this.height) return;

        // 🌟 选中状态高反差指示：外层橙红光晕 + 紧贴纯白高对比轮廓 + 烈焰橙红高亮主线
        const renderWidth = isSelected ? Math.max(width, 3.0) : width;
        const renderColor = isSelected ? '#F97316' : color;

        if (isSelected) {
          this.ctx.save();
          this.ctx.beginPath();
          screenPts.forEach((pt, idx) => {
            idx === 0 ? this.ctx.moveTo(pt.x, pt.y) : this.ctx.lineTo(pt.x, pt.y);
          });
          this.ctx.lineCap = 'round';
          this.ctx.lineJoin = 'round';
          this.ctx.strokeStyle = 'rgba(249, 115, 22, 0.36)';
          this.ctx.lineWidth = renderWidth + 7.5;
          this.ctx.stroke();

          this.ctx.strokeStyle = '#FFFFFF';
          this.ctx.lineWidth = renderWidth + 3.5;
          this.ctx.stroke();
          this.ctx.restore();
        }

        // 🌟 主流线（未选中按真实宽度与色彩，选中态切换为高反差烈焰橙红 #F97316）
        this.ctx.beginPath();
        screenPts.forEach((pt, idx) => {
          idx === 0 ? this.ctx.moveTo(pt.x, pt.y) : this.ctx.lineTo(pt.x, pt.y);
        });
        this.ctx.strokeStyle = renderColor;
        this.ctx.lineWidth = renderWidth;
        this.ctx.lineCap = 'round';
        this.ctx.lineJoin = 'round';
        this.ctx.stroke();

        // 若多选数量大于1，在主线之上绘制序号徽章（避免河道线穿过遮挡数字）
        if (isSelected && this.selectedRivers && this.selectedRivers.length > 1 && multiIdx !== -1 && screenPts.length >= 2) {
          const midPt = screenPts[Math.floor(screenPts.length / 2)];
          this.ctx.save();
          this.ctx.beginPath();
          this.ctx.arc(midPt.x, midPt.y, 10, 0, Math.PI * 2);
          this.ctx.fillStyle = '#EA580C';
          this.ctx.strokeStyle = '#FFFFFF';
          this.ctx.lineWidth = 2;
          this.ctx.fill();
          this.ctx.stroke();
          this.ctx.font = 'bold 10px Inter, sans-serif';
          this.ctx.fillStyle = '#FFFFFF';
          this.ctx.textAlign = 'center';
          this.ctx.textBaseline = 'middle';
          this.ctx.fillText(String(multiIdx + 1), midPt.x, midPt.y);
          this.ctx.restore();
        }
      });
    });

    // 2. 🌟 重点河流沿线曲率智能文字注记 (顺水流流向、屏幕自适应字距、斜体蓝色宋体、无边框底纹)
    this.drawRiverLabelsAlongPath();
  },

  drawRiverLabelsAlongPath() {
    if (!this.geoData.rivers || !this.geoData.rivers.features) return;

    this.ctx.save();
    // 基础字体：严格规范为斜体、宋体（兼容 Windows/macOS/Linux/Web 衬线中文字体）
    this.ctx.font = 'italic 12px "SimSun", "Songti SC", "STSong", "Songti", "NSimSun", "Noto Serif CJK SC", serif';
    this.ctx.textAlign = 'center';
    this.ctx.textBaseline = 'middle';

    const labeledRecords = []; // 空间避让索引 [{ name, cleanName, x, y, order }]

    // 🌟 辅助：规范化河流名称（清除全线、核验等内部工程标记，统筹同名大河）
    const canonicalizeName = (raw) => {
      if (!raw || typeof raw !== 'string') return '';
      let n = raw.trim();
      n = n.replace(/\(已核验\)/g, '').replace(/\[.*?\]/g, '').replace(/（.*?）/g, '').trim();
      if (n.endsWith('全线') && n.length > 2) n = n.slice(0, -2);
      if (n.endsWith('联合段') && n.length > 3) n = n.slice(0, -3);
      return n.trim();
    };

    // 🌟 1. 按规范河流名称聚合分组（Name Aggregation）：统筹长河所有切片，彻底消灭重复标注
    const groupsByName = new Map();

    this.geoData.rivers.features.forEach(feat => {
      // 🌟 单条河流自身的可见性控制：若设为不可见，则不进行沿线注记
      if (feat.properties?.visible === false || feat.properties?.custom_visible === false) return;

      const rawName = feat.properties?.name;
      if (!rawName || typeof rawName !== 'string') return;
      const cleanName = canonicalizeName(rawName);
      if (!cleanName || cleanName === 'null' || cleanName === 'undefined') return;

      const order = Number(feat.properties?.order) || 4;

      // 分级缩放可见性控制：
      // 🌟 一级河流（阿姆河、锡尔河等骨干大河）：始终保持显示！不设任何宏观 zoom 门槛限制！
      if (order === 1) {
        // 一级河流始终显示
      } else if (order === 2 && this.zoomFloat < 4.8) {
        return;
      } else if (order === 3 && this.zoomFloat < 5.6) {
        return;
      } else if (order === 4 && this.zoomFloat < 6.8) {
        return;
      } else if (order >= 5 && this.zoomFloat < 8.0) {
        return;
      }

      // 若用户在面板中关闭了该级别显隐，则不注记
      const lvlStyle = this.riverLevelStyles && this.riverLevelStyles[order];
      if (lvlStyle && lvlStyle.visible === false) return;

      if (!groupsByName.has(cleanName)) {
        const defaultWidth = order === 1 ? 3.5 : (order === 2 ? 2.5 : 1.8);
        const riverWidth = lvlStyle && lvlStyle.width ? Number(lvlStyle.width) : defaultWidth;
        groupsByName.set(cleanName, {
          name: cleanName,
          order: order,
          riverWidth: riverWidth,
          features: []
        });
      }

      const grp = groupsByName.get(cleanName);
      grp.features.push(feat);
      if (order < grp.order) {
        grp.order = order;
        if (lvlStyle && lvlStyle.width) grp.riverWidth = Number(lvlStyle.width);
      }
    });

    // 级别越小（1、2级干流）越优先注记；知名实名河流绝对优先于泛指分类名
    const sortedGroups = Array.from(groupsByName.values()).sort((a, b) => {
      const aGeneric = a.name.includes('水系') || a.name.includes('支流') || a.name.includes('干流');
      const bGeneric = b.name.includes('水系') || b.name.includes('支流') || b.name.includes('干流');
      if (aGeneric !== bGeneric) return aGeneric ? 1 : -1;
      return a.order - b.order;
    });

    const screenCenterX = this.width / 2;
    const screenCenterY = this.height / 2;

    sortedGroups.forEach(grp => {
      const { name, order, riverWidth, features } = grp;
      const charCount = name.length;
      const fontSize = this.getWaterAnnotationFontSize();
      const charWidth = fontSize; // 根据动态字号匹配单字基准宽
      const rawTextWidth = charCount * charWidth;

      // 提取该河流所有候选折线段并评估在当前屏幕视口内的可见度与居中度
      const candidateSegments = [];

      features.forEach(feat => {
        const segs = this.getLineSegments(feat.geometry);
        if (!segs || !segs.length) return;

        segs.forEach(coords => {
          if (!coords || coords.length < 2) return;

          // 转为屏幕坐标点序列
          const pts = [];
          for (let i = 0; i < coords.length; i++) {
            const pt = this.lonLatToScreen(coords[i][0], coords[i][1]);
            if (pts.length === 0) {
              pts.push(pt);
            } else {
              const last = pts[pts.length - 1];
              if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.0) {
                pts.push(pt);
              }
            }
          }
          if (pts.length < 2) return;

          // 计算累积弧长与视口内可见区间
          const dists = [0];
          let total = 0;
          let vis = 0;
          let firstVis = -1;
          let lastVis = -1;

          for (let i = 0; i < pts.length - 1; i++) {
            const d = Math.hypot(pts[i+1].x - pts[i].x, pts[i+1].y - pts[i].y);
            total += d;
            dists.push(total);

            const mx = (pts[i].x + pts[i+1].x) / 2;
            const my = (pts[i].y + pts[i+1].y) / 2;
            if (mx >= 35 && mx <= this.width - 35 && my >= 35 && my <= this.height - 35) {
              vis += d;
              if (firstVis === -1) firstVis = dists[i];
              lastVis = total;
            }
          }

          const minRequiredVis = order === 1 ? Math.min(rawTextWidth, 36) : (rawTextWidth + 15);
          if (vis >= minRequiredVis && firstVis !== -1 && lastVis > firstVis) {
            const visStart = Math.max(0, firstVis);
            const visEnd = Math.min(total, lastVis);
            const visLength = visEnd - visStart;

            // 计算河段中心与屏幕视口中心的距离
            const midS = (visStart + visEnd) / 2;
            let midPt = pts[0];
            for (let j = 0; j < dists.length - 1; j++) {
              if (dists[j+1] >= midS) {
                const frac = dists[j+1] > dists[j] ? (midS - dists[j]) / (dists[j+1] - dists[j]) : 0;
                midPt = {
                  x: pts[j].x + (pts[j+1].x - pts[j].x) * frac,
                  y: pts[j].y + (pts[j+1].y - pts[j].y) * frac
                };
                break;
              }
            }
            const distToCenter = Math.hypot(midPt.x - screenCenterX, midPt.y - screenCenterY);

            // 综合打分：优先挑选可见弧长大、平稳且靠近屏幕居中黄金视野的河段 (一级干流享有最高权重大幅提分)
            const orderBonus = order === 1 ? 500 : (order === 2 ? 100 : 0);
            const score = visLength * 1.6 - distToCenter * 0.35 + orderBonus;

            candidateSegments.push({
              pts,
              dists,
              total,
              visStart,
              visEnd,
              visLength,
              midPt,
              score
            });
          }
        });
      });

      if (!candidateSegments.length) return;

      // 按得分从高到低排序，优选品质最高的一段
      candidateSegments.sort((a, b) => b.score - a.score);

      // 🌟 2. 同名河流频次严格控制：同一视野内只保留最优质的 1 处标注
      const allowedSegments = [candidateSegments[0]];

      allowedSegments.forEach(bestSeg => {
        let { pts, dists, total, visStart, visEnd, visLength } = bestSeg;

        // 🌟 3. 严格保持文字排列方向与河流物理流向（源头 -> 汇口，即坐标点序 pts[0] -> pts[last]）一致

        // 🌟 4. 间距根据河流可见长度与动态字号自适应舒展 (Expanded Dynamic Spacing by River Length)
        // 无论干流还是实名支流（如“巴卡纳斯河”），只要屏幕可见河段够长，文字均沿河道大范围舒展开阔排布
        let spacing = Math.max(3, fontSize * 0.45);
        const isGenericLabel = name.includes('水系') || name.includes('支流') || name.includes('干流');
        if (charCount > 1) {
          if (isGenericLabel) {
            // 泛指分类名适度紧凑
            const targetSpan = Math.min(visLength * 0.40, 180);
            const idealSpacing = (targetSpan - rawTextWidth) / (charCount - 1);
            spacing = Math.max(3, Math.min(24, idealSpacing));
          } else if (order <= 2) {
            // 1~2 级骨干干流：大范围舒展延展 (可达可见河段的 60%，最大跨度 480px)
            const targetSpan = Math.min(visLength * 0.60, 480);
            const idealSpacing = (targetSpan - rawTextWidth) / (charCount - 1);
            const minSpacing = Math.max(4, fontSize * 0.45);
            const maxSpacing = Math.min(90, Math.max(18, visLength / 4.0));
            spacing = Math.max(minSpacing, Math.min(maxSpacing, idealSpacing));
          } else {
            // 3 级及以下实名支流（如巴卡纳斯河等）：同样允许随河道大范围舒展 (可达可见河段的 56%，最大跨度 360px)
            const targetSpan = Math.min(visLength * 0.56, 360);
            const idealSpacing = (targetSpan - rawTextWidth) / (charCount - 1);
            const minSpacing = Math.max(3.5, fontSize * 0.45);
            const maxSpacing = Math.min(68, Math.max(14, visLength / 4.5));
            spacing = Math.max(minSpacing, Math.min(maxSpacing, idealSpacing));
          }
        }
        const actualSpan = rawTextWidth + (charCount - 1) * spacing;

        // 在视口可见河段正中间居中排布
        const startDist = Math.max(0, visStart + (visLength - actualSpan) / 2);

        // 提取各字符沿河流走向分布的屏幕坐标与局部线段切线
        const charPlacements = [];
        let avgX = 0, avgY = 0;

        for (let i = 0; i < charCount; i++) {
          const s = startDist + (i + 0.5) * (charWidth + spacing);

          // 查找落在哪个线段内
          let k = 0;
          for (let j = 0; j < dists.length - 1; j++) {
            if (dists[j+1] >= s) { k = j; break; }
          }
          const segDist = dists[k+1] - dists[k];
          const t = segDist > 0 ? (s - dists[k]) / segDist : 0;
          const x = pts[k].x + (pts[k+1].x - pts[k].x) * t;
          const y = pts[k].y + (pts[k+1].y - pts[k].y) * t;

          // 局部线段方向向量 (dx, dy)
          const pNext = pts[Math.min(pts.length - 1, k + 1)];
          const pPrev = pts[k];
          const dx = pNext.x - pPrev.x;
          const dy = pNext.y - pPrev.y;

          charPlacements.push({ char: name[i], x, y, dx, dy });
          avgX += x;
          avgY += y;
        }

        avgX /= charCount;
        avgY /= charCount;

        // 视口边界剔除
        if (avgX < 30 || avgX > this.width - 30 || avgY < 30 || avgY > this.height - 30) return;

        // 🌟 5. 地图学强力空间避让（彻底消灭重叠与频繁出现）
        // 同名或同根河流（如“锡尔河”与包含“锡尔河”的名称）在 600px 巨幅视口内绝对排他！
        const sameRiverNearby = labeledRecords.some(r => {
          const isSameOrSub = (r.name === name) || (r.cleanName === name) || (name.includes(r.cleanName) || r.cleanName.includes(name));
          const radius = order <= 2 ? 600 : 400;
          return isSameOrSub && Math.hypot(r.x - avgX, r.y - avgY) < radius;
        });
        if (sameRiverNearby) return;

        // 泛指分类名称（“水系”、“支流”）弱化避让：若 200px 范围内已有实名河流，自动隐藏
        const isGenericName = name.includes('水系') || name.includes('支流') || name.includes('干流');
        if (isGenericName) {
          const hasRealRiverNear = labeledRecords.some(r => {
            const rGeneric = r.name.includes('水系') || r.name.includes('支流') || r.name.includes('干流');
            return !rGeneric && Math.hypot(r.x - avgX, r.y - avgY) < 220;
          });
          if (hasRealRiverNear) return;

          // 泛指名称之间 400px 稀疏化
          const hasGenericNear = labeledRecords.some(r => {
            const rGeneric = r.name.includes('水系') || r.name.includes('支流') || r.name.includes('干流');
            return rGeneric && Math.hypot(r.x - avgX, r.y - avgY) < 400;
          });
          if (hasGenericNear) return;
        }

        // 异名碰撞避让：低等级河流避让高等级河流 (80px)
        const collision = labeledRecords.some(r => Math.hypot(r.x - avgX, r.y - avgY) < 80);
        if (collision && order >= 3) return;

        labeledRecords.push({ name, cleanName: name, x: avgX, y: avgY, order });

        // 🌟 6. 沿切线法向量外扩自适应偏移（字绝对不压河流，但也不远离河流）
        // 保持字符内边缘与水线外轮廓维持恒定 3.0px 贴合伴行净距！
        const isCanal = name.includes('运河') || name.includes('总干渠');
        const textColor = isCanal ? '#B45309' : '#1D4ED8'; // 运河琥珀红，天然河流深水蓝
        const safeNormalDist = (riverWidth / 2) + (fontSize >= 12 ? 9.5 : 8.0); // 字符中心到河道中心线的精准法向距离

        // 🌟 核心要求 1：河流湖泊文字大小全部统一（在相同缩放视角下保持绝对相同字号与字重）
        this.ctx.font = `italic normal ${fontSize}px "SimSun", "Songti SC", "STSong", "Songti", "NSimSun", "Noto Serif CJK SC", serif`;

        // 🌟 核心要求 2：河流名称不要标注到河流两侧，只在统一的单侧标注！
        // 彻底消灭因各字符独立计算法向导致“楚在河上、河在河下”的跨岸断裂现象！
        const firstChar = charPlacements[0];
        const lastChar = charPlacements[charPlacements.length - 1];
        let totalDx = lastChar.x - firstChar.x;
        let totalDy = lastChar.y - firstChar.y;
        if (Math.hypot(totalDx, totalDy) < 5) {
          totalDx = charPlacements.reduce((sum, p) => sum + p.dx, 0);
          totalDy = charPlacements.reduce((sum, p) => sum + p.dy, 0);
        }
        const totalLen = Math.hypot(totalDx, totalDy) || 1.0;
        // 基准左岸单位法向量 (沿水流方向逆时针旋转 90 度)
        const leftNx = -totalDy / totalLen;
        const leftNy = totalDx / totalLen;

        // 全局确定整段文字的唯一单侧符号 (sideSign: +1 左岸, -1 右岸)
        // 地图学人眼舒适阅读准则：优先朝向屏幕上方 (ny < 0) 或朝向屏幕左侧 (nx < 0)
        let sideSign = 1.0;
        if (leftNy > 0.05 || (Math.abs(leftNy) <= 0.05 && leftNx > 0)) {
          sideSign = -1.0; // 切换至右岸，整串文字统一朝向屏幕上方/左侧
        }

        const baseNx = sideSign * leftNx;
        const baseNy = sideSign * leftNy;

        charPlacements.forEach(({ char, x, y, dx, dy }) => {
          const segLen = Math.hypot(dx, dy) || 1.0;
          // 局部法向严格遵循整段文字的全局 sideSign，100% 确保所有字符绝对位于河流同侧！
          let localNx = sideSign * (-dy / segLen);
          let localNy = sideSign * (dx / segLen);

          // 在折线急弯处做 75% 局部法向 + 25% 基准主法向平滑混合，确保字符沿河平顺伴行
          let finalNx = localNx * 0.75 + baseNx * 0.25;
          let finalNy = localNy * 0.75 + baseNy * 0.25;
          const finalLen = Math.hypot(finalNx, finalNy) || 1.0;
          finalNx /= finalLen;
          finalNy /= finalLen;

          // 沿法向量精准外扩，字符绝不压在任何走向（水平/倾斜/垂直）的河道上！
          const drawX = x + finalNx * safeNormalDist;
          const drawY = y + finalNy * safeNormalDist;

          // 极细白色晶莹微描边 (Text Halo: 适应动态字号的高保真轻量光晕)
          this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
          this.ctx.lineWidth = fontSize >= 12 ? 2.2 : 1.9;
          this.ctx.lineJoin = 'round';
          this.ctx.miterLimit = 2;
          this.ctx.strokeText(char, drawX, drawY);

          // 纯正斜体、深水蓝宋体 (字身直立无旋转，顺沿河流走向优雅排版)
          this.ctx.fillStyle = textColor;
          this.ctx.fillText(char, drawX, drawY);
        });
      });
    });

    this.ctx.restore();
  },

  loadExternalRivers(geoJson) {
    if (!geoJson || !geoJson.features) return;
    this.geoData.rivers = geoJson;
    this.precomputeRivers();
    this.requestRender();
    console.log('[BasinMap] 外部河流矢量加载成功，包含要素数:', geoJson.features.length);
  },

  drawParticles() {
    if (!this.riverPolylines.length) return;
    this.particles.forEach(p => {
      const river = this.riverPolylines[p.riverIdx % this.riverPolylines.length];
      p.t += p.speed;
      if (p.t > 1) p.t = 0;

      const targetDist = p.t * river.totalLength;
      let accum = 0, segIdx = 0;
      for (let i = 0; i < river.segLengths.length; i++) {
        if (accum + river.segLengths[i] >= targetDist) { segIdx = i; break; }
        accum += river.segLengths[i];
      }

      const p0 = river.coords[segIdx];
      const p1 = river.coords[segIdx + 1];
      const frac = (targetDist - accum) / river.segLengths[segIdx];
      const lon = p0[0] + (p1[0] - p0[0]) * frac;
      const lat = p0[1] + (p1[1] - p0[1]) * frac;

      const pt = this.lonLatToScreen(lon, lat);
      this.ctx.beginPath();
      this.ctx.arc(pt.x + p.lateral, pt.y + p.lateral, p.size, 0, Math.PI * 2);
      this.ctx.fillStyle = '#67E8F9';
      this.ctx.fill();
    });
  }
};
