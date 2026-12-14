import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// A fictional exterior. All graphics are functions of the replay clock and
// abstract packet data. This model has no device transport or physical inputs.
export function createSequencer() {
  const root = new T.Group();
  root.name = 'Sequencer';
  const shell = (color, roughness = 0.48, metalness = 0.08) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const light = color => new T.MeshBasicMaterial({ color, toneMapped: false });
  const ceramic = shell(0xf3f6f5);
  const pearl = shell(0xe3eae9);
  const alloy = shell(0x97a9ad, 0.35, 0.47);
  const gasket = shell(0x303e46, 0.55);
  const graphite = shell(0x14222c, 0.4);
  const bezel = shell(0x111d24, 0.23, 0.2);
  const rubber = shell(0x0e1821, 0.86);
  const accent = shell(0x008878);
  const led = light(0x46f4ca);
  const halo = light(0x088472);

  function put(geometry, material, x, y, z, face) {
    const item = new T.Mesh(geometry, material);
    item.position.set(x, y, z);
    if (face === 'right') item.rotation.y = Math.PI / 2;
    if (face === 'left') item.rotation.y = -Math.PI / 2;
    if (face === 'top') item.rotation.x = -Math.PI / 2;
    if (face === 'back') item.rotation.y = Math.PI;
    root.add(item);
    return item;
  }
  function body(material, w, h, d, radius, x, y, z) {
    const g = new RoundedBoxGeometry(w, h, d, radius > 0.1 ? 4 : 2, radius);
    const m = put(g, material, x, y, z);
    m.castShadow = m.receiveShadow = true;
    return m;
  }
  // ShapeGeometry retains a consistent corner radius on very thin inlays.
  function inlay(material, w, h, r, x, y, z, face = 'front') {
    const a = w / 2, b = h / 2;
    const profile = new T.Shape();
    profile.moveTo(-a + r, -b);
    profile.lineTo(a - r, -b);
    profile.quadraticCurveTo(a, -b, a, -b + r);
    profile.lineTo(a, b - r);
    profile.quadraticCurveTo(a, b, a - r, b);
    profile.lineTo(-a + r, b);
    profile.quadraticCurveTo(-a, b, -a, b - r);
    profile.lineTo(-a, -b + r);
    profile.quadraticCurveTo(-a, -b, -a + r, -b);
    const shape = new T.ShapeGeometry(profile, 8);
    const { position, uv } = shape.attributes;
    for (let i = 0; i < position.count; i++)
      uv.setXY(i, position.getX(i) / w + 0.5, position.getY(i) / h + 0.5);
    return put(shape, material, x, y, z, face);
  }
  function graphic(w, h, fallback, draw, isScreen = false) {
    const canvas = typeof document !== 'undefined' ? document.createElement('canvas')
      : typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : null;
    if (!canvas) return { material: fallback };
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { material: fallback };
    if (draw) draw(ctx, w, h);
    const map = new T.CanvasTexture(canvas);
    map.colorSpace = T.SRGBColorSpace;
    map.anisotropy = 4;
    const material = isScreen ? light(0xffffff) : shell(0xffffff, 0.61);
    material.map = map;
    return { material, ctx, map };
  }

  // Isolated feet, an inset dark plinth, continuous shell and a floating lid.
  for (const x of [-1.9, 1.9]) for (const z of [-1.25, 1.25])
    put(new T.CylinderGeometry(0.19, 0.17, 0.18, 24), rubber, x, 0.09, z);
  body(graphite, 4.65, 0.32, 3.36, 0.11, 0, 0.29, 0);
  body(accent, 4.73, 0.095, 3.43, 0.042, 0, 0.40, 0);
  body(pearl, 4.97, 3.28, 3.58, 0.23, 0, 2.07, 0);
  body(gasket, 4.81, 0.25, 3.42, 0.11, 0, 3.64, 0);
  body(ceramic, 4.98, 0.35, 3.6, 0.17, 0, 3.825, 0);

  // Two-tone glass rim with a softly polished lip.
  inlay(alloy, 4.54, 2.08, 0.245, 0, 2.52, 1.793);
  inlay(bezel, 4.50, 2.04, 0.225, 0, 2.52, 1.799);
  const screen = graphic(960, 408, graphite, null, true);
  const display = inlay(screen.material, 4.13, 1.755, 0.105, 0, 2.52, 1.806);
  display.name = 'Packet display';
  inlay(alloy, 0.31, 0.022, 0.011, 0, 1.57, 1.804);

  // White apron, cut line, exterior signal strip and engraved model mark.
  inlay(alloy, 4.39, 0.755, 0.125, 0, 0.982, 1.793);
  inlay(ceramic, 4.359, 0.726, 0.112, 0, 0.982, 1.799);
  inlay(gasket, 1.66, 0.227, 0.11, -1.02, 1.005, 1.804);
  inlay(halo, 1.18, 0.109, 0.054, -1.164, 1.005, 1.810);
  const strip = inlay(led, 1.13, 0.061, 0.03, -1.164, 1.005, 1.816);
  strip.name = 'Status strip';
  inlay(led, 0.082, 0.082, 0.041, -0.383, 1.005, 1.815);
  const mark = graphic(560, 144, ceramic, ctx => {
    ctx.fillStyle = '#f3f6f5';
    ctx.fillRect(0, 0, 560, 144);
    ctx.fillStyle = '#008878';
    for (let i = 0; i < 5; i++) {
      const h = [47, 72, 100, 66, 39][i];
      ctx.fillRect(i * 19 + 12, 72 - h/2, 12, h);
    }
    ctx.fillStyle = '#23353d';
    ctx.font = 'bold 92px Arial, sans-serif';
    ctx.fillText('S6', 128, 103);
    ctx.font = 'bold 35px Arial, sans-serif';
    ctx.fillText('SEQUENCER', 273, 84);
  });
  inlay(mark.material, 1.34, 0.345, 0.02, 1.174, 0.981, 1.807);

  // A recessed vent insert. Paint the repeated perforations in one draw call.
  const grille = graphic(768, 280, alloy, (ctx, w, h) => {
    ctx.fillStyle = '#cbd6d6';
    ctx.fillRect(0, 0, w, h);
    for (let j = 0; j < 2; j++) for (let i = 0; i < 34; i++) {
      const x = 37 + i * 21, y = 32 + j * 117;
      ctx.lineCap = 'round';
      for (const [offset, color] of [[3, '#f3f7f6'], [0, '#314249']]) {
        ctx.lineWidth = 10;
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(x, y + offset);
        ctx.lineTo(x, y + 87 + offset);
        ctx.stroke();
      }
    }
  });
  for (const side of [-1, 1]) {
    const face = side > 0 ? 'right' : 'left';
    inlay(alloy, 2.7, 1.01, 0.122, side * 2.49, 1.215, 0, face);
    inlay(grille.material, 2.658, 0.969, 0.102, side * 2.495, 1.215, 0, face);
    inlay(alloy, 0.017, 2.88, 0.008, side * 2.488, 2.061, -1.439, face);
    inlay(gasket, 0.683, 0.111, 0.05, side * 2.492, 3.17, 0.925, face);
    inlay(led, 0.59, 0.043, 0.02, side * 2.498, 3.17, 0.925, face);
    for (const y of [1.92, 3.278]) {
      inlay(alloy, 0.077, 0.077, 0.038, side * 2.489, y, -1.259, face);
      inlay(gasket, 0.044, 0.013, 0.006, side * 2.495, y, -1.259, face);
    }
  }
  inlay(alloy, 3.75, 0.422, 0.113, 0, 4.003, -1.176, 'top');
  inlay(grille.material, 3.71, 0.386, 0.095, 0, 4.009, -1.176, 'top');
  inlay(alloy, 3.96, 2.46, 0.198, 0, 2.04, -1.793, 'back');
  inlay(pearl, 3.92, 2.42, 0.178, 0, 2.04, -1.798, 'back');
  inlay(grille.material, 2.66, 0.97, 0.102, 0, 2.37, -1.805, 'back');

  const points = [
    ['Status panel', -1.018, 1.01, 1.835],
    ['Display', 0.965, 2.546, 1.842],
    ['Enclosure', 2.502, 2.68, -0.535],
  ].map(([name, x, y, z]) => {
    const anchor = new T.Object3D();
    anchor.name = name;
    anchor.position.set(x, y, z);
    root.add(anchor);
    return anchor;
  });

  const ctx = screen.ctx;
  const mint = new T.Color(0x55ffd7);
  const amber = new T.Color(0xffa437);
  let lastTick = -1, lastFault = null, lastValue, lastFrame;
  function update({ t, fault, frame, value }) {
    const tick = Math.round(t * 15);
    if (tick === lastTick && fault === lastFault && frame === lastFrame && value === lastValue) return;
    lastTick = tick;
    lastFault = fault;
    lastFrame = frame;
    lastValue = value;
    const phase = tick / 15;
    led.color.copy(fault ? amber : mint).multiplyScalar(0.91 + 0.09 * Math.cos(phase * 3.14));
    halo.color.setHex(fault ? 0xc15512 : 0x087868);
    if (!ctx) return;

    const ink = fault ? '#ffb760' : '#65ffda';
    const bg = ctx.createLinearGradient(0, 0, 790, 520);
    bg.addColorStop(0, '#1e3340');
    bg.addColorStop(0.42, '#0b202e');
    bg.addColorStop(1, fault ? '#372423' : '#08353b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 960, 408);
    ctx.fillStyle = ink;
    ctx.font = 'bold 36px Arial, sans-serif';
    ctx.fillText(fault ? 'NO PACKET' : 'SIGNAL', 50, 76);
    ctx.fillStyle = '#f3fffc';
    ctx.font = 'bold 180px Arial, sans-serif';
    ctx.fillText(fault || !Number.isFinite(value) ? '—' : String(Math.round(value)).padStart(2, '0'), 41, 259);
    ctx.fillStyle = '#c7dfeb';
    ctx.font = 'bold 32px monospace';
    ctx.fillText('SLOT ' + String(frame + 1).padStart(3, '0'), 50, 347);

    // Animated ribbon is graphic artwork, not a sensor reading or waveform.
    ctx.fillStyle = 'rgba(183,239,236,0.22)';
    for (let x = 340; x < 932; x += 36)
      for (let y = 41; y < 372; y += 36) ctx.fillRect(x, y, 3, 3);
    ctx.lineJoin = 'round';
    const shift = (frame * 0.016 + phase * 0.32) % (2 * Math.PI);
    for (let i = 0; i < 14; i++) {
      ctx.strokeStyle = i < 7 ? ink : fault ? '#ff746b' : '#72baff';
      ctx.globalAlpha = 0.38 + 0.56 * Math.abs(i / 6.5 - 1);
      ctx.lineWidth = i === 0 || i === 13 ? 7 : 3;
      ctx.beginPath();
      for (let j = 0; j <= 112; j++) {
        const u = j / 112;
        const a = 8 * u + shift;
        const y = 200 + 88 * Math.sin(a + i * 0.138) + 36 * Math.sin(2.1 * u + i * 0.27)
            + (fault && j > 63 ? 46 : 0);
        if (j === 0 || (fault && j === 64)) ctx.moveTo(342 + 563 * u, y);
        else ctx.lineTo(342 + 563 * u, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (let j = 0; j < 20; j++) {
      ctx.fillStyle = (j + 20 - frame % 20) % 20 < 4 ? ink : '#365058';
      ctx.fillRect(341 + 28.2 * j, 353, 21, 8);
    }
    screen.map.needsUpdate = true;
  }
  update({ t: 0, frame: 0, value: 0, fault: false });
  return { root, update, points };
}
