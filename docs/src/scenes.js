import * as T from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const mint = 0x60f3d1,
  blue = 0x88aeff,
  gold = 0xffbd75,
  purple = 0xc0a0ff;
const vec = (...p) => new T.Vector3(...p);

export function mountScene(canvas, flow, onReady, select) {
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true });
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(25, 2.5, 0.1, 90);
  let yaw = 0,
    pitch = 0.53,
    drag = null;
  const target = vec(0, -0.05, 0);
  const ray = new T.Raycaster();
  function down(e) {
    if (!e.isPrimary || e.button !== 0) return;
    canvas.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, yaw, pitch, id: e.pointerId };
  }
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    yaw = drag.yaw - ((e.clientX - drag.x) * 5) / canvas.clientWidth;
    pitch = T.MathUtils.clamp(drag.pitch + ((e.clientY - drag.y) * 1.3) / canvas.clientHeight, 0.25, 1.25);
    if (!playing || !visible) draw();
  }
  function up(e) {
    if (drag?.id !== e.pointerId) return;
    const click = Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5;
    drag = null;
    if (!click || e.type !== 'pointerup') return;
    const rect = canvas.getBoundingClientRect();
    ray.setFromCamera(
      new T.Vector2(
        (2 * (e.clientX - rect.left)) / rect.width - 1,
        1 - (2 * (e.clientY - rect.top)) / rect.height,
      ),
      camera,
    );
    let hit = ray.intersectObjects(
      nodes.map((n) => n.group),
      true,
    )[0]?.object;
    if (!hit) return;
    while (hit.parent !== scene) hit = hit.parent;
    select(nodes.findIndex((n) => n.group === hit));
  }
  const events = {
    pointerdown: down,
    pointermove: move,
    pointerup: up,
    pointercancel: up,
    lostpointercapture: up,
  };
  for (const [name, fn] of Object.entries(events)) canvas.addEventListener(name, fn);
  const hemi = new T.HemisphereLight(0xeef6ff, 0x455580, 1.7);
  scene.add(hemi);
  for (const [p, c, power] of [
    [[-5, 8, 4], 0xfff6e8, 3],
    [[3, 4, -5], 0x72beff, 4],
  ]) {
    const light = new T.DirectionalLight(c, power);
    light.position.set(...p);
    scene.add(light);
  }
  scene.fog = new T.FogExp2(0x081321, 0.019);
  const metal = new T.MeshStandardMaterial({ color: 0x30435b, metalness: 0.48, roughness: 0.32 });
  const ink = new T.MeshStandardMaterial({ color: 0x101c2a, metalness: 0.3, roughness: 0.3 });
  const glass = (c) =>
    new T.MeshStandardMaterial({
      color: c,
      emissive: c,
      emissiveIntensity: 0.28,
      roughness: 0.26,
      metalness: 0.24,
    });
  const lit = (c) => new T.MeshBasicMaterial({ color: c });
  function put(root, shape, mat, x = 0, y = 0, z = 0) {
    const m = new T.Mesh(shape, mat);
    m.position.set(x, y, z);
    root.add(m);
    return m;
  }
  function box(root, w, h, d, mat, y, x = 0, z = 0) {
    return put(root, new RoundedBoxGeometry(w, h, d, 3, Math.min(0.11, h / 3)), mat, x, y, z);
  }
  function ring(root, r, mat, y, t = 0.014) {
    const m = put(root, new T.TorusGeometry(r, t, 8, 80), mat, 0, y);
    m.rotation.x = Math.PI / 2;
    return m;
  }
  const grid = new T.GridHelper(36, 48, 0x497490, 0x497490);
  grid.position.y = -0.7;
  grid.rotation.y = 0.45;
  grid.material.transparent = true;
  grid.material.opacity = 0.24;
  scene.add(grid);
  const nodes = [],
    links = [];
  function base(x, z, c, r) {
    const group = new T.Group();
    group.position.set(x, -0.48, z);
    scene.add(group);
    const accent = lit(c),
      surface = glass(c);
    const halo = ring(group, r + 0.17, lit(c), 0, 0.019);
    ring(group, r + 0.32, lit(0x2b4057), 0, 0.012);
    // Recessed docking disc and illuminated perimeter ticks.
    put(group, new T.CylinderGeometry(r + 0.08, r + 0.15, 0.13, 64), ink, 0, -0.09);
    for (let j = 0; j < 12; j++) {
      const angle = (j * Math.PI) / 6;
      box(
        group,
        0.045,
        0.026,
        j % 3 === 0 ? 0.17 : 0.08,
        j % 3 === 0 ? accent : metal,
        0.01,
        Math.sin(angle) * (r + 0.24),
        Math.cos(angle) * (r + 0.24),
      ).rotation.y = angle;
    }
    const block = new T.Group();
    group.add(block);
    block.rotation.y = -0.48;
    for (const [i, m] of [ink, accent, metal].entries())
      box(block, r * 1.55, [0.24, 0.055, 0.16][i], r * 1.55, m, [0.06, 0.2, 0.29][i]);
    box(block, r * 1.39, 0.045, r * 1.39, ink, 0.39);
    ring(block, r * 0.63, accent, 0.423, 0.016);
    for (const x of [-1, 1])
      for (const z of [-1, 1])
        put(block, new T.CylinderGeometry(0.045, 0.045, 0.025, 12), metal, x * r * 0.62, 0.42, z * r * 0.62);
    const object = new T.Group();
    group.add(object);
    const node = { group, block, object, accent, surface, halo, r };
    nodes.push(node);
    return node;
  }
  function wire(a, b, color, delay, bend = 0) {
    const from = a.group.position.clone(),
      to = b.group.position.clone();
    from.y = to.y = -0.32;
    const d = to.clone().sub(from);
    const path = new T.CubicBezierCurve3(
      from,
      from.clone().add(vec(d.x * 0.56, bend < 0 ? 0.8 : 0.25, bend)),
      to.clone().add(vec(-d.x * 0.56, bend < 0 ? 0.8 : 0.25, bend)),
      to,
    );
    put(scene, new T.TubeGeometry(path, 52, 0.046, 8, false), lit(0x294358));
    put(scene, new T.TubeGeometry(path, 52, 0.016, 8, false), lit(color), 0, 0.045);
    const dot = put(scene, new T.SphereGeometry(0.075, 14, 10), lit(0xffffff));
    put(
      dot,
      new T.SphereGeometry(0.16, 14, 10),
      new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.28 }),
    );
    links.push({ dot, path, delay });
  }
  function chip(node) {
    const { object: g, surface, accent } = node;
    g.rotation.y = -0.48;
    box(g, 1.6, 0.4, 1.6, ink, 0.7);
    box(g, 1.42, 0.09, 1.42, accent, 0.93);
    box(g, 1.34, 0.17, 1.34, surface, 1.04);
    for (let j = 0; j < 4; j++) {
      const side = new T.Group();
      side.rotation.y = (j * Math.PI) / 2;
      g.add(side);
      for (let i = -2; i <= 2; i++) box(side, 0.095, 0.1, 0.26, accent, 0.68, i * 0.26, 0.87);
    }
    box(g, 1.12, 0.055, 1.12, metal, 1.15);
    box(g, 1, 0.035, 1, ink, 1.19);
    for (let i = -1; i <= 1; i++) box(g, 0.14, 0.045, 0.67, accent, 1.23, i * 0.28);
  }
  function logo(node) {
    const shape = new T.Shape();
    shape.moveTo(-0.88, -0.65);
    shape.lineTo(-0.88, 0.2);
    shape.bezierCurveTo(-0.88, 0.87, -0.25, 0.91, 0, 0.57);
    shape.bezierCurveTo(0.32, 0.94, 0.88, 0.79, 0.88, 0.2);
    shape.lineTo(0.88, -0.49);
    shape.lineTo(0.53, -0.65);
    shape.lineTo(0.53, 0.2);
    shape.bezierCurveTo(0.53, 0.52, 0.18, 0.52, 0.18, 0.2);
    shape.lineTo(0.18, -0.49);
    shape.lineTo(-0.18, -0.65);
    shape.lineTo(-0.18, 0.2);
    shape.bezierCurveTo(-0.18, 0.52, -0.53, 0.52, -0.53, 0.2);
    shape.lineTo(-0.53, -0.49);
    shape.closePath();
    // A single shell keeps the side walls from competing in the depth buffer.
    const geom = new T.ExtrudeGeometry(shape, {
      depth: 0.61,
      curveSegments: 32,
      bevelThickness: 0.035,
      bevelSize: 0.034,
      bevelSegments: 4,
    });
    geom.translate(0, 0, -0.13);
    geom.applyMatrix4(new T.Matrix4().makeShear(0, 0, 0.17, 0, 0, 0));
    const emblem = put(node.object, geom, [glass(0xf3fff9), node.surface], 0, 1.43, -0.2);
    emblem.rotation.x = -0.32;
    emblem.rotation.y = -0.34;
  }
  function worker(node, test = false) {
    const { object: g, accent, surface } = node;
    g.rotation.y = -0.28;
    box(g, 1.34, 0.85, 0.86, surface, 0.86);
    box(g, 1.12, 0.54, 0.16, ink, 0.89, 0, 0.42);
    for (const side of [-1, 1]) {
      const ear = put(g, new T.CylinderGeometry(0.23, 0.23, 0.15, 24), metal, side * 0.69, 0.9);
      ear.rotation.z = Math.PI / 2;
      put(ear, new T.CylinderGeometry(0.14, 0.14, 0.17, 24), accent);
      if (!test)
        for (const dir of [-1, 1])
          box(g, 0.235, 0.069, 0.06, accent, 0.9 + dir * 0.075, side * 0.25, 0.52).rotation.z =
            -side * dir * 0.74;
    }
    if (test) {
      put(g, new T.TorusGeometry(0.157, 0.036, 10, 40), accent, -0.05, 0.94, 0.54);
      box(g, 0.19, 0.065, 0.07, accent, 0.78, 0.12, 0.54).rotation.z = -0.78;
    }
    box(g, 0.7, 0.085, 0.53, metal, 0.42);
    box(g, 0.49, 0.04, 0.38, accent, 0.36);
    box(g, 0.065, 0.23, 0.065, metal, 1.38);
    put(g, new T.SphereGeometry(0.105), accent, 0, 1.53);
  }
  let animateGit;
  if (!flow) {
    const center = base(0, 0, mint, 1.42),
      left = base(-4.56, 0, blue, 1.19),
      right = base(4.56, 0, gold, 1.19);
    logo(center);
    const mintLight = lit(mint);
    put(left.object, new T.CylinderGeometry(0.69, 0.69, 0.05, 64), ink, 0, 1.68);
    ring(left.object, 0.51, left.accent, 1.715, 0.024);
    put(left.object, new T.CylinderGeometry(0.31, 0.31, 0.055, 40), metal, 0, 1.73);
    chip(right);
    for (let i = 0; i < 3; i++) {
      put(
        left.object,
        new T.CylinderGeometry(0.83, 0.83, 0.34, 64),
        i === 2 ? left.surface : metal,
        0,
        0.63 + i * 0.43,
      );
      for (let j = 0; j < 3; j++)
        put(
          left.object,
          new T.SphereGeometry(0.043, 10, 8),
          j === 0 ? left.accent : mintLight,
          0.15 * j - 0.15,
          0.64 + i * 0.43,
          0.83,
        );
      ring(left.object, 0.8, left.accent, 0.46 + i * 0.43, 0.037);
    }
    for (const k of [-1, 1]) {
      const side = k < 0 ? left : right;
      wire(center, side, k < 0 ? blue : gold, 0, -1.3);
      wire(side, center, k < 0 ? blue : gold, 0.5, 1.3);
    }
  } else {
    const lead = base(-4.85, 0, mint, 1.09),
      dev = base(0, -2.55, blue, 0.91),
      test = base(0, 2.55, purple, 0.91),
      review = base(4.85, 0, gold, 1.09);
    logo(lead);
    lead.object.scale.setScalar(0.85);
    worker(dev);
    worker(test, true);
    const badge = put(review.object, new T.TorusGeometry(0.79, 0.1, 14, 64), review.surface, 0, 1.31);
    badge.rotation.x = -0.35;
    badge.rotation.y = -0.3;
    const plate = put(badge, new T.CylinderGeometry(0.76, 0.76, 0.24, 64), ink, 0, 0, -0.13);
    plate.rotation.x = Math.PI / 2;
    put(badge, new T.TorusGeometry(0.62, 0.014, 8, 48), review.accent);
    put(badge, new T.TorusGeometry(0.78, 0.08, 10, 48), metal, 0, 0, -0.24);
    for (const [x, y, w, a] of [
      [-0.23, -0.1, 0.42, -0.8],
      [0.13, 0.04, 0.78, 0.87],
    ])
      box(badge, w, 0.134, 0.15, review.accent, y, x).rotation.z = a;
    // Both the desk and the props are driven by the same seekable playhead.
    const papers = [blue, purple].map((color, i) => {
      const page = new T.Group();
      review.group.add(page);
      const trim = lit(color);
      box(page, 1.04, 1.26, 0.1, metal, 0);
      box(page, 0.96, 1.18, 0.06, ink, 0, 0, 0.07);
      box(page, 0.3, 0.09, 0.04, trim, 0.4, -0.2, 0.12);
      for (let line = 0; line < 4; line++)
        box(
          page,
          line === 3 ? 0.42 : 0.68,
          0.05,
          0.04,
          line === i ? review.accent : trim,
          0.16 - line * 0.16,
          line === 3 ? -0.13 : 0,
          0.12,
        );
      return page;
    });
    const tree = new T.Group();
    review.group.add(tree);
    tree.position.set(0, 1.68, 0);
    tree.rotation.set(-0.32, -0.34, 0);
    const trunk = glass(blue),
      branch = glass(mint);
    box(tree, 1.12, 0.11, 0.13, trunk, 0, -0.55);
    for (const x of [-1.1, 0]) put(tree, new T.SphereGeometry(0.2, 32, 20), trunk, x);
    const curve = new T.CubicBezierCurve3(vec(), vec(0.58, 0, 0), vec(0.5, -0.67, 0), vec(1.14, -0.67, 0));
    const stem = put(tree, new T.TubeGeometry(curve, 60, 0.061, 10, false), branch);
    const tip = put(tree, new T.SphereGeometry(0.23, 32, 20), branch);
    const marker = put(tree, new T.TorusGeometry(0.3, 0.035, 10, 48), lit(mint));
    animateGit = (frame) => {
      const chapter = frame?.chapter,
        p = frame?.progress ?? 0;
      badge.visible = chapter !== 5 && chapter !== 6;
      tree.visible = chapter === 6;
      papers.forEach((page, i) => {
        page.visible = chapter === 5;
        if (!page.visible) return;
        const k = T.MathUtils.smoothstep(p, 0.54 + 0.07 * i, 0.71 + 0.07 * i);
        page.position.set((i ? 1 : -1) * (0.58 - 0.52 * k), 1.5 - k * (0.85 - 0.16 * i), 0.14 * i);
        page.rotation.set(-0.21 - 1.36 * k, (1 - k) * -0.35, (i ? -0.14 : 0.14) * (1 - k) - 0.4 * k);
      });
      if (tree.visible) {
        const k = T.MathUtils.smoothstep(p, 0.58, 0.8);
        stem.geometry.setDrawRange(0, Math.floor(k * 60) * 60);
        tip.scale.setScalar(k);
        tip.position.copy(curve.getPoint(k));
        marker.position.copy(tip.position);
      }
    };
    wire(lead, dev, blue, 0);
    wire(lead, test, purple, 0);
    wire(dev, review, gold, 0.5);
    wire(test, review, gold, 0.5);
  }
  let time = 0,
    playing = false,
    visible = false,
    last = 0,
    frame = 0,
    selected = 0;
  let shot = null;
  const focus = vec();
  function draw() {
    const radius = 14.4 + 3.2 * Math.sin(yaw) ** 2 + 6 * Math.max(0, pitch - 0.65);
    camera.position.setFromSphericalCoords(radius, Math.PI / 2 - pitch, yaw).add(target);
    camera.lookAt(target);
    if (shot) {
      const { node, progress, chapter } = shot;
      const ease = (1 - Math.cos(Math.PI * progress)) / 2;
      const compact = canvas.clientWidth <= 600;
      const distance = 10.5 - 1.15 * ease;
      const tilt = 0.21 + 0.13 * ease;
      const turn = -0.53 + 0.56 * ease;
      focus.copy(nodes[node].group.position);
      focus.y += 1;
      camera.position.setFromSphericalCoords(distance, Math.PI / 2 - tilt, turn).add(focus);
      camera.lookAt(focus);
      // Frame the subject beside the title, keeping its verticals upright.
      camera.projectionMatrix.elements[8] = compact ? 0 : -0.55;
      camera.projectionMatrix.elements[9] = -0.06;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
      selected = node;
    }
    animateGit?.(shot);
    nodes.forEach(({ group, object, halo }, i) => {
      group.visible = shot?.node == null || shot.node === i;
      const phase = time * 1.05 + i;
      object.position.y = 0.04 * Math.sin(phase);
      object.rotation.y = (object.userData.initial ??= object.rotation.y) + 0.15 * Math.sin(phase * 0.68);
      halo.scale.setScalar(i === selected ? 1.025 + 0.04 * Math.sin(phase * 1.6) : 1);
      halo.material.transparent = true;
      halo.material.opacity = i === selected ? 1 : 0.58;
    });
    for (const { dot, path, delay } of links) {
      const t = shot ? (shot.progress * 1.5 + 0.17) % 1 : (time * 0.19 + delay + 0.21) % 1;
      dot.visible = !shot || (shot.chapter < 4 ? delay === 0 : delay > 0);
      dot.position.copy(path.getPointAt(t)).y += 0.1;
    }
    renderer.render(scene, camera);
  }
  function tick(now) {
    // Limit ambient motion while keeping pointer feedback at display refresh.
    if (!drag && now - last < 32) {
      frame = requestAnimationFrame(tick);
      return;
    }
    time += T.MathUtils.clamp((now - last) / 1000, 0, 0.05);
    last = now;
    draw();
    frame = requestAnimationFrame(tick);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (visible && playing && !document.hidden) {
      last = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }
  const resize = new ResizeObserver(() => {
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    draw();
  });
  resize.observe(canvas);
  const observer = new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    sync();
  });
  document.addEventListener('visibilitychange', sync);
  observer.observe(canvas);
  draw();
  onReady();
  return {
    film(frame) {
      shot = frame;
      if (shot) time = shot.seconds;
      else camera.updateProjectionMatrix();
      draw();
    },
    reset() {
      yaw = 0;
      pitch = 0.53;
      draw();
    },
    update(i, play) {
      selected = i;
      playing = play;
      draw();
      sync();
    },
    dispose() {
      for (const [name, fn] of Object.entries(events)) canvas.removeEventListener(name, fn);
      resize.disconnect();
      document.removeEventListener('visibilitychange', sync);
      observer.disconnect();
      cancelAnimationFrame(frame);
      const resources = new Set([metal, ink]);
      scene.traverse((o) => {
        if (o.geometry) resources.add(o.geometry);
        if (o.material) for (const m of [o.material].flat()) resources.add(m);
      });
      nodes.forEach((n) => resources.add(n.surface));
      resources.forEach((r) => r.dispose());
      renderer.dispose();
    },
  };
}
