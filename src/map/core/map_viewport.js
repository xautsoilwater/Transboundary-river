/** * @file map_viewport.js * @description 数字地图视口微内核 (BasinDigitalMapCore)：负责画布生命周期、Web Mercator 投影转换、事件路由与主渲染循环调度。 */
export class BasinDigitalMapCore {
  constructor(canvasId, containerId) {
    this.canvas = document.getElementById(canvasId);
    this.container = document.getElementById(containerId);
    this.ctx = this.canvas.getContext('2d');

    // 地理视口状态：以咸海跨界流域为中心 (65.0°E, 42.0°N)
    this.centerLon = 65.0;
    this.centerLat = 42.0;
    this.zoomLevel = 6; // 缩放级别 4 - 10
    this.zoomFloat = 6.0;
    this.zoom = 6.0;

    // 底图数据源模式: 默认为带地名水系标注的高清谷歌混合遥感 ('google_hybrid')
    this.tileMode = 'google_hybrid';
    this.showAnnotationOverlay = false;

    // 多源真实遥感卫星、自定义 DEM、水文地形与地表覆被切片服务矩阵
    this.tileSources = {
      // 1. 卫星遥感与高分影像
      google_hybrid: {
        id: 'google_hybrid',
        name: '🛰️ 谷歌遥感',
        url: 'https://mt{s}.google.com/vt/lyrs=y&x={x}&y={y}&z={z}',
        subdomains: ['0', '1', '2', '3'],
        overlayUrl: null
      },
      esri_hybrid: {
        id: 'esri_hybrid',
        name: '🛰️ Esri遥感',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        subdomains: [],
        overlayUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'
      },
      esri_satellite: {
        id: 'esri_satellite',
        name: '🌍 纯净影像',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        subdomains: [],
        overlayUrl: null
      },

      // 2. 高程与水文地形
      dem_custom: {
        id: 'dem_custom',
        name: '🏔️ 自定义 DEM',
        url: '/api/dem_tiles/{z}/{x}/{y}.png',
        fallbackUrl: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png',
        subdomains: [],
        overlayUrl: null,
        isCustomDem: true
      },
      esri_topo: {
        id: 'esri_topo',
        name: '🗺️ 水文地形',
        url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}',
        subdomains: [],
        overlayUrl: null
      },

      // 3. 土地利用与地表覆被 LULC
      landuse_osm: {
        id: 'landuse_osm',
        name: '🌾 地表覆被',
        url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        subdomains: [],
        overlayUrl: null
      }
    };

    // 瓦片缓存机制 (LRU Cache, 扩容至 512 增强平滑度)
    this.tileCache = new Map();
    this.maxCacheSize = 512;

    // 自定义高程 DEM 动态着色与光影配置 (支持多套预设色板、真实海拔阈值与山体立体晕渲)
    this.demColormapConfig = {
      preset: 'terrain',       // 'terrain', 'viridis', 'spectral', 'earth', 'magma', 'bathy'
      minElev: -50,            // 最低设色高程 (m)
      maxElev: 4500,           // 最高设色高程 (m)
      hillshade: true,         // 是否叠加山体立体阴影晕渲
      hillshadeIntensity: 0.65,// 阴影立体度 [0, 1]
      invert: false,           // 是否反转色带
      opacity: 1.0,            // DEM 不透明度
      customStops: null        // 用户自定义自然地理高程色阶梯阶
    };
    this.processedDemCache = new Map();
    this.maxProcessedDemCache = 384;

    // 矢量数据
    this.geoData = {
      boundary: null,
      rivers: null,
      nodes: null,
      grdcStations: null,
      faoDams: null,
      hydropower: null,
      glaciers: null,
      renewables: null,
      waterQuality: null,
      earthquakes: null,
      playas: null,
      transboundaryBasins: null,
      transboundaryAquifers: null,
      irrigation: null,
      aralSea: null,
      lakes: null,
      cities: null,
      subBasins: null,
      countries: null
    };

    // 物理遥感与 UN FAO 权威网格专题栅格场 (16-bit 无损编码 + 离屏实时重着色)
    this.activeRaster = 'none';
    this.rasterOpacity = 0.72;
    this.faoRasterCatalog = null;
    this.faoCatalogPromise = null;
    this.faoRawCache = new Map();
    this.faoRenderedCache = new Map();
    this.faoLayerStyles = {};
    this.faoValuesCache = new Map();
    this.hoverPixelValue = null;
    this.glofasSampleMarker = null; // 河流 GloFAS 断面吸附点与参考水文站连线标记

    // 河道流场粒子
    this.particles = [];
    this.numParticles = 260;
    this.riverPolylines = [];

    // 图层显隐 (默认激活卫星底图、干支流水网、流域边界、核心水体、主要城市与法定国界)
    this.layers = {
      satellite: true,
      boundary: false,
      rivers: true,
      lakes: true,
      cities: true,
      countries: true,
      subBasins: false,
      particles: false,
      irrigation: false,
      nodes: false,
      grdcStations: true,
      faoDams: true,
      hydropower: true,
      glaciers: true,
      renewables: false,
      waterQuality: true,
      earthquakes: true,
      playas: true,
      transboundaryBasins: true,
      transboundaryAquifers: false,
      aralSea: false
    };

    // 交互拖拽状态
    this.isDragging = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.startCenterLon = 0;
    this.startCenterLat = 0;

    this.selectedFeature = null;
    this.selectedRiver = null;
    this.selectedLake = null; // 当前选中的湖泊/水库面要素
    this.selectedGrdcStation = null; // 当前选中的 GRDC 水文站
    this.selectedFaoDam = null; // 当前选中的 FAO 亚洲水坝
    this.selectedRivers = []; // 多选河流集合
    this.multiSelectMode = false; // 是否开启多选合并模式

    // 折线打断与子线段修剪删除状态
    this.isSplitMode = false;      // 是否处于点击打断模式
    this.riverSplitState = null;   // 当前河流的打断会话状态
    this.hoverSplitPoint = null;   // 鼠标吸附的间断点预览

    // 🌟 端点、内部控制节点与延伸画图状态
    this.enableNodeEditing = false; // 默认选中河流时不立即显示节点圆圈，需通过属性面板点击按钮开启节点编辑
    this.activeHoverNode = null;   // 鼠标悬停命中的节点 { segIndex, pointIndex, key, type, lon, lat, screenX, screenY }
    this.draggedNode = null;       // 正在被鼠标按住拖动的节点
    this.hasDraggedNode = false;   // 标记本轮拖拽是否发生，防止误触 click
    this.extendMode = null;        // 延伸/绘制模式: 'start' | 'end' | 'new' | null
    this.extendingRiver = null;    // 正在延伸的河流要素
    this.extendMouseLonLat = null; // 随鼠标移动的延伸端点坐标

    // 🔲 节点拉框多选与批量删除状态 (Marquee Selection)
    this.isBoxSelecting = false;        // 是否正在拉框多选
    this.boxSelectStart = null;         // 拉框起点屏幕坐标 { x, y }
    this.boxSelectCurrent = null;       // 拉框当前屏幕坐标 { x, y }
    this.boxSelectMode = false;         // 是否处于显式框选模式 (由UI切换)
    this.selectedNodeKeys = new Set();  // 当前被框选中的节点 Key 集合 (如 "0_5", "1_12")
    this.selectedLineSegment = null;    // 当前双击选中的微线段供裁切删除 { segIndex, startIndex, endIndex, key, p1, p2, screenP1, screenP2 }
    this.justFinishedBoxSelect = false; // 🌟 刚刚是否完成了拉框操作（用于防止紧随其后的原生 click 事件误清空选中）
    this.hasMovedMap = false;           // 🌟 刚刚是否进行了地图平移拖拽（用于防止平移松手后误触发空白取消）

    // 🌊 河流分级显隐与渲染样式配置 (用户可自定义各级别显隐、线宽粗细与颜色)
    this.riverLevelStyles = {
      1: { level: 1, name: '1级 干流', desc: '阿姆河/锡尔河等跨国干流', visible: true, width: 4.5, color: '#0284C7', defaultWidth: 4.5, defaultColor: '#0284C7' },
      2: { level: 2, name: '2级 骨干支流', desc: '喷赤河/瓦赫什河/纳伦河等', visible: true, width: 3.2, color: '#0EA5E9', defaultWidth: 3.2, defaultColor: '#0EA5E9' },
      3: { level: 3, name: '3级 次级支流', desc: '泽拉夫尚河/奇尔奇克河等', visible: true, width: 2.2, color: '#38BDF8', defaultWidth: 2.2, defaultColor: '#38BDF8' },
      4: { level: 4, name: '4级 一般支流', desc: '主要山区支流与平原细网', visible: true, width: 1.5, color: '#7DD3FC', defaultWidth: 1.5, defaultColor: '#7DD3FC' },
      5: { level: 5, name: '5级 末级渠系', desc: '人工输水渠与末端细流', visible: true, width: 1.1, color: '#BAE6FD', defaultWidth: 1.1, defaultColor: '#BAE6FD' }
    };
    this.riverStyleMode = 'level_override'; // 'level_override' (分级统一配色) | 'level_base' (保留单河个性色)
    this.riverDatasetFilter = 'all';        // 'all' (全部加载) | 'rivers1' (仅rivers.shp) | 'rivers2' (仅rivers2.shp)
    console.log('[BasinMap] 🌟 水系沿线曲率注记引擎已加载 (Text-Along-Path v4.0: 斜体蓝色宋体/无底纹/顺流向/防缓存已激活)');

    // 📊 各级河流标准与自定义数据属性配置 (水文动力学/环境质量/功能用途/管理层级)
    this.riverLevelAttributes = {
      1: {
        level: 1,
        name: '1级 干流',
        flow_rate_m3s: 1150.0,
        velocity_ms: 1.8,
        salinity_g_l: 0.85,
        water_quality: 'Ⅱ类',
        eco_flow_ratio: 35,
        loss_rate_pct: 2.2,
        function_type: '跨界生态与骨干调水',
        management: '国际跨界水资源协调委员会 (ICWC)',
        custom_fields: {}
      },
      2: {
        level: 2,
        name: '2级 骨干支流',
        flow_rate_m3s: 380.0,
        velocity_ms: 1.4,
        salinity_g_l: 0.60,
        water_quality: 'Ⅱ类',
        eco_flow_ratio: 30,
        loss_rate_pct: 3.0,
        function_type: '水源涵养与水库调蓄',
        management: '国家骨干水利与能源调度局',
        custom_fields: {}
      },
      3: {
        level: 3,
        name: '3级 次级支流',
        flow_rate_m3s: 95.0,
        velocity_ms: 1.1,
        salinity_g_l: 1.20,
        water_quality: 'Ⅲ类',
        eco_flow_ratio: 25,
        loss_rate_pct: 4.5,
        function_type: '跨区工农业供水与城市配水',
        management: '流域/州级水资源管理局',
        custom_fields: {}
      },
      4: {
        level: 4,
        name: '4级 一般支流',
        flow_rate_m3s: 25.0,
        velocity_ms: 0.7,
        salinity_g_l: 2.10,
        water_quality: 'Ⅳ类',
        eco_flow_ratio: 20,
        loss_rate_pct: 6.0,
        function_type: '农业灌区集中供水与引水干渠',
        management: '灌区水务联合管理处',
        custom_fields: {}
      },
      5: {
        level: 5,
        name: '5级 末级渠系',
        flow_rate_m3s: 3.5,
        velocity_ms: 0.4,
        salinity_g_l: 3.60,
        water_quality: 'Ⅴ类',
        eco_flow_ratio: 15,
        loss_rate_pct: 8.5,
        function_type: '末端农田配水与排盐排渍渠网',
        management: '基层用水者协会 (WUA)',
        custom_fields: {}
      }
    };
    // 默认科学属性深拷贝备份
    this.defaultRiverLevelAttributes = JSON.parse(JSON.stringify(this.riverLevelAttributes));

    // 💧 天然湖泊与水库水体属性配置 (用户可自定义水体填充、透明度、岸线粗细与颜色)
    this.lakeStyle = {
      visible: true,
      fillColor: '#2B83BA',
      fillOpacity: 0.45,
      strokeColor: '#38BDF8',
      strokeWidth: 1.4,
      showLabel: true,
      minLabelArea: 300,
      defaultFillColor: '#2B83BA',
      defaultFillOpacity: 0.45,
      defaultStrokeColor: '#38BDF8',
      defaultStrokeWidth: 1.4
    };

    // ❄️ 全球山地冰川样式与融雪属性配置
    this.glacierStyle = {
      visible: true,
      fillColor: '#BAE6FD',
      fillOpacity: 0.45,
      strokeColor: '#38BDF8',
      strokeWidth: 0.9,
      minAreaKm2: 0,
      meltFactor: 4.5,
      defaultFillColor: '#BAE6FD',
      defaultFillOpacity: 0.45,
      defaultStrokeColor: '#38BDF8',
      defaultStrokeWidth: 0.9,
      defaultMinAreaKm2: 0,
      defaultMeltFactor: 4.5
    };

    // 恢复用户保存的自定义水体样式
    this.loadWaterStylesFromStorage();

    this.initEvents();
    this.initParticles();
    this.resize();
  }

  initEvents() {
    window.addEventListener('resize', () => this.resize());

    // 键盘全局快捷键
    window.addEventListener('keydown', (e) => {
      // Esc: 退出微线段选中、框选集合、框选模式、打断模式或延伸绘制模式
      if (e.key === 'Escape') {
        if (this.selectedLineSegment) {
          this.selectedLineSegment = null;
          this.requestRender();
          if (window.onRiverSegmentSelected) window.onRiverSegmentSelected(null);
          return;
        }
        if (this.selectedNodeKeys && this.selectedNodeKeys.size > 0) {
          this.selectedNodeKeys.clear();
          this.requestRender();
          if (window.onNodesBoxSelectionChanged) window.onNodesBoxSelectionChanged(0);
          return;
        }
        if (this.boxSelectMode) {
          this.toggleBoxSelectMode(false);
          return;
        }
        if (this.extendMode) {
          this.cancelExtending();
        } else if (this.isSplitMode) {
          this.exitSplitMode();
        }
      }
      // Enter: 结束延伸绘制
      if (e.key === 'Enter' && this.extendMode) {
        this.finishExtending();
      }
      // Delete / Backspace: 优先删除双击选中的微线段，次优先批量删除拉框选中的节点，否则删除悬停命中的单个内部拐点，或彻底删除选中的河流要素
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // 如果当前焦点处于输入框、文本域或下拉选择框内，绝不拦截默认文字删除行为
        const activeTag = document.activeElement ? document.activeElement.tagName.toLowerCase() : '';
        if (activeTag === 'input' || activeTag === 'textarea' || activeTag === 'select') {
          return;
        }

        // 1. 优先处理双击选中的微线段
        if (this.selectedRiver && this.selectedLineSegment) {
          e.preventDefault();
          this.deleteSelectedSegment();
          return;
        }
        // 2. 批量删除拉框选中的节点
        if (this.selectedRiver && this.selectedNodeKeys && this.selectedNodeKeys.size > 0) {
          e.preventDefault();
          this.deleteSelectedNodes();
          return;
        }
        // 3. 删除悬停命中的单个内部拐点
        if (this.activeHoverNode && this.activeHoverNode.type === 'interior') {
          e.preventDefault();
          this.deleteRiverNode(this.activeHoverNode.segIndex, this.activeHoverNode.pointIndex);
          return;
        }
        // 4. 🌟 若多选了若干河流要素，按 Delete 键直接彻底批量删除！
        if (this.selectedRivers && this.selectedRivers.length > 0) {
          e.preventDefault();
          const count = this.selectedRivers.length;
          const riverNames = this.selectedRivers.map(r => r.properties?.name || r.properties?.id).join('、');
          if (confirm(`确认要从全流域水系中彻底删除选中的 ${count} 条河流【${riverNames}】吗？`)) {
            this.removeSelectedRivers();
          }
          return;
        }
        // 5. 🌟 若当前单选了某条河流，按 Delete 键直接彻底删除该河流！
        if (this.selectedRiver) {
          e.preventDefault();
          const r = this.selectedRiver;
          const rName = r.properties?.name || r.properties?.id || '该水系要素';
          if (confirm(`确认要从全流域水系中彻底删除【${rName}】吗？`)) {
            const rId = r.properties?.id || r.id;
            this.removeRiver(r);
            if (window.onRiverDeleted) window.onRiverDeleted(rId);
            if (window.clearRiverSelection) window.clearRiverSelection();
            if (window.showToast) window.showToast(`🗑️ 已成功彻底删除河流【${rName}】！`, 'success');
          }
          return;
        }
      }
    });

    // 鼠标右键点击 -> 快捷删除单个内部拐点 (带安全拦截保护)
    this.canvas.addEventListener('contextmenu', (e) => {
      if (!this.selectedRiver) return;
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const hitNode = this.pickRiverNode(mx, my);

      if (hitNode) {
        e.preventDefault(); // 阻止浏览器默认右键菜单
        if (hitNode.type === 'interior') {
          const res = this.deleteRiverNode(hitNode.segIndex, hitNode.pointIndex);
          if (res.success && window.showToast) {
            window.showToast(`🗑️ 成功删除第 ${hitNode.pointIndex + 1} 号内部拐点！当前剩余 ${res.remainingCount} 个节点`, 'info');
          } else if (!res.success && window.showToast) {
            window.showToast(res.msg, 'warning');
          }
        } else {
          // 如果右键的是端点，提示可从端点延伸画图
          if (window.showToast) {
            window.showToast(hitNode.type === 'start' ? '🟢 此为河流发源起点，可在右侧点击「从起点延伸」继续绘制！' : '🔴 此为河流末端汇口，可在右侧点击「从终点延伸」继续绘制！', 'info');
          }
        }
      }
    });

    // 鼠标双击 -> 结束端点延伸画图，或选中两节点之间的微线段 (Segment Selection)
    this.canvas.addEventListener('dblclick', (e) => {
      if (this.extendMode) {
        e.preventDefault();
        e.stopPropagation();
        this.finishExtending();
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      // 🌟 仅在开启节点编辑模式时，双击才拾取当前微线段 (Segment Selection)
      let hitLine = null;
      if (this.enableNodeEditing && this.selectedRiver) {
        const currentTol = Math.max(16, (this.selectedRiver.properties?.width || 3.0) * 2.5);
        hitLine = this.pickRiverSegment(mx, my, currentTol);
      }

      if (hitLine) {
        e.preventDefault();
        e.stopPropagation();
        this.selectedLineSegment = hitLine;
        if (this.selectedNodeKeys) this.selectedNodeKeys.clear();
        this.requestRender();
        if (window.showToast) {
          window.showToast(`✂️ 已双击选中微线段 [#${hitLine.startIndex + 1} 到 #${hitLine.endIndex + 1}]！点击右侧「删除该线段」或按 Delete 键即可删除`, 'info');
        }
        if (window.onRiverSegmentSelected) {
          window.onRiverSegmentSelected(hitLine);
        }
        return;
      }
    });

    // 鼠标按下 -> 优先判定节点拖拽与拉框多选
    this.canvas.addEventListener('mousedown', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      this.hasDraggedNode = false;
      this.hasMovedMap = false;
      this.justFinishedBoxSelect = false;

      // 1. 若当前有选中国流且已开启节点编辑模式，优先探测是否点中了节点 (端点或内部拐点)
      if (this.enableNodeEditing && this.selectedRiver && !this.extendMode && !this.isSplitMode && e.button === 0) {
        const hitNode = this.pickRiverNode(mx, my);
        if (hitNode && !this.boxSelectMode) {
          this.draggedNode = hitNode;
          this.isDragging = false;
          this.canvas.style.cursor = 'grabbing';
          this.requestRender();
          return;
        }

        // 2. 🔲 判定是否触发拉框多选 (按住 Shift 键，或处于显式框选模式)
        if (this.boxSelectMode || (e.shiftKey && e.button === 0)) {
          this.isBoxSelecting = true;
          this.boxSelectStart = { x: mx, y: my };
          this.boxSelectCurrent = { x: mx, y: my };
          if (!e.ctrlKey && !e.metaKey) {
            this.selectedNodeKeys.clear();
          }
          this.isDragging = false;
          this.canvas.style.cursor = 'crosshair';
          this.requestRender();
          return;
        }
      }

      // 3. 若在延伸模式下，mousedown 不做地图拖拽
      if (this.extendMode) {
        this.isDragging = false;
        return;
      }

      // 4. 普通地图平移拖拽
      this.isDragging = true;
      this.dragStartX = e.clientX;
      this.dragStartY = e.clientY;
      this.startCenterLon = this.centerLon;
      this.startCenterLat = this.centerLat;
    });

    window.addEventListener('mousemove', (e) => {
      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      // 场景 0: 正在拖动鼠标拉框批量选择节点 (Marquee Selection)
      if (this.isBoxSelecting && this.selectedRiver) {
        this.boxSelectCurrent = { x: mx, y: my };
        const minX = Math.min(this.boxSelectStart.x, mx);
        const maxX = Math.max(this.boxSelectStart.x, mx);
        const minY = Math.min(this.boxSelectStart.y, my);
        const maxY = Math.max(this.boxSelectStart.y, my);

        const segs = this.getRiverSegments(this.selectedRiver);
        segs.forEach(seg => {
          seg.coords.forEach((c, idx) => {
            const pt = this.lonLatToScreen(c[0], c[1]);
            const key = `${seg.segIndex}_${idx}`;
            if (pt.x >= minX && pt.x <= maxX && pt.y >= minY && pt.y <= maxY) {
              this.selectedNodeKeys.add(key);
            }
          });
        });

        this.requestRender();
        if (window.onNodesBoxSelectionChanged) {
          window.onNodesBoxSelectionChanged(this.selectedNodeKeys.size);
        }
        return;
      }

      // 场景 A: 正在拖动节点位置 -> 实时动态变形折线
      if (this.draggedNode && this.selectedRiver) {
        this.hasDraggedNode = true;
        const lonLat = this.screenToLonLat(mx, my);
        const segs = this.getRiverSegments(this.selectedRiver);
        const targetSeg = segs.find(s => s.segIndex === this.draggedNode.segIndex);
        if (targetSeg && targetSeg.coords[this.draggedNode.pointIndex]) {
          targetSeg.coords[this.draggedNode.pointIndex] = [Number(lonLat.lon.toFixed(6)), Number(lonLat.lat.toFixed(6))];
          this.selectedRiver.properties.length_km = this.calculateGeodesicLengthKm(this.selectedRiver);
          this.precomputeRivers();
          this.requestRender();

          if (window.onRiverNodeMoving) {
            window.onRiverNodeMoving(this.selectedRiver, this.draggedNode);
          }
        }
        return;
      }

      // 场景 B: 正在从端点延伸矢量线 -> 橡皮筋虚线随动
      if (this.extendMode && this.extendingRiver) {
        this.extendMouseLonLat = this.screenToLonLat(mx, my);
        this.requestRender();
        return;
      }

      // 场景 C: 正常平移地图
      if (this.isDragging) {
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (Math.hypot(dx, dy) > 4) {
          this.hasMovedMap = true;
        }

        // Web Mercator 逆变换像素位移到经纬度位移
        const scale = 256 * Math.pow(2, this.zoomFloat);
        const lonDelta = (dx / scale) * 360;
        this.centerLon = this.startCenterLon - lonDelta;

        // 纬度变化
        const currentWorldY = this.latToWorldY(this.startCenterLat);
        const newWorldY = currentWorldY - dy / scale;
        this.centerLat = this.worldYToLat(Math.max(0.01, Math.min(0.99, newWorldY)));
        this.requestRender();
      } else if (this.isSplitMode && this.riverSplitState) {
        // 在打断模式下，计算鼠标对选中河流的吸附投影
        this.updateHoverSplitPoint(mx, my);
      } else if (this.enableNodeEditing && this.selectedRiver && !this.isDragging && !this.isBoxSelecting) {
        // 在节点编辑态下，探测鼠标是否悬停在节点上
        const hit = this.pickRiverNode(mx, my);
        if (hit !== this.activeHoverNode) {
          this.activeHoverNode = hit;
          this.canvas.style.cursor = hit ? 'pointer' : (this.boxSelectMode ? 'crosshair' : 'default');
          this.requestRender();
        }
      }

      // 场景 D: 普通鼠标移动 -> 像元数值实时探测器 (Pixel Inspector)
      if (this.activeRaster && this.activeRaster !== 'none' && !this.isDragging) {
        const lonLat = this.screenToLonLat(mx, my);
        const pVal = this.getPixelValueAt(lonLat.lon, lonLat.lat);
        if (pVal) {
          this.hoverPixelValue = {
            ...pVal,
            lon: lonLat.lon,
            lat: lonLat.lat
          };
          this.requestRender();
        } else if (this.hoverPixelValue) {
          this.hoverPixelValue = null;
          this.requestRender();
        }
      }
    });

    window.addEventListener('mouseup', () => {
      // 结束拉框多选
      if (this.isBoxSelecting) {
        this.isBoxSelecting = false;
        // 🌟 核心保护：若拉框产生了拖拽位移或已选中了节点，标记刚刚完成框选，拦截紧随其后的原生 click 事件！
        if (this.boxSelectStart && this.boxSelectCurrent) {
          const dist = Math.hypot(this.boxSelectCurrent.x - this.boxSelectStart.x, this.boxSelectCurrent.y - this.boxSelectStart.y);
          if (dist > 3 || (this.selectedNodeKeys && this.selectedNodeKeys.size > 0)) {
            this.justFinishedBoxSelect = true;
            setTimeout(() => { this.justFinishedBoxSelect = false; }, 350);
          }
        }
        this.canvas.style.cursor = this.boxSelectMode ? 'crosshair' : (this.activeHoverNode ? 'pointer' : 'default');
        this.requestRender();
        if (window.onNodesBoxSelectionChanged) {
          window.onNodesBoxSelectionChanged(this.selectedNodeKeys.size);
        }
        return;
      }

      if (this.draggedNode) {
        const finishedNode = this.draggedNode;
        this.draggedNode = null;
        this.canvas.style.cursor = this.activeHoverNode ? 'pointer' : 'default';
        this.precomputeRivers();
        this.requestRender();

        if (window.onRiverNodeMoved) {
          window.onRiverNodeMoved(this.selectedRiver, finishedNode);
        }
        return;
      }
      if (this.isDragging) {
        this.isDragging = false;
        window.WEFEUserStateSync?.scheduleSave({
          viewport: {
            centerLon: Number(this.centerLon.toFixed(4)),
            centerLat: Number(this.centerLat.toFixed(4)),
            zoomFloat: Number(this.zoomFloat.toFixed(2))
          }
        }, 800);
      }
    });

    // 鼠标滚轮缩放 (下限放宽至 2.0 以支持完整全球视野)
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const zoomDelta = e.deltaY < 0 ? 0.25 : -0.25;
      this.zoomFloat = Math.max(2.0, Math.min(12.0, this.zoomFloat + zoomDelta));
      this.zoomLevel = Math.round(this.zoomFloat);
      this.requestRender();
      window.WEFEUserStateSync?.scheduleSave({
        viewport: {
          centerLon: Number(this.centerLon.toFixed(4)),
          centerLat: Number(this.centerLat.toFixed(4)),
          zoomFloat: Number(this.zoomFloat.toFixed(2))
        }
      }, 800);
    }, { passive: false });

    // 单击空间要素 -> 支持延伸绘制打点、打断点、单选与多选
    this.canvas.addEventListener('click', (e) => {
      // 若刚刚完成了节点拖拽平移，不触发拾取
      if (this.hasDraggedNode) {
        this.hasDraggedNode = false;
        return;
      }

      // 🌟 核心拦截 1：若刚刚松开鼠标完成了拉框框选，绝对不触发点击拾取或空白取消！保持框选集合完好！
      if (this.justFinishedBoxSelect) {
        this.justFinishedBoxSelect = false;
        return;
      }

      // 🌟 核心拦截 2：若刚刚完成了地图平移拖拽，不触发拾取或空白取消
      if (this.hasMovedMap) {
        this.hasMovedMap = false;
        return;
      }

      // 🌟 核心保护 3：若当前处于显式框选模式 (boxSelectMode)，单击空白位置仅用于清空当前已框选的节点集合，绝不取消河流本身！
      if (this.boxSelectMode && this.selectedRiver) {
        if (this.selectedNodeKeys && this.selectedNodeKeys.size > 0) {
          this.selectedNodeKeys.clear();
          this.requestRender();
          if (window.onNodesBoxSelectionChanged) {
            window.onNodesBoxSelectionChanged(0);
          }
        }
        return;
      }

      const rect = this.canvas.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;

      // 1. 若处于延伸画线模式 -> 单击地图追加新拐点
      if (this.extendMode && this.extendingRiver) {
        const lonLat = this.screenToLonLat(mx, my);
        const coord = [Number(lonLat.lon.toFixed(6)), Number(lonLat.lat.toFixed(6))];
        const coords = this.getCurrentRiverCoords();

        if (coords) {
          if (this.extendMode === 'end' || this.extendMode === 'new') {
            coords.push(coord);
          } else if (this.extendMode === 'start') {
            coords.unshift(coord);
          }
          this.extendingRiver.properties.length_km = this.calculateGeodesicLengthKm(this.extendingRiver);
          this.precomputeRivers();
          this.requestRender();

          if (window.onRiverExtended) {
            window.onRiverExtended(this.extendingRiver, coords.length);
          }
        }
        return;
      }

      // 2. 若处于打断模式，优先执行添加间断点
      if (this.isSplitMode && this.riverSplitState) {
        if (this.hoverSplitPoint) {
          const res = this.addBreakPoint(this.hoverSplitPoint.lon, this.hoverSplitPoint.lat);
          if (res && window.onRiverSplitUpdated) {
            window.onRiverSplitUpdated(this.riverSplitState);
          }
          return;
        }
      }

      // 3. 检查是否点击了端点 -> 仅在开启节点编辑模式时，点击起点或终点端点才直接快捷开启延伸
      if (this.enableNodeEditing && this.selectedRiver && !this.extendMode && !this.isSplitMode) {
        const hit = this.pickRiverNode(mx, my);
        if (hit && (hit.type === 'start' || hit.type === 'end')) {
          this.startExtending(hit.type);
          if (window.showToast) {
            window.showToast(`✏️ 已激活【${hit.type === 'start' ? '起点源头' : '终点汇口'}延伸模式】：请在卫星地图上点击追加拐点，双击或按回车结束绘制！`, 'info');
          }
          if (window.onExtendModeStarted) {
            window.onExtendModeStarted(hit.type);
          }
          return;
        }
      }

      const isMulti = e.shiftKey || e.ctrlKey || e.metaKey || this.multiSelectMode;
      this.handleClickPick(mx, my, isMulti);
    });
  }

  get zoom() {
    return this.zoomFloat;
  }

  set zoom(val) {
    this.zoomFloat = Number(val);
    this.zoomLevel = Math.round(Number(val));
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    this.width = this.container.clientWidth;
    this.height = this.container.clientHeight;
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.requestRender();
  }

  lonToWorldX(lon) {
    return (lon + 180) / 360;
  }

  latToWorldY(lat) {
    const clampedLat = Math.max(-85.0511, Math.min(85.0511, lat));
    const sin = Math.sin(clampedLat * Math.PI / 180);
    const y = 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
    return Math.max(0, Math.min(1, y));
  }

  worldXToLon(x) {
    return x * 360 - 180;
  }

  worldYToLat(y) {
    const n = Math.PI - 2 * Math.PI * y;
    return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
  }

  lonLatToScreen(lon, lat) {
    const worldSize = 256 * Math.pow(2, this.zoomFloat);
    const centerWX = this.lonToWorldX(this.centerLon) * worldSize;
    const centerWY = this.latToWorldY(this.centerLat) * worldSize;

    const wx = this.lonToWorldX(lon) * worldSize;
    const wy = this.latToWorldY(lat) * worldSize;

    return {
      x: this.width / 2 + (wx - centerWX),
      y: this.height / 2 + (wy - centerWY)
    };
  }

  screenToLonLat(x, y) {
    const worldSize = 256 * Math.pow(2, this.zoomFloat);
    const centerWX = this.lonToWorldX(this.centerLon) * worldSize;
    const centerWY = this.latToWorldY(this.centerLat) * worldSize;

    const wx = (centerWX + (x - this.width / 2)) / worldSize;
    const wy = (centerWY + (y - this.height / 2)) / worldSize;

    return {
      lon: this.worldXToLon(wx),
      lat: this.worldYToLat(wy)
    };
  }

  loadGeoJSONData(dataObj) {
    this.geoData = { ...this.geoData, ...dataObj };
    if (dataObj.rivers) {
      this.normalizeRiverFeaturesWithLevelStyles();
    }
    this.precomputeRivers();
    this.requestRender();
  }

  distToSegmentSq(px, py, x1, y1, x2, y2) {
    const l2 = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1);
    if (l2 === 0) return (px - x1) * (px - x1) + (py - y1) * (py - y1);
    let t = ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / l2;
    t = Math.max(0, Math.min(1, t));
    const projX = x1 + t * (x2 - x1);
    const projY = y1 + t * (y2 - y1);
    return (px - projX) * (px - projX) + (py - projY) * (py - projY);
  }

  handleClickPick(mx, my, isMultiSelect = false) {
    let picked = null;

    // 0. 最高优先级拾取 GRDC 实测水文站
    if (this.geoData.grdcStations && this.layers.grdcStations !== false && typeof this.pickGrdcStation === 'function') {
      const grdcHit = this.pickGrdcStation(mx, my);
      if (grdcHit) {
        picked = { type: 'grdc_station', properties: grdcHit.properties, feature: grdcHit };
        this.selectedGrdcStation = grdcHit;
        this.selectedFaoDam = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.routeGrdcStationToRightPanel) {
          window.routeGrdcStationToRightPanel(grdcHit);
        }
        return;
      }
    }

    // 0.45 拾取全球水电站点位 (WRI GPPDB)
    if (this.geoData.hydropower && this.layers.hydropower !== false && typeof this.pickHydropower === 'function') {
      const hydroHit = this.pickHydropower(mx, my);
      if (hydroHit) {
        this.selectedHydropower = hydroHit;
        this.selectedFaoDam = null;
        this.selectedRenewable = null;
        this.selectedGlacier = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.openHydropowerInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          const pt = this.lonLatToScreen(hydroHit.geometry.coordinates[0], hydroHit.geometry.coordinates[1]);
          window.openHydropowerInspector(hydroHit, rect.left + pt.x, rect.top + pt.y);
        }
        return;
      }
    }

    // 0.48 拾取全球光伏与风电新能源电站
    if (this.geoData.renewables && this.layers.renewables && typeof this.pickRenewable === 'function') {
      const renHit = this.pickRenewable(mx, my);
      if (renHit) {
        this.selectedRenewable = renHit;
        this.selectedHydropower = null;
        this.selectedFaoDam = null;
        this.selectedGlacier = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.openRenewableInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          const pt = this.lonLatToScreen(renHit.geometry.coordinates[0], renHit.geometry.coordinates[1]);
          window.openRenewableInspector(renHit, rect.left + pt.x, rect.top + pt.y);
        }
        return;
      }
    }

    // 0.49 拾取淡水质量监测站点 (WQP)
    if (this.geoData.waterQuality && this.layers.waterQuality !== false && typeof this.pickWaterQuality === 'function') {
      const wqHit = this.pickWaterQuality(mx, my);
      if (wqHit) {
        this.selectedWaterQuality = wqHit;
        this.selectedRenewable = null;
        this.selectedHydropower = null;
        this.selectedFaoDam = null;
        this.selectedGlacier = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.openWaterQualityInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          const pt = this.lonLatToScreen(wqHit.geometry.coordinates[0], wqHit.geometry.coordinates[1]);
          window.openWaterQualityInspector(wqHit, rect.left + pt.x, rect.top + pt.y);
        }
        return;
      }
    }

    // 0.495 拾取 USGS M4.5+ 地震活动点位
    if (this.geoData.earthquakes && this.layers.earthquakes !== false && typeof this.pickEarthquake === 'function') {
      const eqHit = this.pickEarthquake(mx, my);
      if (eqHit) {
        this.selectedEarthquake = eqHit;
        this.selectedWaterQuality = null;
        this.selectedRenewable = null;
        this.selectedHydropower = null;
        this.selectedFaoDam = null;
        this.selectedGlacier = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.openEarthquakeInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          const pt = this.lonLatToScreen(eqHit.geometry.coordinates[0], eqHit.geometry.coordinates[1]);
          window.openEarthquakeInspector(eqHit, rect.left + pt.x, rect.top + pt.y);
        }
        return;
      }
    }

    // 0.5 拾取联合国 FAO 亚洲水坝点位
    if (this.geoData.faoDams && this.layers.faoDams !== false && typeof this.pickFaoDam === 'function') {
      const damHit = this.pickFaoDam(mx, my);
      if (damHit) {
        this.selectedFaoDam = damHit;
        this.selectedHydropower = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.enableNodeEditing = false;
        this.requestRender();
        if (window.openFaoDamInspector) {
          window.openFaoDamInspector(damHit);
        }
        return;
      }
    }

    // 1. 优先拾取大坝与水文站
    if (this.geoData.nodes && this.layers.nodes) {
      for (const feat of this.geoData.nodes.features) {
        const [lon, lat] = feat.geometry.coordinates;
        const pt = this.lonLatToScreen(lon, lat);
        if (Math.hypot(mx - pt.x, my - pt.y) <= 15) {
          picked = { type: 'node', properties: feat.properties, feature: feat };
          break;
        }
      }
    }

    // 2. 🌟 重点湖泊与大型水库面要素拾取 (Point-in-Polygon Picking，湖泊在河流之上，优先拾取水面)
    if (!picked && this.geoData.lakes && this.layers.lakes !== false) {
      const lakeHit = this.pickLake(mx, my);
      if (lakeHit) {
        picked = {
          type: 'lake',
          properties: lakeHit.properties,
          feature: lakeHit
        };
        this.selectedLake = lakeHit;
        this.selectedRiver = null;
        this.selectedRivers = [];
        console.log(`[BasinMap] 湖泊水库已选中: ${lakeHit.properties?.name || lakeHit.properties?.id}`);
        if (window.routeLakeToRightPanel) {
          window.routeLakeToRightPanel(lakeHit);
        }
      }
    }

    // 2. 核心：精准拾取河流水系矢量 (Point-to-Polyline Picking)
    if (!picked && this.geoData.rivers && this.layers.rivers) {
      let minDistanceSq = Infinity;
      let candidateRiver = null;

      for (const feat of this.geoData.rivers.features) {
        const order = Number(feat.properties?.order) || 4;
        const lvlStyle = this.riverLevelStyles ? (this.riverLevelStyles[order] || this.riverLevelStyles[4]) : null;

        // 🌟 核心要求 1：用户未勾选该级别河流 (visible === false)，在地图中绝对不要能够选中！
        if (lvlStyle && lvlStyle.visible === false) {
          continue;
        }

        // 🌟 单条河流自身的可见性控制：若用户将其设为不可见 (visible === false)，在地图中绝对无法被拾取选中！
        if (feat.properties?.visible === false || feat.properties?.custom_visible === false) {
          continue;
        }

        // 数据源过滤 (全部 / 仅 rivers1 / 仅 rivers2)
        if (this.riverDatasetFilter && this.riverDatasetFilter !== 'all') {
          const ds = feat.properties?.dataset;
          if (ds && ds !== this.riverDatasetFilter) continue;
        }

        // 缩放级别分级控制：宏观视角下未达到显示精度的低级支流不可选中
        if (order >= 5 && this.zoomFloat < 8.2) continue;
        if (order === 4 && this.zoomFloat < 7.0) continue;
        if (order === 3 && this.zoomFloat < 5.8) continue;

        const segs = this.getLineSegments(feat.geometry);
        const width = feat.properties.width || 3.0;
        const tolerancePx = Math.max(12, width * 2.2);
        const toleranceSq = tolerancePx * tolerancePx;

        for (const coords of segs) {
          if (coords.length < 2) continue;
          for (let i = 0; i < coords.length - 1; i++) {
            const p1 = this.lonLatToScreen(coords[i][0], coords[i][1]);
            const p2 = this.lonLatToScreen(coords[i+1][0], coords[i+1][1]);
            
            // 快速粗筛
            const minX = Math.min(p1.x, p2.x) - tolerancePx;
            const maxX = Math.max(p1.x, p2.x) + tolerancePx;
            const minY = Math.min(p1.y, p2.y) - tolerancePx;
            const maxY = Math.max(p1.y, p2.y) + tolerancePx;
            if (mx < minX || mx > maxX || my < minY || my > maxY) continue;

            const dSq = this.distToSegmentSq(mx, my, p1.x, p1.y, p2.x, p2.y);
            if (dSq <= toleranceSq && dSq < minDistanceSq) {
              minDistanceSq = dSq;
              candidateRiver = feat;
            }
          }
        }
      }

      if (candidateRiver) {
        picked = {
          type: 'river',
          properties: candidateRiver.properties,
          feature: candidateRiver
        };

        if (isMultiSelect) {
          // 多选模式：Toggle 状态
          const existIdx = this.selectedRivers.findIndex(f => (f.properties.id || f.id) === (candidateRiver.properties.id || candidateRiver.id));
          if (existIdx !== -1) {
            this.selectedRivers.splice(existIdx, 1);
          } else {
            this.selectedRivers.push(candidateRiver);
          }
          this.selectedRiver = this.selectedRivers.length > 0 ? this.selectedRivers[this.selectedRivers.length - 1] : null;
          this.enableNodeEditing = false;
        } else {
          // 单选模式：重置多选集合，且默认不直接显示节点圆圈（需用户点击按钮开启曲线节点编辑）
          const prevId = this.selectedRiver ? (this.selectedRiver.properties?.id || this.selectedRiver.id) : null;
          const nextId = candidateRiver.properties?.id || candidateRiver.id;
          this.selectedRivers = [candidateRiver];
          this.selectedRiver = candidateRiver;
          if (prevId !== nextId) {
            this.enableNodeEditing = false;
            this.boxSelectMode = false;
            this.activeHoverNode = null;
            this.draggedNode = null;
            this.selectedLineSegment = null;
            if (this.selectedNodeKeys) this.selectedNodeKeys.clear();
          }
        }

        console.log(`[BasinMap] 河流已选中: ${candidateRiver.properties.name || candidateRiver.properties.id} (当前多选总数: ${this.selectedRivers.length})`);
      }
    }

    // 3. 拾取灌区多边形
    if (!picked && this.geoData.irrigation && this.layers.irrigation) {
      for (const feat of this.geoData.irrigation.features) {
        const poly = feat.geometry.coordinates[0].map(c => this.lonLatToScreen(c[0], c[1]));
        if (this.pointInPolygon([mx, my], poly)) {
          picked = { type: 'irrigation', properties: feat.properties, feature: feat };
          break;
        }
      }
    }

    // 3.5 拾取全球山地冰川编目多边形
    if (!picked && this.geoData.glaciers && this.layers.glaciers !== false && typeof this.pickGlacier === 'function') {
      const glacierHit = this.pickGlacier(mx, my);
      if (glacierHit) {
        this.selectedGlacier = glacierHit;
        this.selectedHydropower = null;
        this.selectedFaoDam = null;
        this.selectedRenewable = null;
        this.selectedGrdcStation = null;
        this.selectedLake = null;
        this.selectedRiver = null;
        this.selectedRivers = [];
        this.requestRender();
        if (window.openGlacierInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          window.openGlacierInspector(glacierHit, rect.left + mx, rect.top + my);
        }
        return;
      }
    }

    // 3.7 拾取跨界含水层 (IGRAC 2025) 或跨界流域 (TFDD 2024)
    if (!picked && this.geoData.transboundaryAquifers && this.layers.transboundaryAquifers && typeof this.pickTransboundaryAquifer === 'function') {
      const aqHit = this.pickTransboundaryAquifer(mx, my);
      if (aqHit) {
        this.selectedTransboundary = aqHit;
        this.requestRender();
        if (window.openTransboundaryInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          window.openTransboundaryInspector(aqHit, rect.left + mx, rect.top + my);
        }
        return;
      }
    }
    if (!picked && this.geoData.transboundaryBasins && this.layers.transboundaryBasins && typeof this.pickTransboundaryBasin === 'function') {
      const tbHit = this.pickTransboundaryBasin(mx, my);
      if (tbHit) {
        this.selectedTransboundary = tbHit;
        this.requestRender();
        if (window.openTransboundaryInspector) {
          const rect = this.canvas ? this.canvas.getBoundingClientRect() : { left: 0, top: 0 };
          window.openTransboundaryInspector(tbHit, rect.left + mx, rect.top + my);
        }
        return;
      }
    }

    // 4. 🌟 核心要求 2：点击空白位置，所有选中的信息都彻底取消选中！
    if (!picked) {
      // 🌟 核心防守 1：若处于显式框选模式下且已选中河流，点击空白绝不取消河流本身！
      if (this.boxSelectMode && this.selectedRiver) {
        return;
      }
      // 🌟 核心防守 2：若刚刚完成拉框或框选集非空，绝不误清空！
      if (this.justFinishedBoxSelect) {
        return;
      }

      this.selectedRivers = [];
      this.selectedRiver = null;
      this.selectedLake = null;
      this.selectedFeature = null;
      this.enableNodeEditing = false;
      this.activeHoverNode = null;
      this.draggedNode = null;
      if (this.selectedNodeKeys) this.selectedNodeKeys.clear();
      this.selectedLineSegment = null;
      this.multiSelectMode = false;
      this.boxSelectMode = false;
      this.isBoxSelecting = false;
      this.hoverSplitPoint = null;

      // 重新渲染画布：彻底清除高亮光晕、选择框线、控制节点与微线段指示
      this.requestRender();

      // 联动重置顶部多选合并按钮样式
      const btn = document.getElementById('btnMultiSelectMode');
      if (btn) {
        btn.className = "px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 dark:bg-white/10 hover:bg-amber-500/20 text-slate-600 dark:text-slate-300 hover:text-amber-500 border border-slate-200/60 dark:border-white/10 transition";
        btn.innerText = "🔀 合并";
      }

      // 联动隐藏多选悬浮条与多选面板
      if (window.routeRiversMultiSelection) {
        window.routeRiversMultiSelection([]);
      }

      // 联动清空右侧属性面板河流与湖泊编辑表单，回到未选中默认引导状态
      if (window.clearRiverSelection) {
        window.clearRiverSelection();
      }
      if (window.clearLakeSelection) {
        window.clearLakeSelection();
      }

      // 框选节点与线段状态广播清空
      if (window.onNodesBoxSelectionChanged) {
        window.onNodesBoxSelectionChanged(0);
      }
      if (window.onRiverSegmentSelected) {
        window.onRiverSegmentSelected(null);
      }

      if (window.clearFeatureInspection) {
        window.clearFeatureInspection();
      }

      return;
    }

    this.selectedFeature = picked;
    this.requestRender();

    // 路由到右侧面板的专属核查与属性编辑器（互斥清爽展示）
    if (picked.type === 'lake' && window.routeLakeToRightPanel) {
      if (window.clearFeatureInspection) window.clearFeatureInspection();
      window.routeLakeToRightPanel(picked.feature);
    } else if (picked.type === 'river' && window.routeRiverToRightPanel) {
      if (window.clearFeatureInspection) window.clearFeatureInspection();
      const ll = this.screenToLonLat(mx, my);
      const clickCoord = (Array.isArray(ll) && ll.length >= 2) ? { lon: ll[0], lat: ll[1] } : null;
      window.routeRiverToRightPanel(picked.feature, clickCoord);
    } else if (window.routeFeatureToRightPanel) {
      window.routeFeatureToRightPanel(picked);
    }
    if (window.routeRiversMultiSelection) {
      window.routeRiversMultiSelection(this.selectedRivers);
    }
  }

  pointInPolygon(pt, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x, yi = poly[i].y;
      const xj = poly[j].x, yj = poly[j].y;
      const intersect = ((yi > pt[1]) !== (yj > pt[1])) &&
                        (pt[0] < (xj - xi) * (pt[1] - yi) / (yj - yi) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  flyTo(targetLon, targetLat, targetZoom = 6.8) {
    if (!Number.isFinite(targetLon) || !Number.isFinite(targetLat) || !Number.isFinite(targetZoom)) return;
    if (this._flyRafId) {
      cancelAnimationFrame(this._flyRafId);
      this._flyRafId = null;
    }
    const startLon = Number(this.centerLon) || 0;
    const startLat = Number(this.centerLat) || 0;
    const startZoom = Number(this.zoomFloat) || 6.0;
    const duration = 500;
    let startTime = null;

    const anim = (now) => {
      if (startTime === null) startTime = now;
      const progress = Math.max(0, Math.min(1, (now - startTime) / duration));
      const ease = 1 - Math.pow(1 - progress, 3);

      this.centerLon = startLon + (targetLon - startLon) * ease;
      this.centerLat = startLat + (targetLat - startLat) * ease;
      this.zoomFloat = startZoom + (targetZoom - startZoom) * ease;
      this.zoomLevel = Math.round(this.zoomFloat);
      this.requestRender();

      if (progress < 1) {
        this._flyRafId = requestAnimationFrame(anim);
      } else {
        this.centerLon = targetLon;
        this.centerLat = targetLat;
        this.zoomFloat = targetZoom;
        this.zoomLevel = Math.round(targetZoom);
        this._flyRafId = null;
        this.requestRender();
      }
    };
    this._flyRafId = requestAnimationFrame(anim);
  }

  fitFeatureBoundsToScreen(feat, paddingRatio = 0.10) {
    if (!feat || !feat.geometry) return;
    const geom = feat.geometry;
    const polys = geom.type === 'Polygon' ? [geom.coordinates] : (geom.type === 'MultiPolygon' ? geom.coordinates : []);
    let minLon = Infinity, maxLon = -Infinity, minLat = Infinity, maxLat = -Infinity;
    for (const poly of polys) {
      if (!poly || !poly[0]) continue;
      for (const pt of poly[0]) {
        const lon = Number(pt[0]), lat = Number(pt[1]);
        if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        if (lon < minLon) minLon = lon;
        if (lon > maxLon) maxLon = lon;
        if (lat < minLat) minLat = lat;
        if (lat > maxLat) maxLat = lat;
      }
    }
    if (!Number.isFinite(minLon) || !Number.isFinite(minLat)) return;

    const toNormX = lon => (lon + 180) / 360;
    const toNormY = lat => {
      const clamped = Math.max(-85, Math.min(85, lat));
      const rad = (clamped * Math.PI) / 180;
      return (1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2;
    };

    const wxMin = toNormX(minLon), wxMax = toNormX(maxLon);
    const wyMin = toNormY(maxLat), wyMax = toNormY(minLat);
    const spanX = Math.max(1e-5, wxMax - wxMin);
    const spanY = Math.max(1e-5, wyMax - wyMin);

    const w = Math.max(300, this.width || window.innerWidth);
    const h = Math.max(240, this.height || window.innerHeight);
    const availW = w * (1 - 2 * paddingRatio);
    const availH = h * (1 - 2 * paddingRatio);

    const zoomX = Math.log2(availW / (256 * spanX));
    const zoomY = Math.log2(availH / (256 * spanY));
    const bestZoom = Math.max(1.8, Math.min(9.5, Math.min(zoomX, zoomY)));

    const midWx = (wxMin + wxMax) * 0.5;
    const midWy = (wyMin + wyMax) * 0.5;
    const centerLon = midWx * 360 - 180;
    const n = Math.PI - 2 * Math.PI * midWy;
    const centerLat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));

    this.flyTo(centerLon, centerLat, bestZoom);
  }

  requestRender() {
    this.needsRender = true;
  }

  startRenderLoop() {
    const loop = () => {
      this.render();
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  render() {
    this.ctx.clearRect(0, 0, this.width, this.height);

    // 7.1 真实遥感卫星底图切片
    this.drawRealRemoteSensingTiles();

    // 7.1.5 物理与生态遥感栅格场 (DEM高程, LULC土地利用, 降水, 气温, 实际蒸发ET, 潜在蒸发PET, 土壤水, 盐渍化)
    if (this.activeRaster && this.activeRaster !== 'none') {
      this.drawRasterField();
    }

    // 7.1.8 跨界子流域体系多边形 (阿姆河、锡尔河、楚河等专属分水岭)
    if (this.layers.subBasins) this.drawSubBasins();

    // 7.1.8b 🌍 全球国际跨界河流流域边界 (OSU TFDD 2024) & 跨界含水层 (IGRAC 2025)
    if (this.layers.transboundaryBasins && typeof this.drawTransboundaryBasins === 'function') this.drawTransboundaryBasins();
    if (this.layers.transboundaryAquifers && typeof this.drawTransboundaryAquifers === 'function') this.drawTransboundaryAquifers();

    // 7.1.9 中亚五国法定国界线
    if (this.layers.countries) this.drawCountries();

    // 7.2 流域宏观分水岭边界 (暗金高对比度线框)
    if (this.layers.boundary) this.drawBasinBoundary();

    // 7.3 灌区矢量多边形 (透明碧绿绿洲色带)
    if (this.layers.irrigation) this.drawIrrigationDistricts();

    // 7.3.5 ❄️ 全球山地冰川编目矢量 (置于河网与湖泊底层之上)
    if (this.layers.glaciers && typeof this.drawGlaciers === 'function') this.drawGlaciers();

    // 7.3.6 🏜️ 全球干盐湖与盐沼矢量
    if (this.layers.playas && typeof this.drawPlayas === 'function') this.drawPlayas();

    // 7.4 咸海多期历史与现状真实水面线
    if (this.layers.aralSea) this.drawAralSeaShorelines();

    // 7.5 真实干支流水系多义线网络 (可编辑)
    if (this.layers.rivers) this.drawRiverNetwork();

    // 7.6 水流粒子系统 (沿真实河网多义线流动)
    if (this.layers.particles) this.drawParticles();

    // 7.7 🌟 重点湖泊与大型水库水体 (涵盖咸海、巴尔喀什湖、伊塞克湖等 - 严格置于河流与粒子图层上方)
    if (this.layers.lakes) this.drawLakes();

    // 7.7 关键水利大坝枢纽与跨国过境水文站
    if (this.layers.nodes) this.drawHydraulicNodes();

    // 7.7.0 🏗️ 水利大坝统一点位图层 (已建 + 规划)
    if (this.layers.faoDams && typeof this.drawFaoDams === 'function') this.drawFaoDams();

    // 7.7.0b ⚡ 全球水电站矢量图层 (WRI)
    if (this.layers.hydropower && typeof this.drawHydropower === 'function') this.drawHydropower();

    // 7.7.0c ☀️ 全球光伏与风电新能源电站 (WRI)
    if (this.layers.renewables && typeof this.drawRenewables === 'function') this.drawRenewables();

    // 7.7.0d 🧪 淡水质量监测站 (WQP)
    if (this.layers.waterQuality && typeof this.drawWaterQuality === 'function') this.drawWaterQuality();

    // 7.7.0e 🌋 USGS 近 30 天 M4.5+ 地震活动
    if (this.layers.earthquakes && typeof this.drawEarthquakes === 'function') this.drawEarthquakes();

    // 7.7.1 📡 GRDC 全球径流数据中心水文站图层
    if (this.layers.grdcStations && typeof this.drawGrdcStations === 'function') this.drawGrdcStations();

    // 7.7.2 中亚核心城市与枢纽节点 (首都与区域重镇)
    if (this.layers.cities) this.drawCities();

    // 7.7.5 折线打断与修剪动态图层
    if (this.riverSplitState) this.drawSplitEditingOverlay();

    // 7.7.6 🌟 端点、内部控制节点与延伸动态图层
    if (this.enableNodeEditing && (this.selectedRiver || this.extendingRiver)) {
      this.drawRiverNodesOverlay();
    }

    // 7.7.7 🔲 鼠标拉框批量多选节点虚线选框
    if (this.isBoxSelecting && this.boxSelectStart && this.boxSelectCurrent) {
      this.drawSelectionMarquee();
    }

    // 7.7.8 📍 GloFAS 河段断面吸附点与参考水文站连线标记
    if (this.glofasSampleMarker) {
      this.drawGlofasSampleMarker();
    }

    // 7.8 极简经纬度、比例尺与实时像元探测标牌
    this.drawMinimalScaleBar();
  }

  /**
   * 绘制当前选中河段的 GloFAS 断面主槽吸附点及（若启用偏差校正）与参考水文站连线
   */
  drawGlofasSampleMarker() {
    const m = this.glofasSampleMarker;
    if (!m || !isFinite(m.gridLat) || !isFinite(m.gridLon)) return;
    const ctx = this.ctx;
    const isDark = document.documentElement.classList.contains('dark');
    const snapPt = this.lonLatToScreen(m.gridLon, m.gridLat);
    if (!snapPt) return;

    ctx.save();

    // 1. 若点击坐标与主槽吸附像元存在明显偏移，绘制细青虚线与空心点击点
    if (isFinite(m.clickLat) && isFinite(m.clickLon)) {
      const clickPt = this.lonLatToScreen(m.clickLon, m.clickLat);
      if (clickPt && Math.hypot(clickPt.x - snapPt.x, clickPt.y - snapPt.y) > 4) {
        ctx.beginPath();
        ctx.setLineDash([3, 3]);
        ctx.moveTo(clickPt.x, clickPt.y);
        ctx.lineTo(snapPt.x, snapPt.y);
        ctx.strokeStyle = isDark ? 'rgba(56, 189, 248, 0.7)' : 'rgba(2, 132, 199, 0.7)';
        ctx.lineWidth = 1.3;
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.beginPath();
        ctx.arc(clickPt.x, clickPt.y, 3.2, 0, Math.PI * 2);
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
        ctx.strokeStyle = '#0284C7';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // 2. 若启用偏差校正且存在参考水文站，绘制翠绿连线与参考站高亮外圈
    if (m.showRefLink && isFinite(m.refLat) && isFinite(m.refLon)) {
      const refPt = this.lonLatToScreen(m.refLon, m.refLat);
      if (refPt) {
        ctx.beginPath();
        ctx.setLineDash([5, 4]);
        ctx.moveTo(snapPt.x, snapPt.y);
        ctx.lineTo(refPt.x, refPt.y);
        ctx.strokeStyle = isDark ? 'rgba(52, 211, 153, 0.85)' : 'rgba(5, 150, 105, 0.85)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.setLineDash([]);

        // 参考站翠绿高亮环
        ctx.beginPath();
        ctx.arc(refPt.x, refPt.y, 11, 0, Math.PI * 2);
        ctx.strokeStyle = isDark ? '#34D399' : '#059669';
        ctx.lineWidth = 2.0;
        ctx.stroke();

        // 距离标签
        const midX = (snapPt.x + refPt.x) / 2;
        const midY = (snapPt.y + refPt.y) / 2;
        const distTxt = `参考站 ${m.refDistKm}km`;
        ctx.font = '600 10px "PingFang SC", sans-serif';
        const tw = ctx.measureText(distTxt).width + 10;
        ctx.fillStyle = isDark ? 'rgba(6, 78, 59, 0.90)' : 'rgba(236, 253, 245, 0.94)';
        ctx.strokeStyle = isDark ? '#34D399' : '#059669';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(midX - tw / 2, midY - 9, tw, 18, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isDark ? '#ECFDF5' : '#065F46';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(distTxt, midX, midY);
      }
    }

    // 3. 主槽吸附断面醒目标记（外脉冲青环 + 白边亮青圆点 + 坐标标牌）
    ctx.beginPath();
    ctx.arc(snapPt.x, snapPt.y, 10, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(6, 182, 212, 0.22)';
    ctx.fill();
    ctx.strokeStyle = isDark ? '#22D3EE' : '#0284C7';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(snapPt.x, snapPt.y, 4.8, 0, Math.PI * 2);
    ctx.fillStyle = '#06B6D4';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    const lbl = `断面 (${m.gridLat.toFixed(2)}°N, ${m.gridLon.toFixed(2)}°E)`;
    ctx.font = '600 10px "PingFang SC", monospace';
    const lw = ctx.measureText(lbl).width + 12;
    const lx = snapPt.x + 14;
    const ly = snapPt.y - 10;
    ctx.fillStyle = isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(255, 255, 255, 0.94)';
    ctx.strokeStyle = isDark ? '#22D3EE' : '#0284C7';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, 19, 5);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = isDark ? '#E0F2FE' : '#0C4A6E';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(lbl, lx + 6, ly + 9.5);

    ctx.restore();
  }

  hexToRgba(hex, alpha = 1.0) {
    if (!hex) return `rgba(43, 131, 186, ${alpha})`;
    if (hex.startsWith('rgba') || hex.startsWith('rgb')) return hex;
    let c = hex.replace('#', '');
    if (c.length === 3) c = c.split('').map(x => x + x).join('');
    const num = parseInt(c, 16);
    if (isNaN(num)) return `rgba(43, 131, 186, ${alpha})`;
    const r = (num >> 16) & 255;
    const g = (num >> 8) & 255;
    const b = num & 255;
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  getWaterAnnotationFontSize() {
    if (this.zoomFloat >= 7.8) return 13;
    if (this.zoomFloat >= 6.8) return 12;
    if (this.zoomFloat >= 5.5) return 11; // 宏观大视角（含默认 6.0 全景）微缩至 11px，更显精致典雅
    return 10; // 超远景视角微缩至 10px
  }

}
