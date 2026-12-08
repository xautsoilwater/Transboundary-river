/**
 * @file hydropower_layer.js
 * @description 全球水电站矢量图层 (WRI Global Power Plant Database, 7,156 座水电站)
 * - 采用简洁高对比度水电站符号：白底黑边圆圈 + 内部大号蓝色闪电
 * - 地图画面仅展示规范符号以保持整洁，点击后在详情信息卡中展示中英文全称及发电档案
 */

function drawHydropowerSymbol(ctx, x, y, scale, tier, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 1. 选中状态脉冲光晕
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 16.5, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.25)';
    ctx.fill();
  }

  // 2. 白底黑边圆圈 (半径 10)
  ctx.beginPath();
  ctx.arc(0, 0, 10.0, 0, Math.PI * 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.fill();
  ctx.strokeStyle = isSelected ? '#1D4ED8' : '#111827';
  ctx.lineWidth = isSelected ? 1.35 : 0.95;
  ctx.stroke();

  // 3. 内部大号蓝色闪电标识 (⚡ 尽量撑满圆盘内部，按装机等级微调深浅蓝)
  const boltColorMap = {
    mega: '#1D4ED8',   // >= 1000 MW (深电光蓝)
    large: '#2563EB',  // >= 100 MW (亮正蓝)
    medium: '#0284C7', // < 100 MW (天蓝)
  };
  ctx.beginPath();
  ctx.moveTo(2.2, -7.8);
  ctx.lineTo(-5.2, 0.7);
  ctx.lineTo(-0.4, 0.7);
  ctx.lineTo(-2.2, 7.8);
  ctx.lineTo(5.2, -0.8);
  ctx.lineTo(0.4, -0.8);
  ctx.closePath();
  ctx.fillStyle = isSelected ? '#1E40AF' : (boltColorMap[tier] || '#2563EB');
  ctx.fill();

  ctx.restore();
}

function _isPlantVisibleAtZoom(capMw, zoom, isSelected) {
  if (isSelected) return true;
  if (zoom < 3.5) return capMw >= 200;
  if (zoom < 4.6) return capMw >= 20;
  return true;
}

export const hydropowerLayerMethods = {
  /**
   * 在地图上绘制 WRI 全球水电站图层
   */
  drawHydropower() {
    if (!this.geoData.hydropower || !this.geoData.hydropower.features || !this.geoData.hydropower.features.length) {
      return;
    }
    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedHydropower ? (this.selectedHydropower.properties?.id || null) : null;
    const zoom = this.zoomFloat || 6.0;

    for (const feat of this.geoData.hydropower.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const cap = p.capacity_mw || 0;
      const isSelected = selectedId && p.id === selectedId;
      if (!_isPlantVisibleAtZoom(cap, zoom, isSelected)) continue;

      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      if (pt.x < -24 || pt.x > this.width + 24 || pt.y < -24 || pt.y > this.height + 24) continue;

      const tier = cap >= 1000 ? 'mega' : (cap >= 100 ? 'large' : 'medium');
      const scale = isSelected ? 1.22 : (tier === 'mega' ? 1.05 : (tier === 'large' ? 0.9 : 0.76));

      drawHydropowerSymbol(ctx, pt.x, pt.y, scale, tier, isSelected);
    }

    ctx.restore();
  },

  /**
   * 精准拾取点击位置附近 15px 内的水电站
   */
  pickHydropower(mx, my, tolerance = 15) {
    if (!this.geoData.hydropower || !this.geoData.hydropower.features) return null;
    const zoom = this.zoomFloat || 6.0;
    const selectedId = this.selectedHydropower ? (this.selectedHydropower.properties?.id || null) : null;
    let best = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.hydropower.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const p = feat.properties || {};
      const cap = p.capacity_mw || 0;
      const isSelected = selectedId && p.id === selectedId;
      if (!_isPlantVisibleAtZoom(cap, zoom, isSelected)) continue;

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
