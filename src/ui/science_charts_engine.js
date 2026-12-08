/**
 * @file science_charts_engine.js
 * @description 自适应无重叠科学图表绘制引擎 (水文过程线、地下水位、农业水盐、生态响应、Pareto 前沿)
 */

// ---------- 5. 自适应无重叠科学图表绘制引擎 ----------
function prepCanvas(id) {
  const c = document.getElementById(id);
  if (!c || c.offsetParent === null) return null;
  const dpr = window.devicePixelRatio || 1;
  const w = c.parentElement.clientWidth;
  const h = c.parentElement.clientHeight;
  if (w === 0 || h === 0) return null;
  c.width = w * dpr;
  c.height = h * dpr;
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h, isDark: AppState.theme === 'dark' };
}

function renderCurrentDomainCharts() {
  const d = AppState.domain;
  if (d === 'overview') { renderSankeyChart(); renderRadarChart(); }
  if (d === 'discharge') renderHydrographChart();
  if (d === 'groundwater') renderGraceChart();
  if (d === 'agriculture') renderCropWPChart();
  if (d === 'ecology') renderAralEcologyChart();
  if (d === 'climate') renderExtremeClimateChart();
  if (d === 'wefe') { renderParallelChart(); renderGameChart(); }
}

function renderSankeyChart() {
  const env = prepCanvas('sankeyCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const x0 = 12, x1 = w * 0.46, x2 = w - 92;

  function band(xa, ya, ha, xb, yb, hb, col) {
    ctx.beginPath();
    ctx.moveTo(xa, ya);
    ctx.bezierCurveTo((xa + xb) / 2, ya, (xa + xb) / 2, yb, xb, yb);
    ctx.lineTo(xb, yb + hb);
    ctx.bezierCurveTo((xa + xb) / 2, yb + hb, (xa + xb) / 2, ya + ha, xa, ya + ha);
    ctx.closePath();
    ctx.fillStyle = col;
    ctx.fill();
  }

  band(x0 + 8, 18, 70, x1, 18, 62, 'rgba(6, 182, 212, 0.25)');
  band(x0 + 8, 88, 35, x1, 95, 35, 'rgba(59, 130, 246, 0.22)');
  band(x1 + 8, 18, 45, x2, 12, 48, 'rgba(16, 185, 129, 0.25)');
  band(x1 + 8, 63, 17, x2, 72, 30, 'rgba(245, 158, 11, 0.25)');
  band(x1 + 8, 95, 35, x2, 115, 36, 'rgba(59, 130, 246, 0.28)');

  const nodes = [
    { x: x0, y: 18, h: 105, c: '#38bdf8', t: '融雪降水 725' },
    { x: x1, y: 18, h: 62, c: '#06b6d4', t: '水库调蓄 540' },
    { x: x1, y: 95, h: 35, c: '#3b82f6', t: '区间径流 185' },
    { x: x2, y: 12, h: 48, c: '#10b981', t: '农业耗水 395' },
    { x: x2, y: 72, h: 30, c: '#f59e0b', t: '排盐损耗 175' },
    { x: x2, y: 115, h: 36, c: '#3b82f6', t: '生态入湖 48' }
  ];
  nodes.forEach(n => {
    ctx.fillStyle = n.c;
    ctx.fillRect(n.x, n.y, 6, n.h);
    ctx.fillStyle = isDark ? '#E2E8F0' : '#1E293B';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText(n.t, n.x + 10, n.y + n.h / 2 + 3);
  });
}

function renderRadarChart() {
  const env = prepCanvas('radarCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const cx = w / 2, cy = h / 2 + 4, r = Math.min(w, h) * 0.34;
  const labels = ['水电能源', '粮食产出', '尾闾生态', '跨国公平', '地下水储量'];
  const vals = [0.88, 0.84, 0.82, 0.91, 0.76];

  ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.1)';
  [0.35, 0.7, 1.0].forEach(s => {
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
      const x = cx + r * s * Math.cos(a), y = cy + r * s * Math.sin(a);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.closePath();
    ctx.stroke();
  });

  ctx.beginPath();
  vals.forEach((v, i) => {
    const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
    const x = cx + r * v * Math.cos(a), y = cy + r * v * Math.sin(a);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.closePath();
  ctx.fillStyle = 'rgba(6, 182, 212, 0.28)';
  ctx.fill();
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 2;
  ctx.stroke();

  labels.forEach((lb, i) => {
    const a = (Math.PI * 2 / 5) * i - Math.PI / 2;
    const x = cx + (r + 18) * Math.cos(a), y = cy + (r + 14) * Math.sin(a);
    ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(lb, x, y + 3);
  });
}

function renderHydrographChart() {
  const env = prepCanvas('hydrographCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const qData = [320, 350, 460, 710, 1080, 1360, 1240, 880, 540, 410, 350, 310];
  const pad = { l: 32, r: 12, t: 18, b: 22 };
  const dx = (w - pad.l - pad.r) / 11;

  // 生态流量红线
  const ecoY = h - pad.b - (380 / 1500) * (h - pad.t - pad.b);
  ctx.setLineDash([4, 4]);
  ctx.strokeStyle = '#f43f5e';
  ctx.beginPath(); ctx.moveTo(pad.l, ecoY); ctx.lineTo(w - pad.r, ecoY); ctx.stroke();
  ctx.setLineDash([]);

  ctx.beginPath();
  qData.forEach((q, i) => {
    const x = pad.l + i * dx;
    const y = h - pad.b - (q / 1500) * (h - pad.t - pad.b);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
  ctx.font = '9px monospace';
  ctx.textAlign = 'center';
  [1, 3, 5, 7, 9, 11].forEach(m => {
    ctx.fillText((m + 1) + '月', pad.l + m * dx, h - 6);
  });
}

function renderGraceChart() {
  const env = prepCanvas('graceCanvas');
  if (!env) return;
  const { ctx, w, h } = env;
  const n = 24, dx = (w - 30) / n;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const x = 15 + i * dx;
    const y = 35 + (i / n) * (h - 75) + Math.sin(i * 0.9) * 10;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#a855f7';
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

function renderCropWPChart() {
  const env = prepCanvas('cropWPCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const items = [
    { name: '传统漫灌棉田', val: 0.68, c: '#f59e0b' },
    { name: '膜下滴灌棉田', val: 1.45, c: '#10b981' },
    { name: '冬小麦轮作区', val: 1.18, c: '#06b6d4' },
    { name: '高效节水果园', val: 2.05, c: '#3b82f6' }
  ];
  items.forEach((it, i) => {
    const y = 16 + i * 38;
    const bw = (it.val / 2.4) * (w - 140);
    ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
    ctx.font = '10px Inter, sans-serif';
    ctx.fillText(it.name, 8, y + 12);
    ctx.fillStyle = it.c;
    ctx.beginPath();
    ctx.roundRect(82, y, bw, 16, 4);
    ctx.fill();
    ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
    ctx.font = '10px monospace';
    ctx.fillText(it.val + ' kg/m³', 88 + bw, y + 12);
  });
}

function renderAralEcologyChart() {
  const env = prepCanvas('aralEcologyCanvas');
  if (!env) return;
  const { ctx, w, h } = env;
  ctx.beginPath();
  ctx.moveTo(20, 24);
  ctx.bezierCurveTo(w * 0.35, 30, w * 0.6, h - 45, w - 20, h - 38);
  ctx.strokeStyle = '#3b82f6';
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(20, h - 30);
  ctx.bezierCurveTo(w * 0.4, h - 35, w * 0.65, 40, w - 20, 32);
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.stroke();
}

function renderExtremeClimateChart() {
  const env = prepCanvas('extremeClimateCanvas');
  if (!env) return;
  const { ctx, w, h } = env;
  const n = 30, dx = (w - 24) / n;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const x = 12 + i * dx;
    // 冰川融雪先增后减拐点曲线
    const bell = Math.exp(-Math.pow((i - 13) / 7, 2));
    const y = h - 25 - bell * (h - 55);
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 2.5;
  ctx.stroke();
}

function renderParallelChart() {
  const env = prepCanvas('parallelCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const axes = ['发电', '粮食', '地下水', '尾闾湖', '公平度'];
  const dx = (w - 40) / (axes.length - 1);

  for (let s = 0; s < 32; s++) {
    ctx.beginPath();
    axes.forEach((_, i) => {
      const x = 20 + i * dx;
      const y = 24 + ((Math.sin(s * 1.7 + i * 1.3) + 1) / 2) * (h - 44);
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    });
    ctx.strokeStyle = isDark ? 'rgba(6, 182, 212, 0.25)' : 'rgba(2, 132, 199, 0.25)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
  }

  axes.forEach((ax, i) => {
    const x = 20 + i * dx;
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.2)' : 'rgba(15,23,42,0.2)';
    ctx.beginPath(); ctx.moveTo(x, 22); ctx.lineTo(x, h - 18); ctx.stroke();
    ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(ax, x, 14);
  });
}

function renderGameChart() {
  const env = prepCanvas('gameCanvas');
  if (!env) return;
  const { ctx, w, h, isDark } = env;
  const states = [
    { name: '上游水电国', base: 4.2, coop: 6.5, c: '#06b6d4' },
    { name: '中游农业国', base: 5.8, coop: 8.3, c: '#10b981' },
    { name: '下游生态区', base: 1.9, coop: 4.1, c: '#3b82f6' }
  ];
  const step = (w - 30) / 3;
  states.forEach((st, i) => {
    const x = 24 + i * step;
    const y0 = h - 24;
    const h1 = (st.base / 10) * (h - 45);
    const h2 = (st.coop / 10) * (h - 45);
    ctx.fillStyle = isDark ? '#334155' : '#CBD5E1';
    ctx.fillRect(x, y0 - h1, 22, h1);
    ctx.fillStyle = st.c;
    ctx.fillRect(x + 26, y0 - h2, 22, h2);
    ctx.fillStyle = isDark ? '#CBD5E1' : '#334155';
    ctx.font = '10px Inter, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(st.name, x + 24, h - 8);
  });
}

function renderMultiChannelTrend() {
  const env = prepCanvas('trendCanvas');
  if (!env) return;
  const { ctx, w, h } = env;
  const n = 40, dx = w / n;
  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const y = h * 0.45 + Math.sin(i * 0.4) * (h * 0.3);
    i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * dx, y);
  }
  ctx.strokeStyle = '#06b6d4';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.beginPath();
  for (let i = 0; i <= n; i++) {
    const y = h * 0.6 + Math.cos(i * 0.35) * (h * 0.25);
    i === 0 ? ctx.moveTo(0, y) : ctx.lineTo(i * dx, y);
  }
  ctx.strokeStyle = '#10b981';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}


