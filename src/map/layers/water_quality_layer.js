/**
 * @file water_quality_layer.js
 * @description 淡水质量监测站点矢量图层 (US EPA / USGS Water Quality Portal, 457 座站点)
 * - 采用白底青绿细边圆圈 + 内部水质水滴符号；含实测指标站点略大高亮
 */

function drawWaterQualitySymbol(ctx, x, y, scale, hasMeasured, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 10.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(13, 148, 136, 0.28)';
    ctx.fill();
  }

  // 紧凑型纯水滴标志（无外圆圈）
  ctx.beginPath();
  ctx.moveTo(0, -4.6);
  ctx.bezierCurveTo(3.0, -1.0, 3.4, 1.4, 3.1, 2.5);
  ctx.arc(0, 1.8, 3.1, 0.25, Math.PI - 0.25);
  ctx.bezierCurveTo(-3.4, 1.4, -3.0, -1.0, 0, -4.6);
  ctx.closePath();
  ctx.fillStyle = isSelected ? '#0284C7' : (hasMeasured ? '#0D9488' : '#2DD4BF');
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = isSelected ? 1.2 : 0.85;
  ctx.stroke();

  ctx.restore();
}

function _isWqVisibleAtZoom(p, zoom, isSelected) {
  if (isSelected) return true;
  const cnt = Number(p.sample_count || 0);
  const isWqp = typeof p.id === 'string' && (!p.id.startsWith('GLORICH_') || p.id.startsWith('CNEMC_'));
  if (isWqp) return true;
  if (zoom < 3.6) return cnt >= 120;
  if (zoom < 5.0) return cnt >= 30;
  if (zoom < 6.4) return cnt >= 10;
  return true;
}

export const waterQualityLayerMethods = {
  /**
   * 绘制淡水质量监测站图层
   */
  drawWaterQuality() {
    if (!this.geoData.waterQuality || !this.geoData.waterQuality.features || !this.geoData.waterQuality.features.length) {
      return;
    }
    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedWaterQuality ? (this.selectedWaterQuality.properties?.id || null) : null;
    const zoom = this.zoomFloat || 6.0;
    for (const feat of this.geoData.waterQuality.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const isSelected = selectedId && p.id === selectedId;
      if (!_isWqVisibleAtZoom(p, zoom, isSelected)) continue;

      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) continue;

      const hasM = !!p.has_measured;
      const cnt = Number(p.sample_count || 0);
      const scale = isSelected ? 1.68 : (cnt >= 100 ? 1.32 : (hasM ? 1.11 : 0.96));
      drawWaterQualitySymbol(ctx, pt.x, pt.y, scale, hasM, isSelected);
    }

    ctx.restore();
  },

  /**
   * 拾取点击位置附近 14px 内的水质监测站
   */
  pickWaterQuality(mx, my, tolerance = 14) {
    if (!this.geoData.waterQuality || !this.geoData.waterQuality.features) return null;
    const zoom = this.zoomFloat || 6.0;
    const selectedId = this.selectedWaterQuality ? (this.selectedWaterQuality.properties?.id || null) : null;
    let best = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.waterQuality.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const isSelected = selectedId && p.id === selectedId;
      if (!_isWqVisibleAtZoom(p, zoom, isSelected)) continue;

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
