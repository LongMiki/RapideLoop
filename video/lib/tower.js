import * as THREE from './three.module.js';

const PLAN_PALETTE = {
  floor: '#EFE8DC',
  floor2: '#EADFCE',
  floor3: '#F1E9DB',
  wall: '#EEE7DA',
  wallExterior: '#D8D0C1',
  shaft: '#2B4167',
  stair: '#E1D7C5'
};

function toWorld(floor, point, y) {
  const metric = floor.coordinateSystem.metric;
  const width = metric.widthMeters ?? 39.6;
  const depth = metric.depthMeters ?? 22.28;
  return new THREE.Vector3((point.u - 0.5) * width, y, (point.v - 0.5) * depth);
}

function shapeFromPolygon(floor, polygon, y) {
  const shape = new THREE.Shape();
  polygon.forEach((point, index) => {
    const mapped = toWorld(floor, point, y);
    if (index === 0) shape.moveTo(mapped.x, -mapped.z);
    else shape.lineTo(mapped.x, -mapped.z);
  });
  shape.closePath();
  return shape;
}

export class TowerScene {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.wallScale = options.wallScale ?? 0.55;
    this.floorBrightness = options.floorBrightness ?? 1;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.93;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(27, canvas.clientWidth / canvas.clientHeight, 0.1, 600);
    this.floorGroups = new Map();
    this.floorBases = new Map();
    this.baseFloorGap = 0;
    this.routeGroup = new THREE.Group();
    this.routeGroup.visible = false;
    this.routeGroup.renderOrder = 20;
  }

  async build() {
    const response = await fetch(new URL('../assets/geometry.json', import.meta.url));
    const data = await response.json();
    this.floorData = data.floors;
    this.addLights();
    for (const floor of data.floors) {
      const group = new THREE.Group();
      const baseElevation = floor.coordinateSystem.metric.floorElevationMeters ?? (floor.level - 1) * 3.2;
      group.userData.baseElevation = baseElevation;
      this.floorBases.set(floor.id, baseElevation);
      this.floorGroups.set(floor.id, group);
      this.scene.add(group);
      this.buildFloor(floor, group, 0);
    }
    this.floorOrder = data.floors.map((floor) => floor.id);
    this.addRoute();
    this.scene.add(this.routeGroup);
    this.setView({ az: 0.72, el: 0.54, radius: 80, targetY: 4.6, zoom: 1, gap: 0 });
    return this;
  }

  addRoute() {
    const floor = this.floorData.find((item) => item.id === '1F');
    if (!floor) return;
    const elevation = (floor.coordinateSystem.metric.floorElevationMeters ?? 0) + 0.49;
    const points = [
      { u: 0.528194, v: 0.783136 },
      { u: 0.592576, v: 0.575556 },
      { u: 0.613743, v: 0.504519 }
    ].map((point) => toWorld(floor, point, elevation));
    const material = new THREE.MeshBasicMaterial({ color: '#B44458', depthTest: false, transparent: true, opacity: 0.96 });
    for (let side = 0; side < points.length - 1; side += 1) {
      const a = points[side];
      const b = points[side + 1];
      const distance = a.distanceTo(b);
      const dashes = Math.max(12, Math.round(distance / 0.68));
      for (let i = 0; i < dashes; i += 1) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.11), material);
        dash.position.lerpVectors(a, b, (i + 0.25) / dashes);
        dash.rotation.y = -Math.atan2(b.z - a.z, b.x - a.x);
        dash.renderOrder = 30;
        this.routeGroup.add(dash);
      }
    }
    const ringMaterial = new THREE.MeshBasicMaterial({ color: '#B44458', depthTest: false, transparent: true, opacity: 0.96 });
    for (const point of [points[0], points[2]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.48, 32), ringMaterial);
      ring.rotation.x = -Math.PI / 2;
      ring.position.copy(point);
      ring.renderOrder = 31;
      this.routeGroup.add(ring);
    }
    const diamond = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.5, 0),
      new THREE.MeshBasicMaterial({ color: '#B44458', depthTest: false, transparent: true, opacity: 0.96 })
    );
    diamond.position.copy(points[2]).add(new THREE.Vector3(0, 0.45, 0));
    diamond.scale.y = 1.35;
    diamond.renderOrder = 32;
    this.routeGroup.add(diamond);
  }

  addLights() {
    this.scene.add(new THREE.HemisphereLight('#fff7ec', '#c7b9a3', 1.25));
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.28));
    const key = new THREE.DirectionalLight('#ffe8c8', 1.85);
    key.position.set(-18, 52, 28);
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    key.shadow.camera.left = -34;
    key.shadow.camera.right = 34;
    key.shadow.camera.top = 34;
    key.shadow.camera.bottom = -34;
    key.shadow.camera.near = 1;
    key.shadow.camera.far = 140;
    key.shadow.bias = -0.0005;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight('#dce7ff', 0.55);
    fill.position.set(32, 18, -26);
    this.scene.add(fill);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(180, 180),
      new THREE.ShadowMaterial({ color: '#433a2e', opacity: 0.13 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -0.04;
    ground.receiveShadow = true;
    this.scene.add(ground);
  }

  buildFloor(floor, group, elevation) {
    const slabHeight = floor.coordinateSystem.metric.slabThicknessMeters ?? 0.18;
    const footprint = shapeFromPolygon(floor, floor.footprint?.polygon ?? [], 0);
    const slab = new THREE.Mesh(
      new THREE.ExtrudeGeometry(footprint, { depth: slabHeight, bevelEnabled: false, curveSegments: 1 }),
      new THREE.MeshStandardMaterial({
        color: floor.id === '1F' ? PLAN_PALETTE.floor : floor.id === '2F' ? PLAN_PALETTE.floor2 : PLAN_PALETTE.floor3,
        roughness: 0.98,
        metalness: 0
      })
    );
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = elevation;
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);

    const spaceMaterials = {
      corridor: new THREE.MeshStandardMaterial({ color: '#EFEAE0', roughness: 1 }),
      hall: new THREE.MeshStandardMaterial({ color: '#F5F0E6', roughness: 1 }),
      lobby: new THREE.MeshStandardMaterial({ color: '#F7F2E8', roughness: 1 }),
      room: new THREE.MeshStandardMaterial({ color: '#FCFAF4', roughness: 1 }),
      stairwell: new THREE.MeshStandardMaterial({ color: '#E7DDCB', roughness: 1 })
    };
    for (const space of floor.spaces ?? []) {
      const shape = shapeFromPolygon(floor, space.polygon, 0);
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        spaceMaterials[space.kind] ?? spaceMaterials.room
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = elevation + slabHeight + 0.006;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    for (const shaft of floor.shafts ?? []) {
      const shape = shapeFromPolygon(floor, shaft.polygon, 0);
      const mesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(shape, { depth: 2.9, bevelEnabled: false }),
        new THREE.MeshStandardMaterial({ color: PLAN_PALETTE.shaft, roughness: 0.72, metalness: 0.04 })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = elevation + slabHeight;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }

    for (const stair of floor.staircases ?? []) {
      const shape = shapeFromPolygon(floor, stair.polygon, 0);
      const mesh = new THREE.Mesh(
        new THREE.ShapeGeometry(shape),
        new THREE.MeshStandardMaterial({ color: PLAN_PALETTE.stair, roughness: 1 })
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.y = elevation + slabHeight + 0.012;
      mesh.receiveShadow = true;
      group.add(mesh);
      const box = new THREE.Box3().setFromPoints(stair.polygon.map((p) => toWorld(floor, p, 0)));
      const x0 = box.min.x, x1 = box.max.x, z0 = box.min.z, z1 = box.max.z;
      for (let i = 1; i < 5; i += 1) {
        const step = new THREE.Mesh(
          new THREE.BoxGeometry(x1 - x0, 0.025, 0.035),
          new THREE.MeshStandardMaterial({ color: '#B5A992', roughness: 0.9 })
        );
        step.position.set((x0 + x1) / 2, elevation + slabHeight + 0.022, z0 + ((z1 - z0) * i) / 5);
        step.receiveShadow = true;
        group.add(step);
      }
    }

    const wallMaterial = new THREE.MeshStandardMaterial({ color: PLAN_PALETTE.wall, roughness: 0.94, metalness: 0 });
    const exteriorMaterial = new THREE.MeshStandardMaterial({ color: PLAN_PALETTE.wallExterior, roughness: 0.94, metalness: 0 });
    const wallHeight = floor.coordinateSystem.metric.wallHeightMeters ?? 2.8;
    for (const wall of floor.walls ?? []) {
      if (!wall.points || wall.points.length < 2) continue;
      for (let i = 0; i < wall.points.length - 1; i += 1) {
        const a = toWorld(floor, wall.points[i], 0);
        const b = toWorld(floor, wall.points[i + 1], 0);
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const length = Math.hypot(dx, dz);
        if (length < 0.01) continue;
        const thickness = wall.thicknessMeters ?? (wall.kind === 'exterior' ? 0.18 : 0.14);
        const height = Math.min(wall.heightMeters ?? wallHeight, wallHeight) * this.wallScale;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(length, height, thickness),
          wall.kind === 'exterior' ? exteriorMaterial : wallMaterial
        );
        mesh.position.set((a.x + b.x) / 2, elevation + slabHeight + height / 2, (a.z + b.z) / 2);
        mesh.rotation.y = -Math.atan2(dz, dx);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    }
  }

  setView({ az = 0.72, el = 0.54, radius = 80, targetX = 0, targetY = 4.6, targetZ = 0, zoom = 1, gap = 0 }) {
    const target = new THREE.Vector3(targetX, targetY, targetZ);
    this.camera.position.set(
      targetX + Math.sin(az) * Math.cos(el) * radius,
      targetY + Math.sin(el) * radius,
      targetZ + Math.cos(az) * Math.cos(el) * radius
    );
    this.camera.lookAt(target);
    this.camera.zoom = zoom;
    this.camera.updateProjectionMatrix();
    for (const id of this.floorOrder ?? []) {
      const group = this.floorGroups.get(id);
      const base = this.floorBases.get(id) ?? 0;
      group.position.y = base + (this.floorOrder.indexOf(id)) * gap;
    }
    this.render();
  }

  setVisibility(alpha) {
    this.canvas.style.opacity = String(alpha);
  }

  setFloorVisibility(states) {
    for (const id of this.floorOrder ?? []) {
      const group = this.floorGroups.get(id);
      const state = states[id];
      group.visible = state === undefined ? true : Boolean(state);
    }
    this.render();
  }

  setFloorScale(scaleY) {
    for (const group of this.floorGroups.values()) group.scale.y = scaleY;
    this.render();
  }

  setFloorScaleById(id, scaleY) {
    const group = this.floorGroups.get(id);
    if (group) group.scale.y = scaleY;
    this.render();
  }

  setRouteVisible(visible) {
    this.routeGroup.visible = visible;
    this.render();
  }

  projectFloorLabel(id) {
    const group = this.floorGroups.get(id);
    const floor = this.floorData?.find((item) => item.id === id);
    if (!group || !floor) return { x: 0, y: 0, visible: false };
    const metric = floor.coordinateSystem.metric;
    const world = new THREE.Vector3(
      -0.42 * (metric.widthMeters ?? 39.6),
      group.position.y + 0.72,
      -0.18 * (metric.depthMeters ?? 22.28)
    );
    world.project(this.camera);
    const canvas = this.canvas;
    return {
      x: (world.x * 0.5 + 0.5) * canvas.clientWidth,
      y: (-world.y * 0.5 + 0.5) * canvas.clientHeight,
      visible: group.visible && world.z < 1
    };
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  resize(width, height) {
    this.renderer.setPixelRatio(window.devicePixelRatio || 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }
}
