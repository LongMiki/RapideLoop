import { TowerScene } from './lib/tower.js';

const FLOOR_META = await fetch('./assets/plans/floor-meta.json').then((response) => response.json());
const scenesRoot = document.getElementById('scenes');
const labelsRoot = document.getElementById('floor-labels');
const canvas = document.getElementById('tower-canvas');
const scenes = [];
const FPS = 30;
const DURATION = 60;
// A tiny visual pre-roll keeps the first frame after a hard cut already in motion.
const PREROLL = 0.1;

const SEVERITIES = {
  1: { roman: 'Ⅰ', meaning: '紧急', shape: 'diamond', notification: '强制提醒', detail: '关闭需二次确认', response: '立即响应', alarm: '困人告警', color: '#A63252', bright: '#FF9FB4', tint: '#F6EAED' },
  2: { roman: 'Ⅱ', meaning: '重要', shape: 'triangle', notification: '弹窗提醒', detail: '可收起', response: '当班核实', alarm: '夹人风险', color: '#865616', bright: '#F5C77E', tint: '#F6EFE2' },
  3: { roman: 'Ⅲ', meaning: '关注', shape: 'square', notification: '应用内提示', detail: '不抢焦点', response: '巡检跟进', alarm: '电源异常', color: '#275995', bright: '#9CC8FF', tint: '#ECF1F8' },
  4: { roman: 'Ⅳ', meaning: '记录', shape: 'circle', notification: '静默记录', detail: '不打断当前操作', response: '知悉记录', alarm: '维保到期', color: '#215F50', bright: '#88DDC0', tint: '#EBF2EE' }
};

function mapPoint(floor, u, v) {
  const transform = FLOOR_META[floor].transform;
  return {
    x: 500 + (u - transform.cx) * transform.s,
    y: 500 + (v - transform.cy) * transform.s
  };
}

const MAP = {
  routeStart: mapPoint('1F', 0.528194, 0.783136),
  routeWaypoint: mapPoint('1F', 0.592576, 0.575556),
  routeEnd: mapPoint('1F', 0.613743, 0.504519),
  elev01: mapPoint('1F', 0.34916, 0.512358),
  elev03: mapPoint('1F', 0.613743, 0.504519),
  elev04: mapPoint('1F', 0.396319, 0.48963),
  elev05: mapPoint('1F', 0.50625, 0.57037),
  doorA: mapPoint('3F', 0.350313, 0.478333),
  doorB: mapPoint('3F', 0.650312, 0.478333)
};

const ROUTE_D = `M ${MAP.routeStart.x.toFixed(1)} ${MAP.routeStart.y.toFixed(1)} C ${(MAP.routeStart.x - 6).toFixed(1)} ${(MAP.routeStart.y - 110).toFixed(1)}, ${(MAP.routeWaypoint.x - 62).toFixed(1)} ${(MAP.routeWaypoint.y + 62).toFixed(1)}, ${MAP.routeWaypoint.x.toFixed(1)} ${MAP.routeWaypoint.y.toFixed(1)} C ${(MAP.routeWaypoint.x + 12).toFixed(1)} ${(MAP.routeWaypoint.y - 58).toFixed(1)}, ${(MAP.routeEnd.x - 8).toFixed(1)} ${(MAP.routeEnd.y + 52).toFixed(1)}, ${MAP.routeEnd.x.toFixed(1)} ${MAP.routeEnd.y.toFixed(1)}`;

const pct = (point) => `${(point.x / 10).toFixed(2)}%`;

function shapeSvg(kind, className = '') {
  const glyph = {
    diamond: '<polygon points="50,3 97,50 50,97 3,50"/>',
    triangle: '<polygon points="50,5 96,94 4,94"/>',
    square: '<rect x="9" y="9" width="82" height="82" rx="8"/>',
    circle: '<circle cx="50" cy="50" r="45"/>'
  }[kind];
  return `<svg class="shape-glyph ${className}" viewBox="0 0 100 100" aria-hidden="true" fill="currentColor">${glyph}</svg>`;
}

const QUEUE = [
  { id: 'EL-1203', label: '03 号客梯', floor: '1F', level: 1, location: '5 单元候梯厅' },
  { id: 'EL-1207', label: '07 号客梯', floor: '2F', level: 2, location: '东侧客梯厅' },
  { id: 'EL-1201', label: '01 号客梯', floor: '1F', level: 3, location: '西侧连廊' },
  { id: 'EL-1206', label: '06 号客梯', floor: '2F', level: 4, location: '东侧客梯厅' }
];

function queuePanel({ active = null, cta = false } = {}) {
  const rows = QUEUE.map((item) => {
    const meta = SEVERITIES[item.level];
    const isActive = item.id === active;
    return `
      <div class="q-row ${isActive ? 'is-active' : ''}" data-device="${item.id}">
        <div class="q-glyph" style="color:${meta.color}">${shapeSvg(meta.shape)}</div>
        <div class="q-main">
          <div class="q-title">${item.label} <span class="q-floor">${item.floor}</span>${isActive ? '<span class="q-priority">最高优先级</span>' : ''}</div>
          <div class="q-sub">${item.location} · ${meta.alarm}</div>
        </div>
        <div class="q-response" style="color:${meta.color}">${meta.response === '立即响应' ? '立即响应' : meta.response}</div>
      </div>`;
  }).join('');
  return `
    <aside class="queue-panel ${cta ? 'has-cta' : ''}">
      <div class="queue-head">
        <span>当班告警</span>
        <span class="queue-count">${QUEUE.length}</span>
      </div>
      <div class="queue-rows">${rows}</div>
      ${cta ? '<div class="queue-cta">定位并响应 <span>→</span></div>' : '<div class="queue-foot"><i></i>按四级响应排序</div>'}
    </aside>`;
}

function deviceMarker({ point, label, color, shape, side = 'right', small = false }) {
  return `
    <div class="map-marker ${small ? 'is-small' : ''} name-${side}" style="left:${pct(point)};top:${(point.y / 10).toFixed(2)}%;">
      <span class="marker-shape" style="color:${color}">${small ? '<i></i>' : shapeSvg(shape)}</span>
      ${small ? '' : `<span class="marker-name">${label}</span>`}
    </div>`;
}

function addScene({ id, start, end, className = '', markup = '', timeline, three, labels, labelOpacity }) {
  const element = document.createElement('section');
  element.className = `scene scene-${id} ${className}`.trim();
  element.id = `scene-${id}`;
  element.innerHTML = markup;
  element.style.display = 'none';
  scenesRoot.appendChild(element);
  const tl = gsap.timeline({ paused: true, defaults: { ease: 'power3.out' } });
  if (timeline) timeline({ el: element, tl, duration: end - start, id });
  const scene = { id, start, end, el: element, tl, three, labels, labelOpacity };
  scenes.push(scene);
  return scene;
}

function floorTagMarkup() {
  return ['1F', '2F', '3F'].map((id) => `<div class="floor-tag" data-floor="${id}"><i></i>${id}</div>`).join('');
}

/* ------------------------------------------------------------------ */
/* Simple scenes                                                       */
/* ------------------------------------------------------------------ */

addScene({
  id: 'a1',
  start: 0,
  end: 3.5,
  labels: [],
  markup: `
    <div class="a1-brand">
      <img class="a1-mark" src="./assets/logo.svg" alt="">
      <div class="a1-word">RapideLoop</div>
      <div class="a1-rule"></div>
      <div class="a1-sub">数字孪生运营台</div>
    </div>
    <div class="a1-endnote"><i></i><span>图档导入 · 空间模型 · 响应闭环</span></div>
    <div class="a1-plan-wrap">
      <img class="a1-plan" src="./assets/plans/line-1F.svg" alt="">
      <div class="a1-plan-tag"><i></i>1F · 一层</div>
      <div class="a1-scan"></div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a1-plan'), { opacity: 0, scale: 0.95, x: 70 }, { opacity: 0.96, scale: 1, x: 0, duration: 1.35, ease: 'power3.out' }, 0.05)
      .fromTo(q('.a1-plan'), { scale: 1 }, { scale: 1.025, duration: 2.2, ease: 'sine.inOut' }, 1.25)
      .fromTo(q('.a1-mark'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.55 }, 0.3)
      .fromTo(q('.a1-word'), { opacity: 0, y: 34 }, { opacity: 1, y: 0, duration: 0.75 }, 0.38)
      .fromTo(q('.a1-rule'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.55 }, 0.78)
      .fromTo(q('.a1-sub'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.6 }, 0.72)
      .fromTo(q('.a1-endnote'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.55 }, 0.95)
      .fromTo(q('.a1-plan-tag'), { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 0.4 }, 0.82)
      .fromTo(q('.a1-scan'), { opacity: 0, x: -160 }, { opacity: 0.9, x: 760, duration: 1.6, ease: 'power2.inOut' }, 0.55)
      .to(q('.a1-scan'), { opacity: 0, duration: 0.35 }, 2.1);
  }
});

addScene({
  id: 'a2',
  start: 3.5,
  end: 5.0,
  labels: [],
  markup: `
    <div class="a2-vertical">FLOOR PLAN / 3F</div>
    <div class="a2-plan-wrap">
      <img class="a2-plan" src="./assets/plans/line-3F.svg" alt="">
      <div class="a2-scan"></div>
    </div>
    <div class="a2-title">图档识别</div>
    <div class="a2-rule"></div>
    <div class="a2-tag"><b>03F</b><span>通用识别导入</span></div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a2-plan'), { opacity: 0, x: 80, scale: 0.97 }, { opacity: 0.82, x: 0, scale: 1, duration: 1.1, ease: 'power3.out' }, 0.04)
      .fromTo(q('.a2-title'), { y: 60 }, { y: 0, duration: 0.52, ease: 'power4.out' }, 0.02)
      .fromTo(q('.a2-rule'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.42 }, 0.2)
      .fromTo(q('.a2-tag'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.35 }, 0.32)
      .fromTo(q('.a2-scan'), { opacity: 0, x: -100 }, { opacity: 0.85, x: 760, duration: 1.15, ease: 'power2.inOut' }, 0.12)
      .fromTo(q('.a2-vertical'), { opacity: 0 }, { opacity: 0.55, duration: 0.5 }, 0.35);
  }
});

addScene({
  id: 'a3',
  start: 5.0,
  end: 6.3,
  labels: [],
  markup: `
    <div class="a3-copy">
      <div class="a3-kicker"><span class="rule-blue"></span>3F / 图档识别</div>
      <div class="a3-title">通用识别导入</div>
      <div class="a3-desc">从图档提取墙体、空间与梯门，先得到可校对的候选。</div>
      <div class="a3-chips">
        <span class="chip chip-strong"><i></i>来源 · 通用识别导入</span>
        <span class="chip">整体置信度 0.85</span>
        <span class="chip">近似重建</span>
        <span class="chip chip-warn">坐标需确认</span>
      </div>
      <div class="a3-file"><span>UPLOAD / 3F</span>12-3F-normal.png</div>
    </div>
    <div class="a3-sheet plan-sheet">
      <div class="sheet-label">原始图档 <b>3F</b></div>
      <img class="a3-plan" src="./assets/plans/plan-3F.svg" alt="">
      <div class="a3-scan"></div>
      <i class="crop crop-tl"></i><i class="crop crop-tr"></i><i class="crop crop-bl"></i><i class="crop crop-br"></i>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a3-sheet'), { opacity: 0, x: 80, scale: 0.97 }, { opacity: 1, x: 0, scale: 1, duration: 0.8, ease: 'power3.out' }, 0.02)
      .fromTo(q('.a3-title'), { opacity: 0, y: 44 }, { opacity: 1, y: 0, duration: 0.46, ease: 'power4.out' }, 0.04)
      .fromTo(q('.a3-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.36 }, 0)
      .fromTo(q('.a3-desc'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4 }, 0.18)
      .fromTo(el.querySelectorAll('.a3-chips .chip'), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.05 }, 0.28)
      .fromTo(q('.a3-file'), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.35 }, 0.36)
      .fromTo(q('.a3-scan'), { opacity: 0, x: -20 }, { opacity: 0.8, x: 870, duration: 1.0, ease: 'power2.inOut' }, 0.22);
  }
});

addScene({
  id: 'a4',
  start: 6.3,
  end: 7.6,
  labels: [],
  markup: `
    <div class="a4-sheet plan-sheet">
      <div class="sheet-label">候选层 <b>3F</b></div>
      <img class="a4-plan" src="./assets/plans/plan-3F.svg" alt="">
      <svg class="a4-overlay" viewBox="0 0 1000 1000" aria-hidden="true">
        <rect class="candidate-box candidate-box-a" x="296" y="360" width="112" height="176" rx="16"/>
        <rect class="candidate-box candidate-box-b" x="592" y="360" width="112" height="176" rx="16"/>
      </svg>
      <div class="a4-candidate-label candidate-a" style="left:${pct(MAP.doorA)};top:34.8%;">候选门 A</div>
      <div class="a4-candidate-label candidate-b" style="left:${pct(MAP.doorB)};top:34.8%;">候选门 B</div>
      <div class="a4-scan"></div>
    </div>
    <div class="a4-copy">
      <div class="a4-kicker"><span class="rule-blue"></span>识别候选</div>
      <div class="a4-title">候选 · 置信度</div>
      <div class="a4-source">来源：通用识别导入</div>
      <div class="a4-cands">
        <div class="a4-cand">
          <span class="cand-name">梯门 A</span>
          <span class="cand-score">0.82</span>
          <span class="cand-note">候选梯门</span>
        </div>
        <div class="a4-cand">
          <span class="cand-name">梯门 B</span>
          <span class="cand-score">0.82</span>
          <span class="cand-note">候选梯门</span>
        </div>
      </div>
      <div class="a4-note">整体置信度 0.85 <span>·</span> 仍需人工校对</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a4-sheet'), { opacity: 0, x: -50, scale: 0.98 }, { opacity: 1, x: 0, scale: 1, duration: 0.72, ease: 'power3.out' }, 0)
      .fromTo(q('.a4-title'), { opacity: 0, y: 32 }, { opacity: 1, y: 0, duration: 0.42, ease: 'power4.out' }, 0.04)
      .fromTo(q('.a4-kicker'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, 0)
      .fromTo(q('.a4-source'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32 }, 0.2)
      .fromTo(el.querySelectorAll('.a4-cand'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.1 }, 0.26)
      .fromTo(q('.a4-note'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, 0.46)
      .fromTo(q('.a4-scan'), { opacity: 0, x: -30 }, { opacity: 0.8, x: 850, duration: 1.0, ease: 'power2.inOut' }, 0.1)
      .fromTo(el.querySelectorAll('.candidate-box'), { opacity: 0, strokeDashoffset: 620 }, { opacity: 1, strokeDashoffset: 0, duration: 0.48, stagger: 0.1, ease: 'power2.out' }, 0.14)
      .fromTo(el.querySelectorAll('.a4-candidate-label'), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.3, stagger: 0.1 }, 0.28);
  }
});

addScene({
  id: 'a5',
  start: 7.6,
  end: 8.9,
  labels: [],
  markup: `
    <div class="a5-heading">
      <div class="a5-kicker"><span class="rule-blue"></span>3F / 人工校对</div>
      <div class="a5-title">电梯绑定</div>
    </div>
    <div class="a5-sheet plan-sheet">
      <img class="a5-plan" src="./assets/plans/plan-3F.svg" alt="">
      <svg class="a5-overlay" viewBox="0 0 1000 1000" aria-hidden="true">
        <rect class="bind-box bind-box-a" x="296" y="360" width="112" height="176" rx="16"/>
        <rect class="bind-box bind-box-b" x="592" y="360" width="112" height="176" rx="16"/>
      </svg>
      <div class="a5-check a5-check-a" style="left:${pct(MAP.doorA)};top:34.8%;"><span>✓</span></div>
      <div class="a5-check a5-check-b" style="left:${pct(MAP.doorB)};top:34.8%;"><span>✓</span></div>
    </div>
    <div class="a5-panel">
      <div class="a5-panel-head"><span>人工校对</span><small>候选梯门 → 客梯</small></div>
      <div class="bind-row">
        <div class="bind-from">梯门 A</div>
        <div class="bind-arrow">→</div>
        <div class="bind-target"><b>09 号客梯</b><small>EL-1209</small></div>
        <div class="bind-status">
          <span class="status-pending">待确认</span>
          <span class="status-done"><i>✓</i>已确认</span>
        </div>
      </div>
      <div class="bind-row">
        <div class="bind-from">梯门 B</div>
        <div class="bind-arrow">→</div>
        <div class="bind-target"><b>10 号客梯</b><small>EL-1210</small></div>
        <div class="bind-status">
          <span class="status-pending">待确认</span>
          <span class="status-done"><i>✓</i>已确认</span>
        </div>
      </div>
      <div class="a5-foot"><span>来源</span>通用识别导入 · 人工绑定</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a5-title'), { opacity: 0, y: 38 }, { opacity: 1, y: 0, duration: 0.45, ease: 'power4.out' }, 0.02)
      .fromTo(q('.a5-kicker'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, 0)
      .fromTo(q('.a5-sheet'), { opacity: 0, x: -40, scale: 0.98 }, { opacity: 1, x: 0, scale: 1, duration: 0.62, ease: 'power3.out' }, 0.04)
      .fromTo(q('.a5-panel'), { opacity: 0, x: 50, y: 10 }, { opacity: 1, x: 0, y: 0, duration: 0.65, ease: 'power3.out' }, 0.08)
      .fromTo(el.querySelectorAll('.bind-row'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.36, stagger: 0.1 }, 0.26)
      .fromTo(el.querySelectorAll('.bind-box'), { opacity: 0, strokeDashoffset: 620 }, { opacity: 1, strokeDashoffset: 0, duration: 0.42, stagger: 0.08 }, 0.18)
      .fromTo(el.querySelectorAll('.a5-check'), { opacity: 0, scale: 0.6 }, { opacity: 1, scale: 1, duration: 0.3, stagger: 0.1, ease: 'back.out(1.7)' }, 0.42)
      .to(el.querySelectorAll('.status-pending'), { opacity: 0, duration: 0.16, stagger: 0.08 }, 0.42)
      .fromTo(el.querySelectorAll('.status-done'), { opacity: 0, x: 8 }, { opacity: 1, x: 0, duration: 0.25, stagger: 0.08 }, 0.5)
      .fromTo(q('.a5-foot'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.52);
  }
});

addScene({
  id: 'a6',
  start: 8.9,
  end: 10.2,
  labels: [],
  markup: `
    <div class="a6-heading">
      <div class="a6-kicker"><span class="rule-blue"></span>3F / 发布</div>
      <div class="a6-title">发布到 3D 主场景</div>
      <div class="a6-sub">3F · 通用识别导入</div>
    </div>
    <div class="a6-steps">
      <div class="a6-track"><i class="a6-track-fill"></i></div>
      ${['草稿', '提交', '审批', '发布'].map((label, index) => `
        <div class="a6-step ${index === 3 ? 'is-current' : 'is-done'}">
          <span class="a6-node">${index < 3 ? '✓' : '4'}</span>
          <span class="a6-label">${label}</span>
        </div>`).join('')}
    </div>
    <div class="a6-button"><span class="a6-cube">◈</span>发布到 3D <span class="a6-arrow">→</span></div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a6-title'), { opacity: 0, y: 38 }, { opacity: 1, y: 0, duration: 0.44, ease: 'power4.out' }, 0.02)
      .fromTo(q('.a6-kicker'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, 0)
      .fromTo(q('.a6-sub'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.3 }, 0.2)
      .fromTo(q('.a6-steps'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.45 }, 0.08)
      .fromTo(q('.a6-track-fill'), { scaleX: 0 }, { scaleX: 1, duration: 0.55, ease: 'power2.out' }, 0.12)
      .fromTo(el.querySelectorAll('.a6-step'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.08 }, 0.1)
      .fromTo(q('.a6-button'), { opacity: 0, y: 24, scale: 0.96 }, { opacity: 1, y: 0, scale: 1, duration: 0.4, ease: 'back.out(1.4)' }, 0.42)
      .to(q('.a6-button'), { scale: 0.96, duration: 0.12, ease: 'power2.in' }, 0.76)
      .to(q('.a6-button'), { scale: 1, duration: 0.18, ease: 'power2.out' }, 0.88)
      .to(q('.a6-button'), { boxShadow: '0 0 0 12px rgba(75,85,191,.13)', duration: 0.22 }, 0.76);
  }
});

addScene({
  id: 'b1',
  start: 18.0,
  end: 19.4,
  labels: [],
  markup: `
    <div class="b1-copy">
      <div class="b1-kicker"><span class="rule-blue"></span>1F / 室内地图</div>
      <div class="b1-num">1F</div>
      <div class="b1-sub">12号楼 · 一层</div>
    </div>
    <div class="b1-plan"><img src="./assets/plans/plan-1F.svg" alt=""></div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.b1-plan'), { opacity: 0, scale: 1.08, x: 70 }, { opacity: 1, scale: 1, x: 0, duration: 1.1, ease: 'power3.out' }, 0)
      .fromTo(q('.b1-num'), { opacity: 0, y: 64 }, { opacity: 1, y: 0, duration: 0.52, ease: 'power4.out' }, 0.02)
      .fromTo(q('.b1-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.34 }, 0)
      .fromTo(q('.b1-sub'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4 }, 0.2);
  }
});

addScene({
  id: 'b2',
  start: 19.4,
  end: 22.0,
  labels: [],
  markup: `
    <div class="b2-kicker"><span class="rule-blue"></span>1F / 设备、事件、楼层联动</div>
    ${queuePanel({ cta: false })}
    <div class="b2-plan map-frame">
      <img src="./assets/plans/plan-1F.svg" alt="">
      ${deviceMarker({ point: MAP.elev03, label: '03 号客梯', color: SEVERITIES[1].color, shape: SEVERITIES[1].shape, side: 'right' })}
      ${deviceMarker({ point: MAP.elev01, label: '01 号客梯', color: SEVERITIES[3].color, shape: SEVERITIES[3].shape, side: 'left' })}
      ${deviceMarker({ point: MAP.elev04, label: '04', color: '#8A93A3', shape: 'circle', small: true })}
      ${deviceMarker({ point: MAP.elev05, label: '05', color: '#8A93A3', shape: 'circle', small: true })}
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.b2-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35 }, 0)
      .fromTo(q('.queue-panel'), { opacity: 0, x: -46 }, { opacity: 1, x: 0, duration: 0.55, ease: 'power3.out' }, 0.02)
      .fromTo(q('.queue-panel').querySelectorAll('.q-row'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.06 }, 0.16)
      .fromTo(q('.b2-plan'), { opacity: 0, scale: 1.04, x: 32 }, { opacity: 1, scale: 1, x: 0, duration: 0.7, ease: 'power3.out' }, 0.04)
      .fromTo(q('.b2-plan').querySelectorAll('.map-marker'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.34, stagger: 0.08, ease: 'back.out(1.6)' }, 0.34);
  }
});

addScene({
  id: 'b4',
  start: 23.2,
  end: 28.0,
  labels: [],
  markup: `
    <div class="b4-kicker"><span class="rule-blue"></span>四级告警 / 统一响应带</div>
    <div class="b4-plan map-frame">
      <img src="./assets/plans/plan-1F.svg" alt="">
      <div class="map-focus-ring" style="left:${pct(MAP.elev03)};top:${(MAP.elev03.y / 10).toFixed(2)}%;"></div>
      ${deviceMarker({ point: MAP.elev03, label: '03 号客梯', color: SEVERITIES[1].color, shape: SEVERITIES[1].shape, side: 'right' })}
      ${deviceMarker({ point: MAP.elev01, label: '01 号客梯', color: SEVERITIES[3].color, shape: SEVERITIES[3].shape, side: 'left' })}
    </div>
    <div class="command-rail">
      <div class="rail-title"><span>告警响应</span><small>四级分级 · 演示响应口径</small></div>
      <div class="rail-levels">
        ${[1, 2, 3, 4].map((level) => {
          const meta = SEVERITIES[level];
          return `<div class="rail-level">
            <span class="rail-glyph" style="color:${meta.bright}">${shapeSvg(meta.shape)}</span>
            <span class="rail-copy"><b>${meta.roman} ${meta.meaning}</b><small>${meta.notification}</small></span>
          </div>`;
        }).join('')}
      </div>
      <div class="rail-priority">
        <span class="rail-prio-label">最高优先级</span>
        <span class="rail-prio-title">Ⅰ级告警 · 03 号客梯</span>
        <span class="rail-prio-sub">电梯困人 · 5 单元候梯厅</span>
        <span class="rail-prio-action">定位并响应 <i>→</i></span>
      </div>
      <div class="rail-sweep"></div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.b4-kicker'), { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: 0.32 }, 0)
      .fromTo(q('.b4-plan'), { opacity: 0, scale: 1.035 }, { opacity: 0.64, scale: 1, duration: 1.1, ease: 'power3.out' }, 0.02)
      .fromTo(q('.command-rail'), { opacity: 0, y: -250 }, { opacity: 1, y: 0, duration: 0.9, ease: 'power4.out' }, 0.06)
      .fromTo(q('.command-rail'), { scaleY: 1.12 }, { scaleY: 1, duration: 0.55, ease: 'power2.out' }, 0.16)
      .fromTo(q('.rail-priority'), { opacity: 0, x: 34 }, { opacity: 1, x: 0, duration: 0.5 }, 0.76)
      .fromTo(q('.rail-sweep'), { opacity: 0, x: -300 }, { opacity: 0.8, x: 1600, duration: 1.7, ease: 'power2.inOut' }, 0.92)
      .fromTo(el.querySelectorAll('.rail-level'), { opacity: 0.55 }, { opacity: 1, duration: 0.28, stagger: 0.16, ease: 'power2.out' }, 1.2)
      .fromTo(el.querySelectorAll('.rail-level .rail-glyph'), { scale: 0.74 }, { scale: 1, duration: 0.42, stagger: 0.16, ease: 'back.out(1.7)' }, 1.2)
      .fromTo(q('.rail-prio-action'), { scale: 0.93, opacity: 0.72 }, { scale: 1, opacity: 1, duration: 0.36, ease: 'back.out(1.5)' }, 2.4)
      .fromTo(q('.map-focus-ring'), { opacity: 0, scale: 0.7 }, { opacity: 0.8, scale: 1, duration: 0.5, ease: 'power2.out' }, 2.16)
      .to(q('.map-focus-ring'), { scale: 1.12, opacity: 0.28, duration: 0.65, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 2.6)
      .to(q('.command-rail'), { scale: 1.012, duration: 1.5, ease: 'sine.inOut' }, 3.0)
      .to(q('.b4-plan'), { scale: 1.025, duration: 2.0, ease: 'sine.inOut' }, 1.2);
  }
});

addScene({
  id: 'c1',
  start: 28.0,
  end: 30.8,
  labels: [],
  markup: `
    ${[1, 2, 3, 4].map((level) => {
      const meta = SEVERITIES[level];
      return `
        <div class="level-panel level-${level}" style="--level-color:${meta.color};--level-tint:${meta.tint};--level-bright:${meta.bright};">
          <div class="level-shape-back">${shapeSvg(meta.shape)}</div>
          <div class="level-copy">
            <div class="level-kicker"><span>${meta.roman} 级告警</span><b>${meta.meaning}</b></div>
            <div class="level-title">${meta.notification}</div>
            <div class="level-sub">${meta.detail}</div>
          </div>
          <div class="level-shape">${shapeSvg(meta.shape)}</div>
        </div>`;
    }).join('')}
  `,
  timeline: ({ el, tl }) => {
    const panels = [...el.querySelectorAll('.level-panel')];
    const beat = (panel, start, index) => {
      const q = (selector) => panel.querySelector(selector);
      if (index > 0) tl.set(panels[index - 1], { autoAlpha: 0 }, start + PREROLL).set(panel, { autoAlpha: 1 }, start + PREROLL);
      tl.fromTo(q('.level-shape-back'), { opacity: 0, scale: 0.86, rotate: -4 }, { opacity: 0.10, scale: 1, rotate: 0, duration: 0.58, ease: 'power3.out' }, start)
        .fromTo(q('.level-shape'), { scale: 0.80, y: 28 }, { scale: 1, y: 0, duration: 0.48, ease: 'back.out(1.15)' }, start + 0.04)
        .fromTo(q('.level-kicker'), { y: 18 }, { y: 0, duration: 0.28 }, start + 0.02)
        .fromTo(q('.level-title'), { y: 50 }, { y: 0, duration: 0.38, ease: 'power4.out' }, start + 0.05)
        .fromTo(q('.level-sub'), { y: 20 }, { y: 0, duration: 0.32 }, start + 0.14);
    };
    beat(panels[0], 0, 0);
    beat(panels[1], 0.7, 1);
    beat(panels[2], 1.4, 2);
    beat(panels[3], 2.1, 3);
  }
});

addScene({
  id: 'c2',
  start: 30.8,
  end: 34.0,
  labels: [],
  markup: `
    <div class="c2-kicker"><span class="rule-blue"></span>1F / 最高优先级</div>
    ${queuePanel({ active: 'EL-1203', cta: true })}
    <div class="c2-plan map-frame">
      <img src="./assets/plans/plan-1F.svg" alt="">
      <div class="map-focus-ring" style="left:${pct(MAP.elev03)};top:${(MAP.elev03.y / 10).toFixed(2)}%;"></div>
      ${deviceMarker({ point: MAP.elev03, label: '03 号客梯', color: SEVERITIES[1].color, shape: SEVERITIES[1].shape, side: 'right' })}
      ${deviceMarker({ point: MAP.elev01, label: '01 号客梯', color: SEVERITIES[3].color, shape: SEVERITIES[3].shape, side: 'left' })}
      ${deviceMarker({ point: MAP.elev04, label: '04', color: '#8A93A3', shape: 'circle', small: true })}
      ${deviceMarker({ point: MAP.elev05, label: '05', color: '#8A93A3', shape: 'circle', small: true })}
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.c2-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35 }, 0)
      .fromTo(q('.queue-panel'), { opacity: 0, x: -45 }, { opacity: 1, x: 0, duration: 0.55, ease: 'power3.out' }, 0.02)
      .fromTo(q('.queue-panel').querySelectorAll('.q-row'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.32, stagger: 0.06 }, 0.16)
      .fromTo(q('.queue-cta'), { opacity: 0, y: 20 }, { opacity: 1, y: 0, duration: 0.4, ease: 'power3.out' }, 0.5)
      .fromTo(q('.c2-plan'), { opacity: 0, scale: 1.04, x: 30 }, { opacity: 1, scale: 1, x: 0, duration: 0.75, ease: 'power3.out' }, 0.04)
      .fromTo(q('.c2-plan').querySelectorAll('.map-marker'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.34, stagger: 0.07, ease: 'back.out(1.6)' }, 0.38)
      .fromTo(q('.map-focus-ring'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.5, ease: 'power2.out' }, 0.58)
      .to(q('.map-focus-ring'), { scale: 1.15, opacity: 0.28, duration: 0.7, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 1.2)
      .to(q('.c2-plan'), { scale: 1.025, duration: 2.0, ease: 'sine.inOut' }, 1.2)
      .to(q('.queue-cta'), { scale: 1.035, duration: 0.35, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 1.3);
  }
});

addScene({
  id: 'c3',
  start: 34.0,
  end: 38.0,
  labels: [],
  markup: `
    <div class="c3-copy">
      <div class="c3-kicker"><span class="rule-blue"></span>1F / 路线</div>
      <div class="c3-title">救援路线</div>
      <div class="c3-chip"><i></i>示意路线 · ETA 待核验</div>
    </div>
    <div class="c3-plan map-frame">
      <img src="./assets/plans/plan-1F.svg" alt="">
      <svg class="c3-route-svg" viewBox="0 0 1000 1000" aria-hidden="true">
        <defs>
          <clipPath id="c3-route-clip"><rect class="c3-clip" x="420" y="840" width="260" height="0"/></clipPath>
        </defs>
        <g clip-path="url(#c3-route-clip)">
          <path class="c3-route-line" d="${ROUTE_D}"/>
          <circle class="route-start" cx="${MAP.routeStart.x.toFixed(1)}" cy="${MAP.routeStart.y.toFixed(1)}" r="18"/>
          <circle class="route-waypoint" cx="${MAP.routeWaypoint.x.toFixed(1)}" cy="${MAP.routeWaypoint.y.toFixed(1)}" r="13"/>
        </g>
      </svg>
      ${deviceMarker({ point: MAP.elev03, label: '03 号客梯', color: SEVERITIES[1].color, shape: SEVERITIES[1].shape, side: 'right' })}
      <div class="route-start-label" style="left:${pct(MAP.routeStart)};top:${(MAP.routeStart.y / 10).toFixed(2)}%;">起点</div>
    </div>
    <div class="c3-insert">
      <div class="c3-insert-label">路线细节</div>
      <div class="c3-insert-chip"><i></i>示意路线 · ETA 待核验</div>
      <div class="c3-insert-seq">入户门厅 <span>→</span> 5 单元候梯厅 <span>→</span> 03 号客梯</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.c3-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35 }, 0)
      .fromTo(q('.c3-title'), { opacity: 0, y: 48 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power4.out' }, 0.04)
      .fromTo(q('.c3-chip'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.35 }, 0.28)
      .fromTo(q('.c3-plan'), { opacity: 0, scale: 1.04 }, { opacity: 1, scale: 1, duration: 0.7, ease: 'power3.out' }, 0.04)
      .fromTo(q('.c3-plan').querySelectorAll('.map-marker'), { opacity: 0, scale: 0.7 }, { opacity: 1, scale: 1, duration: 0.34, ease: 'back.out(1.6)' }, 0.45)
      .fromTo(q('.route-start-label'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.45)
      .fromTo(q('.c3-clip'), { attr: { y: 840, height: 0 } }, { attr: { y: 360, height: 480 }, duration: 1.65, ease: 'power2.inOut' }, 0.55)
      .fromTo(q('.c3-route-svg'), { opacity: 0 }, { opacity: 1, duration: 0.15 }, 0.5)
      .fromTo(q('.route-start'), { attr: { r: 0 } }, { attr: { r: 18 }, duration: 0.28, ease: 'back.out(1.6)' }, 0.55)
      .fromTo(q('.route-waypoint'), { attr: { r: 0 } }, { attr: { r: 13 }, duration: 0.25, ease: 'back.out(1.6)' }, 1.3)
      .set(q('.c3-insert'), { autoAlpha: 1 }, 3.2 + PREROLL)
      .set(q('.c3-chip'), { autoAlpha: 0 }, 3.2 + PREROLL);
  }
});

addScene({
  id: 'c4',
  start: 38.0,
  end: 43.0,
  labels: [],
  markup: `
    <div class="c4-kicker"><span class="rule-blue"></span>1F / 03 号客梯 · 困人救援</div>
    <div class="c4-title">处置流程可追踪</div>
    <div class="c4-stat">
      <div class="c4-stat-line"><b>4</b><span>/5</span></div>
      <div class="c4-stat-label">当前流程</div>
      <div class="c4-stat-current">核验闭环</div>
    </div>
    <div class="c4-panel">
      <div class="c4-panel-head">
        <div><span class="c4-panel-title">困人救援</span><small>五步处置流程</small></div>
        <div class="c4-panel-meta">事件 <b>09:32–09:49</b></div>
      </div>
      <div class="c4-body">
        <div class="c4-steps">
          ${[
            ['告警确认', '确认告警并上报值班长'],
            ['记录派单', '等待明确接单或改派'],
            ['明确接单', '跟踪处置人员到场'],
            ['到场反馈', '核验人员确认与现场结果'],
            ['核验闭环', '核验人员结果并登记后续接管']
          ].map(([label, action], index) => `
            <div class="c4-step ${index === 4 ? 'is-current' : 'is-done'}">
              <div class="c4-step-mark">${index < 4 ? '✓' : '5'}</div>
              <div class="c4-step-copy"><b>${label}</b><small>${action}</small></div>
              <div class="c4-step-state">${index < 4 ? '已完成' : '当前'}</div>
            </div>`).join('')}
        </div>
        <div class="c4-events">
          ${[
            ['09:32', '困人告警', '已记录', 'ok'],
            ['09:35', '记录派单', '待接单', 'wait'],
            ['09:39', '明确接单', '已记录', 'ok'],
            ['09:44', '人员确认', '待核验', 'wait'],
            ['09:49', '设备接管', '已归档', 'ok']
          ].map(([time, title, status, tone]) => `
            <div class="c4-event">
              <span class="c4-time">${time}</span>
              <span class="c4-event-title">${title}</span>
              <span class="c4-event-status ${tone}">${status}</span>
            </div>`).join('')}
        </div>
      </div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.c4-kicker'), { opacity: 0, y: 14 }, { opacity: 1, y: 0, duration: 0.35 }, 0)
      .fromTo(q('.c4-title'), { opacity: 0, y: 46 }, { opacity: 1, y: 0, duration: 0.55, ease: 'power4.out' }, 0.04)
      .fromTo(q('.c4-stat'), { opacity: 0, y: 24 }, { opacity: 1, y: 0, duration: 0.5 }, 0.22)
      .fromTo(q('.c4-panel'), { opacity: 0, y: 30, scale: 0.985 }, { opacity: 1, y: 0, scale: 1, duration: 0.7, ease: 'power3.out' }, 0.14)
      .fromTo(el.querySelectorAll('.c4-step'), { opacity: 0, x: -16 }, { opacity: 1, x: 0, duration: 0.38, stagger: 0.09 }, 0.3)
      .fromTo(el.querySelectorAll('.c4-event'), { opacity: 0, x: 16 }, { opacity: 1, x: 0, duration: 0.38, stagger: 0.09 }, 0.42)
      .fromTo(q('.c4-step.is-current'), { boxShadow: 'inset 0 0 0 0 rgba(75,85,191,0)' }, { boxShadow: 'inset 0 0 0 2px rgba(75,85,191,.22)', duration: 0.45 }, 1.05)
      .to(q('.c4-step.is-current'), { boxShadow: 'inset 0 0 0 2px rgba(75,85,191,.10)', duration: 0.9, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 1.55)
      .to(q('.c4-panel'), { scale: 1.012, duration: 3.3, ease: 'sine.inOut' }, 1.25);
  }
});

addScene({
  id: 'c5',
  start: 43.0,
  end: 46.0,
  labels: [],
  markup: `
    ${[
      { level: 2, device: '07 号客梯', floor: '2F', alarm: '夹人风险', route: '核实路线', hasRoute: true },
      { level: 3, device: '01 号客梯', floor: '1F', alarm: '电源异常', route: '巡检路线', hasRoute: true },
      { level: 4, device: '06 号客梯', floor: '2F', alarm: '维保到期', route: '不生成救援路线', hasRoute: false }
    ].map((item) => {
      const meta = SEVERITIES[item.level];
      return `
        <div class="c5-panel c5-panel-${item.level}" style="--level-color:${meta.color};--level-tint:${meta.tint};--level-bright:${meta.bright};">
          <div class="c5-shape-back">${shapeSvg(meta.shape)}</div>
          <div class="c5-shape">${shapeSvg(meta.shape)}</div>
          <div class="c5-copy">
            <div class="c5-kicker"><span>${meta.roman} 级告警</span><b>${meta.meaning}</b></div>
            <div class="c5-title">${meta.response}</div>
            <div class="c5-device">${item.device} · ${item.floor} · ${item.alarm}</div>
            <div class="c5-route">
              <span class="c5-route-label">${item.route}</span>
              ${item.hasRoute
                ? `<svg class="c5-route-svg" viewBox="0 0 420 120" aria-hidden="true">
                    <path class="c5-route-path" d="M18 92 C 96 92, 112 28, 208 28 S 336 66, 402 38"/>
                    <circle class="c5-route-dot" cx="18" cy="92" r="9"/>
                    <circle class="c5-route-dot" cx="402" cy="38" r="9"/>
                  </svg>`
                : `<svg class="c5-route-svg c5-no-route-svg" viewBox="0 0 420 120" aria-hidden="true">
                    <circle class="c5-no-route-ring" cx="210" cy="60" r="34"/>
                    <path class="c5-no-route-slash" d="M186 36 L234 84"/>
                  </svg>`}
            </div>
          </div>
        </div>`;
    }).join('')}
  `,
  timeline: ({ el, tl }) => {
    const panels = [...el.querySelectorAll('.c5-panel')];
    const beat = (panel, start, index) => {
      const q = (selector) => panel.querySelector(selector);
      if (index > 0) tl.set(panels[index - 1], { autoAlpha: 0 }, start + PREROLL).set(panel, { autoAlpha: 1 }, start + PREROLL);
      tl.fromTo(q('.c5-shape-back'), { opacity: 0, scale: 0.88, rotate: 3 }, { opacity: 0.10, scale: 1, rotate: 0, duration: 0.66, ease: 'power3.out' }, start)
        .fromTo(q('.c5-shape'), { scale: 0.85, x: -20 }, { scale: 1, x: 0, duration: 0.55, ease: 'back.out(1.12)' }, start + 0.03)
        .fromTo(q('.c5-kicker'), { y: 18 }, { y: 0, duration: 0.28 }, start + 0.02)
        .fromTo(q('.c5-title'), { y: 40 }, { y: 0, duration: 0.38, ease: 'power4.out' }, start + 0.04)
        .fromTo(q('.c5-device'), { y: 18 }, { y: 0, duration: 0.32 }, start + 0.14)
        .fromTo(q('.c5-route'), { y: 18 }, { y: 0, duration: 0.34 }, start + 0.22);
      if (q('.c5-route-path')) {
        tl.fromTo(q('.c5-route-path'), { strokeDashoffset: 620 }, { strokeDashoffset: 0, duration: 0.46, ease: 'power2.out' }, start + 0.26);
      }
      if (q('.c5-no-route-slash')) {
        tl.fromTo(q('.c5-no-route-slash'), { opacity: 0, scale: 0.5 }, { opacity: 1, scale: 1, duration: 0.3, ease: 'back.out(1.6)' }, start + 0.28);
      }
    };
    beat(panels[0], 0, 0);
    beat(panels[1], 1, 1);
    beat(panels[2], 2, 2);
  }
});

addScene({
  id: 'd2',
  start: 50.0,
  end: 54.0,
  labels: [],
  markup: `
    <div class="d2-ghost"><img src="./assets/plans/line-1F.svg" alt=""></div>
    <svg class="d2-route-svg" viewBox="0 0 1920 1080" aria-hidden="true">
      <path class="d2-route-line" d="M 430 770 C 520 748, 590 624, 665 540"/>
    </svg>
    <div class="d2-loop">
      <svg viewBox="0 0 760 760" aria-hidden="true">
        <circle class="d2-loop-line" cx="380" cy="380" r="300" transform="rotate(180 380 380)"/>
      </svg>
    </div>
    ${[
      { level: 1, kind: 'diamond', left: 885, top: 165, dx: -620, dy: -90 },
      { level: 2, kind: 'triangle', left: 1185, top: 465, dx: 300, dy: -360 },
      { level: 3, kind: 'square', left: 885, top: 765, dx: 600, dy: 95 },
      { level: 4, kind: 'circle', left: 585, top: 465, dx: -330, dy: 320 }
    ].map((item) => `
      <div class="d2-shape d2-shape-${item.level}" data-dx="${item.dx}" data-dy="${item.dy}" style="left:${item.left}px;top:${item.top}px;color:${SEVERITIES[item.level].color};">
        ${shapeSvg(item.kind)}
      </div>`).join('')}
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.d2-ghost'), { opacity: 0 }, { opacity: 0.18, duration: 0.9 }, 0.05)
      .fromTo(q('.d2-route-line'), { opacity: 0, strokeDashoffset: 600 }, { opacity: 1, strokeDashoffset: 0, duration: 0.95, ease: 'power2.inOut' }, 0.25)
      .fromTo(el.querySelectorAll('.d2-shape'), { opacity: 0 }, { opacity: 1, duration: 0.4, stagger: 0.08 }, 0.25)
      .fromTo(el.querySelectorAll('.d2-shape'), {
        x: (index, target) => Number(target.dataset.dx),
        y: (index, target) => Number(target.dataset.dy),
        scale: 0.85
      }, {
        duration: 1.75,
        ease: 'power3.inOut',
        x: 0,
        y: 0,
        scale: 1,
        stagger: 0.08
      }, 0.58)
      .fromTo(q('.d2-loop-line'), { opacity: 0, strokeDashoffset: 1886 }, { opacity: 1, strokeDashoffset: 0, duration: 1.75, ease: 'power2.inOut' }, 0.95)
      .to(q('.d2-route-line'), { opacity: 0, duration: 0.7, ease: 'power2.out' }, 2.2)
      .to(q('.d2-ghost'), { opacity: 0.06, duration: 0.8, ease: 'power2.out' }, 2.15)
      .to(q('.d2-loop'), { scale: 1.025, duration: 1.35, ease: 'sine.inOut' }, 2.4);
  }
});

addScene({
  id: 'b3',
  start: 22.0,
  end: 23.2,
  labels: [],
  markup: `
    <div class="b3-shapes">
      ${[1, 2, 3, 4].map((level) => `<div class="b3-shape" style="color:${SEVERITIES[level].color}">${shapeSvg(SEVERITIES[level].shape)}<span>0${level}</span></div>`).join('')}
    </div>
    <div class="b3-title">四级告警</div>
    <div class="b3-rule"></div>
    <div class="b3-sub">同一事件，<br>四种提醒方式。</div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(el.querySelectorAll('.b3-shape'), { y: 116, scale: 0.86 }, { y: 0, scale: 1, duration: 0.44, stagger: 0.055, ease: 'power3.out' }, 0)
      .fromTo(q('.b3-title'), { y: 70 }, { y: 0, duration: 0.46, ease: 'power4.out' }, 0.06)
      .fromTo(q('.b3-rule'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.35 }, 0.2)
      .fromTo(q('.b3-sub'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.35 }, 0.25);
  }
});

addScene({
  id: 'e1',
  start: 54.0,
  end: 57.0,
  labels: [],
  markup: `
    <div class="brand-lockup-wrap">
      <img class="brand-mark-large" src="./assets/logo.svg" alt="">
      <div class="brand-word-large">RapideLoop</div>
      <div class="brand-sub-large">数字孪生运营台</div>
      <div class="brand-rule-large"></div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.brand-mark-large'), { opacity: 0, y: 34, scale: 0.86 }, { opacity: 1, y: 0, scale: 1, duration: 0.95, ease: 'power3.out' }, 0.08)
      .fromTo(q('.brand-word-large'), { opacity: 0, y: 38 }, { opacity: 1, y: 0, duration: 0.9 }, 0.34)
      .fromTo(q('.brand-sub-large'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.6 }, 0.7)
      .fromTo(q('.brand-rule-large'), { scaleX: 0, opacity: 0 }, { scaleX: 1, opacity: 1, duration: 0.6 }, 0.78)
      .fromTo(q('.brand-mark-large'), { scale: 1 }, { scale: 1.025, duration: 2.4, ease: 'sine.inOut' }, 1.0);
  }
});

addScene({
  id: 'e2',
  start: 57.0,
  end: 60.0,
  labels: [],
  markup: `
    <div class="brand-lockup-wrap">
      <img class="brand-mark-large" src="./assets/logo.svg" alt="">
      <div class="brand-word-large">RapideLoop</div>
      <div class="brand-sub-large">数字孪生运营台</div>
    </div>
    <div class="brand-end-card">
      <div class="brand-url">github.com/LongMiki/RapideLoop</div>
      <div class="brand-demo">演示数据 · 本地优先 · 非生产系统</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.brand-word-large'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5 }, 0.02)
      .fromTo(q('.brand-url'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.65 }, 0.55)
      .fromTo(q('.brand-demo'), { opacity: 0, y: 10 }, { opacity: 1, y: 0, duration: 0.5 }, 0.88);
  }
});

/* ------------------------------------------------------------------ */
/* 3D scenes: A7, A8, D1                                                */
/* ------------------------------------------------------------------ */

addScene({
  id: 'a7',
  start: 10.2,
  end: 13.5,
  labels: [],
  markup: `
    <div class="a7-copy">
      <div class="a7-kicker"><span class="rule-blue"></span>3D / 通用识别导入</div>
      <div class="a7-big">3F</div>
      <div class="a7-note">发布到 3D 主场景</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a7-kicker'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.45 }, 0.05)
      .fromTo(q('.a7-big'), { opacity: 0, y: 70 }, { opacity: 1, y: 0, duration: 0.7, ease: 'power4.out' }, 0.1)
      .fromTo(q('.a7-note'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.45 }, 0.36);
  },
  three: (localTime) => {
    const grow = Math.min(1, Math.max(0, localTime / 1.7));
    const easeGrow = 1 - Math.pow(1 - grow, 3);
    const scaleY = 0.12 + 0.88 * easeGrow;
    tower.setFloorVisibility({ '1F': false, '2F': false, '3F': true });
    tower.setRouteVisible(false);
    tower.setFloorScaleById('3F', scaleY);
    tower.setView({
      az: 0.55 + 0.12 * easeGrow,
      el: 1.02 - 0.46 * easeGrow,
      radius: 84 - 6 * easeGrow,
      targetX: -7,
      targetY: 7.25,
      targetZ: 0,
      zoom: 1,
      gap: 0
    });
  }
});

addScene({
  id: 'a8',
  start: 13.5,
  end: 18.0,
  labels: (localTime) => localTime > 1.15 ? ['1F', '2F', '3F'] : [],
  markup: `
    <div class="a8-copy">
      <div class="a8-kicker"><span class="rule-blue"></span>3D 多楼层运营</div>
      <div class="a8-note">1F · 2F · 3F</div>
    </div>
  `,
  timeline: ({ el, tl }) => {
    const q = (selector) => el.querySelector(selector);
    tl.fromTo(q('.a8-kicker'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5 }, 0.08)
      .fromTo(q('.a8-note'), { opacity: 0, y: 18 }, { opacity: 1, y: 0, duration: 0.5 }, 0.34);
  },
  three: (localTime) => {
    const explode = Math.min(1, Math.max(0, localTime / 2.4));
    const easeExplode = 1 - Math.pow(1 - explode, 3);
    const orbit = localTime / 4.5;
    tower.setFloorVisibility({ '1F': true, '2F': true, '3F': true });
    tower.setRouteVisible(false);
    tower.setFloorScale(1);
    tower.setView({
      az: 0.56 + 0.38 * orbit,
      el: 0.56 - 0.04 * orbit,
      radius: 88,
      targetX: -8,
      targetY: 7.9,
      targetZ: 0,
      zoom: 1,
      gap: 3.4 * easeExplode
    });
  }
});

addScene({
  id: 'd1',
  start: 46.0,
  end: 50.0,
  labels: ['1F', '2F', '3F'],
  markup: '',
  timeline: ({ tl }) => {
    tl.to({}, { duration: 4.0 }, 0);
  },
  three: (localTime) => {
    const p = Math.min(1, Math.max(0, localTime / 4));
    const ease = p * p * (3 - 2 * p);
    tower.setFloorVisibility({ '1F': true, '2F': true, '3F': true });
    tower.setRouteVisible(true);
    tower.setFloorScale(1);
    tower.setView({
      az: 0.72 - 0.16 * ease,
      el: 0.54 + 0.02 * ease,
      radius: 92 + 34 * ease,
      targetX: -4,
      targetY: 8.1,
      targetZ: 0,
      zoom: 1,
      gap: 3.4
    });
  }
});

/* ------------------------------------------------------------------ */
/* Scene controller                                                    */
/* ------------------------------------------------------------------ */

let tower = null;
const labelElements = new Map();

for (const id of ['1F', '2F', '3F']) {
  const element = document.createElement('div');
  element.className = 'floor-tag';
  element.dataset.floor = id;
  element.innerHTML = `<i></i>${id}`;
  element.style.display = 'none';
  labelsRoot.appendChild(element);
  labelElements.set(id, element);
}

function updateThree(scene, localTime) {
  if (!scene.three || !tower) {
    canvas.style.opacity = '0';
    labelsRoot.style.display = 'none';
    return;
  }
  canvas.style.opacity = '1';
  labelsRoot.style.display = 'block';
  scene.three(localTime);
  const labelIds = typeof scene.labels === 'function' ? scene.labels(localTime) : (scene.labels ?? []);
  for (const [id, element] of labelElements) {
    if (!labelIds.includes(id)) {
      element.style.display = 'none';
      continue;
    }
    const position = tower.projectFloorLabel(id);
    const opacity = typeof scene.labelOpacity === 'function' ? scene.labelOpacity(id, localTime) : (scene.labelOpacity ?? 1);
    element.style.display = 'flex';
    element.style.opacity = String(opacity);
    element.style.left = `${position.x}px`;
    element.style.top = `${position.y}px`;
  }
}

function seek(time) {
  const t = Math.max(0, Math.min(DURATION - 1 / FPS, time));
  const active = scenes.find((scene) => t >= scene.start && t < scene.end) ?? scenes[scenes.length - 1];
  for (const scene of scenes) {
    scene.el.style.display = scene === active ? 'block' : 'none';
  }
  active.tl.seek(Math.max(0, t - active.start + PREROLL), false);
  updateThree(active, t - active.start);
  window.__currentScene = active.id;
}

window.__seek = seek;
window.__duration = DURATION;

async function start() {
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.complete ? Promise.resolve() : new Promise((resolve) => {
    image.addEventListener('load', resolve, { once: true });
    image.addEventListener('error', resolve, { once: true });
  })));
  tower = new TowerScene(canvas);
  await tower.build();
  window.tower = tower;
  // create the floor label anchor root only after the canvas has a size
  seek(0);
  window.__ready = true;
}

function installPreview() {
  const params = new URLSearchParams(location.search);
  if (!params.has('preview')) return;
  let startedAt = performance.now();
  let offset = Number(params.get('t') || 0);
  const loop = () => {
    const t = (offset + (performance.now() - startedAt) / 1000) % DURATION;
    seek(t);
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

start().then(() => {
  installPreview();
}).catch((error) => {
  console.error(error);
  window.__error = String(error?.stack || error);
});
