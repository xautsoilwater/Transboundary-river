/**
 * @file seismic_playa_layer.js
 * @description USGS 全球 M4.5+ 地震活动图层 (503 条) 与 Natural Earth 干盐湖/盐沼矢量图层 (73 处)
 */

function drawEarthquakeSymbol(ctx, x, y, mag, isSelected) {
  ctx.save();
  ctx.translate(x, y);

  const isStrong = mag >= 6.0;
  const isMid = mag >= 5.0;
  const baseR = isStrong ? 10.5 : (isMid ? 7.8 : 5.8);
  const strokeCol = isSelected ? '#0284C7' : (isStrong ? '#DC2626' : (isMid ? '#EA580C' : '#F59E0B'));

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, baseR + 5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.22)';
    ctx.fill();
  }

  // 外围震波虚线环
  ctx.beginPath();
  ctx.arc(0, 0, baseR, 0, Math.PI * 2);
  ctx.strokeStyle = strokeCol;
  ctx.lineWidth = isSelected ? 1.8 : 1.15;
  ctx.stroke();

  // 内核震中圆点
  ctx.beginPath();
  ctx.arc(0, 0, isStrong ? 4.2 : 3.0, 0, Math.PI * 2);
  ctx.fillStyle = strokeCol;
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.restore();
}

export const seismicPlayaLayerMethods = {
  /**
   * 绘制干盐湖与盐沼多边形
   */
  drawPlayas() {
    if (!this.geoData.playas || !this.geoData.playas.features || !this.geoData.playas.features.length) return;
    const ctx = this.ctx;
    ctx.save();
    const vw = this.width;
    const vh = this.height;

    for (const feat of this.geoData.playas.features) {
      const geom = feat.geometry;
      if (!geom || !geom.coordinates) continue;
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
      ctx.fillStyle = 'rgba(254, 243, 199, 0.45)';
      ctx.fill('evenodd');
      ctx.setLineDash([3, 2]);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 0.85;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    ctx.restore();
  },

  /**
   * 绘制 USGS M4.5+ 地震活动点位
   */
  drawEarthquakes() {
    if (!this.geoData.earthquakes || !this.geoData.earthquakes.features || !this.geoData.earthquakes.features.length) return;
    const ctx = this.ctx;
    ctx.save();
    const selectedId = this.selectedEarthquake ? (this.selectedEarthquake.properties?.id || null) : null;
    for (const feat of this.geoData.earthquakes.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) continue;
      const p = feat.properties || {};
      drawEarthquakeSymbol(ctx, pt.x, pt.y, Number(p.mag || 4.5), !!(selectedId && p.id === selectedId));
    }
    ctx.restore();
  },

  /**
   * 拾取点击位置附近 14px 内的地震震中
   */
  pickEarthquake(mx, my, tolerance = 14) {
    if (!this.geoData.earthquakes || !this.geoData.earthquakes.features) return null;
    let best = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.earthquakes.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      const d = Math.hypot(mx - pt.x, my - pt.y);
      if (d <= bestDist) {
        bestDist = d;
        best = feat;
      }
    }
    return best;
  }
};
