/**
 * @file glacier_layer.js
 * @description 全球山地冰川编目矢量图层 (Natural Earth 10m Glaciated Areas, 1,885 处)
 * - 采用冰晶蓝半透明填充 + 冰川轮廓描边渲染，支持多边形点击拾取并弹出冰川档案信息卡
 */

function _pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < (xj - xi) * (py - yi) / ((yj - yi) || 1e-12) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

export const glacierLayerMethods = {
  /**
   * 绘制全球冰川多边形矢量图层
   */
  drawGlaciers() {
    if (!this.geoData.glaciers || !this.geoData.glaciers.features || !this.geoData.glaciers.features.length) {
      return;
    }
    if (this.glacierStyle && this.glacierStyle.visible === false) return;

    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedGlacier ? (this.selectedGlacier.properties?.id || null) : null;
    const vw = this.width;
    const vh = this.height;
    const st = this.glacierStyle || {};
    const fillCol = st.fillColor || '#BAE6FD';
    const fillOp = st.fillOpacity ?? 0.45;
    const strokeCol = st.strokeColor || '#38BDF8';
    const strokeW = Math.max(0.2, st.strokeWidth ?? 0.9);
    const minArea = Number(st.minAreaKm2 || 0);
    const fillRgba = typeof this.hexToRgba === 'function' ? this.hexToRgba(fillCol, fillOp) : 'rgba(186, 230, 253, 0.45)';
    const selRgba = typeof this.hexToRgba === 'function' ? this.hexToRgba(fillCol, Math.min(0.85, fillOp + 0.2)) : 'rgba(56, 189, 248, 0.55)';

    for (const feat of this.geoData.glaciers.features) {
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
      const p = feat.properties || {};
      // 跳过极地南极巨型冰盖（lat <= -60），专注山地与流域冰川
      const cent = p.centroid;
      if (cent && cent[1] <= -60) continue;
      if (minArea > 0 && (p.area_km2 || 0) < minArea) continue;

      const isSelected = selectedId && p.id === selectedId;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);

      ctx.beginPath();
      let hasVisible = false;
      for (const poly of polys) {
        for (const ring of poly) {
          if (!ring || ring.length < 3) continue;
          let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
          const pts = [];
          for (let i = 0; i < ring.length; i++) {
            const pt = this.lonLatToScreen(ring[i][0], ring[i][1]);
            pts.push(pt);
            if (pt.x < minX) minX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y > maxY) maxY = pt.y;
          }
          if (maxX < -20 || minX > vw + 20 || maxY < -20 || minY > vh + 20) continue;
          hasVisible = true;
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) {
            ctx.lineTo(pts[i].x, pts[i].y);
          }
          ctx.closePath();
        }
      }
      if (!hasVisible) continue;

      ctx.fillStyle = isSelected ? selRgba : fillRgba;
      ctx.fill('evenodd');
      ctx.strokeStyle = isSelected ? '#0284C7' : strokeCol;
      ctx.lineWidth = isSelected ? Math.max(2.0, strokeW + 0.8) : strokeW;
      ctx.stroke();
    }

    ctx.restore();
  },

  /**
   * 拾取鼠标点击所在的冰川多边形
   */
  pickGlacier(mx, my) {
    if (!this.geoData.glaciers || !this.geoData.glaciers.features) return null;
    if (this.glacierStyle && this.glacierStyle.visible === false) return null;
    const minArea = Number(this.glacierStyle?.minAreaKm2 || 0);
    const ll = this.screenToLonLat(mx, my);
    if (!ll) return null;
    const lon = ll.lon !== undefined ? ll.lon : ll[0];
    const lat = ll.lat !== undefined ? ll.lat : ll[1];
    if (lat <= -60) return null;

    for (const feat of this.geoData.glaciers.features) {
      const p = feat.properties || {};
      if (minArea > 0 && (p.area_km2 || 0) < minArea) continue;
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
      for (const poly of polys) {
        if (!poly || !poly[0]) continue;
        if (_pointInRing(lon, lat, poly[0])) {
          return feat;
        }
      }
    }
    return null;
  }
};
