/** * @file tile_dem_layer.js * @description 在线遥感瓦片并发缓存池、DEM 高程瓦片解析、自定义色带插值与山体阴影实时合成图层 */
export const tileDemLayerMethods = {
  fetchTileImage(z, x, y, urlTemplate, sourceTag, subdomains) {
    const key = `${z}_${x}_${y}_${sourceTag || this.tileMode}`;
    if (this.tileCache.has(key)) {
      return this.tileCache.get(key);
    }

    let url = urlTemplate.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    if (url.includes('{s}')) {
      const s = (subdomains && subdomains.length) ? subdomains[(x + y) % subdomains.length] : '1';
      url = url.replace('{s}', s);
    }

    const img = new Image();
    img.crossOrigin = 'Anonymous';
    img.src = url;

    const entry = { img, loaded: false };
    img.onload = () => {
      entry.loaded = true;
      this.requestRender();
    };
    img.onerror = () => {
      // 若本地缓存瓦片未命中且外部代理出错，自动回退至官方云端瓦片源
      const sourceObj = this.tileSources[sourceTag || this.tileMode];
      if (sourceObj && sourceObj.fallbackUrl && !img._fallbackTried) {
        img._fallbackTried = true;
        let fbUrl = sourceObj.fallbackUrl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
        img.src = fbUrl;
        return;
      }
      entry.loaded = false;
    };

    if (this.tileCache.size >= this.maxCacheSize) {
      const firstKey = this.tileCache.keys().next().value;
      this.tileCache.delete(firstKey);
    }

    this.tileCache.set(key, entry);
    return entry;
  },

  interpolateDemColor(t, presetName) {
    let stops = (this.demColormapConfig && Array.isArray(this.demColormapConfig.customStops) && this.demColormapConfig.customStops.length >= 2)
      ? this.demColormapConfig.customStops
      : (BasinDigitalMap.DEM_COLORMAP_PRESETS[presetName] || BasinDigitalMap.DEM_COLORMAP_PRESETS.terrain);

    if (t <= stops[0][0]) return stops[0][1];
    if (t >= stops[stops.length - 1][0]) return stops[stops.length - 1][1];

    for (let i = 0; i < stops.length - 1; i++) {
      const s0 = stops[i];
      const s1 = stops[i + 1];
      if (t >= s0[0] && t <= s1[0]) {
        const factor = (t - s0[0]) / (s1[0] - s0[0]);
        const r = Math.round(s0[1][0] + factor * (s1[1][0] - s0[1][0]));
        const g = Math.round(s0[1][1] + factor * (s1[1][1] - s0[1][1]));
        const b = Math.round(s0[1][2] + factor * (s1[1][2] - s0[1][2]));
        return [r, g, b];
      }
    }
    return stops[0][1];
  },

  getProcessedDEMTile(tileEntry, z, x, y) {
    if (!tileEntry || !tileEntry.loaded || !tileEntry.img) return null;

    const cfg = this.demColormapConfig;
    const stopsHash = (cfg.customStops && cfg.customStops.length)
      ? cfg.customStops.map(s => `${s[0].toFixed(2)}_${s[1].join(',')}`).join(';')
      : (cfg.preset || 'terrain');
    const cacheKey = `${z}_${x}_${y}_${stopsHash}_${cfg.minElev}_${cfg.maxElev}_${cfg.hillshade}_${cfg.hillshadeIntensity}_${cfg.invert}`;
    if (this.processedDemCache.has(cacheKey)) {
      return this.processedDemCache.get(cacheKey);
    }

    const offCanvas = document.createElement('canvas');
    offCanvas.width = 256;
    offCanvas.height = 256;
    const offCtx = offCanvas.getContext('2d');
    
    try {
      offCtx.drawImage(tileEntry.img, 0, 0, 256, 256);
      const imgData = offCtx.getImageData(0, 0, 256, 256);
      const data = imgData.data;
      const elevGrid = new Float32Array(256 * 256);

      // 1. 解码真实物理高程: elev = (R * 256 + G + B / 256) - 32768
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        elevGrid[p] = (data[i] * 256 + data[i + 1] + data[i + 2] / 256.0) - 32768;
      }

      const minE = cfg.minElev;
      const maxE = cfg.maxElev;
      const rangeE = Math.max(1, maxE - minE);
      const invert = !!cfg.invert;
      const useHillshade = !!cfg.hillshade;
      const hsIntensity = cfg.hillshadeIntensity !== undefined ? cfg.hillshadeIntensity : 0.65;
      const preset = cfg.preset || 'terrain';

      // 太阳方位角 315 度 (西北) 与高度角 45 度对应的光照向量
      const sunAzimuth = (315 * Math.PI) / 180;
      const sunZenith = ((90 - 45) * Math.PI) / 180;
      const cosZenith = Math.cos(sunZenith);
      const sinZenith = Math.sin(sunZenith);

      // 2. 逐像元执行色彩映射与立体阴影合成
      for (let py = 0; py < 256; py++) {
        const rowOffset = py * 256;
        for (let px = 0; px < 256; px++) {
          const pIdx = rowOffset + px;
          const elev = elevGrid[pIdx];

          // 归一化高程
          let t = (elev - minE) / rangeE;
          t = Math.max(0, Math.min(1, t));
          if (invert) t = 1 - t;

          // 调色板插值
          const [baseR, baseG, baseB] = this.interpolateDemColor(t, preset);

          // 立体山体阴影晕渲
          let shade = 1.0;
          if (useHillshade) {
            const x0 = px > 0 ? px - 1 : px;
            const x1 = px < 255 ? px + 1 : px;
            const y0 = py > 0 ? py - 1 : py;
            const y1 = py < 255 ? py + 1 : py;

            const dzdx = (elevGrid[rowOffset + x1] - elevGrid[rowOffset + x0]) / ((x1 - x0) || 1);
            const dzdy = (elevGrid[y1 * 256 + px] - elevGrid[y0 * 256 + px]) / ((y1 - y0) || 1);

            const slopeScale = 0.08;
            const slope = Math.atan(Math.sqrt(dzdx * dzdx + dzdy * dzdy) * slopeScale);
            const aspect = Math.atan2(dzdy, -dzdx);

            const hillVal = cosZenith * Math.cos(slope) + sinZenith * Math.sin(slope) * Math.cos(sunAzimuth - aspect);
            shade = Math.max(0.12, Math.min(1.4, hillVal * 1.25));
          }

          const outIdx = pIdx * 4;
          const finalFactor = useHillshade ? (1 - hsIntensity + hsIntensity * shade) : 1.0;
          data[outIdx] = Math.min(255, Math.round(baseR * finalFactor));
          data[outIdx + 1] = Math.min(255, Math.round(baseG * finalFactor));
          data[outIdx + 2] = Math.min(255, Math.round(baseB * finalFactor));
          data[outIdx + 3] = 255;
        }
      }

      offCtx.putImageData(imgData, 0, 0);

      if (this.processedDemCache.size >= this.maxProcessedDemCache) {
        const firstK = this.processedDemCache.keys().next().value;
        this.processedDemCache.delete(firstK);
      }
      this.processedDemCache.set(cacheKey, offCanvas);
      return offCanvas;
    } catch (err) {
      return tileEntry.img;
    }
  },

  updateDEMColormap(options) {
    if (!options) return;
    this.demColormapConfig = { ...this.demColormapConfig, ...options };
    this.processedDemCache.clear();
    this.requestRender();
  },

  getDEMColormapConfig() {
    return { ...this.demColormapConfig };
  },

  drawRealRemoteSensingTiles() {
    if (!this.layers.satellite) return;

    const z = Math.max(1, Math.min(18, Math.floor(this.zoomFloat)));
    const worldTiles = Math.pow(2, z);
    const tilePixels = 256;
    const worldSize = tilePixels * Math.pow(2, this.zoomFloat);
    const scaleFactor = Math.pow(2, this.zoomFloat - z);

    const centerWX = this.lonToWorldX(this.centerLon) * worldSize;
    const centerWY = this.latToWorldY(this.centerLat) * worldSize;

    const minWX = centerWX - this.width / 2;
    const maxWX = centerWX + this.width / 2;
    const minWY = centerWY - this.height / 2;
    const maxWY = centerWY + this.height / 2;

    const minTileX = Math.floor(minWX / (tilePixels * scaleFactor));
    const maxTileX = Math.floor(maxWX / (tilePixels * scaleFactor));
    const minTileY = Math.floor(minWY / (tilePixels * scaleFactor));
    const maxTileY = Math.floor(maxWY / (tilePixels * scaleFactor));

    const sourceObj = this.tileSources[this.tileMode] || this.tileSources.google_hybrid;
    const urlTemplate = sourceObj.url;
    const subdomains = sourceObj.subdomains;

    // 4.1 绘制主遥感/底图瓦片
    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= worldTiles) continue;
        const normTX = ((tx % worldTiles) + worldTiles) % worldTiles;

        const tileEntry = this.fetchTileImage(z, normTX, ty, urlTemplate, this.tileMode, subdomains);

        const screenX = this.width / 2 + (tx * tilePixels * scaleFactor - centerWX);
        const screenY = this.height / 2 + (ty * tilePixels * scaleFactor - centerWY);
        const renderSize = tilePixels * scaleFactor;

        if (tileEntry && tileEntry.loaded) {
          if (sourceObj.isCustomDem) {
            const procTile = this.getProcessedDEMTile(tileEntry, z, normTX, ty);
            if (procTile) {
              const oldAlpha = this.ctx.globalAlpha;
              if (this.demColormapConfig && this.demColormapConfig.opacity !== undefined) {
                this.ctx.globalAlpha = oldAlpha * this.demColormapConfig.opacity;
              }
              this.ctx.drawImage(procTile, screenX, screenY, renderSize + 0.6, renderSize + 0.6);
              this.ctx.globalAlpha = oldAlpha;
            }
          } else {
            this.ctx.drawImage(tileEntry.img, screenX, screenY, renderSize + 0.6, renderSize + 0.6);
          }
        } else {
          // 优雅占位渐变背景
          this.ctx.fillStyle = '#101B2E';
          this.ctx.fillRect(screenX, screenY, renderSize, renderSize);
        }
      }
    }

    // 4.2 叠加水系地名与国界注记切片 (若当前底图配置了 overlay 或用户手动开启增强注记)
    const overlayUrl = sourceObj.overlayUrl || (this.showAnnotationOverlay ? 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}' : null);

    if (overlayUrl) {
      for (let tx = minTileX; tx <= maxTileX; tx++) {
        for (let ty = minTileY; ty <= maxTileY; ty++) {
          if (ty < 0 || ty >= worldTiles) continue;
          const normTX = ((tx % worldTiles) + worldTiles) % worldTiles;

          const annoEntry = this.fetchTileImage(z, normTX, ty, overlayUrl, 'anno_' + this.tileMode);

          const screenX = this.width / 2 + (tx * tilePixels * scaleFactor - centerWX);
          const screenY = this.height / 2 + (ty * tilePixels * scaleFactor - centerWY);
          const renderSize = tilePixels * scaleFactor;

          if (annoEntry && annoEntry.loaded) {
            this.ctx.drawImage(annoEntry.img, screenX, screenY, renderSize + 0.6, renderSize + 0.6);
          }
        }
      }
    }
  },

  setBaseMapMode(mode) {
    if (mode === 'satellite') mode = 'google_hybrid';
    if (mode === 'terrain') mode = 'esri_topo';
    if (!this.tileSources[mode]) mode = 'google_hybrid';
    this.tileMode = mode;
    this.requestRender();
  },

  setAnnotationOverlay(enabled) {
    this.showAnnotationOverlay = !!enabled;
    this.requestRender();
  }
};
