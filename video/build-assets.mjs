import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const draft = JSON.parse(fs.readFileSync(path.join(root, 'frontend/public/data/twin-building.json'), 'utf8'));
const governance = JSON.parse(fs.readFileSync(path.join(root, 'output/S3/.runtime/governance.json'), 'utf8'));
const floors = [
  draft.building.floors.find((floor) => floor.id === '1F'),
  draft.building.floors.find((floor) => floor.id === '2F'),
  governance.maps['12/3F'].published.twinFloor
];
const outDir = path.join(here, 'assets/plans');
fs.mkdirSync(outDir, { recursive: true });

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const points = (list) => list.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
const bboxOf = (floor) => {
  const us = [];
  const vs = [];
  for (const poly of [floor.footprint?.polygon ?? [], ...(floor.spaces ?? []).map((s) => s.polygon), ...(floor.shafts ?? []).map((s) => s.polygon), ...(floor.staircases ?? []).map((s) => s.polygon)]) {
    for (const p of poly) { us.push(p.u); vs.push(p.v); }
  }
  for (const wall of floor.walls ?? []) for (const p of wall.points) { us.push(p.u); vs.push(p.v); }
  return { minU: Math.min(...us), maxU: Math.max(...us), minV: Math.min(...vs), maxV: Math.max(...vs) };
};

function mapper(floor) {
  const b = bboxOf(floor);
  const s = Math.min(880 / (b.maxU - b.minU), 880 / (b.maxV - b.minV));
  const cx = (b.minU + b.maxU) / 2;
  const cy = (b.minV + b.maxV) / 2;
  return {
    b, s, cx, cy,
    p: (u, v) => ({ x: 500 + (u - cx) * s, y: 500 + (v - cy) * s })
  };
}

function planSvg(floor, { labels = true, props = true, lineOnly = false } = {}) {
  const { p } = mapper(floor);
  const lines = [];
  lines.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000">');
  lines.push(`<title>${esc(floor.name)}</title>`);
  lines.push('<g>');
  const footprint = (floor.footprint?.polygon ?? []).map((q) => p(q.u, q.v));
  lines.push(`<polygon points="${points(footprint)}" fill="${lineOnly ? 'none' : '#F8F5ED'}" stroke="${lineOnly ? '#5F5A51' : '#D6CFC2'}" stroke-width="${lineOnly ? 2.4 : 2}"/>`);
  if (lineOnly) {
    for (const wall of floor.walls ?? []) {
      if (!wall.points || wall.points.length < 2) continue;
      const coords = wall.points.map((q) => p(q.u, q.v));
      const d = coords.map((q, i) => `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ');
      lines.push(`<path d="${d}" fill="none" stroke="#6F6A60" stroke-width="${wall.kind === 'exterior' ? 2.3 : 1.25}" stroke-linecap="round" stroke-linejoin="round"/>`);
    }
    lines.push('</g></svg>');
    return lines.join('\n');
  }

  const fillForSpace = (kind) => ({
    corridor: '#F1EDE5',
    hall: '#F7F3EA',
    lobby: '#F8F4EB',
    room: '#FCFAF5',
    stairwell: '#EAE3D6'
  }[kind] ?? '#F5F1E8');
  for (const space of floor.spaces ?? []) {
    const pts = space.polygon.map((q) => p(q.u, q.v));
    lines.push(`<polygon points="${points(pts)}" fill="${fillForSpace(space.kind)}" stroke="none"/>`);
  }
  if (props) {
    for (const prop of floor.display?.props ?? []) {
      const centre = p(prop.center.u, prop.center.v);
      const w = Math.max(2, prop.size[0] * mapper(floor).s);
      const h = Math.max(2, prop.size[1] * mapper(floor).s);
      lines.push(`<rect x="${(centre.x - w / 2).toFixed(1)}" y="${(centre.y - h / 2).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="1" fill="${prop.fill}" opacity="0.72"/>`);
    }
  }
  for (const stair of floor.staircases ?? []) {
    const pts = stair.polygon.map((q) => p(q.u, q.v));
    lines.push(`<polygon points="${points(pts)}" fill="#E7DDCC" stroke="#A79B88" stroke-width="1.2"/>`);
    const minX = Math.min(...pts.map((q) => q.x)), maxX = Math.max(...pts.map((q) => q.x));
    const minY = Math.min(...pts.map((q) => q.y)), maxY = Math.max(...pts.map((q) => q.y));
    const steps = Math.max(3, Math.min(8, Math.round(Math.max(maxX - minX, maxY - minY) / 12)));
    for (let i = 1; i < steps; i += 1) {
      const y = minY + ((maxY - minY) * i) / steps;
      lines.push(`<line x1="${minX.toFixed(1)}" y1="${y.toFixed(1)}" x2="${maxX.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#A79B88" stroke-width="0.8"/>`);
    }
  }
  for (const shaft of floor.shafts ?? []) {
    const pts = shaft.polygon.map((q) => p(q.u, q.v));
    lines.push(`<polygon points="${points(pts)}" fill="#263A5E" stroke="#1B2A45" stroke-width="1.2" opacity="0.9"/>`);
  }
  for (const wall of floor.walls ?? []) {
    if (!wall.points || wall.points.length < 2) continue;
    const coords = wall.points.map((q) => p(q.u, q.v));
    const d = coords.map((q, i) => `${i === 0 ? 'M' : 'L'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' ');
    const exterior = wall.kind === 'exterior';
    lines.push(`<path d="${d}" fill="none" stroke="${exterior ? '#5F5A51' : '#969087'}" stroke-width="${exterior ? 3.2 : 2.1}" stroke-linecap="round" stroke-linejoin="round"/>`);
  }
  if (labels) {
    for (const label of floor.labels ?? []) {
      const centre = p(label.center.u, label.center.v);
      if (centre.x < 30 || centre.x > 970 || centre.y < 30 || centre.y > 970) continue;
      lines.push(`<text x="${centre.x.toFixed(1)}" y="${centre.y.toFixed(1)}" text-anchor="middle" font-family="Microsoft YaHei, sans-serif" font-size="16" fill="#6B6459">${esc(label.text)}</text>`);
    }
  }
  lines.push('</g></svg>');
  return lines.join('\n');
}

const meta = {};
for (const floor of floors) {
  const { b, s, cx, cy } = mapper(floor);
  fs.writeFileSync(path.join(outDir, `plan-${floor.id}.svg`), planSvg(floor));
  fs.writeFileSync(path.join(outDir, `plate-${floor.id}.svg`), planSvg(floor, { labels: false, props: false }));
  fs.writeFileSync(path.join(outDir, `line-${floor.id}.svg`), planSvg(floor, { labels: false, props: false, lineOnly: true }));
  meta[floor.id] = {
    name: floor.name,
    bounds: b,
    transform: { s, cx, cy },
    labels: (floor.labels ?? []).map((label) => ({ text: label.text, center: label.center, kind: label.kind })),
    coordinateSystem: floor.coordinateSystem,
    devices: floor.id === '3F' ? [] : [
      { id: 'EL-1201', label: '01 号客梯', center: { u: 0.34916, v: 0.512358 } },
      { id: 'EL-1202', label: '02 号客梯', center: { u: 0.310354, v: 0.598123 } },
      { id: 'EL-1203', label: '03 号客梯', center: { u: 0.613743, v: 0.504519 } },
      { id: 'EL-1204', label: '04 号客梯', center: { u: 0.396319, v: 0.48963 } },
      { id: 'EL-1205', label: '05 号客梯', center: { u: 0.50625, v: 0.57037 } },
      { id: 'EL-1206', label: '06 号客梯', center: { u: 0.719854, v: 0.546185 } },
      { id: 'EL-1207', label: '07 号客梯', center: { u: 0.674576, v: 0.533457 } },
      { id: 'EL-1208', label: '08 号客梯', center: { u: 0.7575, v: 0.479012 } }
    ].filter((device) => device.id === 'EL-1202' || device.id === 'EL-1206' || device.id === 'EL-1207' || device.id === 'EL-1208' ? floor.id === '2F' : floor.id === '1F')
  };
  if (floor.id === '1F') {
    meta[floor.id].route = {
      start: { u: 0.528194, v: 0.783136 },
      waypoint: { u: 0.592576, v: 0.575556 },
      end: { u: 0.613743, v: 0.504519 }
    };
    meta[floor.id].labels = meta[floor.id].labels;
  }
}

for (const floor of floors) {
  delete floor.display;
}
fs.writeFileSync(path.join(here, 'assets/plans/floor-meta.json'), JSON.stringify(meta, null, 2));
fs.writeFileSync(path.join(here, 'assets/geometry.json'), JSON.stringify({ floors }, null, 2));
console.log('wrote', floors.map((floor) => floor.id).join(', '));
