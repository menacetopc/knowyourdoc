// 3D-Wissensnetz: Kategorien (rot), Unterthemen (hell), Einträge (Partikel).
import * as THREE from "/vendor/three.module.min.js";

export function mountGraph(container, tree, onPick) {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let w = container.clientWidth, h = container.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h);
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0f1216, 14, 30);
  const camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 100);
  camera.position.set(0, 1.5, 17);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));
  const pl = new THREE.PointLight(0xff5a50, 60, 40); pl.position.set(4, 6, 8); scene.add(pl);
  const pl2 = new THREE.PointLight(0xbfe0ff, 30, 40); pl2.position.set(-8, -4, 6); scene.add(pl2);

  const world = new THREE.Group(); scene.add(world);

  // Kern
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5, 1),
    new THREE.MeshBasicMaterial({ color: 0xe3342a, wireframe: true, transparent: true, opacity: 0.55 }));
  world.add(core);
  const coreIn = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 0),
    new THREE.MeshStandardMaterial({ color: 0x1c222a, emissive: 0xe3342a, emissiveIntensity: 0.35, flatShading: true }));
  world.add(coreIn);

  const roots = tree.filter((t) => !t.parent_id);
  const pickables = [];
  const lineMat = new THREE.LineBasicMaterial({ color: 0x3a424c, transparent: true, opacity: 0.7 });
  const lineMatRed = new THREE.LineBasicMaterial({ color: 0xe3342a, transparent: true, opacity: 0.35 });
  const catGeo = new THREE.SphereGeometry(0.42, 32, 16);
  const subGeo = new THREE.SphereGeometry(0.17, 16, 12);
  const R = 6.2;
  const dots = [];

  roots.forEach((t, i) => {
    // Fibonacci-Kugel für gleichmässige Verteilung
    const n = roots.length, y = 1 - (i / Math.max(n - 1, 1)) * 2 * 0.7 - 0.0, rad = Math.sqrt(1 - y * y);
    const phi = i * Math.PI * (3 - Math.sqrt(5));
    const pos = new THREE.Vector3(Math.cos(phi) * rad * R, y * R * 0.62, Math.sin(phi) * rad * R);
    const kids = tree.filter((c) => c.parent_id === t.id);
    const total = (t.count || 0) + kids.reduce((s, k) => s + (k.count || 0), 0);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe3342a, emissive: 0xe3342a, emissiveIntensity: 0.45, roughness: 0.35, metalness: 0.2 });
    const m = new THREE.Mesh(catGeo, mat);
    m.position.copy(pos);
    m.scale.setScalar(1 + Math.min(total, 30) * 0.03);
    m.userData = { id: t.id, name: t.name, info: `${kids.length} Unterthemen · ${total} Einträge`, base: m.scale.x };
    world.add(m); pickables.push(m);
    world.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), pos]), lineMatRed));
    // Halo
    const halo = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.66, 48), new THREE.MeshBasicMaterial({ color: 0xe3342a, transparent: true, opacity: 0.35, side: THREE.DoubleSide }));
    halo.position.copy(pos); halo.userData.halo = true; world.add(halo); m.userData.halo = halo;

    kids.forEach((k, j) => {
      const a = (j / kids.length) * Math.PI * 2 + i;
      const off = new THREE.Vector3(Math.cos(a), Math.sin(a * 1.3) * 0.6, Math.sin(a)).normalize().multiplyScalar(1.6 + (j % 2) * 0.35);
      const p = pos.clone().add(off);
      const sm = new THREE.Mesh(subGeo, new THREE.MeshStandardMaterial({ color: 0xbfe0ff, emissive: 0x4a6a8a, emissiveIntensity: 0.6, roughness: 0.4 }));
      sm.position.copy(p);
      sm.userData = { id: k.id, name: k.name, info: `${t.name} · ${k.count || 0} Einträge`, base: 1 };
      world.add(sm); pickables.push(sm);
      world.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([pos, p]), lineMat));
      for (let e = 0; e < Math.min(k.count || 0, 24); e++) {
        const d = new THREE.Vector3((Math.random() - 0.5), (Math.random() - 0.5), (Math.random() - 0.5)).normalize().multiplyScalar(0.35 + Math.random() * 0.25);
        dots.push(p.x + d.x, p.y + d.y, p.z + d.z);
      }
    });
  });
  if (dots.length) {
    const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(dots, 3));
    world.add(new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 0.07, transparent: true, opacity: 0.9 })));
  }
  // Sternenfeld
  const stars = [];
  for (let i = 0; i < 700; i++) {
    const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(11 + Math.random() * 10);
    stars.push(v.x, v.y, v.z);
  }
  const sg = new THREE.BufferGeometry(); sg.setAttribute("position", new THREE.Float32BufferAttribute(stars, 3));
  const starPts = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0x5b6672, size: 0.05 }));
  scene.add(starPts);

  // Interaktion
  const tip = document.createElement("div"); tip.className = "g-tip"; container.appendChild(tip);
  const ray = new THREE.Raycaster(), mouse = new THREE.Vector2(-9, -9);
  let rotY = 0.4, rotX = 0.15, velY = reduce ? 0 : 0.0016, drag = null, hovered = null, moved = 0;
  const el = renderer.domElement;
  el.addEventListener("pointermove", (e) => {
    const r = el.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    tip.style.left = e.clientX - r.left + "px"; tip.style.top = e.clientY - r.top + "px";
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y; moved += Math.abs(dx) + Math.abs(dy);
      rotY += dx * 0.006; rotX = Math.max(-0.8, Math.min(0.8, rotX + dy * 0.004));
      velY = dx * 0.0004; drag = { x: e.clientX, y: e.clientY };
    }
  });
  el.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY }; moved = 0; el.setPointerCapture(e.pointerId); });
  el.addEventListener("pointerup", () => {
    drag = null;
    if (moved < 6 && hovered) onPick(hovered.userData.id);
    if (!reduce && Math.abs(velY) < 0.0008) velY = 0.0016;
  });
  el.addEventListener("pointerleave", () => { mouse.set(-9, -9); });
  el.addEventListener("wheel", (e) => { e.preventDefault(); camera.position.z = Math.max(10, Math.min(24, camera.position.z + e.deltaY * 0.01)); }, { passive: false });

  const ro = new ResizeObserver(() => {
    w = container.clientWidth; h = container.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix();
  });
  ro.observe(container);

  let raf = 0, t0 = performance.now(), alive = true;
  function frame(t) {
    if (!alive) return;
    if (!document.body.contains(container)) return dispose();
    const dt = t - t0; t0 = t;
    if (!drag) rotY += velY * dt * 0.06;
    world.rotation.y = rotY; world.rotation.x = rotX;
    core.rotation.y -= 0.004; core.rotation.x += 0.002; coreIn.rotation.y += 0.006;
    starPts.rotation.y += 0.0003;
    ray.setFromCamera(mouse, camera);
    const hit = ray.intersectObjects(pickables)[0]?.object || null;
    if (hit !== hovered) {
      if (hovered) hovered.scale.setScalar(hovered.userData.base);
      hovered = hit;
      if (hovered) { hovered.scale.setScalar(hovered.userData.base * 1.35); tip.innerHTML = `${esc(hovered.userData.name)}<small>${esc(hovered.userData.info)}</small>`; tip.style.opacity = 1; el.style.cursor = "pointer"; }
      else { tip.style.opacity = 0; el.style.cursor = ""; }
    }
    world.children.forEach((c) => { if (c.userData.halo) c.lookAt(camera.position.clone().applyMatrix4(world.matrixWorld.clone().invert())); });
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);
  function dispose() {
    alive = false; cancelAnimationFrame(raf); ro.disconnect();
    renderer.dispose(); scene.traverse((o) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
  }
  return { dispose, renderOnce: () => renderer.render(scene, camera) };
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
