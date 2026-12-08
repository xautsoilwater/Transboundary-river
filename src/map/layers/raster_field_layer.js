/** * @file raster_field_layer.js * @description 物理遥感与 UN FAO 16-bit 无损编码全球网格渲染、离屏实时重着色与悬停像元探针图层 */

export const FAO_COLOR_PALETTES = {
  greens: {
    id: 'greens',
    name: '灌区翠绿',
    stops: [[0.0, [217, 249, 157]], [0.30, [74, 222, 128]], [0.65, [22, 163, 74]], [1.0, [20, 83, 45]]],
    gradient_css: 'linear-gradient(to right, #d9f99d, #4ade80, #16a34a, #14532d)'
  },
  blues_gw: {
    id: 'blues_gw',
    name: '地下水湖蓝',
    stops: [[0.0, [186, 230, 253]], [0.35, [56, 189, 248]], [0.70, [37, 99, 235]], [1.0, [67, 56, 202]]],
    gradient_css: 'linear-gradient(to right, #bae6fd, #38bdf8, #2563eb, #4338ca)'
  },
  ylgnbu: {
    id: 'ylgnbu',
    name: '水文蓝绿 (YlGnBu)',
    stops: [[0.0, [255, 255, 204]], [0.25, [161, 218, 180]], [0.50, [65, 182, 196]], [0.75, [44, 127, 184]], [1.0, [37, 52, 148]]],
    gradient_css: 'linear-gradient(to right, #ffffcc, #a1dab4, #41b6c4, #2c7fb8, #253494)'
  },
  ylorrd: {
    id: 'ylorrd',
    name: '热力红橙 (YlOrRd)',
    stops: [[0.0, [255, 255, 178]], [0.30, [254, 204, 92]], [0.60, [253, 141, 60]], [0.85, [240, 59, 32]], [1.0, [189, 0, 38]]],
    gradient_css: 'linear-gradient(to right, #ffffb2, #fecc5c, #fd8d3c, #f03b20, #bd0026)'
  },
  precip: {
    id: 'precip',
    name: '降水蓝紫 (GnBu)',
    stops: [[0.0, [239, 243, 255]], [0.25, [189, 215, 231]], [0.50, [107, 174, 214]], [0.75, [49, 130, 189]], [1.0, [67, 56, 202]]],
    gradient_css: 'linear-gradient(to right, #eff3ff, #bdd7e7, #6baed6, #3182bd, #4338ca)'
  },
  aridity: {
    id: 'aridity',
    name: '干旱-湿润过渡',
    stops: [[0.0, [153, 27, 27]], [0.20, [234, 88, 12]], [0.45, [250, 204, 21]], [0.75, [14, 165, 233]], [1.0, [3, 105, 161]]],
    gradient_css: 'linear-gradient(to right, #991b1b, #ea580c, #facc15, #0ea5e9, #0369a1)'
  },
  spectral: {
    id: 'spectral',
    name: '冷暖光谱 (Spectral)',
    stops: [[0.0, [43, 131, 186]], [0.25, [171, 221, 164]], [0.50, [255, 255, 191]], [0.75, [253, 174, 97]], [1.0, [215, 25, 28]]],
    gradient_css: 'linear-gradient(to right, #2b83ba, #abdda4, #ffffbf, #fdae61, #d7191c)'
  },
  viridis: {
    id: 'viridis',
    name: '学术 Viridis',
    stops: [[0.0, [68, 1, 84]], [0.25, [59, 82, 139]], [0.50, [33, 145, 140]], [0.75, [94, 201, 98]], [1.0, [253, 231, 37]]],
    gradient_css: 'linear-gradient(to right, #440154, #3b528b, #21918c, #5ec962, #fde725)'
  },
  rdbu: {
    id: 'rdbu',
    name: '盈亏红蓝 (RdBu)',
    stops: [[0.0, [185, 28, 28]], [0.25, [252, 165, 165]], [0.50, [248, 250, 252]], [0.75, [125, 211, 252]], [1.0, [29, 78, 216]]],
    gradient_css: 'linear-gradient(to right, #b91c1c, #fca5a5, #f8fafc, #7dd3fc, #1d4ed8)'
  }
};

export function isCatalogRasterKey(key) {
  return Boolean(key && (key.startsWith('fao_') || key.startsWith('ca_') || key.startsWith('global_')));
}

if (typeof window !== 'undefined') {
  window.FAO_COLOR_PALETTES = FAO_COLOR_PALETTES;
}

function buildPaletteLut256(paletteId, invert = false) {
  const pal = FAO_COLOR_PALETTES[paletteId] || FAO_COLOR_PALETTES.viridis;
  const stops = pal.stops;
  const lut = new Uint8ClampedArray(256 * 4);
  for (let i = 0; i < 256; i++) {
    let t = i / 255;
    if (invert) t = 1.0 - t;
    let r = stops[0][1][0], g = stops[0][1][1], b = stops[0][1][2];
    for (let s = 0; s < stops.length - 1; s++) {
      const [t0, c0] = stops[s];
      const [t1, c1] = stops[s + 1];
      if (t >= t0 && t <= t1) {
        const f = (t - t0) / (t1 - t0 || 1);
        r = Math.round(c0[0] + f * (c1[0] - c0[0]));
        g = Math.round(c0[1] + f * (c1[1] - c0[1]));
        b = Math.round(c0[2] + f * (c1[2] - c0[2]));
        break;
      }
    }
    const idx = i * 4;
    lut[idx] = r;
    lut[idx + 1] = g;
    lut[idx + 2] = b;
    lut[idx + 3] = 235;
  }
  return lut;
}

export function getPaletteGradientCss(paletteId, invert = false) {
  const pal = FAO_COLOR_PALETTES[paletteId] || FAO_COLOR_PALETTES.viridis;
  const stops = pal.stops.map(([t, rgb]) => ({
    t: invert ? 1 - t : t,
    rgb
  })).sort((a, b) => a.t - b.t);
  const parts = stops.map(s => `rgb(${s.rgb[0]},${s.rgb[1]},${s.rgb[2]}) ${Math.round(s.t * 100)}%`);
  return `linear-gradient(to right, ${parts.join(', ')})`;
}

if (typeof window !== 'undefined') {
  window.getFaoPaletteGradientCss = getPaletteGradientCss;
}

export const rasterFieldLayerMethods = {
  loadFaoRasterCatalog() {
    if (this.faoRasterCatalog) return Promise.resolve(this.faoRasterCatalog);
    if (this.faoCatalogPromise) return this.faoCatalogPromise;

    this.faoCatalogPromise = fetch('data/fao_grids/catalog.json?v=20261207_v30', { credentials: 'same-origin', cache: 'no-store' })
      .then(resp => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.json();
      })
      .then(cat => {
        this.faoRasterCatalog = cat;
        if (isCatalogRasterKey(this.activeRaster)) {
          this.ensureFaoRasterLoaded(this.activeRaster);
          if (typeof window.updateLegendWidget === 'function') {
            window.updateLegendWidget(this.activeRaster);
          }
        }
        if (typeof window.refreshAllDomainRasterPanels === 'function') {
          window.refreshAllDomainRasterPanels();
        }
        return cat;
      })
      .catch(err => {
        console.warn('[WEFE] 加载 FAO 网格目录失败:', err);
        this.faoCatalogPromise = null;
        return null;
      });

    return this.faoCatalogPromise;
  },

  getFaoLayerStyle(fieldKey) {
    const meta = this.faoRasterCatalog?.layers?.[fieldKey];
    const def = meta?.default_style || {
      palette_id: 'viridis',
      min: meta?.range?.[0] ?? 0,
      max: meta?.range?.[1] ?? 100,
      filter_min: null,
      invert: false,
      smooth: true,
      opacity: this.rasterOpacity ?? 0.72
    };
    const custom = (this.faoLayerStyles && this.faoLayerStyles[fieldKey]) || {};
    return {
      palette_id: custom.palette_id || def.palette_id,
      min: custom.min !== undefined ? Number(custom.min) : Number(def.min),
      max: custom.max !== undefined ? Number(custom.max) : Number(def.max),
      filter_min: custom.filter_min !== undefined ? custom.filter_min : def.filter_min,
      invert: custom.invert !== undefined ? !!custom.invert : !!def.invert,
      smooth: custom.smooth !== undefined ? !!custom.smooth : (def.smooth !== false),
      opacity: custom.opacity !== undefined ? Number(custom.opacity) : (this.rasterOpacity ?? def.opacity ?? 0.72)
    };
  },

  updateFaoLayerStyle(fieldKey, patch = {}, skipSave = false) {
    if (!isCatalogRasterKey(fieldKey)) return;
    if (!this.faoLayerStyles) this.faoLayerStyles = {};
    const cur = this.getFaoLayerStyle(fieldKey);
    const next = { ...cur, ...patch };
    if (isNaN(next.min)) next.min = cur.min;
    if (isNaN(next.max)) next.max = cur.max;
    if (next.max <= next.min) next.max = next.min + 1e-3;
    if (next.opacity !== undefined) {
      next.opacity = Math.max(0.1, Math.min(1.0, Number(next.opacity)));
      this.rasterOpacity = next.opacity;
    }
    this.faoLayerStyles[fieldKey] = next;

    this.rebuildFaoColoredCanvas(fieldKey);
    if (typeof window.updateLegendWidget === 'function' && this.activeRaster === fieldKey) {
      window.updateLegendWidget(fieldKey);
    }
    if (!skipSave) {
      try {
        localStorage.setItem('wefe_fao_layer_styles', JSON.stringify(this.faoLayerStyles));
      } catch (e) {}
      window.WEFEUserStateSync?.scheduleSave({
        faoLayerStyles: this.faoLayerStyles,
        ui: { rasterOpacity: this.rasterOpacity }
      });
    }
    this.requestRender();
  },

  resetFaoLayerStyle(fieldKey) {
    if (!fieldKey || !this.faoLayerStyles) return;
    delete this.faoLayerStyles[fieldKey];
    const defStyle = this.getFaoLayerStyle(fieldKey);
    this.rasterOpacity = defStyle.opacity ?? 0.72;
    this.rebuildFaoColoredCanvas(fieldKey);
    if (typeof window.updateLegendWidget === 'function' && this.activeRaster === fieldKey) {
      window.updateLegendWidget(fieldKey);
    }
    if (typeof window.refreshAllDomainRasterPanels === 'function') {
      window.refreshAllDomainRasterPanels();
    }
    try {
      localStorage.setItem('wefe_fao_layer_styles', JSON.stringify(this.faoLayerStyles));
    } catch (e) {}
    window.WEFEUserStateSync?.scheduleSave({
      faoLayerStyles: this.faoLayerStyles,
      ui: { rasterOpacity: this.rasterOpacity }
    });
    this.requestRender();
  },

  ensureFaoRasterLoaded(fieldKey) {
    if (!isCatalogRasterKey(fieldKey)) return;
    if (!this.faoRasterCatalog) {
      this.loadFaoRasterCatalog();
      return;
    }
    const meta = this.faoRasterCatalog.layers ? this.faoRasterCatalog.layers[fieldKey] : null;
    if (!meta) return;

    if (!this.faoRawCache.has(fieldKey) && meta.raw_png_url) {
      const entry = { loaded: false, loading: true, width: 0, height: 0, codes: null, encMin: 0, encMax: 100 };
      this.faoRawCache.set(fieldKey, entry);

      fetch(meta.raw_png_url, { credentials: 'same-origin', cache: 'no-cache' })
        .then(resp => {
          const ct = resp.headers.get('content-type') || '';
          if (!resp.ok || !ct.startsWith('image/')) {
            throw new Error(`HTTP ${resp.status} (${ct})`);
          }
          return resp.blob();
        })
        .then(blob => {
          const objUrl = URL.createObjectURL(blob);
          return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => {
              URL.revokeObjectURL(objUrl);
              resolve(img);
            };
            img.onerror = e => {
              URL.revokeObjectURL(objUrl);
              reject(e);
            };
            img.src = objUrl;
          });
        })
        .then(img => {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          const tmpCanvas = document.createElement('canvas');
          tmpCanvas.width = w;
          tmpCanvas.height = h;
          const tctx = tmpCanvas.getContext('2d', { willReadFrequently: true });
          tctx.drawImage(img, 0, 0);
          const pixels = tctx.getImageData(0, 0, w, h).data;
          const codes = new Uint16Array(w * h);
          for (let i = 0, p = 0; i < codes.length; i++, p += 4) {
            // RGB 16-bit 无损解码: code = (R << 8) | G, 0 表示 NoData
            codes[i] = (pixels[p] << 8) | pixels[p + 1];
          }
          const encRange = meta.encode_range || [0.0, 100.0];
          entry.loaded = true;
          entry.loading = false;
          entry.width = w;
          entry.height = h;
          entry.codes = codes;
          entry.encMin = Number(encRange[0]);
          entry.encMax = Number(encRange[1]);

          this.rebuildFaoColoredCanvas(fieldKey);
          if (typeof window.refreshAllDomainRasterPanels === 'function') {
            window.refreshAllDomainRasterPanels();
          }
          this.requestRender();
        })
        .catch(err => {
          console.warn(`[WEFE] 16-bit 编码底图加载/解析失败 (${fieldKey}):`, err);
          this.faoRawCache.delete(fieldKey);
          if (typeof window.showToast === 'function') {
            window.showToast(`栅格数据加载失败 (${fieldKey}): ${err.message || err}`, 'error');
          }
        });
    }
  },

  rebuildFaoColoredCanvas(fieldKey) {
    const raw = this.faoRawCache.get(fieldKey);
    if (!raw || !raw.loaded || !raw.codes) return null;

    const style = this.getFaoLayerStyle(fieldKey);
    const filterNum = (style.filter_min !== null && style.filter_min !== '' && !isNaN(style.filter_min))
      ? Number(style.filter_min)
      : null;
    const sig = `${style.palette_id}|${style.min}|${style.max}|${filterNum}|${style.invert}`;

    const existing = this.faoRenderedCache.get(fieldKey);
    if (existing && existing.sig === sig && existing.canvas) {
      return existing.canvas;
    }

    const w = raw.width;
    const h = raw.height;
    const canvas = (existing && existing.canvas) ? existing.canvas : document.createElement('canvas');
    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;
    const ctx = canvas.getContext('2d');
    const imgData = ctx.createImageData(w, h);
    const out = imgData.data;

    const lut = buildPaletteLut256(style.palette_id, style.invert);
    const codes = raw.codes;
    const encMin = raw.encMin;
    const encSpan = raw.encMax - raw.encMin;
    const dispMin = style.min;
    const dispSpan = (style.max - style.min) || 1.0;

    for (let i = 0; i < codes.length; i++) {
      const code = codes[i];
      if (code === 0) continue; // NoData 保持透明
      const val = encMin + ((code - 1) / 65534) * encSpan;
      if (filterNum !== null && val <= filterNum) continue;

      let t = (val - dispMin) / dispSpan;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const bIdx = ((t * 255) | 0) << 2;
      const oIdx = i << 2;
      out[oIdx] = lut[bIdx];
      out[oIdx + 1] = lut[bIdx + 1];
      out[oIdx + 2] = lut[bIdx + 2];
      out[oIdx + 3] = lut[bIdx + 3];
    }

    ctx.putImageData(imgData, 0, 0);
    this.faoRenderedCache.set(fieldKey, { sig, canvas });
    return canvas;
  },

  drawRasterField() {
    if (!this.activeRaster || this.activeRaster === 'none') return;

    // 优先处理 16-bit 无损解码 + 离屏实时重着色的 UN FAO / 中亚专题权威网格
    if (isCatalogRasterKey(this.activeRaster)) {
      this.ensureFaoRasterLoaded(this.activeRaster);
      let rendered = this.faoRenderedCache.get(this.activeRaster);
      if (!rendered || !rendered.canvas) {
        const rebuilt = this.rebuildFaoColoredCanvas(this.activeRaster);
        if (rebuilt) rendered = this.faoRenderedCache.get(this.activeRaster);
      }
      const layerMeta = this.faoRasterCatalog?.layers?.[this.activeRaster];
      const b = layerMeta?.bounds || this.faoRasterCatalog?.bounds;
      if (rendered && rendered.canvas && b) {
        const style = this.getFaoLayerStyle(this.activeRaster);
        const pNW = this.lonLatToScreen(b.lon_min, b.lat_max);
        const pSE = this.lonLatToScreen(b.lon_max, b.lat_min);
        const x = Math.min(pNW.x, pSE.x);
        const y = Math.min(pNW.y, pSE.y);
        const w = Math.abs(pSE.x - pNW.x);
        const h = Math.abs(pSE.y - pNW.y);
        if (w > 0 && h > 0) {
          this.ctx.save();
          this.ctx.globalAlpha = Math.max(0.1, Math.min(1.0, style.opacity ?? this.rasterOpacity ?? 0.72));
          this.ctx.imageSmoothingEnabled = style.smooth !== false;
          const worldSize = 256 * Math.pow(2, this.zoomFloat || 6);
          for (const dx of [-worldSize, 0, worldSize]) {
            const rx = x + dx;
            if (rx + w >= 0 && rx <= this.width) {
              this.ctx.drawImage(rendered.canvas, rx, y, w, h);
            }
          }
          this.ctx.restore();
        }
      }
      return;
    }

    if (!window.BASIN_RASTER_FIELDS) return;
    const meta = window.BASIN_RASTER_FIELDS;
    const fieldObj = meta.fields ? meta.fields[this.activeRaster] : null;
    if (!fieldObj || !fieldObj.data) return;

    const bounds = meta.bounds;
    const nLat = bounds.n_lat;
    const nLon = bounds.n_lon;
    const dLon = (bounds.lon_max - bounds.lon_min) / (nLon - 1);
    const dLat = (bounds.lat_max - bounds.lat_min) / (nLat - 1);

    const isDiscrete = !!fieldObj.is_discrete;
    const minVal = fieldObj.range ? fieldObj.range[0] : 0;
    const maxVal = fieldObj.range ? fieldObj.range[1] : 100;
    const colormap = fieldObj.colormap || 'viridis';

    this.ctx.save();
    this.ctx.globalAlpha = Math.max(0.1, Math.min(1.0, this.rasterOpacity || 0.65));

    for (let r = 0; r < nLat; r++) {
      const latNorth = bounds.lat_max - r * dLat;
      const latSouth = latNorth - dLat;

      for (let c = 0; c < nLon; c++) {
        const val = fieldObj.data[r] ? fieldObj.data[r][c] : null;
        if (val === null || val === undefined || isNaN(val)) continue;

        const lonWest = bounds.lon_min + c * dLon;
        const lonEast = lonWest + dLon;

        const pNW = this.lonLatToScreen(lonWest, latNorth);
        const pSE = this.lonLatToScreen(lonEast, latSouth);

        const x = Math.min(pNW.x, pSE.x);
        const y = Math.min(pNW.y, pSE.y);
        const w = Math.abs(pSE.x - pNW.x) + 0.6;
        const h = Math.abs(pSE.y - pNW.y) + 0.6;

        if (x + w < 0 || x > this.width || y + h < 0 || y > this.height) continue;

        if (isDiscrete && fieldObj.categories && fieldObj.categories[val]) {
          this.ctx.fillStyle = fieldObj.categories[val].color;
        } else {
          const rgb = this.getColormapColor(val, minVal, maxVal, colormap);
          if (!rgb) continue;
          this.ctx.fillStyle = `rgb(${rgb[0]}, ${rgb[1]}, ${rgb[2]})`;
        }

        this.ctx.fillRect(x, y, w, h);
      }
    }

    this.ctx.restore();
  },

  getColormapColor(val, min, max, colormap) {
    if (val === null || val === undefined || isNaN(val)) return null;
    let t = (val - min) / (max - min || 1);
    t = Math.max(0, Math.min(1, t));

    if (colormap === 'terrain') {
      if (t < 0.12) return [84, 180, 95];
      if (t < 0.30) return [190, 225, 140];
      if (t < 0.50) return [245, 215, 120];
      if (t < 0.72) return [205, 130, 65];
      if (t < 0.88) return [135, 75, 20];
      return [245, 248, 250];
    } else if (colormap === 'blues') {
      return [Math.round(240 - t * 220), Math.round(248 - t * 140), Math.round(255 - t * 30)];
    } else if (colormap === 'coolwarm') {
      if (t < 0.5) {
        const f = t / 0.5;
        return [Math.round(59 + f * 180), Math.round(76 + f * 160), Math.round(192 + f * 45)];
      }
      const f = (t - 0.5) / 0.5;
      return [Math.round(239 - f * 30), Math.round(236 - f * 170), Math.round(237 - f * 180)];
    } else if (colormap === 'plasma') {
      return [Math.round(13 + t * 240), Math.round(8 + t * 180), Math.round(135 - t * 100)];
    } else if (colormap === 'ylgnbu') {
      return [Math.round(255 - t * 245), Math.round(255 - t * 150), Math.round(204 + t * 30)];
    } else if (colormap === 'spectral') {
      if (t < 0.5) {
        const f = t / 0.5;
        return [Math.round(43 + f * 210), Math.round(131 + f * 100), Math.round(186 - f * 130)];
      }
      const f = (t - 0.5) / 0.5;
      return [Math.round(253 - f * 38), Math.round(231 - f * 206), Math.round(56 - f * 28)];
    } else {
      return [Math.round(68 + t * 185), Math.round(1 + t * 230), Math.round(84 - t * 47)];
    }
  },

  getPixelValueAt(lon, lat) {
    if (!this.activeRaster || this.activeRaster === 'none') return null;

    // 从内存中 2160x1290 16-bit 无损编码像素直接反算精确物理值，画面与探针 100% 一致
    if (isCatalogRasterKey(this.activeRaster)) {
      const raw = this.faoRawCache.get(this.activeRaster);
      const layerMeta = this.faoRasterCatalog?.layers?.[this.activeRaster];
      const b = layerMeta?.bounds || this.faoRasterCatalog?.bounds;
      if (!raw || !raw.loaded || !raw.codes || !b) return null;

      const normLon = ((lon + 180) % 360 + 360) % 360 - 180;
      if (normLon < b.lon_min || normLon > b.lon_max || lat < b.lat_min || lat > b.lat_max) return null;

      const wx = this.lonToWorldX(normLon);
      const wx0 = this.lonToWorldX(b.lon_min);
      const wx1 = this.lonToWorldX(b.lon_max);
      const wy = this.latToWorldY(lat);
      const wy0 = this.latToWorldY(b.lat_max);
      const wy1 = this.latToWorldY(b.lat_min);

      const c = Math.max(0, Math.min(raw.width - 1, Math.floor(((wx - wx0) / (wx1 - wx0 || 1)) * raw.width)));
      const r = Math.max(0, Math.min(raw.height - 1, Math.floor(((wy - wy0) / (wy1 - wy0 || 1)) * raw.height)));
      const code = raw.codes[r * raw.width + c];
      if (code === 0) return null;

      const valRaw = raw.encMin + ((code - 1) / 65534) * (raw.encMax - raw.encMin);
      const dec = layerMeta?.decimals !== undefined ? Number(layerMeta.decimals) : 1;
      const valFmt = Number(valRaw.toFixed(dec));

      return {
        name: layerMeta?.short_name || layerMeta?.name || this.activeRaster,
        value: valFmt,
        unit: layerMeta?.unit || ''
      };
    }

    if (!window.BASIN_RASTER_FIELDS) return null;
    const meta = window.BASIN_RASTER_FIELDS;
    const fieldObj = meta.fields ? meta.fields[this.activeRaster] : null;
    if (!fieldObj || !fieldObj.data) return null;

    const b = meta.bounds;
    if (lon < b.lon_min || lon > b.lon_max || lat < b.lat_min || lat > b.lat_max) return null;

    const dLon = (b.lon_max - b.lon_min) / (b.n_lon - 1);
    const dLat = (b.lat_max - b.lat_min) / (b.n_lat - 1);
    const c = Math.round((lon - b.lon_min) / dLon);
    const r = Math.round((b.lat_max - lat) / dLat);

    if (r < 0 || r >= b.n_lat || c < 0 || c >= b.n_lon) return null;

    const val = fieldObj.data[r] ? fieldObj.data[r][c] : null;
    if (val === null || val === undefined || isNaN(val)) return null;

    if (fieldObj.is_discrete && fieldObj.categories && fieldObj.categories[val]) {
      return { name: fieldObj.name, value: fieldObj.categories[val].label, unit: '' };
    }

    return { name: fieldObj.name, value: val, unit: fieldObj.unit || '' };
  }
};
