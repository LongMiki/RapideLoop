import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';

const stage = document.querySelector('#stage');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const planUp = new THREE.Vector3(0, 0, -1);
const threeUp = new THREE.Vector3(0, 1, 0);
const PLAN_FOV = 30;
const THREE_FOV = 38;
const PLAN_WALL_SCALE = 0.015;

const state = {
  mode: 'plan',
  elevationT: 0,
  transitioning: false,
  transition: null,
  pendingMode: null,
  selectedId: 'door-a',
  planTarget: new THREE.Vector3(0, 0, 0.55),
  planHomeTarget: new THREE.Vector3(0, 0, 0.55),
  planHeight: 54,
  planHomeHeight: 54,
  lastTransition: null
};

let floor;
let tokens;
let scene;
let camera;
let renderer;
let labelRenderer;
let controls;
let wallGroup;
let shaftGroup;
let ring;
let raycaster;
let pointerNdc;
let labelObjects = [];
let doorLabels = new Map();
let doorHitMeshes = [];
let geometryHash = '';
let animationStarted = false;

const $ = (selector) => document.querySelector(selector);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const lerp = (a, b, t) => a + (b - a) * t;
const easeInOutCubic = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function showError(error) {
  console.error(error);
  const box = document.createElement('div');
  box.className = 'validation-error';
  box.innerHTML = '<h2>加载验证场景失败</h2><p>请确认已运行 <code>node spikes/plan3d/serve.cjs</code>，并通过 <code>/plan3d/</code> 打开页面。</p><pre></pre>';
  box.querySelector('pre').textContent = String(error && error.stack || error);
  document.body.appendChild(box);
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

function worldPoint(u, v, y = 0) {
  const width = floor.coordinateSystem.metric.widthMeters;
  const depth = floor.coordinateSystem.metric.depthMeters;
  return new THREE.Vector3((u - 0.5) * width, y, (v - 0.5) * depth);
}

function worldXZ(u, v) {
  const point = worldPoint(u, v);
  return { x: point.x, z: point.z };
}

function shapeFromPoints(points) {
  const shape = new THREE.Shape();
  const width = floor.coordinateSystem.metric.widthMeters;
  const depth = floor.coordinateSystem.metric.depthMeters;
  points.forEach((point, index) => {
    const [u, v] = point;
    const x = (u - 0.5) * width;
    const z = (v - 0.5) * depth;
    // ShapeGeometry is in XY. rotateX(-PI/2) maps shape Y to world Z.
    if (index === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  return shape;
}

function quaternionFor(position, target, up) {
  const matrix = new THREE.Matrix4().lookAt(position, target, up);
  return new THREE.Quaternion().setFromRotationMatrix(matrix);
}

function planPose() {
  const target = state.planTarget.clone();
  target.y = 0;
  const position = new THREE.Vector3(target.x, state.planHeight, target.z);
  return {
    position,
    target,
    up: planUp.clone(),
    quaternion: quaternionFor(position, target, planUp),
    fov: PLAN_FOV
  };
}

function threePose() {
  const target = new THREE.Vector3(0, 0.7, 0);
  const position = new THREE.Vector3(26, 25, 34);
  return {
    position,
    target,
    up: threeUp.clone(),
    quaternion: quaternionFor(position, target, threeUp),
    fov: THREE_FOV
  };
}

function computePlanHeight() {
  const width = floor.coordinateSystem.metric.widthMeters;
  const depth = floor.coordinateSystem.metric.depthMeters;
  const margin = 1.17;
  const aspect = window.innerWidth / window.innerHeight;
  const tan = Math.tan(THREE.MathUtils.degToRad(PLAN_FOV / 2));
  const heightFit = (depth * margin / 2) / tan;
  const widthFit = (width * margin / 2) / (tan * aspect);
  return Math.max(heightFit, widthFit);
}

function buildScene() {
  const C = tokens.color.light;
  const map = C.map;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(map.canvas);

  camera = new THREE.PerspectiveCamera(PLAN_FOV, window.innerWidth / window.innerHeight, 0.1, 240);
  // OrbitControls bakes camera.up into an internal quaternion at construction.
  // Keep camera.up at +Y for the controls; plan orientation is set by quaternion.
  state.planHeight = computePlanHeight();
  state.planHomeHeight = state.planHeight;
  const initialPlan = planPose();
  camera.position.copy(initialPlan.position);
  camera.quaternion.copy(initialPlan.quaternion);
  camera.fov = initialPlan.fov;
  camera.updateProjectionMatrix();

  renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.domElement.style.touchAction = 'none';
  stage.appendChild(renderer.domElement);

  labelRenderer = new CSS2DRenderer();
  labelRenderer.setSize(window.innerWidth, window.innerHeight);
  labelRenderer.domElement.style.position = 'absolute';
  labelRenderer.domElement.style.inset = '0';
  labelRenderer.domElement.style.pointerEvents = 'none';
  stage.appendChild(labelRenderer.domElement);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xb8bdd0, 1.25);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xfff5e6, 1.75);
  sun.position.set(18, 30, 16);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -32;
  sun.shadow.camera.right = 32;
  sun.shadow.camera.top = 28;
  sun.shadow.camera.bottom = -28;
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 90;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.025;
  scene.add(sun);

  // Ground and extremely light grid keep the dimension of the true 3D scene legible.
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(140, 110),
    new THREE.MeshStandardMaterial({ color: map.canvas, roughness: 1, metalness: 0 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.24;
  ground.receiveShadow = true;
  scene.add(ground);

  // Floor slab from the same footprint polygon that is shown in both views.
  if (floor.footprint && floor.footprint.polygon && floor.footprint.polygon.length >= 3) {
    const slabShape = shapeFromPoints(floor.footprint.polygon);
    const slabGeo = new THREE.ExtrudeGeometry(slabShape, { depth: 0.18, bevelEnabled: false, curveSegments: 1 });
    slabGeo.rotateX(-Math.PI / 2);
    const slab = new THREE.Mesh(
      slabGeo,
      new THREE.MeshStandardMaterial({ color: C.surface, roughness: 0.94, metalness: 0 })
    );
    slab.position.y = -0.18;
    slab.receiveShadow = true;
    slab.castShadow = true;
    scene.add(slab);
  }

  // Room floor plates.
  const fillColors = {
    room: '#D8E4F6',
    corridor: '#CBDDF8',
    hall: '#F0E7D2',
    lobby: '#F2EBDD',
    stairwell: '#ECDFC5'
  };
  for (const space of floor.spaces) {
    const shape = shapeFromPoints(space.polygon);
    const geometry = new THREE.ShapeGeometry(shape);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(
      geometry,
      new THREE.MeshStandardMaterial({
        color: fillColors[space.kind] || map.floor,
        roughness: 0.95,
        metalness: 0,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1
      })
    );
    mesh.position.y = 0.006;
    mesh.receiveShadow = true;
    scene.add(mesh);

    const borderPoints = space.polygon.map(([u, v]) => {
      const p = worldPoint(u, v, 0.02);
      return new THREE.Vector3(p.x, 0.02, p.z);
    });
    if (borderPoints.length >= 3) {
      const borderGeo = new THREE.BufferGeometry().setFromPoints([...borderPoints, borderPoints[0]]);
      const border = new THREE.Line(
        borderGeo,
        new THREE.LineBasicMaterial({ color: map.calm, transparent: true, opacity: 0.62 })
      );
      scene.add(border);
    }
  }

  // Walls: one BoxGeometry per TwinWall, grouped so height is animated in one place.
  wallGroup = new THREE.Group();
  wallGroup.name = 'walls';
  const wallTopMaterial = new THREE.MeshStandardMaterial({ color: map.wall, roughness: 0.9, metalness: 0 });
  const wallSideMaterial = new THREE.MeshStandardMaterial({ color: map.wallShade, roughness: 0.93, metalness: 0 });
  const wallMaterials = [wallSideMaterial, wallSideMaterial, wallTopMaterial, wallSideMaterial, wallSideMaterial, wallSideMaterial];
  const wallEdgeMaterial = new THREE.LineBasicMaterial({ color: map.wallStroke, transparent: true, opacity: 0.72 });
  for (const wall of floor.walls) {
    const [a, b] = wall.points;
    const start = worldPoint(a[0], a[1]);
    const end = worldPoint(b[0], b[1]);
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const length = Math.hypot(dx, dz);
    if (length < 0.01) continue;
    const height = wall.heightMeters || floor.coordinateSystem.metric.wallHeightMeters || 3;
    const geometry = new THREE.BoxGeometry(length, height, wall.thicknessMeters || 0.16);
    const mesh = new THREE.Mesh(geometry, wallMaterials);
    mesh.position.set((start.x + end.x) / 2, height / 2, (start.z + end.z) / 2);
    mesh.rotation.y = -Math.atan2(dz, dx);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.userData.wallId = wall.id;
    wallGroup.add(mesh);

    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), wallEdgeMaterial);
    edges.position.copy(mesh.position);
    edges.rotation.copy(mesh.rotation);
    wallGroup.add(edges);
  }
  scene.add(wallGroup);

  // Elevator shafts stay as translucent volumes; they also compress in plan mode.
  shaftGroup = new THREE.Group();
  shaftGroup.name = 'shafts';
  const shaftMaterial = new THREE.MeshStandardMaterial({
    color: map.shaft,
    roughness: 0.35,
    metalness: 0.06,
    transparent: true,
    opacity: 0.42,
    depthWrite: false
  });
  for (const shaft of floor.shafts) {
    const xs = shaft.polygon.map((p) => p[0]);
    const ys = shaft.polygon.map((p) => p[1]);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys);
    const y1 = Math.max(...ys);
    const center = worldPoint((x0 + x1) / 2, (y0 + y1) / 2);
    const width = (x1 - x0) * floor.coordinateSystem.metric.widthMeters;
    const depth = (y1 - y0) * floor.coordinateSystem.metric.depthMeters;
    const height = floor.coordinateSystem.metric.shaftHeightMeters || 3.2;
    const geometry = new THREE.BoxGeometry(width, height, depth);
    const mesh = new THREE.Mesh(geometry, shaftMaterial);
    mesh.position.set(center.x, height / 2, center.z);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.userData.shaftId = shaft.id;
    shaftGroup.add(mesh);
    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(geometry),
      new THREE.LineBasicMaterial({ color: map.shaftStroke, transparent: true, opacity: 0.88 })
    );
    outline.position.copy(mesh.position);
    shaftGroup.add(outline);
  }
  scene.add(shaftGroup);

  // Small amber door markers and invisible-ish hit volumes for map selection.
  const doorGroup = new THREE.Group();
  doorGroup.name = 'doors';
  const doorMaterial = new THREE.MeshStandardMaterial({ color: '#EDB45E', roughness: 0.45, metalness: 0.05 });
  const hitMaterial = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.001, depthWrite: false });
  for (const door of floor.doors) {
    const position = worldPoint(door.center.u, door.center.v);
    const marker = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.045, 20), doorMaterial);
    marker.position.set(position.x, 0.05, position.z);
    marker.castShadow = true;
    marker.userData.doorId = door.id;
    doorGroup.add(marker);

    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.62, 16, 10), hitMaterial.clone());
    hit.position.set(position.x, 0.45, position.z);
    hit.userData.doorId = door.id;
    doorGroup.add(hit);
    doorHitMeshes.push(hit);
  }
  scene.add(doorGroup);

  // Selection ring at the selected door; it is a map-level highlight, not a DOM hint.
  ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.76, 0.065, 10, 52),
    new THREE.MeshBasicMaterial({ color: map.selected, transparent: true, opacity: 0.95 })
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.04;
  ring.renderOrder = 4;
  scene.add(ring);

  // Labels are CSS2D overlays anchored to the same world positions.
  for (const label of floor.labels) {
    if (label.kind !== 'room' && label.kind !== 'elevator') continue;
    const [u, v] = label.center;
    const point = worldPoint(u, v);
    const isElevator = label.kind === 'elevator';
    const element = document.createElement('div');
    element.className = 'twin-label ' + label.kind;
    element.textContent = label.text;
    element.dataset.labelId = label.id;
    const object = new CSS2DObject(element);
    object.position.set(point.x, isElevator ? 0.5 : 0.35, point.z);
    object.userData.planY = isElevator ? 0.5 : 0.35;
    object.userData.threeDY = isElevator ? 1.0 : 2.0;
    object.userData.labelId = label.id;
    scene.add(object);
    labelObjects.push(object);
    if (isElevator) doorLabels.set(label.id.replace('label-', ''), object);
  }

  // Orbit controls are only enabled when the scene is actually in 3D.
  controls = new OrbitControls(camera, renderer.domElement);
  controls.enabled = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = true;
  controls.screenSpacePanning = false;
  controls.minDistance = 12;
  controls.maxDistance = 78;
  controls.minPolarAngle = 0.18;
  controls.maxPolarAngle = Math.PI * 0.48;
  controls.zoomSpeed = 0.85;
  controls.target.set(0, 1, 0);

  raycaster = new THREE.Raycaster();
  pointerNdc = new THREE.Vector2();

  geometryHash = hashString(JSON.stringify({
    id: floor.id,
    walls: floor.walls.map((w) => [w.id, w.points]),
    spaces: floor.spaces.map((s) => [s.id, s.polygon]),
    doors: floor.doors.map((d) => [d.id, d.center]),
    shafts: floor.shafts.map((s) => [s.id, s.polygon])
  }));

  setSelected(state.selectedId, false);
  applyElevation(0);
  updateModeUI();
}

function setSelected(id, announce = true) {
  const door = floor.doors.find((item) => item.id === id);
  if (!door) return;
  state.selectedId = id;
  const point = worldPoint(door.center.u, door.center.v);
  ring.position.set(point.x, 0.04, point.z);
  ring.visible = true;
  for (const [doorId, object] of doorLabels) {
    object.element.classList.toggle('selected', doorId === id);
  }
  document.querySelectorAll('[data-door]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.door === id));
  });
  const title = doorLabels.get(id)?.element?.textContent || door.label || '未选择';
  $('#selected-name').textContent = title;
  if (announce) document.body.dataset.selected = id;
}

function updateModeUI() {
  const modeLabel = (mode) => (mode === '3d' ? '3D' : 'PLAN');
  const pending = state.transitioning ? state.pendingMode : null;
  document.body.dataset.mode = state.mode;
  document.querySelectorAll('.mode-switch button').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode));
  });
  $('#mode-readout').textContent = pending
    ? `${modeLabel(state.mode)} → ${modeLabel(pending)}`
    : modeLabel(state.mode);
  $('#control-hint').textContent = (pending || state.mode) === '3d'
    ? '立体：左键旋转 · 右键平移 · 滚轮缩放'
    : '平面：拖动平移 · 滚轮缩放';
  $('#transition-note').textContent = pending
    ? (pending === '3d'
      ? '正在切换：墙体 0 → 3m · 镜头倾斜；几何与选中保持不变。'
      : '正在切换：墙体 3m → 0 · 镜头俯视；几何与选中保持不变。')
    : (state.mode === '3d'
      ? '立体：墙体 3m · 镜头倾斜；选中状态与几何保持不变。'
      : '平面：墙体压平 · 镜头俯视；选中状态与几何保持不变。');
  if (pending) {
    $('#fps-readout').textContent = 'MOVING';
  } else {
    $('#fps-readout').textContent = state.lastTransition
      ? `${state.lastTransition.durationMs} ms${state.lastTransition.fps ? ' · ' + state.lastTransition.fps + ' fps' : ' · INSTANT'}`
      : 'READY';
  }
}

function applyElevation(e) {
  state.elevationT = clamp(e, 0, 1);
  wallGroup.scale.y = lerp(PLAN_WALL_SCALE, 1, state.elevationT);
  shaftGroup.scale.y = lerp(PLAN_WALL_SCALE, 1, state.elevationT);
  for (const object of labelObjects) {
    object.position.y = lerp(object.userData.planY, object.userData.threeDY, state.elevationT);
  }
}

function animateTransition(now) {
  const transition = state.transition;
  if (!transition) return;
  const progress = clamp((now - transition.start) / transition.duration, 0, 1);
  const eased = easeInOutCubic(progress);
  camera.position.lerpVectors(transition.from.position, transition.to.position, eased);
  camera.quaternion.slerpQuaternions(transition.from.quaternion, transition.to.quaternion, eased);
  camera.fov = lerp(transition.from.fov, transition.to.fov, eased);
  camera.updateProjectionMatrix();
  applyElevation(lerp(transition.from.elevationT, transition.to.elevationT, eased));
  transition.frames.push(now);
  if (progress >= 1) finishTransition(false, now);
}

function finishTransition(interrupted, now = performance.now()) {
  const transition = state.transition;
  if (!transition) return;
  const { from, to, start, frames } = transition;
  const duration = Math.max(0, now - start);
  const intervals = frames.slice(1).map((frame, index) => frame - frames[index]);
  const avg = intervals.length ? intervals.reduce((sum, value) => sum + value, 0) / intervals.length : duration;
  const max = intervals.length ? Math.max(...intervals) : duration;
  state.lastTransition = {
    mode: to.mode,
    durationMs: Math.round(duration),
    requestedDurationMs: transition.duration,
    frameCount: frames.length,
    avgFrameIntervalMs: Number(avg.toFixed(2)),
    maxFrameIntervalMs: Number(max.toFixed(2)),
    fps: intervals.length ? Math.round(1000 / avg) : null,
    interrupted: Boolean(interrupted),
    fromMode: from.mode
  };
  camera.position.copy(to.position);
  camera.quaternion.copy(to.quaternion);
  camera.fov = to.fov;
  camera.updateProjectionMatrix();
  applyElevation(to.elevationT);
  state.mode = to.mode;
  state.transitioning = false;
  state.transition = null;
  state.pendingMode = null;
  controls.enabled = to.mode === '3d';
  controls.target.copy(to.target);
  if (to.mode === '3d') {
    controls.update();
  }
  updateModeUI();
  updateGeometryHud();
}

function startTransition(targetMode, animated = true) {
  if (!floor) return;
  if (state.transitioning) finishTransition(true);
  if (state.mode === targetMode && !state.transitioning) return;
  const fromPose = state.mode === '3d'
    ? {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        target: controls.target.clone(),
        fov: camera.fov,
        elevationT: state.elevationT
      }
    : {
        position: camera.position.clone(),
        quaternion: camera.quaternion.clone(),
        target: state.planTarget.clone().setY(0),
        fov: camera.fov,
        elevationT: state.elevationT
      };
  const toPose = targetMode === 'plan' ? planPose() : threePose();
  const transition = {
    from: { ...fromPose, mode: state.mode },
    to: { ...toPose, mode: targetMode, elevationT: targetMode === 'plan' ? 0 : 1 },
    start: performance.now(),
    duration: reducedMotion || !animated ? 0 : (tokens.motion?.duration?.plan3d || 620),
    frames: []
  };
  controls.enabled = false;
  state.transition = transition;
  state.transitioning = true;
  state.pendingMode = targetMode;
  transition.frames.push(transition.start);
  if (transition.duration === 0) {
    finishTransition(false, transition.start);
  } else {
    updateModeUI();
  }
}

function resetView() {
  if (state.transitioning) finishTransition(true);
  if (state.mode === 'plan') {
    state.planTarget.copy(state.planHomeTarget);
    state.planHeight = state.planHomeHeight;
    const pose = planPose();
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
  } else {
    const pose = threePose();
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
    camera.fov = pose.fov;
    camera.updateProjectionMatrix();
    controls.target.copy(pose.target);
    controls.enabled = true;
    controls.update();
  }
}

function updateGeometryHud() {
  const metric = floor.coordinateSystem.metric;
  $('#metric-spaces').textContent = String(floor.spaces.length);
  $('#metric-walls').textContent = String(floor.walls.length);
  $('#metric-elevators').textContent = `${floor.doors.length} / ${floor.shafts.length}`;
  $('#metric-size').textContent = `${metric.widthMeters.toFixed(1)} × ${metric.depthMeters.toFixed(1)} m`;
}

function setMode(targetMode, options = {}) {
  const animated = options.animated !== false;
  startTransition(targetMode, animated);
}

function setupInteraction() {
  const canvas = renderer.domElement;
  let down = null;
  let planDrag = null;

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    if (state.transitioning) {
      finishTransition(true);
      return;
    }
    down = { x: event.clientX, y: event.clientY, moved: false, mode: state.mode };
    if (state.mode === 'plan') {
      planDrag = { x: event.clientX, y: event.clientY, pointerId: event.pointerId };
      canvas.setPointerCapture(event.pointerId);
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    if (down && Math.hypot(event.clientX - down.x, event.clientY - down.y) > 4) down.moved = true;
    if (!planDrag || state.mode !== 'plan' || state.transitioning) return;
    const dx = event.clientX - planDrag.x;
    const dy = event.clientY - planDrag.y;
    planDrag.x = event.clientX;
    planDrag.y = event.clientY;
    const tan = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const worldPerPixel = (state.planHeight * 2 * tan) / Math.max(1, canvas.clientHeight);
    state.planTarget.x -= dx * worldPerPixel;
    state.planTarget.z -= dy * worldPerPixel;
    const pose = planPose();
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
  });

  canvas.addEventListener('pointerup', (event) => {
    if (state.mode === 'plan' && planDrag) {
      try { canvas.releasePointerCapture(planDrag.pointerId); } catch { /* ignore */ }
      planDrag = null;
    }
    if (down && !down.moved && !state.transitioning) {
      const rect = canvas.getBoundingClientRect();
      pointerNdc.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObjects(doorHitMeshes, false);
      if (hits.length) setSelected(hits[0].object.userData.doorId);
    }
    down = null;
  });

  canvas.addEventListener('wheel', (event) => {
    if (state.mode !== 'plan' || state.transitioning) return;
    event.preventDefault();
    const factor = Math.exp(event.deltaY * 0.001);
    state.planHeight = clamp(state.planHeight * factor, 18, 105);
    const pose = planPose();
    camera.position.copy(pose.position);
    camera.quaternion.copy(pose.quaternion);
  }, { passive: false });

  window.addEventListener('keydown', (event) => {
    if (event.target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(event.target.tagName)) return;
    if (event.key.toLowerCase() === 'm') {
      setMode(state.mode === 'plan' ? '3d' : 'plan');
    }
    if (event.key.toLowerCase() === 'r') {
      resetView();
    }
  });

  document.querySelectorAll('.mode-switch button').forEach((button) => {
    button.addEventListener('click', () => setMode(button.dataset.mode));
  });
  document.querySelectorAll('[data-door]').forEach((button) => {
    button.addEventListener('click', () => setSelected(button.dataset.door));
  });
  document.querySelector('[data-action="reset"]').addEventListener('click', resetView);

  window.addEventListener('resize', () => {
    if (!floor) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    labelRenderer.setSize(window.innerWidth, window.innerHeight);
    if (state.mode === 'plan' && !state.transitioning) {
      state.planHomeHeight = computePlanHeight();
      state.planHeight = state.planHomeHeight;
      const pose = planPose();
      camera.position.copy(pose.position);
      camera.quaternion.copy(pose.quaternion);
    }
  });
}

function startAnimation() {
  if (animationStarted) return;
  animationStarted = true;
  const tick = (now) => {
    requestAnimationFrame(tick);
    if (state.transition) animateTransition(now);
    if (controls && controls.enabled) controls.update();
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
  };
  requestAnimationFrame(tick);
}

async function init() {
  const [floorResponse, tokenResponse] = await Promise.all([
    fetch('./floor-3f.json'),
    fetch('../shared/design-tokens.json')
  ]);
  if (!floorResponse.ok) throw new Error('无法读取 floor-3f.json: ' + floorResponse.status);
  if (!tokenResponse.ok) throw new Error('无法读取 design-tokens.json: ' + tokenResponse.status);
  floor = await floorResponse.json();
  tokens = await tokenResponse.json();
  state.planTarget.copy(state.planHomeTarget);
  state.selectedId = 'door-a';

  buildScene();
  setupInteraction();
  updateGeometryHud();
  // Apply the current selection after the labels/ring exist.
  setSelected('door-a', false);
  startAnimation();

  window.RapidLoopValidation = {
    setMode,
    selectDoor: (id) => setSelected(id),
    resetView,
    getState: () => ({
      mode: state.mode,
      selectedId: state.selectedId,
      elevationT: state.elevationT,
      wallScale: wallGroup.scale.y,
      camera: {
        position: camera.position.toArray(),
        quaternion: camera.quaternion.toArray(),
        fov: camera.fov,
        target: controls.target.toArray()
      },
      counts: {
        spaces: floor.spaces.length,
        walls: floor.walls.length,
        doors: floor.doors.length,
        shafts: floor.shafts.length
      },
      geometryHash,
      sceneUuid: scene.uuid,
      transitioning: state.transitioning,
      controlsEnabled: controls.enabled,
      lastTransition: state.lastTransition
    }),
    geometry: floor,
    scene,
    camera,
    renderer,
    controls,
    reducedMotion
  };
  window.__rapideloopPlan3dReady = true;
  document.body.dataset.ready = 'true';
}

init().catch(showError);
