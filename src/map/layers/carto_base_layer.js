/** * @file carto_base_layer.js * @description 国界、流域边界、子流域、灌区、咸海多期岸线、水利枢纽、分级城市符号与比例尺图层 */
export const cartoBaseLayerMethods = {
  drawCities() {
    if (!this.geoData.cities || !this.geoData.cities.features) return;
    this.ctx.save();

    // 屏幕空间标注防碰撞盒列表 (按重要度优先放置：首都 > 特大城市 > 一般城市)
    const placedBoxes = [];
    const checkCollision = (x, y, w, h) => {
      const pad = 4;
      for (let i = 0; i < placedBoxes.length; i++) {
        const b = placedBoxes[i];
        if (x < b.x + b.w + pad && x + w + pad > b.x && y < b.y + b.h + pad && y + h + pad > b.y) {
          return true;
        }
      }
      return false;
    };

    // 绘制城市符号与标准注记 (严格分级：首都 > 地级市/主要城市 > 县级市/一般城镇)
    this.geoData.cities.features.forEach(feat => {
      const p = feat.geometry ? feat.geometry.coordinates : null;
      if (!p) return;
      const sPt = this.lonLatToScreen(p[0], p[1]);
      if (sPt.x < -30 || sPt.x > this.width + 30 || sPt.y < -30 || sPt.y > this.height + 30) return;

      const isCapital = !!feat.properties.is_capital || feat.properties.level === '首都';
      const level = feat.properties.level || '地级市';
      const scalerank = feat.properties.scalerank !== undefined ? Number(feat.properties.scalerank) : 6;
      const name = feat.properties.name;
      if (!name) return;

      // 缩放等级视口能见度控制 (全球 -> 洲际 -> 流域分级显隐)
      if (this.zoomFloat < 3.5) {
        // 极宏观全球视角：只展示国家首都与特大型都会 (scalerank <= 2)
        if (!isCapital && scalerank > 2) return;
      } else if (this.zoomFloat < 5.0) {
        // 洲际视角：展示全部首都 + 主要大都市 (scalerank <= 3)
        if (!isCapital && scalerank > 3) return;
      } else if (this.zoomFloat < 6.5) {
        // 区域/流域视角：展示首都 + 所有地级市/主要城市
        if (!isCapital && level !== '地级市') return;
      }

      // 预设字体并测量标签占位矩形用于碰撞避让
      const fontSpec = isCapital
        ? 'bold 12px "PingFang SC", "Microsoft YaHei", "SimHei", -apple-system, sans-serif'
        : (level === '地级市'
          ? '600 11px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif'
          : '500 10px "PingFang SC", "Microsoft YaHei", -apple-system, sans-serif');
      this.ctx.font = fontSpec;
      const textWidth = this.ctx.measureText(name).width;
      const boxH = isCapital ? 15 : 13;
      const boxX = sPt.x - 5;
      const boxY = sPt.y - boxH / 2;
      const boxW = textWidth + 16;

      if (checkCollision(boxX, boxY, boxW, boxH)) {
        return; // 与更高优先级城市重叠时自动退避隐藏
      }
      placedBoxes.push({ x: boxX, y: boxY, w: boxW, h: boxH });

      if (isCapital) {
        // ==================== 1. 首都：国标法定双同心圆红心符号 (单一标准测绘符号，无任何冗余Emoji) ====================
        // 外层纯白微垫底 (在遥感暗斑或复杂地形上保证轮廓分明)
        this.ctx.beginPath();
        this.ctx.arc(sPt.x, sPt.y, 6.2, 0, Math.PI * 2);
        this.ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        this.ctx.fill();

        // 外层细红圆环
        this.ctx.beginPath();
        this.ctx.arc(sPt.x, sPt.y, 4.8, 0, Math.PI * 2);
        this.ctx.fillStyle = '#FFFFFF';
        this.ctx.fill();
        this.ctx.lineWidth = 1.6;
        this.ctx.strokeStyle = '#DC2626'; // 标准测绘中国红
        this.ctx.stroke();

        // 内部同心实心红圆点
        this.ctx.beginPath();
        this.ctx.arc(sPt.x, sPt.y, 2.0, 0, Math.PI * 2);
        this.ctx.fillStyle = '#DC2626';
        this.ctx.fill();

        // ==================== 首都标准文字注记 ====================
        // 标准排版：位于符号正右方，留出 8.5px 安全间距，垂直居中对齐，绝不压盖圆点符号
        this.ctx.textAlign = 'left';
        this.ctx.textBaseline = 'middle';

        // 经典 Halo 白色柔和描边 (高对比度清晰保护)
        this.ctx.lineJoin = 'round';
        this.ctx.lineWidth = 3.2;
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        this.ctx.strokeText(name, sPt.x + 8.5, sPt.y);

        // 字心实色：标准深黑 (沉稳庄重)
        this.ctx.fillStyle = '#0F172A';
        this.ctx.fillText(name, sPt.x + 8.5, sPt.y);

      } else if (level === '地级市') {
        // ==================== 2. 省会/州府/主要城市标准符号 (单个白边深色圆点) ====================
        this.ctx.beginPath();
        this.ctx.arc(sPt.x, sPt.y, 3.2, 0, Math.PI * 2);
        this.ctx.fillStyle = '#1E293B';
        this.ctx.fill();
        this.ctx.lineWidth = 1.4;
        this.ctx.strokeStyle = '#FFFFFF';
        this.ctx.stroke();

        // 文字注记
        this.ctx.textAlign = 'left';
        this.ctx.textBaseline = 'middle';

        this.ctx.lineJoin = 'round';
        this.ctx.lineWidth = 2.8;
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        this.ctx.strokeText(name, sPt.x + 6.5, sPt.y);

        this.ctx.fillStyle = '#1E293B';
        this.ctx.fillText(name, sPt.x + 6.5, sPt.y);

      } else {
        // ==================== 3. 县级市/一般城镇标准符号 (小号白边灰黑圆点) ====================
        this.ctx.beginPath();
        this.ctx.arc(sPt.x, sPt.y, 2.2, 0, Math.PI * 2);
        this.ctx.fillStyle = '#475569';
        this.ctx.fill();
        this.ctx.lineWidth = 1.0;
        this.ctx.strokeStyle = '#FFFFFF';
        this.ctx.stroke();

        // 文字注记
        this.ctx.textAlign = 'left';
        this.ctx.textBaseline = 'middle';

        this.ctx.lineJoin = 'round';
        this.ctx.lineWidth = 2.2;
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        this.ctx.strokeText(name, sPt.x + 5.5, sPt.y);

        this.ctx.fillStyle = '#334155';
        this.ctx.fillText(name, sPt.x + 5.5, sPt.y);
      }
    });

    this.ctx.restore();
  },

  drawSubBasins() {
    if (!this.geoData.subBasins || !this.geoData.subBasins.features) return;
    this.ctx.save();

    this.geoData.subBasins.features.forEach(feat => {
      const ring = feat.geometry && feat.geometry.coordinates ? feat.geometry.coordinates[0] : null;
      if (!ring || ring.length < 3) return;

      this.ctx.beginPath();
      for (let i = 0; i < ring.length; i++) {
        const pt = this.lonLatToScreen(ring[i][0], ring[i][1]);
        if (i === 0) this.ctx.moveTo(pt.x, pt.y);
        else this.ctx.lineTo(pt.x, pt.y);
      }
      this.ctx.closePath();

      const color = feat.properties.color || '#38bdf8';
      this.ctx.fillStyle = `${color}0D`; // 约 5% 透明填充
      this.ctx.fill();

      this.ctx.strokeStyle = color;
      this.ctx.lineWidth = 1.8;
      this.ctx.setLineDash([5, 4]);
      this.ctx.stroke();
      this.ctx.setLineDash([]);
    });

    this.ctx.restore();
  },

  drawCountries() {
    if (!this.geoData.countries || !this.geoData.countries.features) return;
    this.ctx.save();

    // 权威重点国家腹地中心坐标 (微调中亚核心国家视觉重心)
    const COUNTRY_CENTERS = {
      '哈萨克斯坦': [66.9237, 48.0196],
      'Kazakhstan': [66.9237, 48.0196],
      '乌兹别克斯坦': [64.5873, 41.3775],
      'Uzbekistan': [64.5873, 41.3775],
      '土库曼斯坦': [59.5563, 38.9697],
      'Turkmenistan': [59.5563, 38.9697],
      '吉尔吉斯斯坦': [74.7661, 41.2044],
      'Kyrgyzstan': [74.7661, 41.2044],
      '塔吉克斯坦': [71.2761, 38.8610],
      'Tajikistan': [71.2761, 38.8610],
      '阿富汗': [67.7100, 33.9391],
      'Afghanistan': [67.7100, 33.9391],
      '中国': [104.1954, 35.8617],
      'China': [104.1954, 35.8617]
    };

    // 计算当前屏幕对应的经纬度可视窗口用于快速视口剔除 (Frustum Culling)
    const tl = this.screenToLonLat(0, 0);
    const br = this.screenToLonLat(this.width, this.height);
    const viewMinLon = Math.min(tl.lon, br.lon) - 5;
    const viewMaxLon = Math.max(tl.lon, br.lon) + 5;
    const viewMinLat = Math.min(tl.lat, br.lat) - 5;
    const viewMaxLat = Math.max(tl.lat, br.lat) + 5;

    // 屏幕空间国名防碰撞盒列表
    const placedCountryBoxes = [];
    const checkCountryCollision = (x, y, w, h) => {
      const pad = 6;
      for (let i = 0; i < placedCountryBoxes.length; i++) {
        const b = placedCountryBoxes[i];
        if (x < b.x + b.w + pad && x + w + pad > b.x && y < b.y + b.h + pad && y + h + pad > b.y) {
          return true;
        }
      }
      return false;
    };

    // 第一遍：绘制所有可视范围内的国界线 (保持统一虚实点划线图层顺序)
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
    this.ctx.lineWidth = this.zoomFloat < 3.5 ? 1.0 : 1.5;
    this.ctx.setLineDash([8, 4, 2, 4]);

    this.geoData.countries.features.forEach(feat => {
      if (!feat.geometry) return;
      const bbox = feat.properties?.bbox;
      if (bbox && (bbox[2] < viewMinLon || bbox[0] > viewMaxLon || bbox[3] < viewMinLat || bbox[1] > viewMaxLat)) {
        return; // 完全在当前视口之外，直接跳过
      }

      const type = feat.geometry.type;
      const coords = feat.geometry.coordinates;
      const polygons = type === 'MultiPolygon' ? coords : (type === 'Polygon' ? [coords] : []);

      // 极宏观视角下适当抽稀多边形顶点以保持 60fps 丝滑交互
      const step = this.zoomFloat < 3.0 ? 3 : (this.zoomFloat < 4.5 ? 2 : 1);

      this.ctx.beginPath();
      polygons.forEach(poly => {
        if (!poly || !poly.length) return;
        const ring = poly[0];
        if (ring.length < 3) return;

        let prevLon = ring[0][0];
        const firstPt = this.lonLatToScreen(ring[0][0], ring[0][1]);
        this.ctx.moveTo(firstPt.x, firstPt.y);

        for (let i = step; i < ring.length; i += step) {
          const curLon = ring[i][0];
          const curLat = ring[i][1];
          const pt = this.lonLatToScreen(curLon, curLat);
          // 跨日期变更线 (±180°) 保护：防止横穿整个屏幕拉出水平飞线
          if (Math.abs(curLon - prevLon) > 180) {
            this.ctx.moveTo(pt.x, pt.y);
          } else {
            this.ctx.lineTo(pt.x, pt.y);
          }
          prevLon = curLon;
        }
        // 闭合最后一点
        const lastLon = ring[ring.length - 1][0];
        const lastPt = this.lonLatToScreen(lastLon, ring[ring.length - 1][1]);
        if (Math.abs(lastLon - prevLon) <= 180) {
          this.ctx.lineTo(lastPt.x, lastPt.y);
        }
      });
      this.ctx.stroke();
    });
    this.ctx.setLineDash([]);

    // 第二遍：在国家地理腹地中心标注国家全称 (按优先级和防碰撞排版)
    this.geoData.countries.features.forEach(feat => {
      if (!feat.geometry) return;
      const props = feat.properties || {};
      const countryName = props.name_zh || props.name;
      if (!countryName || props.name === 'Antarctica') return;

      const labelRank = props.label_rank !== undefined ? Number(props.label_rank) : 4;
      // 极宏观全球视角下过滤微型岛国和极小国家注记，放大后再逐步显现
      if (this.zoomFloat < 2.8 && labelRank > 2) return;
      if (this.zoomFloat < 4.2 && labelRank > 4) return;

      let centerCoord = COUNTRY_CENTERS[countryName] || COUNTRY_CENTERS[props.name] || props.label_coord;
      if (!centerCoord) {
        const type = feat.geometry.type;
        const coords = feat.geometry.coordinates;
        const polygons = type === 'MultiPolygon' ? coords : (type === 'Polygon' ? [coords] : []);
        if (polygons[0] && polygons[0][0]) {
          const ring = polygons[0][0];
          let sumX = 0, sumY = 0;
          for (let i = 0; i < ring.length; i++) {
            sumX += ring[i][0];
            sumY += ring[i][1];
          }
          centerCoord = [sumX / ring.length, sumY / ring.length];
        }
      }

      if (!centerCoord) return;
      const sPt = this.lonLatToScreen(centerCoord[0], centerCoord[1]);
      if (sPt.x <= 25 || sPt.x >= this.width - 25 || sPt.y <= 25 || sPt.y >= this.height - 25) return;

      const isSub = !!props.is_subnational;
      const fontSize = isSub ? 11 : (this.zoomFloat < 3.5 ? 12 : 14);
      this.ctx.font = `bold ${fontSize}px "PingFang SC", "Microsoft YaHei", "SimHei", sans-serif`;
      this.ctx.textAlign = 'center';
      this.ctx.textBaseline = 'middle';

      const chars = countryName.split('');
      const charSpacing = this.zoomFloat < 3.5 ? 2 : 5;
      let totalWidth = 0;
      const widths = chars.map(c => {
        const w = this.ctx.measureText(c).width;
        totalWidth += w;
        return w;
      });
      totalWidth += (chars.length - 1) * charSpacing;

      const boxX = sPt.x - totalWidth / 2;
      const boxY = sPt.y - fontSize / 2 - 2;
      const boxH = fontSize + 4;
      if (checkCountryCollision(boxX, boxY, totalWidth, boxH)) {
        return; // 与已放置的国家名称重叠时退避
      }
      placedCountryBoxes.push({ x: boxX, y: boxY, w: totalWidth, h: boxH });

      let curX = boxX;
      chars.forEach((c, idx) => {
        const w = widths[idx];
        const charMidX = curX + w / 2;

        // 柔和白描边
        this.ctx.lineJoin = 'round';
        this.ctx.lineWidth = 3.0;
        this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
        this.ctx.strokeText(c, charMidX, sPt.y);

        // 柔和深灰蓝字心
        this.ctx.fillStyle = isSub ? '#475569' : '#1E293B';
        this.ctx.fillText(c, charMidX, sPt.y);

        curX += w + charSpacing;
      });
    });

    this.ctx.restore();
  },

  drawBasinBoundary() {
    if (!this.geoData.boundary || !this.geoData.boundary.features || !this.geoData.boundary.features.length) return;

    this.ctx.save();
    this.geoData.boundary.features.forEach(feat => {
      if (!feat.geometry) return;
      const type = feat.geometry.type;
      const coords = feat.geometry.coordinates;

      // 提取所有多边形外环 (同时支持 Polygon 与 MultiPolygon 真实空间数据)
      const polygons = type === 'MultiPolygon' ? coords : (type === 'Polygon' ? [coords] : []);

      polygons.forEach(poly => {
        if (!poly || !poly.length) return;
        const outerRing = poly[0];
        if (outerRing.length < 3) return;

        this.ctx.beginPath();
        for (let idx = 0; idx < outerRing.length; idx++) {
          const pt = this.lonLatToScreen(outerRing[idx][0], outerRing[idx][1]);
          if (idx === 0) this.ctx.moveTo(pt.x, pt.y);
          else this.ctx.lineTo(pt.x, pt.y);
        }
        this.ctx.closePath();

        // 1. 柔和的流域宏观范围微光填充
        this.ctx.fillStyle = 'rgba(245, 158, 11, 0.035)';
        this.ctx.fill();

        // 2. 经典分水岭发光虚线 (金黄色与暗金色双重发光描边)
        this.ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
        this.ctx.lineWidth = 4.5;
        this.ctx.stroke();

        this.ctx.strokeStyle = '#FBBF24';
        this.ctx.lineWidth = 2.0;
        this.ctx.setLineDash([8, 5]);
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      });
    });
    this.ctx.restore();
  },

  drawIrrigationDistricts() {
    if (!this.geoData.irrigation || !this.geoData.irrigation.features || !this.geoData.irrigation.features.length) return;
    this.geoData.irrigation.features.forEach(feat => {
      const coords = feat.geometry.coordinates[0];
      this.ctx.beginPath();
      coords.forEach((c, idx) => {
        const pt = this.lonLatToScreen(c[0], c[1]);
        idx === 0 ? this.ctx.moveTo(pt.x, pt.y) : this.ctx.lineTo(pt.x, pt.y);
      });
      this.ctx.closePath();

      const isSelected = this.selectedFeature && this.selectedFeature.properties.id === feat.properties.id;
      this.ctx.fillStyle = isSelected ? 'rgba(16, 185, 129, 0.42)' : 'rgba(16, 185, 129, 0.2)';
      this.ctx.strokeStyle = isSelected ? '#34D399' : 'rgba(16, 185, 129, 0.7)';
      this.ctx.lineWidth = isSelected ? 2.5 : 1.4;
      this.ctx.fill();
      this.ctx.stroke();

      // 极简半透明标签
      const center = coords.reduce((acc, c) => [acc[0] + c[0], acc[1] + c[1]], [0, 0]);
      const centerScreen = this.lonLatToScreen(center[0] / coords.length, center[1] / coords.length);
      this.ctx.font = '600 11px Inter, sans-serif';
      this.ctx.textAlign = 'center';
      this.ctx.fillStyle = '#A7F3D0';
      this.ctx.shadowColor = 'rgba(0,0,0,0.8)';
      this.ctx.shadowBlur = 4;
      this.ctx.fillText(feat.properties.name.split(' ')[0], centerScreen.x, centerScreen.y);
      this.ctx.shadowBlur = 0;
    });
  },

  drawAralSeaShorelines() {
    if (!this.geoData.aralSea || !this.geoData.aralSea.features || !this.geoData.aralSea.features.length) return;
    this.geoData.aralSea.features.forEach(feat => {
      const p = feat.properties;
      const coords = feat.geometry.coordinates;

      const drawRing = (ring) => {
        this.ctx.beginPath();
        ring.forEach((c, idx) => {
          const pt = this.lonLatToScreen(c[0], c[1]);
          idx === 0 ? this.ctx.moveTo(pt.x, pt.y) : this.ctx.lineTo(pt.x, pt.y);
        });
        this.ctx.closePath();
      };

      if (feat.geometry.type === 'Polygon') drawRing(coords[0]);
      else coords.forEach(poly => drawRing(poly[0]));

      if (p.epoch === 1960) {
        this.ctx.setLineDash([4, 4]);
        this.ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        this.ctx.lineWidth = 1.4;
        this.ctx.stroke();
        this.ctx.setLineDash([]);
      } else if (p.epoch === 2025) {
        this.ctx.fillStyle = 'rgba(56, 189, 248, 0.5)';
        this.ctx.strokeStyle = '#38BDF8';
        this.ctx.lineWidth = 2.0;
        this.ctx.fill();
        this.ctx.stroke();
      }
    });
  },

  drawHydraulicNodes() {
    if (!this.geoData.nodes || !this.geoData.nodes.features || !this.geoData.nodes.features.length) return;
    this.geoData.nodes.features.forEach((feat, idx) => {
      const p = feat.properties;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      const isSelected = this.selectedFeature && this.selectedFeature.properties.id === p.id;

      let col = '#38BDF8';
      if (p.type === 'reservoir_dam') col = '#F59E0B';
      if (p.type === 'border_gauge') col = '#A855F7';
      if (p.type === 'ecological_dike') col = '#10B981';

      if (isSelected || p.type === 'reservoir_dam') {
        this.ctx.beginPath();
        this.ctx.arc(pt.x, pt.y, isSelected ? 14 : 9, 0, Math.PI * 2);
        this.ctx.fillStyle = col;
        this.ctx.globalAlpha = isSelected ? 0.45 : 0.22;
        this.ctx.fill();
        this.ctx.globalAlpha = 1.0;
      }

      this.ctx.beginPath();
      this.ctx.arc(pt.x, pt.y, isSelected ? 7 : 5, 0, Math.PI * 2);
      this.ctx.fillStyle = col;
      this.ctx.fill();
      this.ctx.strokeStyle = '#FFFFFF';
      this.ctx.lineWidth = 1.8;
      this.ctx.stroke();

      // 干净错开排布标签
      const labelY = (idx % 2 === 0) ? pt.y - 10 : pt.y + 16;
      this.ctx.font = '600 11px Inter, sans-serif';
      this.ctx.textAlign = 'center';
      this.ctx.fillStyle = '#FFFFFF';
      this.ctx.shadowColor = 'rgba(0,0,0,0.9)';
      this.ctx.shadowBlur = 4;
      this.ctx.fillText(p.name.split(' ')[0], pt.x, labelY);
      this.ctx.shadowBlur = 0;
    });
  },

  drawMinimalScaleBar() {
    const worldSize = 256 * Math.pow(2, this.zoomFloat);
    const pxPerDegreeLat = worldSize / 360;
    const pxPerKm = pxPerDegreeLat / 111.0;
    const km = this.zoomFloat > 7 ? 50 : (this.zoomFloat > 5 ? 150 : 300);
    const barWidth = pxPerKm * km;

    const x = this.width - barWidth - 24;
    const y = this.height - 18;

    this.ctx.beginPath();
    this.ctx.moveTo(x, y);
    this.ctx.lineTo(x + barWidth, y);
    this.ctx.lineWidth = 2;
    this.ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    this.ctx.stroke();

    this.ctx.font = '9px monospace';
    this.ctx.textAlign = 'center';
    this.ctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
    this.ctx.fillText(`${km} km`, x + barWidth / 2, y - 4);
    this.ctx.fillText(`${this.centerLon.toFixed(1)}°E, ${this.centerLat.toFixed(1)}°N`, x + barWidth / 2, y + 12);

    // 像元实时物理数值探测浮标 (悬停探查)
    if (this.hoverPixelValue) {
      this.ctx.save();
      this.ctx.textAlign = 'right';
      this.ctx.font = 'bold 10px monospace';
      this.ctx.fillStyle = '#38BDF8';
      this.ctx.shadowColor = 'rgba(0, 0, 0, 0.9)';
      this.ctx.shadowBlur = 4;
      this.ctx.fillText(`🔍 ${this.hoverPixelValue.name}: ${this.hoverPixelValue.value} ${this.hoverPixelValue.unit}`, x - 18, y - 3);
      this.ctx.font = '9px monospace';
      this.ctx.fillStyle = 'rgba(255, 255, 255, 0.7)';
      this.ctx.fillText(`坐标: ${this.hoverPixelValue.lon.toFixed(2)}°E, ${this.hoverPixelValue.lat.toFixed(2)}°N`, x - 18, y + 10);
      this.ctx.restore();
    }
  }
};
