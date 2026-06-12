// ============ 颜色配置 ============
const TAG_COLORS = {
  "应酬类": { bg: "#fef0f0", text: "#f56c6c" },
  "餐饮类": { bg: "#fff5e6", text: "#ff8c00" },
  "酒店类": { bg: "#fce4ec", text: "#c2185b" },
  "加班/职场类": { bg: "#fdf6ec", text: "#e6a23c" },
  "快递类": { bg: "#e8f5e9", text: "#2e7d32" },
  "医疗类": { bg: "#e3f2fd", text: "#1565c0" },
  "健身类": { bg: "#e0f2f1", text: "#00695c" },
  "宠物类": { bg: "#fff3e0", text: "#e65100" },
  "金融类": { bg: "#f3e5f5", text: "#6a1b9a" },
  "亲子类": { bg: "#e0f7fa", text: "#00838f" },
  "文化类": { bg: "#e8eaf6", text: "#283593" },
  "购物/零售类": { bg: "#fce4ec", text: "#d81b60" },
  "交通/通勤类": { bg: "#e0f2f1", text: "#004d40" },
  "教育/培训类": { bg: "#fff9c4", text: "#f57f17" },
  "休闲娱乐类": { bg: "#e1bee7", text: "#7b1fa2" },
};

const COMPARE_COLORS = [
  "#667eea", "#ff8c00", "#52c41a", "#f5222d",
  "#1890ff", "#722ed1", "#fa8c16", "#eb2f96"
];

let chartIndex = null;
let chartRadar = null;
let allLocations = [];
let selectedLocations = [];
let map = null;
let mapMarkers = [];
let mapCircles = [];
let mapLines = [];
let infoWindow = null;
let geocoder = null;
let clickInfoWindow = null;
let clickMarker = null;
let satelliteLayer = null;

// ============ 初始化 ============
document.addEventListener('DOMContentLoaded', async () => {
  await loadLocationList();
  initMap();

  document.getElementById('location-select').addEventListener('change', (e) => {
    const slug = e.target.value;
    if (slug) { addLocationToCompare(slug); e.target.value = ''; }
  });

  document.getElementById('add-compare-btn').addEventListener('click', () => {
    const slug = document.getElementById('location-select').value;
    if (slug) addLocationToCompare(slug);
  });

  document.getElementById('analyze-btn').addEventListener('click', () => {
    const addr = document.getElementById('location-input').value.trim();
    if (addr) alert('请使用命令行运行: python main.py "' + addr + '"');
  });

  // 地图搜索
  document.getElementById('map-search-btn').addEventListener('click', searchMapLocation);
  document.getElementById('map-search-input').addEventListener('keypress', (e) => {
    if (e.key === 'Enter') searchMapLocation();
  });

  // 业态图例折叠
  const legend = document.getElementById('map-legend');
  const legendToggle = document.getElementById('legend-toggle');
  if (legend && legendToggle) {
    const setLegendCollapsed = (collapsed) => {
      legend.classList.toggle('collapsed', collapsed);
      legendToggle.textContent = collapsed ? '▶' : '▼';
      legendToggle.title = collapsed ? '展开' : '折叠';
    };
    legendToggle.addEventListener('click', () => {
      setLegendCollapsed(!legend.classList.contains('collapsed'));
    });
    legend.querySelector('h4 > span').addEventListener('click', () => {
      setLegendCollapsed(!legend.classList.contains('collapsed'));
    });
  }

  // 返回顶部
  const dataPane = document.querySelector('.data-pane');
  const backToTop = document.getElementById('back-to-top');
  if (dataPane && backToTop) {
    backToTop.addEventListener('click', () => {
      dataPane.scrollTo({ top: 0, behavior: 'smooth' });
    });
    dataPane.addEventListener('scroll', () => {
      backToTop.style.display = dataPane.scrollTop > 300 ? 'block' : 'none';
    });
  }
});

// ============ 加载地点列表 ============
async function loadLocationList() {
  try {
    const response = await fetch('./data/locations.json');
    if (response.ok) {
      allLocations = await response.json();
      const select = document.getElementById('location-select');
      while (select.options.length > 1) select.remove(1);
      allLocations.forEach(loc => {
        const option = document.createElement('option');
        option.value = loc.slug;
        option.textContent = loc.address || loc.formatted_address;
        select.appendChild(option);
      });
      if (allLocations.length > 0) {
        select.value = allLocations[0].slug;
        addLocationToCompare(allLocations[0].slug);
      }
    }
  } catch (e) { console.log('地点列表加载失败:', e); }
}

// ============ 添加地点到对比 ============
async function addLocationToCompare(slug) {
  if (selectedLocations.some(s => s.slug === slug)) {
    alert('该地点已在对比列表中'); return;
  }
  if (selectedLocations.length >= 8) {
    alert('最多支持8个地点对比'); return;
  }

  try {
    const response = await fetch(`./data/${encodeURIComponent(slug)}.json`);
    if (!response.ok) throw new Error('Data not found');
    const data = await response.json();

    selectedLocations.push({
      slug: slug, data: data,
      color: COMPARE_COLORS[selectedLocations.length % COMPARE_COLORS.length],
      label: data.address || data.formatted_address
    });

    updateCompareUI();
    renderAll();
  } catch (e) {
    console.error('加载数据失败:', e);
    alert('数据加载失败: ' + slug);
  }
}

function removeLocation(slug) {
  selectedLocations = selectedLocations.filter(s => s.slug !== slug);
  updateCompareUI();
  renderAll();
}

function updateCompareUI() {
  const container = document.getElementById('compare-tags');
  if (selectedLocations.length === 0) {
    document.getElementById('compare-list').style.display = 'none';
    return;
  }
  document.getElementById('compare-list').style.display = 'block';
  container.innerHTML = selectedLocations.map(s => `
    <span class="compare-tag">
      <span class="color-dot" style="background:${s.color}"></span>
      ${s.label}
      <span class="remove" onclick="window.removeLocation('${s.slug}')">×</span>
    </span>
  `).join('');
}

// ============ 渲染全部 ============
function renderAll() {
  if (selectedLocations.length === 0) {
    document.getElementById('header-meta').innerHTML = '请从上方选择地点开始分析';
    document.getElementById('summary-box').style.display = 'none';
    document.getElementById('cards').innerHTML = '';
    document.getElementById('compare-table-box').style.display = 'none';
    if (chartIndex) { chartIndex.dispose(); chartIndex = null; }
    if (chartRadar) { chartRadar.dispose(); chartRadar = null; }
    document.getElementById('chart-index').innerHTML = '<div class="chart-empty">请从上方选择地点以查看业态指数对比</div>';
    document.getElementById('chart-radar').innerHTML = '<div class="chart-empty">请从上方选择地点以查看雷达图画像</div>';
    document.getElementById('detail-table').querySelector('tbody').innerHTML = '';
    updateMapMarkers();
    updateMapLegend();
    return;
  }

  if (selectedLocations.length === 1) {
    renderSingle(selectedLocations[0].data);
  } else {
    renderCompare();
  }
  updateMapMarkers();
  updateMapLegend();
}

// ============ 单地点渲染 ============
function renderSingle(data) {
  const { address, formatted_address, location, radius, groups } = data;
  const groupNames = Object.keys(groups);
  const groupList = groupNames.map(g => ({
    name: g, total: groups[g].total, index: groups[g].index, keywords: groups[g].keywords,
    percentage: groups[g].percentage
  }));
  const sorted = [...groupList].sort((a, b) => b.index - a.index);
  const rankMap = {};
  sorted.forEach((g, i) => rankMap[g.name] = i + 1);

  document.getElementById('header-meta').innerHTML =
    `地址：${address || formatted_address} ｜ 坐标：${location.lng.toFixed(6)}, ${location.lat.toFixed(6)} ｜ 检索半径：${radius}m`;

  const top3 = sorted.slice(0, 3);
  const cultureIndex = groups["文化类"] ? groups["文化类"].index : 0;
  const avgIndex = sorted.reduce((s, g) => s + g.index, 0) / sorted.length;

  // 头部三个 chip
  const chipsHtml = top3.map((g, i) => {
    const rank = i + 1;
    const idx = (g.index ?? 0).toFixed(2);
    return `<span class="chip top${rank}"><span class="chip-rank">${rank}</span><span>${g.name}</span><span class="chip-idx">${idx}</span></span>`;
  }).join('');

  let narrativeParts = [];
  narrativeParts.push('该区域业态以 <b>' + top3[0].name + '</b>、<b>' + top3[1].name + '</b>、<b>' + top3[2].name + '</b> 三类为主导。');

  if (top3[0].name === "餐饮类") narrativeParts.push("餐饮高度发达，消费活力强劲。");
  else if (top3[0].name === "应酬类") narrativeParts.push("商务社交氛围浓厚。");
  else if (top3[0].name === "购物/零售类") narrativeParts.push("商业配套完善，消费选择多样。");

  if (top3.some(g => g.name === "文化类")) {
    narrativeParts.push("文化生活丰富。");
  } else if (cultureIndex >= 6.0) {
    narrativeParts.push(`文化类业态较丰富（指数 ${cultureIndex.toFixed(2)}），但受其他强势业态挤压未进入前三。`);
  } else if (cultureIndex > 0 && cultureIndex < avgIndex) {
    narrativeParts.push("文化类业态相对薄弱，有提升空间。");
  }

  const summaryBox = document.getElementById('summary-box');
  summaryBox.innerHTML = `
    <h2>🎯 区域画像总结</h2>
    <div class="summary-top3">${chipsHtml}</div>
    <p class="summary-text">${narrativeParts.join(' ')}</p>
  `;
  summaryBox.style.display = 'block';
  document.getElementById('compare-table-box').style.display = 'none';

  const cardsContainer = document.getElementById('cards');
  cardsContainer.style.display = 'grid';
  cardsContainer.innerHTML = groupList.map(g => {
    const rank = rankMap[g.name];
    const color = TAG_COLORS[g.name] || { bg: '#f5f5f5', text: '#666' };
    const rankBadge = rank <= 3 ? `<span class="rank rank-${rank}" title="第${rank}名">${rank}</span>` : '';
    const pctNum = (typeof g.percentage === 'number' && g.percentage > 0) ? g.percentage.toFixed(1) : null;
    const pctText = pctNum !== null ? `占 ${pctNum}%` : '占比 -';
    const topClass = rank <= 3 ? ' top-rank' : '';
    return `
      <div class="card${topClass}">
        <div class="label"><span class="tag" style="background:${color.bg};color:${color.text}">${g.name}</span>${rankBadge}</div>
        <div class="value" style="color:${color.text}">${g.index.toFixed(2)}</div>
        <div class="sub">第${rank}名 · ${pctText} · POI ${g.total} 家</div>
      </div>
    `;
  }).join('');

  renderSingleCharts(groupList);
  renderSingleTable(groupList);
}

function renderSingleCharts(groupList) {
  const names = groupList.map(g => g.name);
  const totals = groupList.map(g => g.total);
  const indices = groupList.map(g => g.index);

  if (chartIndex) chartIndex.dispose();
  chartIndex = echarts.init(document.getElementById('chart-index'));
  chartIndex.setOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    legend: { data: ['POI总数', '标准化指数'] },
    grid: { left: '3%', right: '4%', bottom: '12%', containLabel: true },
    xAxis: { type: 'category', data: names, axisLabel: { rotate: 30, fontSize: 11, color: '#666' } },
    yAxis: [
      { type: 'value', name: 'POI数量', position: 'left', nameTextStyle: { color: '#999' } },
      { type: 'value', name: '指数', position: 'right', nameTextStyle: { color: '#999' } }
    ],
    series: [
      {
        name: 'POI总数', type: 'bar', barWidth: '35%', data: totals,
        itemStyle: { borderRadius: [4,4,0,0], color: new echarts.graphic.LinearGradient(0,0,0,1,[{offset:0,color:'#667eea'},{offset:1,color:'#764ba2'}]) },
        label: { show: true, position: 'top', formatter: '{c}', fontSize: 11, color: '#666' }
      },
      {
        name: '标准化指数', type: 'line', yAxisIndex: 1, data: indices,
        lineStyle: { width: 3, color: '#ff8c00' }, itemStyle: { color: '#ff8c00' }, symbolSize: 8,
        label: { show: true, formatter: '{c}', fontSize: 10, color: '#ff8c00' }
      }
    ]
  });

  const maxIndex = Math.max(...indices);
  if (chartRadar) chartRadar.dispose();
  chartRadar = echarts.init(document.getElementById('chart-radar'));
  chartRadar.setOption({
    tooltip: {},
    radar: {
      indicator: names.map(g => ({ name: g, max: maxIndex * 1.15 })),
      shape: 'circle', splitNumber: 5, axisName: { color: '#606266', fontSize: 12 },
      splitArea: { areaStyle: { color: ['#f8f9fb', '#fff'] } },
      axisLine: { lineStyle: { color: '#e0e0e0' } },
      splitLine: { lineStyle: { color: '#e8e8e8' } }
    },
    series: [{ type: 'radar', data: [{
      value: indices, name: '业态指数',
      areaStyle: { color: 'rgba(102,126,234,0.2)' },
      lineStyle: { width: 2, color: '#667eea' }, itemStyle: { color: '#667eea' }
    }]}]
  });
}

function renderSingleTable(groupList) {
  const tbody = document.querySelector('#detail-table tbody');
  // 计算维度排名和总POI
  const totalAll = groupList.reduce((s, g) => s + g.total, 0);
  const sorted = [...groupList].sort((a, b) => b.index - a.index);
  const rankMap = {};
  sorted.forEach((g, i) => rankMap[g.name] = i + 1);

  tbody.innerHTML = groupList.map(g => {
    const color = TAG_COLORS[g.name] || { bg: '#f5f5f5', text: '#666' };
    const gTotal = g.total;
    const dimPct = totalAll > 0 ? `${(gTotal/totalAll*100).toFixed(1)}%` : '0%';
    const rank = rankMap[g.name];
    return Object.entries(g.keywords).map(([kw, cnt]) => {
      const pct = gTotal > 0 ? `${(cnt/gTotal*100).toFixed(1)}%` : '0%';
      return `<tr><td><span class="tag" style="background:${color.bg};color:${color.text}">${g.name}</span></td><td>第${rank}名</td><td>${dimPct}</td><td>${kw}</td><td>${cnt}</td><td>${pct}</td></tr>`;
    }).join('');
  }).join('');
}

// ============ 多地点对比 ============
function renderCompare() {
  const firstData = selectedLocations[0].data;
  const groupNames = Object.keys(firstData.groups);

  document.getElementById('header-meta').innerHTML =
    `正在对比 ${selectedLocations.length} 个地点`;
  document.getElementById('summary-box').style.display = 'none';
  document.getElementById('cards').style.display = 'none';
  document.getElementById('compare-table-box').style.display = 'block';

  renderCompareCharts(groupNames);
  renderCompareTable(groupNames);
  renderSingleTable(groupNames.map(g => ({
    name: g, total: firstData.groups[g].total,
    index: firstData.groups[g].index, keywords: firstData.groups[g].keywords
  })));
}

function renderCompareCharts(groupNames) {
  const series = selectedLocations.map(loc => ({
    name: loc.label, type: 'bar',
    data: groupNames.map(g => loc.data.groups[g].index),
    itemStyle: { color: loc.color },
    label: { show: true, position: 'top', formatter: '{c}', fontSize: 10 }
  }));

  if (chartIndex) chartIndex.dispose();
  chartIndex = echarts.init(document.getElementById('chart-index'));
  chartIndex.setOption({
    tooltip: { trigger: 'axis', axisPointer: { type: 'shadow' } },
    legend: { data: selectedLocations.map(s => s.label) },
    grid: { left: '3%', right: '4%', bottom: '12%', containLabel: true },
    xAxis: { type: 'category', data: groupNames, axisLabel: { rotate: 30, fontSize: 11, color: '#666' } },
    yAxis: [{ type: 'value', name: '指数', nameTextStyle: { color: '#999' } }],
    series: series
  });

  // 图表与地图联动：悬停高亮对应标记
  chartIndex.on('mouseover', (params) => {
    if (params.componentType === 'series' && params.seriesIndex !== undefined && mapMarkers[params.seriesIndex]) {
      try { mapMarkers[params.seriesIndex].setAnimation('AMAP_ANIMATION_BOUNCE'); } catch(e) {}
    }
  });
  chartIndex.on('mouseout', (params) => {
    if (params.componentType === 'series' && params.seriesIndex !== undefined && mapMarkers[params.seriesIndex]) {
      try { mapMarkers[params.seriesIndex].setAnimation('AMAP_ANIMATION_NONE'); } catch(e) {}
    }
  });

  const maxIndex = Math.max(...selectedLocations.flatMap(s =>
    groupNames.map(g => s.data.groups[g].index)
  ));

  if (chartRadar) chartRadar.dispose();
  chartRadar = echarts.init(document.getElementById('chart-radar'));
  chartRadar.setOption({
    tooltip: {},
    radar: {
      indicator: groupNames.map(g => ({ name: g, max: maxIndex * 1.15 })),
      shape: 'circle', splitNumber: 5, axisName: { color: '#606266', fontSize: 12 },
      splitArea: { areaStyle: { color: ['#f8f9fb', '#fff'] } },
      axisLine: { lineStyle: { color: '#e0e0e0' } },
      splitLine: { lineStyle: { color: '#e8e8e8' } }
    },
    series: [{ type: 'radar',
      data: selectedLocations.map(s => ({
        value: groupNames.map(g => s.data.groups[g].index),
        name: s.label, lineStyle: { width: 2, color: s.color },
        itemStyle: { color: s.color }, areaStyle: { opacity: 0.05 }
      }))
    }]
  });
}

function renderCompareTable(groupNames) {
  const thead = document.querySelector('#compare-table thead');
  const tbody = document.querySelector('#compare-table tbody');

  thead.innerHTML = `<tr><th>业态维度</th>${selectedLocations.map(s =>
    `<th style="color:${s.color}">${s.label}</th>`
  ).join('')}<th>最高</th><th>最低</th></tr>`;

  tbody.innerHTML = groupNames.map(g => {
    const values = selectedLocations.map(s => s.data.groups[g].index);
    const maxVal = Math.max(...values);
    const minVal = Math.min(...values);
    const color = TAG_COLORS[g] || { bg: '#f5f5f5', text: '#666' };

    return `<tr>` +
      `<td><span class="tag" style="background:${color.bg};color:${color.text}">${g}</span></td>` +
      selectedLocations.map((s, i) => {
        const val = s.data.groups[g].index;
        const isMax = val === maxVal;
        const isMin = val === minVal;
        let style = '';
        if (isMax) style = 'font-weight:bold;color:#52c41a;';
        else if (isMin) style = 'color:#999;';
        return `<td style="${style}">${val.toFixed(2)}</td>`;
      }).join('') +
      `<td style="color:#52c41a;font-weight:bold;">${maxVal.toFixed(2)}</td>` +
      `<td style="color:#999;">${minVal.toFixed(2)}</td>` +
      `</tr>`;
  }).join('');
}

// ============ 地图 ============
function initMap() {
  if (typeof AMap === 'undefined') {
    console.warn('高德地图JS API未加载');
    return;
  }
  try {
    map = new AMap.Map('map-container', {
      zoom: 11,
      center: [120.209903, 30.246566],
      viewMode: '2D'
    });

    // 添加控件
    AMap.plugin(['AMap.Scale', 'AMap.ToolBar', 'AMap.Geolocation', 'AMap.Geocoder'], () => {
      map.addControl(new AMap.Scale({ position: 'LB' }));
      map.addControl(new AMap.ToolBar({ position: 'RB', offset: new AMap.Pixel(10, 60) }));

      // 初始化地理编码
      geocoder = new AMap.Geocoder({});
    });

    // 地图点击 - 关闭弹窗，显示分析点弹窗
    map.on('click', (e) => {
      if (infoWindow) { infoWindow.close(); infoWindow = null; }
      if (clickInfoWindow) { clickInfoWindow.close(); clickInfoWindow = null; }
      if (clickMarker) { clickMarker.setMap(null); clickMarker = null; }
      showMapClickPopup(e.lnglat.getLng(), e.lnglat.getLat());
    });

    // 鼠标移动显示坐标
    map.on('mousemove', (e) => {
      const el = document.getElementById('map-coords');
      if (el) el.textContent = `${e.lnglat.getLng().toFixed(5)}, ${e.lnglat.getLat().toFixed(5)}`;
    });

    // 绑定控件按钮
    document.getElementById('map-type-btn')?.addEventListener('click', toggleMapType);
    document.getElementById('map-locate-btn')?.addEventListener('click', locateCurrentPosition);
    document.getElementById('map-clear-btn')?.addEventListener('click', clearAllLocations);

  } catch (e) {
    console.error('地图初始化失败:', e);
  }
}

function updateMapMarkers() {
  if (!map) return;
  // 清除旧标记、圆圈、连线
  mapMarkers.forEach(m => m.setMap(null));
  mapCircles.forEach(c => c.setMap(null));
  mapLines.forEach(l => l.setMap(null));
  mapMarkers = [];
  mapCircles = [];
  mapLines = [];
  if (infoWindow) { infoWindow.close(); infoWindow = null; }

  // 添加新标记和圆圈
  selectedLocations.forEach((loc, idx) => {
    const lng = loc.data.location.lng;
    const lat = loc.data.location.lat;

    // Marker
    const marker = new AMap.Marker({
      position: [lng, lat],
      title: loc.label,
      icon: new AMap.Icon({
        size: new AMap.Size(32, 32),
        image: `https://webapi.amap.com/theme/v1.3/markers/n/mark_b${idx + 1}.png`,
        imageSize: new AMap.Size(32, 32)
      }),
      offset: new AMap.Pixel(-16, -32)
    });
    marker.on('click', () => showInfoWindow(loc, marker));
    marker.setMap(map);
    mapMarkers.push(marker);

    // 5km分析范围圈（单地点模式下显示）
    if (selectedLocations.length === 1) {
      const circle = new AMap.Circle({
        center: [lng, lat],
        radius: 5000,
        strokeColor: loc.color,
        strokeOpacity: 0.8,
        strokeWeight: 2,
        fillColor: loc.color,
        fillOpacity: 0.1
      });
      circle.setMap(map);
      mapCircles.push(circle);
    }
  });

  // 多地点连线
  if (selectedLocations.length > 1) {
    for (let i = 0; i < selectedLocations.length - 1; i++) {
      const line = new AMap.Polyline({
        path: [
          [selectedLocations[i].data.location.lng, selectedLocations[i].data.location.lat],
          [selectedLocations[i + 1].data.location.lng, selectedLocations[i + 1].data.location.lat]
        ],
        strokeColor: '#999',
        strokeWeight: 2,
        strokeOpacity: 0.6,
        strokeStyle: 'dashed'
      });
      line.setMap(map);
      mapLines.push(line);
    }
  }

  // 调整视野
  if (mapMarkers.length > 0) {
    if (selectedLocations.length === 1) {
      // 单地点模式:固定 zoom,让 5km 圈显眼
      const m = selectedLocations[0];
      map.setZoomAndCenter(12, [m.data.location.lng, m.data.location.lat]);
    } else {
      map.setFitView(mapMarkers, false, [60, 60, 60, 60]);
    }
  }
}

function showInfoWindow(loc, marker) {
  if (infoWindow) infoWindow.close();
  const groups = loc.data.groups;
  const groupList = Object.keys(groups).map(g => ({ name: g, index: groups[g].index, total: groups[g].total }));
  groupList.sort((a, b) => b.index - a.index);
  const top3 = groupList.slice(0, 3);

  const tableRows = groupList.map((g, i) => {
    const color = TAG_COLORS[g.name] || { text: '#666' };
    return `<tr><td>${i+1}</td><td style="color:${color.text};font-weight:500;">${g.name}</td><td style="font-weight:600;color:#667eea;">${g.index.toFixed(2)}</td><td style="color:#999;">${g.total}</td></tr>`;
  }).join('');

  const content = `
    <div class="info-window">
      <h4>${loc.label}</h4>
      <div class="info-row"><span class="label">坐标</span><span class="value">${loc.data.location.lng.toFixed(5)}, ${loc.data.location.lat.toFixed(5)}</span></div>
      <div class="top3">
        <div style="font-size:12px;color:#999;margin-bottom:6px;">TOP3 业态</div>
        ${top3.map((g, i) => {
          const color = TAG_COLORS[g.name] || { text: '#666' };
          return `<div class="top3-item"><div class="top3-rank" style="background:${color.text}">${i + 1}</div><span>${g.name}: ${g.index.toFixed(2)}</span></div>`;
        }).join('')}
      </div>
      <div style="max-height:180px;overflow-y:auto;margin-top:8px;">
        <table class="info-table">
          <thead><tr><th>#</th><th>维度</th><th>指数</th><th>POI</th></tr></thead>
          <tbody>${tableRows}</tbody>
        </table>
      </div>
      <div style="margin-top:10px;display:flex;gap:8px;justify-content:center;">
        <button onclick="window.centerOnLocation('${loc.slug}')" style="padding:4px 12px;border:1px solid #667eea;border-radius:4px;background:#f0f4ff;color:#667eea;cursor:pointer;font-size:12px;">居中地图</button>
        <button onclick="window.removeLocation('${loc.slug}')" style="padding:4px 12px;border:1px solid #ff4d4f;border-radius:4px;background:#fff0f0;color:#ff4d4f;cursor:pointer;font-size:12px;">移除</button>
      </div>
    </div>
  `;

  infoWindow = new AMap.InfoWindow({
    content: content,
    offset: new AMap.Pixel(0, -30)
  });
  infoWindow.open(map, marker.getPosition());
}

function updateMapLegend() {
  const container = document.getElementById('legend-items');
  if (selectedLocations.length === 0) {
    container.innerHTML = '<div style="color:#999;font-size:12px;">请先选择地点</div>';
    return;
  }

  // 显示选中地点
  container.innerHTML = selectedLocations.map(s => `
    <div class="legend-item" onclick="window.clickLocationFromMap('${s.slug}')">
      <span class="legend-dot" style="background:${s.color}"></span>
      <span class="legend-text">${s.label}</span>
    </div>
  `).join('');
}

function clickLocationFromMap(slug) {
  // 如果该地点已经在对比列表中，不做操作
  // 否则添加到对比
  if (!selectedLocations.some(s => s.slug === slug)) {
    addLocationToCompare(slug);
  }
}

// ============ 地图搜索 ============
function searchMapLocation() {
  if (!geocoder) {
    alert('地图搜索服务尚未加载');
    return;
  }
  const address = document.getElementById('map-search-input').value.trim();
  if (!address) return;

  geocoder.getLocation(address, (status, result) => {
    if (status === 'complete' && result.geocodes.length > 0) {
      const lng = result.geocodes[0].location.lng;
      const lat = result.geocodes[0].location.lat;
      map.setZoomAndCenter(14, [lng, lat]);

      // 添加临时标记
      const marker = new AMap.Marker({
        position: [lng, lat],
        title: address,
        animation: 'AMAP_ANIMATION_DROP'
      });
      marker.setMap(map);

      // 显示信息窗体
      const info = new AMap.InfoWindow({
        content: `<div style="padding:8px;"><b>${address}</b><br><span style="font-size:12px;color:#999;">该地点尚未分析</span><br><button onclick="alert('请使用命令行运行: python main.py \\"${address}\\"')" style="margin-top:6px;padding:4px 12px;border:none;border-radius:4px;background:#667eea;color:white;cursor:pointer;font-size:12px;">分析该地点</button></div>`,
        offset: new AMap.Pixel(0, -30)
      });
      info.open(map, [lng, lat]);
    } else {
      alert('未找到该地点');
    }
  });
}

// ============ 地图交互增强 ============
function showMapClickPopup(lng, lat) {
  if (!geocoder) return;
  geocoder.getAddress([lng, lat], (status, result) => {
    let address = `${lng.toFixed(5)}, ${lat.toFixed(5)}`;
    if (status === 'complete' && result.regeocode) {
      address = result.regeocode.formattedAddress;
    }

    const content = `
      <div class="info-window">
        <h4>📍 分析该位置</h4>
        <div class="info-row"><span class="label">坐标</span><span class="value">${lng.toFixed(5)}, ${lat.toFixed(5)}</span></div>
        <div class="info-row"><span class="label">地址</span><span class="value" style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:inline-block;">${address}</span></div>
        <div style="margin-top:10px;text-align:center;">
          <button onclick="window.analyzePoint('${address.replace(/'/g, "\\'")}', ${lng}, ${lat})" style="padding:6px 16px;border:none;border-radius:6px;background:linear-gradient(135deg,#667eea,#764ba2);color:white;cursor:pointer;font-size:13px;">分析此地点</button>
        </div>
      </div>
    `;

    clickInfoWindow = new AMap.InfoWindow({
      content: content,
      offset: new AMap.Pixel(0, -10)
    });
    clickInfoWindow.open(map, [lng, lat]);

    clickMarker = new AMap.Marker({
      position: [lng, lat],
      animation: 'AMAP_ANIMATION_DROP'
    });
    clickMarker.setMap(map);
  });
}

function analyzePoint(address, lng, lat) {
  alert(`请使用命令行运行:\npython main.py "${address}"\n\n坐标: ${lng.toFixed(5)}, ${lat.toFixed(5)}`);
}

function toggleMapType() {
  if (!map) return;
  const btn = document.getElementById('map-type-btn');
  if (!satelliteLayer) {
    try {
      satelliteLayer = new AMap.TileLayer.Satellite();
      map.add(satelliteLayer);
      btn.textContent = '🗺️';
      btn.title = '切换标准图';
    } catch(e) { console.log('Satellite not available', e); }
  } else {
    try {
      map.remove(satelliteLayer);
      satelliteLayer = null;
      btn.textContent = '🛰️';
      btn.title = '切换卫星图';
    } catch(e) { console.log('Reset layers failed', e); }
  }
}

function locateCurrentPosition() {
  if (!map) return;
  AMap.plugin('AMap.Geolocation', () => {
    const geo = new AMap.Geolocation({
      enableHighAccuracy: true,
      timeout: 10000,
      zoomToAccuracy: true
    });
    map.addControl(geo);
    geo.getCurrentPosition((status, result) => {
      if (status !== 'complete') {
        alert('定位失败: ' + (result.message || '未知错误'));
      }
    });
  });
}

function clearAllLocations() {
  selectedLocations = [];
  updateCompareUI();
  renderAll();
}

function centerOnLocation(slug) {
  const loc = selectedLocations.find(s => s.slug === slug);
  if (loc && map) {
    map.setZoomAndCenter(14, [loc.data.location.lng, loc.data.location.lat]);
  }
}

// ============ 窗口调整 ============
window.addEventListener('resize', () => {
  if (chartIndex) chartIndex.resize();
  if (chartRadar) chartRadar.resize();
});

// 全局暴露
window.removeLocation = removeLocation;
window.clickLocationFromMap = clickLocationFromMap;
window.analyzePoint = analyzePoint;
window.centerOnLocation = centerOnLocation;
