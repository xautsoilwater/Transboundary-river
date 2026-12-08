/**
 * @file transboundary_layer.js
 * @description 国际跨界河流核心专题图层渲染与拾取模块：
 *   1. OSU TFDD 全球 313 个国际跨界河流流域边界与水政治合作/风险指标 (2024)
 *   2. UNESCO-IGRAC 全球 426 个跨界含水层边界 (2025)
 *   3. OSU TFDD 跨界河流 1,827 座规划与在建水电大坝 (2021)
 */

function _pointInRing(x, y, ring, mapCore) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const p1 = mapCore.lonLatToScreen(ring[i][0], ring[i][1]);
    const p2 = mapCore.lonLatToScreen(ring[j][0], ring[j][1]);
    const xi = p1.x, yi = p1.y;
    const xj = p2.x, yj = p2.y;
    const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function _drawPolyRings(ctx, geom, mapCore) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
  for (const poly of polys) {
    if (!poly || !poly.length) continue;
    for (const ring of poly) {
      if (ring.length < 3) continue;
      for (let i = 0; i < ring.length; i++) {
        const pt = mapCore.lonLatToScreen(ring[i][0], ring[i][1]);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
    }
  }
}

function _hitTestGeom(mx, my, geom, mapCore) {
  const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
  for (const poly of polys) {
    if (!poly || !poly[0] || poly[0].length < 3) continue;
    if (_pointInRing(mx, my, poly[0], mapCore)) return true;
  }
  return false;
}

export const transboundaryLayerMethods = {
  drawTransboundaryBasins() {
    const fc = this.geoData.transboundaryBasins;
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) return;

    const ctx = this.ctx;
    ctx.save();
    for (const feat of fc.features) {
      const geom = feat.geometry;
      if (!geom) continue;
      const isSelected = this.selectedTransboundary && this.selectedTransboundary._tbKind === 'basin' && this.selectedTransboundary === feat;

      ctx.beginPath();
      _drawPolyRings(ctx, geom, this);
      ctx.fillStyle = isSelected ? 'rgba(99, 102, 241, 0.22)' : 'rgba(99, 102, 241, 0.045)';
      ctx.fill('evenodd');
      ctx.strokeStyle = isSelected ? '#4f46e5' : 'rgba(79, 70, 229, 0.65)';
      ctx.lineWidth = isSelected ? 2.4 : 1.15;
      ctx.setLineDash(isSelected ? [] : [5, 3]);
      ctx.stroke();

      if (this.zoomFloat >= 3.2) {
        const c = feat.properties?.centroid;
        if (c && c.length === 2) {
          const sp = this.lonLatToScreen(c[0], c[1]);
          if (sp.x >= -60 && sp.x <= this.width + 60 && sp.y >= -30 && sp.y <= this.height + 30) {
            ctx.setLineDash([]);
            ctx.font = isSelected ? 'bold 11px sans-serif' : '600 10px sans-serif';
            ctx.textAlign = 'center';
            ctx.lineWidth = 2.5;
            ctx.strokeStyle = 'rgba(255,255,255,0.85)';
            const label = feat.properties?.name || '';
            ctx.strokeText(label, sp.x, sp.y);
            ctx.fillStyle = isSelected ? '#312e81' : '#4338ca';
            ctx.fillText(label, sp.x, sp.y);
          }
        }
      }
    }
    ctx.restore();
  },

  pickTransboundaryBasin(mx, my) {
    const fc = this.geoData.transboundaryBasins;
    if (!fc || !Array.isArray(fc.features)) return null;
    for (const feat of fc.features) {
      if (feat.geometry && _hitTestGeom(mx, my, feat.geometry, this)) {
        feat._tbKind = 'basin';
        return feat;
      }
    }
    return null;
  },

  drawTransboundaryAquifers() {
    const fc = this.geoData.transboundaryAquifers;
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) return;

    const ctx = this.ctx;
    ctx.save();
    for (const feat of fc.features) {
      const geom = feat.geometry;
      if (!geom) continue;
      const isSelected = this.selectedTransboundary && this.selectedTransboundary._tbKind === 'aquifer' && this.selectedTransboundary === feat;

      ctx.beginPath();
      _drawPolyRings(ctx, geom, this);
      ctx.fillStyle = isSelected ? 'rgba(6, 182, 212, 0.28)' : 'rgba(6, 182, 212, 0.10)';
      ctx.fill('evenodd');
      ctx.strokeStyle = isSelected ? '#0e7490' : 'rgba(8, 145, 178, 0.72)';
      ctx.lineWidth = isSelected ? 2.2 : 1.0;
      ctx.setLineDash(isSelected ? [] : [3, 2]);
      ctx.stroke();
    }
    ctx.restore();
  },

  pickTransboundaryAquifer(mx, my) {
    const fc = this.geoData.transboundaryAquifers;
    if (!fc || !Array.isArray(fc.features)) return null;
    for (const feat of fc.features) {
      if (feat.geometry && _hitTestGeom(mx, my, feat.geometry, this)) {
        feat._tbKind = 'aquifer';
        return feat;
      }
    }
    return null;
  },

  drawProposedDams() {
    const fc = this.geoData.proposedDams;
    if (!fc || !Array.isArray(fc.features) || !fc.features.length) return;

    const ctx = this.ctx;
    const z = this.zoomFloat || 5;
    const r = z >= 7 ? 5.2 : (z >= 5 ? 4.2 : 3.2);
    ctx.save();
    for (const feat of fc.features) {
      const coords = feat.geometry?.coordinates;
      if (!coords || coords.length < 2) continue;
      const sp = this.lonLatToScreen(coords[0], coords[1]);
      if (sp.x < -12 || sp.x > this.width + 12 || sp.y < -12 || sp.y > this.height + 12) continue;
      const isSelected = this.selectedTransboundary && this.selectedTransboundary._tbKind === 'proposedDam' && this.selectedTransboundary === feat;
      const rad = isSelected ? r * 1.45 : r;

      ctx.beginPath();
      ctx.moveTo(sp.x, sp.y - rad);
      ctx.lineTo(sp.x + rad, sp.y);
      ctx.lineTo(sp.x, sp.y + rad);
      ctx.lineTo(sp.x - rad, sp.y);
      ctx.closePath();
      ctx.fillStyle = isSelected ? '#dc2626' : 'rgba(249, 115, 22, 0.85)';
      ctx.fill();
      ctx.lineWidth = isSelected ? 2.0 : 1.0;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
    }
    ctx.restore();
  },

  pickProposedDam(mx, my) {
    const fc = this.geoData.proposedDams;
    if (!fc || !Array.isArray(fc.features)) return null;
    let best = null;
    let bestD2 = 12 * 12;
    for (const feat of fc.features) {
      const coords = feat.geometry?.coordinates;
      if (!coords || coords.length < 2) continue;
      const sp = this.lonLatToScreen(coords[0], coords[1]);
      const d2 = (sp.x - mx) ** 2 + (sp.y - my) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = feat;
      }
    }
    if (best) best._tbKind = 'proposedDam';
    return best;
  },
};
