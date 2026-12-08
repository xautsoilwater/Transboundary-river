/**
 * @file grdc_station_layer.js
 * @description GRDC 全球径流数据中心水文站专属地图图层
 * - 极简测绘符号：标准【红色倒三角 ▼】（尖端精确锚定断面经纬度，白边锐利高亮，不渲染多余文字标注）
 */

export const grdcStationLayerMethods = {
  /**
   * 在地图上绘制 GRDC 水文站图层（仅绘制红色倒三角符号，无文字遮挡）
   */
  drawGrdcStations() {
    if (!this.geoData.grdcStations || !this.geoData.grdcStations.features || !this.geoData.grdcStations.features.length) {
      return;
    }
    const ctx = this.ctx;
    ctx.save();

    const selectedId = this.selectedGrdcStation
      ? (this.selectedGrdcStation.properties?.grdc_no || this.selectedGrdcStation.properties?.id || this.selectedGrdcStation.id)
      : null;

    this.geoData.grdcStations.features.forEach((feat) => {
      if (!feat.geometry || feat.geometry.type !== 'Point') return;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);

      // 视口外剔除
      if (pt.x < -20 || pt.x > this.width + 20 || pt.y < -20 || pt.y > this.height + 20) return;

      const p = feat.properties || {};
      const fid = p.grdc_no || p.id || feat.id;
      const isSelected = selectedId && fid === selectedId;
      const hasTs = p.has_timeseries !== false;

      // 1. 选中脉冲外环
      if (isSelected) {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y - 4, 15, 0, Math.PI * 2);
        ctx.fillStyle = hasTs ? '#EF4444' : '#F97316';
        ctx.globalAlpha = 0.30;
        ctx.fill();
        ctx.globalAlpha = 1.0;
      }

      // 2. 标准倒三角标志 (▼ 鲜红色=完整实测时序站，柔和橙色=年鉴均流目录站)
      const hw = isSelected ? 7.6 : (hasTs ? 5.2 : 4.4);
      const triH = isSelected ? 12.6 : (hasTs ? 8.8 : 7.5);
      ctx.beginPath();
      ctx.moveTo(pt.x, pt.y);
      ctx.lineTo(pt.x - hw, pt.y - triH);
      ctx.lineTo(pt.x + hw, pt.y - triH);
      ctx.closePath();

      ctx.fillStyle = isSelected
        ? (hasTs ? '#DC2626' : '#EA580C')
        : (hasTs ? '#EF4444' : '#F97316');
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = isSelected ? 2.0 : 1.3;
      ctx.lineJoin = 'round';
      ctx.stroke();
    });

    ctx.restore();
  },

  /**
   * 精准拾取 GRDC 水文站
   */
  pickGrdcStation(mx, my, tolerance = 14) {
    if (!this.geoData.grdcStations || !this.geoData.grdcStations.features) return null;
    let bestFeat = null;
    let bestDist = tolerance;
    for (const feat of this.geoData.grdcStations.features) {
      if (!feat.geometry || feat.geometry.type !== 'Point') continue;
      const [lon, lat] = feat.geometry.coordinates;
      const pt = this.lonLatToScreen(lon, lat);
      const d = Math.hypot(mx - pt.x, my - (pt.y - 4));
      if (d <= bestDist) {
        bestDist = d;
        bestFeat = feat;
      }
    }
    return bestFeat;
  },

  /**
   * 居中飞跃并高亮指定 GRDC 水文站
   */
  centerOnGrdcStation(feat) {
    if (!feat || !feat.geometry || feat.geometry.type !== 'Point') return;
    const [lon, lat] = feat.geometry.coordinates;
    this.selectedGrdcStation = feat;
    this.selectedRiver = null;
    this.selectedRivers = [];
    this.selectedLake = null;
    this.enableNodeEditing = false;
    this.flyTo(lon, lat, Math.max(this.zoomFloat, 7.2));
  }
};
