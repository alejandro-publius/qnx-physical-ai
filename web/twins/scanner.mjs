import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

// An empty imaging gantry. All moving lights and graphics refer to replay
// frames. The table and equipment are stationary throughout the recording.
export function createScanner() {
  const root = new T.Group();
  root.name = 'Imaging scanner';
  const axis = 2.45;
  const tau = Math.PI * 2;
  const finish = (color, roughness = .42, metalness = .09) =>
    new T.MeshStandardMaterial({ color, roughness, metalness });
  const ivory = finish(0xf7f8f5);
  const pearl = finish(0xd8e2e4);
  const joint = finish(0x72838c, .37, .42);
  const steel = finish(0xa9bec6, .26, .62);
  const slate = finish(0x30424c);
  const graphite = finish(0x192832, .29, .26);
  const glass = finish(0x0c1822, .18, .17);
  const teal = finish(0x008878, .33, .25);
  const pad = finish(0x4d626c, .78, 0);
  const glow = new T.MeshBasicMaterial({ color: 0x47e6d3, toneMapped: false });
  const marker = new T.MeshBasicMaterial({ color: 0xe8fffd, toneMapped: false });
  const healthy = new T.Color(0x20cbba);
  const faulted = new T.Color(0xff9631);
  const silver = new T.Color(0xeaffff);
  const orange = new T.Color(0xffdc8c);

  function add(shape, material, x, y, z) {
    const mesh = new T.Mesh(shape, material);
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  }
  function panel(x, y, z, w, h, d, r, mat) {
    return add(new RoundedBoxGeometry(w, h, d, 2, r), mat, x, y, z);
  }
  function shell(material, profile) {
    const shape = new T.LatheGeometry(profile.map(([r, z]) => new T.Vector2(r, z)), 112);
    shape.rotateX(Math.PI / 2);
    return add(shape, material, 0, axis, 0);
  }
  const arc = (r1, r2, z, mat, begin = 0, sweep = tau) =>
    add(new T.RingGeometry(r1, r2, Math.max(10, Math.ceil(sweep * 20)), 1, begin, sweep),
      mat, 0, axis, z);
  function repeat(geometry, material, count, place) {
    const group = new T.InstancedMesh(geometry, material, count);
    for (let i = 0; i < count; i++) {
      const item = new T.Object3D();
      place(item, i);
      item.updateMatrix();
      group.setMatrixAt(i, item.matrix);
    }
    root.add(group);
  }

  // Each section follows an actual radial cross-section around the open bore.
  shell(pearl, [
    [1.07,-1.9],[1.08,-2.10],[1.12,-2.20],[1.2,-2.28],[1.32,-2.32],
    [1.96,-2.32],[2.06,-2.30],[2.14,-2.26],[2.21,-2.18],[2.24,-2.06],
    [2.245,-1.06],[2.235,-1.02],[2.215,-1.0],
  ]);
  shell(slate, [[2.215,-1.00],[2.216,-.88]]);
  shell(steel, [[2.222,-.985],[2.222,-.916]]);
  shell(ivory, [
    [2.216,-.88],[2.242,-.86],[2.25,-.795],[2.25,-.34],
    [2.238,-.23],[2.206,-.14],[2.15,-.06],[2.07,-.008],[1.955,.02],
    [1.89,.023],[1.54,.023],[1.485,.019],[1.46,.00],[1.444,-.03],
  ]);
  shell(graphite, [
    [1.444,-.03],[1.435,.027],[1.408,.056],[1.38,.064],[1.258,.064],
    [1.236,.055],[1.222,.03],[1.218,-.02],
  ]);
  shell(ivory, [
    [1.219,-.02],[1.205,.008],[1.174,-.008],[1.126,-.057],
    [1.09,-.127],[1.07,-.23],[1.07,-.44],
  ]);
  shell(pearl, [[1.07,-.44],[1.07,-.535]]);
  shell(teal, [[1.07,-.535],[1.07,-.59]]);
  shell(pearl, [[1.07,-.59],[1.07,-1.84]]);
  shell(joint, [[1.07,-1.84],[1.07,-1.9]]);
  arc(1.372, 1.383, .065, steel);
  arc(1.271, 1.323, .066, teal);
  arc(1.287, 1.315, .067, glow);
  const cursor = arc(1.273, 1.321, .068, marker, 0, .55);
  const trailing = arc(1.274, 1.32, .068, marker, -.13, .065);

  // Collars, an inset status strip and ventilation slots on both side panels.
  repeat(new T.BoxGeometry(.011, .029, .006), joint, 48, (part, i) => {
    const angle = tau * i / 48;
    part.position.set(1.345 * Math.sin(angle), axis + 1.345 * Math.cos(angle), .066);
    part.rotation.z = -angle;
  });
  repeat(new T.BoxGeometry(.012, .018, .63), slate, 34, (part, i) => {
    const angle = ((i % 17) - 8) * .023 + (i < 17 ? 0 : Math.PI);
    part.position.set(2.246 * Math.cos(angle), axis + 2.246 * Math.sin(angle), -1.583);
    part.rotation.z = angle;
  });
  panel(0, 4.155, .039, .92, .16, .062, .031, graphite);
  panel(0, 4.155, .072, .72, .046, .017, .008, glow);
  panel(-1.78, axis, .038, .45, .78, .09, .045, pearl);
  panel(-1.78, axis, .088, .396, .712, .064, .032, graphite);
  panel(-1.78, axis+.204, .122, .24, .045, .012, .006, glow);
  repeat(new T.BoxGeometry(.22, .02, .009), joint, 5, (part, i) => {
    part.position.set(-1.78, axis+.067 - i * .058, .124);
  });

  // Screen sits in the front bezel rather than above the 3D view.
  panel(1.792, axis, .039, .70, .73, .175, .078, joint);
  panel(1.792, axis, .108, .67, .69, .133, .055, glass);
  panel(1.795, axis-.267, .179, .156, .023, .009, .004, glow);
  const canvas = typeof document === 'undefined' ? null : document.createElement('canvas');
  if (canvas) {
    canvas.width = 270;
    canvas.height = 216;
  }
  const ctx = canvas?.getContext('2d');
  let texture;
  if (ctx) {
    texture = new T.CanvasTexture(canvas);
    texture.colorSpace = T.SRGBColorSpace;
    texture.anisotropy = 4;
    add(new T.PlaneGeometry(.566,.453),
      new T.MeshBasicMaterial({ map: texture, toneMapped: false }), 1.792, axis+.031, .176);
  }
  let lastFrame, lastValue, lastFault;
  function screen(frame, value, fault) {
    if (!ctx || (frame === lastFrame && value === lastValue && fault === lastFault)) return;
    lastFrame = frame;
    lastValue = value;
    lastFault = fault;
    ctx.fillStyle = '#0b1b25';
    ctx.fillRect(0,0,270,216);
    ctx.fillStyle = fault ? '#ffb556' : '#51ead8';
    ctx.font = '600 26px sans-serif';
    ctx.fillText(fault ? 'ORDER' : 'FRAME', 12, 34);
    ctx.fillRect(228,13,25,21);
    ctx.fillStyle = '#effffd';
    ctx.font = '600 92px monospace';
    ctx.fillText(String(frame).padStart(3, '0'), 9, 132);
    for (let i=0; i<12; i++) {
      ctx.fillStyle = i * 100 < value * 12 ? fault ? '#ffb556' : '#51ead8' : '#244453';
      ctx.fillRect(12 + 21*i, 157, 15, 41);
    }
    texture.needsUpdate = true;
  }

  // Low plinth under the housing and a separate support for the empty table.
  panel(0,.095,-1.12,3.29,.19,1.97,.083,graphite);
  panel(0,.39,-1.12,3.45,.58,2.08,.13,pearl);
  panel(0,.745,-1.12,3.18,.86,1.88,.205,pearl);
  panel(0,.133,1.289,1.502,.266,2.27,.126,graphite);
  panel(0,.257,1.289,1.562,.263,2.33,.13,ivory);
  panel(0,.389,1.31,1.207,.094,1.669,.044,joint);
  panel(0,.873,1.31,1.114,.986,1.575,.17,ivory);
  panel(0,.884,1.448,1.13,.868,.197,.085,slate);
  panel(0,.928,1.448,1.144,.624,.058,.026,teal);
  panel(0,1.38,1.315,.86,.323,1.257,.078,graphite);
  panel(0,1.56,1.315,1.137,.154,1.73,.072,steel);
  panel(0,1.677,.953,1.24,.179,3.475,.086,ivory);
  panel(0,1.767,.951,1.168,.071,3.388,.034,slate);
  panel(0,1.85,.943,1.155,.142,3.35,.07,pad);
  for (const sign of [-1,1]) {
    panel(sign * .585,1.735,1.424,.076,.089,2.075,.037,joint);
    panel(sign * .62,1.728,1.424,.026,.032,1.949,.012,teal);
  }
  panel(0,1.675,2.692,.425,.035,.014,.007,teal);

  const points = [
    ['Gantry ring',-.76,3.52,.086],
    ['Frame display',2.057,2.734,.19],
    ['Empty table',.535,1.936,2.294],
  ].map(([name,x,y,z]) => {
    const anchor = new T.Object3D();
    anchor.name = name;
    anchor.position.set(x,y,z);
    root.add(anchor);
    return anchor;
  });

  function update({ t=0, fault=false, frame=0, value=0 }) {
    // Absolute phase keeps scrubbing and replay identical.
    const phase = Math.PI / 2 - t * tau / 8;
    cursor.rotation.z = phase;
    trailing.rotation.z = phase + .745;
    glow.color.copy(fault ? faulted : healthy).multiplyScalar(.92 + .08*Math.cos(t * Math.PI));
    marker.color.copy(fault ? orange : silver);
    screen(frame + 1, value, fault);
  }
  update({});
  return {root,update,points};
}
