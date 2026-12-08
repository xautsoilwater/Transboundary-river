/**
 * @file renewable_layer.js
 * @description WRI 全球光伏与风电新能源电站矢量图层 (16,009 座: 光伏 10,665 + 风电 5,344)
 * - 光伏电站：白底细橙边圆圈 + 太阳辐射标志
 * - 风力发电：白底细绿边圆圈 + 三叶风轮标志
 */

function drawSolarSymbol(ctx, x, y, scale, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.fill();
  }

  // 白底细橙边圆圈
  ctx.beginPath();
  ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#D97706' : '#EA580C';
  ctx.lineWidth = isSelected ? 1.4 : 0.95;
  ctx.stroke();

  // 内部太阳核 + 8条短射线
  ctx.beginPath();
  ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
  ctx.fillStyle = '#F59E0B';
  ctx.fill();

  ctx.strokeStyle = '#EA580C';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i++) {
    const a = (Math.PI / 4) * i;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * 4.8, Math.sin(a) * 4.8);
    ctx.lineTo(Math.cos(a) * 6.8, Math.sin(a) * 6.8);
    ctx.stroke();
  }

  ctx.restore();
}

function drawWindSymbol(ctx, x, y, scale, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 15.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(16, 185, 129, 0.28)';
    ctx.fill();
  }

  // 白底细翠绿边圆圈
  ctx.beginPath();
  ctx.arc(0, 0, 9.2, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#047857' : '#059669';
  ctx.lineWidth = isSelected ? 1.4 : 0.95;
  ctx.stroke();

  // 内部翠绿三叶风轮 + 塔筒
  ctx.strokeStyle = '#059669';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, 6.4);
  ctx.stroke();

  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (Math.PI * 2 / 3) * i;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * 6.2, Math.sin(a) * 6.2);
    ctx.stroke();
  }

  ctx.beginPath();
  ctx.arc(0, 0, 1.5, 0, Math.PI * 2);
  ctx.fillStyle = '#047857';
  ctx.fill();

  ctx.restore();
}

function _isRenewableVisibleAtZoom(capMw, zoom, isSelected) {
  if (isSelected) return true;
  if (zoom < 3.8) return capMw >= 150;
  if (zoom < 5.2) return capMw >= 40;
  if (zoom < 6.4) return capMw >= 10;
  return true;
}

export const renewableLayerMethods = {
  /**
   * 绘制全球光伏与风力发电站图层
   */
  drawRenewables() {
    if (!this.geoData.renewables || !this.geoData.renewables.features || !this.geoData.renewables.features.length) {
      return;
    }
    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedRenewable ? (this.selectedRenewable.properties?.id || null) : null;
    const zoom = this.zoomFloat || 6.0;

    for (const feat of this.geoData.renewables.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const cap = p.capacity_mw || 0;
      const isSelected = selectedId && p.id === selectedId;
      if (!_isRenewableVisibleAtZoom(cap, zoom, isSelected)) continue;

      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) continue;

      const scale = isSelected ? 1.18 : (cap >= 200 ? 1.0 : (cap >= 50 ? 0.86 : 0.74));
      if (p.fuel === 'Solar') {
        drawSolarSymbol(ctx, pt.x, pt.y, scale, isSelected);
      } else {
        drawWindSymbol(ctx, pt.x, pt.y, scale, isSelected);
      }
    }

    ctx.restore();
  },

  /**
   * 拾取点击位置附近 14px 内的光伏/风电电站
   */
  pickRenewable(mx, my, tolerance = 14) {
    if (!this.geoData.renewables || !this.geoData.renewables.features) return null;
    const zoom = this.zoomFloat || 6.0;
    const selectedId = this.selectedRenewable ? (this.selectedRenewable.properties?.id || null) : null;
    let best = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.renewables.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const cap = p.capacity_mw || 0;
      const isSelected = selectedId && p.id === selectedId;
      if (!_isRenewableVisibleAtZoom(cap, zoom, isSelected)) continue;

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
