/**
 * @file asia_glwd_layer.js
 * @description WWF GLWD Level 1 亚洲湖泊、水库与重要湿地矢量图层 (988 处)
 */

function _pointInRingGlwd(px, py, ring) {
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

export const asiaGlwdLayerMethods = {
  /**
   * 绘制亚洲 GLWD 湖泊、水库与湿地多边形
   */
  drawAsiaGlwd() {
    if (!this.geoData.asiaGlwd || !this.geoData.asiaGlwd.features || !this.geoData.asiaGlwd.features.length) return;
    const ctx = this.ctx;
    ctx.save();
    const selectedId = this.selectedGlwd ? (this.selectedGlwd.properties?.id || null) : null;
    const vw = this.width;
    const vh = this.height;

    for (const feat of this.geoData.asiaGlwd.features) {
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
      const p = feat.properties || {};
      const isSelected = selectedId && p.id === selectedId;
      const isWetland = p.type_en && !['Lake', 'Reservoir', 'River'].includes(p.type_en);
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);

      ctx.beginPath();
      let visible = false;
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
          visible = true;
          ctx.moveTo(pts[0].x, pts[0].y);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
          ctx.closePath();
        }
      }
      if (!visible) continue;

      if (isWetland) {
        ctx.fillStyle = isSelected ? 'rgba(16, 185, 129, 0.55)' : 'rgba(52, 211, 153, 0.34)';
        ctx.strokeStyle = isSelected ? '#047857' : '#10B981';
      } else {
        ctx.fillStyle = isSelected ? 'rgba(14, 165, 233, 0.45)' : 'rgba(56, 189, 248, 0.16)';
        ctx.strokeStyle = isSelected ? '#0369A1' : 'rgba(2, 132, 199, 0.55)';
      }
      ctx.fill('evenodd');
      ctx.lineWidth = isSelected ? 2.0 : 0.85;
      ctx.stroke();
    }

    ctx.restore();
  },

  /**
   * 拾取点击所在的亚洲 GLWD 湿地或大型水体
   */
  pickAsiaGlwd(mx, my) {
    if (!this.geoData.asiaGlwd || !this.geoData.asiaGlwd.features) return null;
    const ll = this.screenToLonLat(mx, my);
    if (!ll) return null;
    const lon = ll.lon !== undefined ? ll.lon : ll[0];
    const lat = ll.lat !== undefined ? ll.lat : ll[1];
    // 优先命中面积更小的内嵌水体/湿地
    let best = null;
    let bestArea = Infinity;
    for (const feat of this.geoData.asiaGlwd.features) {
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
      const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
      for (const poly of polys) {
        if (!poly || !poly[0]) continue;
        if (_pointInRingGlwd(lon, lat, poly[0])) {
          const area = Number(feat.properties?.area_km2 || 1e9);
          if (area < bestArea) {
            bestArea = area;
            best = feat;
          }
          break;
        }
      }
    }
    return best;
  }
};
