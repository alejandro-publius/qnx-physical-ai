import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// An imaginary instrument, in display units. The animation is an idle portrait.
export function createRobot() {
  const root = new T.Group();
  root.name = 'Laboratory arm';
  const pi = Math.PI;
  const surface = (color, metalness = .09, roughness = .4) =>
    new T.MeshStandardMaterial({ color, metalness, roughness });
  const porcelain = surface(0xf3f6f5, .08, .26);
  const white = surface(0xd4dfe1, .12, .34);
  const frame = surface(0x233342, .32, .34);
  const rubber = surface(0x111d2a, .02, .68);
  const steel = surface(0x9cabb4, .58, .3);
  const nickel = surface(0x536574, .5);
  const accent = surface(0x008878, .22, .27);
  const light = surface(0x32e6be, .08, .24);
  const signal = surface(0x32e6be, .08, .24);

  function add(parent, item, x, y, z) {
    item.position.set(x, y, z);
    parent.add(item);
    return item;
  }
  const group = (p, x = 0, y = 0, z = 0) => add(p, new T.Group(), x, y, z);
  const point = (p, x, y, z) => add(p, new T.Object3D(), x, y, z);
  const part = (p, shape, m, x, y, z) => add(p, new T.Mesh(shape, m), x, y, z);

  function block(p, m, x, y, z, w, h, d, round = 0, taper = 0) {
    const geom = round
      ? new RoundedBoxGeometry(w, h, d, round < .05 ? 2 : 4, round)
      : new T.BoxGeometry(w, h, d);
    if (taper) {
      const pos = geom.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const f = 1 - taper * pos.getY(i) / h;
        pos.setX(i, pos.getX(i) * f);
      }
    }
    return part(p, geom, m, x, y, z);
  }
  function disc(p, m, x, y, z, r, h, top = r, segments = 48) {
    return part(p, new T.CylinderGeometry(top, r, h, segments), m, x, y, z);
  }
  function wheel(p, m, x, y, z, r, d, segments = 48) {
    const mesh = disc(p, m, x, y, z, r, d, r, segments);
    mesh.rotation.x = pi / 2;
    return mesh;
  }
  function hose(p, coords, r, m = rubber) {
    const path = new T.CatmullRomCurve3(coords.map(v => new T.Vector3(...v)));
    part(p, new T.TubeGeometry(path, 40, r, 10, false), m, 0, 0, 0);
  }
  function bolt(p, x, y, z) {
    disc(p, nickel, x, y, z, .036, .011, .036, 18);
    disc(p, rubber, x, y + .007, z, .019, .009, .019, 6);
  }
  // Concentric bearings have recessed screw sockets and separate bezel finishes.
  function bearing(p, r, depth) {
    wheel(p, white, 0, 0, 0, r, 2 * depth);
    for (const side of [-1, 1]) {
      const cap = (m, offset, radius, height) =>
        wheel(p, m, 0, 0, side * (depth + r * offset), r * radius, r * height);
      cap(porcelain, -.09, 1.02, .24);
      cap(frame, .05, .875, .07);
      cap(steel, .10, .796, .055);
      cap(frame, .142, .73, .052);
      cap(accent, .17, .56, .045);
      cap(white, .194, .476, .035);
      cap(porcelain, .214, .434, .024);
      for (let i = 0; i < 8; i++) {
        const a = pi * (i + .5) / 4;
        wheel(p, steel, Math.cos(a) * r * .635, Math.sin(a) * r * .635,
          side * (depth + r * .17), r * .034, .009, 6);
      }
    }
  }

  // Low instrument plinth, recessed contact pads, and two flush service panels.
  for (const x of [-2.44, 2.44]) for (const z of [-1.32, 1.32]) {
    disc(root, rubber, x, .052, z, .147, .104, .163);
  }
  block(root, frame, 0, .153, 0, 5.63, .17, 3.41, .075);
  block(root, nickel, 0, .23, 0, 5.55, .045, 3.34, .02);
  block(root, porcelain, 0, .33, 0, 5.72, .177, 3.49, .077);
  block(root, steel, -.84, .418, 0, .016, .004, 3.34);
  for (const x of [-2.62, 2.62]) for (const z of [-1.49, 1.49]) bolt(root, x, .42, z);
  block(root, rubber, -1.97, .329, 1.741, .88, .079, .017, .008);
  block(root, light, -2.16, .329, 1.752, .378, .035, .008);
  for (let j = 0; j < 9; j++) block(root, nickel, 1.64 + .084*j, .324, 1.744, .043, .067, .007);
  // Empty display target. This face has no process-specific parts.
  const pad = group(root, 1.31, .42, .02);
  block(pad, frame, 0, .014, 0, 2.32, .048, 2.33, .022);
  block(pad, steel, 0, .044, 0, 2.25, .048, 2.26, .021);
  block(pad, white, 0, .069, 0, 2.18, .009, 2.19);
  for (const x of [-.974, .974]) for (const z of [-.973, .973]) bolt(pad, x, .074, z);
  disc(pad, nickel, 0, .077, 0, .859, .014, .859, 72);
  disc(pad, steel, 0, .087, 0, .832, .014, .832, 72);
  disc(pad, white, 0, .097, 0, .748, .008, .748, 72);
  disc(pad, steel, 0, .103, 0, .275, .008);
  disc(pad, white, 0, .109, 0, .25, .008);
  for (let j = 0; j < 12; j++) {
    const a = j*pi/6;
    block(pad, j % 3 === 0 ? accent : nickel, Math.sin(a)*.792, .096, Math.cos(a)*.792,
      .018, .008, .06).rotation.y = a;
  }

  const base = group(root, -1.24, .419, -.13);
  disc(base, frame, 0, .056, 0, .852, .111, .85, 64);
  disc(base, nickel, 0, .119, 0, .783, .028);
  for (let j = 0; j < 10; j++) {
    const a = j*pi/5;
    bolt(base, Math.cos(a)*.74, .136, Math.sin(a)*.74);
  }
  disc(base, white, 0, .161, 0, .697, .068, .674);
  disc(base, porcelain, 0, .273, 0, .674, .163, .612);
  disc(base, frame, 0, .393, 0, .615, .097);
  disc(base, light, 0, .391, 0, .619, .031);
  const pivot = group(base, 0, .436);
  disc(pivot, steel, 0, .035, 0, .602, .067);
  disc(pivot, white, 0, .097, 0, .602, .079, .548);
  block(pivot, white, 0, .315, 0, .93, .512, .878, .139);

  const upper = group(pivot, 0, .606);
  bearing(upper, .513, .477);
  block(upper, frame, 0, 1.052, 0, .674, 1.97, .656, .115, .15);
  block(upper, porcelain, .021, 1.032, 0, .686, 1.848, .733, .155, .19);
  block(upper, accent, .045, 1.479, 0, .61, .117, .726, .045);
  block(upper, white, .045, 1.584, 0, .618, .14, .721, .048);
  for (const s of [-1, 1]) {
    block(upper, white, -.012, .996, s*.362, .297, .751, .022, .01);
    block(upper, steel, -.101, .997, s*.374, .028, .615, .01);
    for (let j = 0; j < 4; j++)
      block(upper, frame, .014, .783 + .053*j, s*.376, .116, .023, .009);
  }
  hose(upper, [[-.26,.24,.07],[-.6,.51,.07],[-.712,1.06,.07],[-.611,1.644,.07],[-.24,1.97,.07]],.055);
  for (const y of [.532,1.604]) block(upper, nickel, -.426, y, .07, .393, .128, .185, .037);

  const fore = group(upper, 0, 2.125);
  bearing(fore, .457, .414);
  block(fore, frame, -.009, 1.427, 0, .532, 2.606, .562, .11, .17);
  block(fore, porcelain, -.019, 1.429, 0, .591, 2.54, .601, .12, .24);
  block(fore, accent, -.014, .623, 0, .662, .122, .611, .037);
  block(fore, steel, -.014, .728, 0, .648, .027, .608, .012);
  for (const s of [-1,1]) {
    for (let j = 0; j < 6; j++) {
      block(fore, nickel, .079, .927 + j * .065, s * .301, .129, .032, .014, .007);
    }
    block(fore, frame, -.014, 2.118, s*.301, .075, .408, .014, .006);
    block(fore, signal, -.014, 2.118, s*.311, .032, .338, .01);
  }
  hose(fore, [[-.34,.105,.015],[-.592,.299,.015],[-.599,.864,.015],[-.49,1.45,.015],[-.313,1.647,.015]],.044);
  block(fore, frame, -.303, 1.66, 0, .187, .184, .239, .034);

  const wrist = group(fore, 0, 2.82);
  bearing(wrist, .35, .347);
  block(wrist, frame, 0, .443, 0, .435, .666, .45, .083);
  block(wrist, white, 0, .482, 0, .454, .546, .488, .076);
  const head = group(wrist, 0, .812);
  bearing(head, .268, .257);
  disc(head, frame, 0, -.238, 0, .263, .134);
  disc(head, steel, 0, -.318, 0, .265, .058);
  disc(head, porcelain, 0, -.5, 0, .323, .303, .333);
  disc(head, frame, 0, -.691, 0, .315, .128);
  disc(head, light, 0, -.687, 0, .318, .057);
  disc(head, nickel, 0, -.797, 0, .229, .103, .299);
  disc(head, rubber, 0, -.851, 0, .204, .044);
  disc(head, accent, 0, -.881, 0, .156, .031);
  wheel(head, frame, 0, -.492, .323, .069, .02);
  wheel(head, light, 0, -.492, .335, .044, .012);
  const points = [
    point(base, .13, .28, .648),
    point(fore, 0, 0, .538),
    point(head, 0, -.238, .34),
  ];

  // Bake the static pieces per finish at each pivot so detail does not multiply draw calls.
  function batch(parent) {
    const batches = new Map();
    for (const mesh of [...parent.children]) {
      if (mesh.isGroup) batch(mesh);
      if (!mesh.isMesh) continue;
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry;
      mesh.updateMatrix();
      g.applyMatrix4(mesh.matrix);
      if (!batches.has(mesh.material)) batches.set(mesh.material, []);
      batches.get(mesh.material).push(g);
      parent.remove(mesh);
      if (g !== mesh.geometry) mesh.geometry.dispose();
    }
    for (const [m, shapes] of batches) {
      const mesh = part(parent, mergeGeometries(shapes), m, 0, 0, 0);
      mesh.castShadow = mesh.receiveShadow = true;
      for (const shape of shapes) shape.dispose();
    }
  }
  batch(root);

  function update({t = 0, fault = false, value = 50} = {}) {
    const phase = t * pi / 12;
    pivot.rotation.y = .035 + .239 * Math.sin(phase * 2 - .48);
    upper.rotation.z = .291 + .098 * Math.sin(phase * 3);
    const reach = -1.758 + .096 * Math.cos(phase * 2);
    fore.rotation.z = reach - upper.rotation.z;
    const nod = -2.196 + .132 * Math.sin(phase * 3 + .39);
    wrist.rotation.z = nod - reach;
    head.rotation.z = .045 * Math.sin(phase * 4) - nod;
    const led = fault ? 0xff8c21 : 0x27e5bc;
    light.color.setHex(led);
    light.emissive.setHex(led);
    light.emissiveIntensity = fault ? .86 : .4;
    signal.color.setHex(led);
    signal.emissive.setHex(led);
    signal.emissiveIntensity = .13 + .009 * value;
  }
  update();
  return { root, points, update };
}
