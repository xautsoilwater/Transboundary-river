/**
 * @file fao_dam_layer.js
 * @description 联合国 FAO AQUAMAPS 亚洲/中亚官方水坝矢量图层
 * - 采用国际水利制图规范水坝符号：上窄下宽梯形重力坝体 + 坝顶闸墩溢洪齿 + 蓄水基线
 */

function drawStandardDamSymbol(ctx, x, y, scale, isMajor, isSelected) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);

  // 1. 选中状态脉冲光晕
  if (isSelected) {
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.28)';
    ctx.fill();
  }

  // 2. 规范重力坝梯形坝体 + 顶部三闸墩轮廓 (以 (0,0) 为几何中心)
  // 坝顶 y=-5 (含闸墩顶部 y=-7), 坝底 y=+5, 顶半宽 5.5, 底半宽 8.5
  ctx.beginPath();
  ctx.moveTo(-8.5, 5);     // 左坝趾
  ctx.lineTo(-5.5, -4);    // 左坝肩
  ctx.lineTo(-5.5, -6.8);  // 左闸墩顶
  ctx.lineTo(-3.2, -6.8);
  ctx.lineTo(-3.2, -4);    // 左溢洪孔底
  ctx.lineTo(-1.1, -4);
  ctx.lineTo(-1.1, -6.8);  // 中闸墩顶
  ctx.lineTo(1.1, -6.8);
  ctx.lineTo(1.1, -4);     // 右溢洪孔底
  ctx.lineTo(3.2, -4);
  ctx.lineTo(3.2, -6.8);   // 右闸墩顶
  ctx.lineTo(5.5, -6.8);
  ctx.lineTo(5.5, -4);     // 右坝肩
  ctx.lineTo(8.5, 5);      // 右坝趾
  ctx.closePath();

  ctx.fillStyle = isSelected ? '#0284C7' : (isMajor ? '#B45309' : '#D97706');
  ctx.fill();
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = isSelected ? 1.8 : 1.3;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // 3. 坝体内部水流/蓄水基线标识 (强化工程结构辨识度)
  ctx.beginPath();
  ctx.moveTo(-6.2, 2.2);
  ctx.lineTo(6.2, 2.2);
  ctx.strokeStyle = isSelected ? '#BAE6FD' : '#FEF3C7';
  ctx.lineWidth = 1.1;
  ctx.stroke();

  ctx.restore();
}

export const faoDamLayerMethods = {
  /**
   * 在地图上绘制 FAO 亚洲水坝图层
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
      if (pt.x < -24 || pt.x > this.width + 24 || pt.y < -24 || pt.y > this.height + 24) continue;

      const p = feat.properties || {};
      const isSelected = selectedId && p.id === selectedId;
      const isMajor = (p.capacity_hm3 || 0) >= 1000;
      const scale = isSelected ? 1.15 : (isMajor ? 0.92 : 0.72);

      drawStandardDamSymbol(ctx, pt.x, pt.y, scale, isMajor, isSelected);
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
