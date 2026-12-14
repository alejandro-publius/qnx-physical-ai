import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// The screen is a synthetic link visualizer. Both ribbons are decorative carrier
// signals. Only the printed source, value and packet IDs describe the replay.
function screenPainter() {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 552;
  const c = canvas.getContext('2d');
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  const background = c.createLinearGradient(0, 0, 325, 552);
  background.addColorStop(0, '#102c38');
  background.addColorStop(1, '#05121d');
  const mint = '#5ff8cc', blue = '#78caff', amber = '#ffba58';
  function text(label, x, y, size, color, weight = 600) {
    c.fillStyle = color;
    c.font = weight + ' ' + size + 'px Arial, sans-serif';
    c.fillText(label, x, y);
  }
  function trace(y, time, color, lane) {
    c.beginPath();
    for (let x = 0; x <= 590; x += 2) {
      const u = x * 0.036 - time * 4.5;
      const wave = lane === 0
        ? 31 * Math.sin(u) + 21 * Math.sin(2 * u + 0.8) + 9 * Math.cos(4 * u)
        : 30 * Math.sin(1.4 * u) * Math.cos(0.45 * u) + 23 * Math.sin(3 * u + 0.6);
      c.lineTo(37 + x, y + wave);
    }
    c.lineWidth = 6;
    c.lineJoin = 'round';
    c.strokeStyle = color;
    c.shadowBlur = 12;
    c.shadowColor = color;
    c.stroke();
    c.shadowBlur = 0;
  }
  let last;
  function paint(s) {
    const { t, fault, frame, value = s.observed, expectedSource = t < 9 ? 'A' : 'B',
      observedSource = expectedSource, observedSeq = frame + 1 } = s;
    const tick = Math.floor(t * 25);
    const key = [tick, frame, value, fault, expectedSource, observedSource, observedSeq].join('/');
    if (last === key) return;
    last = key;
    const empty = observedSource == null || observedSeq == null;
    const status = fault ? amber : mint;
    c.fillStyle = background;
    c.fillRect(0, 0, 960, 552);
    c.fillStyle = '#1b3843';
    c.fillRect(0, 95, 960, 3);
    c.fillRect(0, 465, 960, 3);
    c.fillRect(668, 96, 3, 370);
    for (let x = 37; x <= 627; x += 42) c.fillRect(x, 117, 1.5, 326);
    for (let y = 120; y <= 443; y += 40) c.fillRect(37, y, 590, 1.5);
    for (let j = 0; j < 3; j++) {
      c.fillStyle = status;
      c.fillRect(36 + j * 16, 55 - j * 11, 10, 14 + j * 11);
    }
    text('DATA LINK', 107, 69, 48, '#ecfcff');
    text(empty ? 'MISSING' : fault ? 'MISMATCH' : 'IN SYNC', 690, 64, 40, status);
    if (!empty) {
      trace(197, tick / 25, mint, 0);
      trace(368, tick / 25, fault ? amber : blue, 1);
    } else {
      text('NO UPDATE', 193, 300, 47, status);
    }
    text('SOURCE', 703, 154, 32, '#a1bdc7');
    text(observedSource ?? '–', 705, 265, 117, status);
    text('FRAME', 703, 333, 32, '#a1bdc7');
    text(empty ? '–' : String(observedSeq).padStart(3, '0'), 703, 432, 94, fault ? amber : blue);
    text('SIMULATED', 37, 525, 33, '#a1bdc7');
    text('VALUE   ' + (empty || value == null ? '–' : value), 360, 525, 33, '#ecfcff');
    text('EXPECTED   ' + expectedSource, 660, 525, 32, '#a1bdc7');
    map.needsUpdate = true;
  }
  return { map, paint };
}

export function createMonitor() {
  const root = new T.Group();
  root.name = 'Bedside monitor';
  const head = new T.Group();
  head.position.set(-0.27, 2.16, -0.09);
  head.rotation.x = -0.12;
  root.add(head);
  const finish = (color, roughness = 0.42, metalness = 0.08) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const porcelain = finish(0xf0f5f4);
  const shell = finish(0xc5d6d8);
  const rubber = finish(0x1b313e, 0.68);
  const black = finish(0x091620, 0.25);
  const teal = finish(0x008878);
  const steel = finish(0x98aeb9, 0.3, 0.5);
  const cord = finish(0x465f6e, 0.65);
  const light = new T.MeshBasicMaterial({ color: 0x51f5c6, toneMapped: false });

  function place(parent, geometry, mat, pos) {
    const part = new T.Mesh(geometry, mat);
    part.position.set(...pos);
    part.castShadow = part.receiveShadow = true;
    parent.add(part);
    return part;
  }
  const box = (p, dims, mat, pos, radius = 0.04) =>
    place(p, new RoundedBoxGeometry(...dims, 3, radius), mat, pos);
  function outline(w, h, r, shape = new T.Shape()) {
    const x = w / 2, y = h / 2;
    shape.moveTo(-x + r, -y);
    shape.lineTo(x - r, -y);
    shape.quadraticCurveTo(x, -y, x, -y + r);
    shape.lineTo(x, y - r);
    shape.quadraticCurveTo(x, y, x - r, y);
    shape.lineTo(-x + r, y);
    shape.quadraticCurveTo(-x, y, -x, y - r);
    shape.lineTo(-x, -y + r);
    shape.quadraticCurveTo(-x, -y, -x + r, -y);
    return shape;
  }
  function face(shape, depth, bevel, mat, pos) {
    return place(head, new T.ExtrudeGeometry(shape, {
      depth, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 8,
    }), mat, pos);
  }
  function ring(pos, radius, length, mat) {
    const part = place(head, new T.CylinderGeometry(radius, radius, length, 32), mat, pos);
    part.rotation.z = Math.PI / 2;
    return part;
  }

  // A low weighted foot and a recessed cradle let the panel tilt slightly back.
  box(root, [3.15, 0.14, 1.85], rubber, [-0.27, 0.07, -0.1], 0.065);
  box(root, [3.32, 0.23, 2.00], shell, [-0.27, 0.20, -0.1], 0.11);
  box(root, [3.3, 0.14, 1.98], porcelain, [-0.27, 0.28, -0.1], 0.069);
  box(root, [1.72, 0.11, 0.88], steel, [-0.27, 0.36, -0.33]);
  box(root, [1.47, 0.92, 0.68], rubber, [-0.27, 0.76, -0.33], 0.12);
  box(root, [1.29, 0.49, 0.1], shell, [-0.27, 0.62, 0.004]);
  box(root, [0.68, 0.042, 0.02], teal, [-0.27, 0.56, 0.058]);
  box(head, [3.76, 2.37, 0.51], shell, [0, 0, -0.53], 0.24);
  box(head, [4.17, 2.74, 0.84], porcelain, [0, 0, -0.127], 0.155);
  face(outline(4.158, 2.73, 0.23), 0.055, 0.008, rubber, [0, 0, 0.169]);
  face(outline(4.02, 2.6, 0.22), 0.24, 0.08, porcelain, [0, 0, 0.300]);
  face(outline(3.94, 2.397, 0.165), 0.037, 0.028, black, [0, -0.012, 0.615]);

  const handle = outline(2.42, 0.81, 0.24);
  handle.holes.push(outline(2.08, 0.50, 0.14, new T.Path()));
  face(handle, 0.185, 0.044, shell, [0, 1.49, -0.42]);
  box(head, [1.64, 0.096, 0.22], rubber, [0, 1.763, -0.329]);
  box(head, [1.1, 0.13, 0.34], rubber, [1.18, 1.361, 0.185], 0.063);
  box(head, [0.94, 0.095, 0.27], light, [1.18, 1.406, 0.185]).castShadow = false;
  box(head, [0.43, 0.055, 0.022], light, [1.45, 1.295, 0.613], 0.01).castShadow = false;
  const grille = new T.InstancedMesh(new RoundedBoxGeometry(0.02, 0.043, 0.445, 2, 0.009), rubber, 6);
  for (let i = 0; i < 6; i++) {
    grille.setMatrixAt(i, new T.Matrix4().makeTranslation(2.084, 0.6 + i * 0.089, -0.105));
  }
  head.add(grille);
  box(head, [0.067, 1.39, 0.58], shell, [2.08, -0.338, -0.125], 0.03);

  // Both cables loop back to the cradle. Their endpoint is calculated from the
  // tilted connector so the first tube segment is tangent to the strain relief.
  head.updateMatrix();
  for (let i = 0; i < 2; i++) {
    const y = 0.006 - i * 0.66;
    const plug = i ? rubber : teal;
    ring([2.12, y, -0.125], 0.214, 0.065, rubber);
    ring([2.157, y, -0.125], 0.18, 0.056, steel);
    ring([2.26, y, -0.125], 0.149, 0.195, plug);
    ring([2.356, y, -0.125], 0.14, 0.02, shell);
    ring([2.42, y, -0.125], 0.103, 0.116, plug);
    const end = new T.Vector3(2.475, y, -0.125).applyMatrix4(head.matrix);
    const curve = new T.CatmullRomCurve3([
      end, end.clone().add(new T.Vector3(0.17, 0, 0)),
      new T.Vector3(2.7 - i * 0.10, end.y - 0.23, end.z + 0.1),
      new T.Vector3(2.66 - i * 0.26, 0.61, 0.24 - i * 0.38),
      new T.Vector3(2.29 - i * 0.2, 0.116, 0.83 - i * 0.97),
      new T.Vector3(1.74, 0.061, 0.79 - i * 1.19),
      new T.Vector3(1.34, 0.193, 0.49 - i * 1.09),
    ]);
    place(root, new T.TubeGeometry(curve, 76, 0.05, 10, false), i ? cord : teal, [0, 0, 0]);
  }

  const { map, paint } = screenPainter();
  const panel = new T.ShapeGeometry(outline(3.75, 2.155, 0.098));
  const { position, uv } = panel.attributes;
  for (let k = 0; k < position.count; k++) {
    uv.setXY(k, 0.5 + position.getX(k) / 3.75, 0.5 + position.getY(k) / 2.155);
  }
  const glass = place(head, panel, new T.MeshBasicMaterial({ map, toneMapped: false }), [0, -0.012, 0.684]);
  glass.castShadow = glass.receiveShadow = false;
  const points = [[-1.26, 0.05, 0.695], [2.325, 0.006, 0.035], [1.18, 1.46, 0.245]].map(pos => {
    const pin = new T.Object3D();
    pin.position.set(...pos);
    head.add(pin);
    return pin;
  });
  function update(state) {
    light.color.setHex(state.fault ? 0xffa438 : 0x51f5c6);
    paint(state);
  }
  update({ t: 0, frame: 0, fault: false });
  return { root, update, points };
}
