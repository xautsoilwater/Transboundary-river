/**
 * @file fao_dam_layer.js
 * @description 全球与跨界水利大坝统一矢量图层（含 FAO 已建大坝 + OSU TFDD 跨界规划/在建大坝）
 * - 采用极简等腰梯形符号，仅以颜色区分建设状态：已建（深琥珀 #D97706）vs 规划建设（鲜玫红 #E11D48）
 */

function drawStandardDamSymbol(ctx, x, y, scale, isMajor, isPlanned, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.28)';
    ctx.fill();
  }

  // 极简统一等腰梯形大坝断面（上窄下宽，紧凑清晰）
  ctx.beginPath();
  ctx.moveTo(-5.2, 3.8);
  ctx.lineTo(-3.0, -3.8);
  ctx.lineTo(3.0, -3.8);
  ctx.lineTo(5.2, 3.8);
  ctx.closePath();

  if (isSelected) {
    ctx.fillStyle = '#0284C7';
  } else if (isPlanned) {
    ctx.fillStyle = '#E11D48';
  } else {
    ctx.fillStyle = isMajor ? '#B45309' : '#D97706';
  }
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = isSelected ? 1.5 : 1.05;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.restore();
}

export const faoDamLayerMethods = {
  /**
   * 在地图上绘制水利大坝统一图层（已建 + 规划）
   */
  drawFaoDams() {
    if (!this.geoData.faoDams || !this.geoData.faoDams.features || !this.geoData.faoDams.features.length) {
      return;
    }
    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedFaoDam ? (this.selectedFaoDam.properties?.id || null) : null;

    for (const feat of this.geoData.faoDams.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) continue;

      const p = feat.properties || {};
      const isSelected = selectedId && p.id === selectedId;
      const isPlanned = p.dam_status === 'planned';
      const isMajor = (p.capacity_hm3 || 0) >= 1000 || (p.mw_install || 0) >= 500;
      const scale = isSelected ? 1.25 : (isMajor ? 1.05 : 0.88);

      drawStandardDamSymbol(ctx, pt.x, pt.y, scale, isMajor, isPlanned, isSelected);
    }

    ctx.restore();
  },

  /**
   * 精准拾取点击位置附近 13px 内的水坝
   */
  pickFaoDam(mx, my, tolerance = 13) {
    if (!this.geoData.faoDams || !this.geoData.faoDams.features) return null;
    let bestFeat = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.faoDams.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      const d = Math.hypot(mx - pt.x, my - pt.y);
      if (d <= bestDist) {
        bestDist = d;
        bestFeat = feat;
      }
    }
    return bestFeat;
  }
};
