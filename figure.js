// Builds a hero from its parts with three.js, animates its joints and draws it on 2D canvases.
// One hidden WebGL renderer is shared by every hero on the page.
const Figure = (() => {
  const T = THREE, INK = '#17122b', BUF = 1024, PI = Math.PI;
  const memo = new Map();
  const cached = (key, make) => memo.get(key) || (memo.set(key, make()), memo.get(key));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const ease = (k, a = 0, b = 1) => { const t = clamp((k - a) / (b - a)); return t * t * (3 - 2 * t); };
  const bump = (k, a, b, c, d) => ease(k, a, b) * (1 - ease(k, c, d)); // 0 → 1 → 0
  const arc = (k, a, b) => { const t = clamp((k - a) / (b - a)); return 4 * t * (1 - t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const rand = (a, b) => a + Math.random() * (b - a);

  /* ---------- materials ---------- */
  const linear = c => new T.Color(c).convertSRGBToLinear();
  const blend = (a, b, t) => '#' + new T.Color(a).lerp(new T.Color(b), t).getHexString();
  // Glossy toy plastic with a soft light edge, so shapes read against any background.
  const vinyl = (c, rough = .42, metal = 0) => cached(`vinyl${c}${rough}${metal}`, () => {
    const m = new T.MeshStandardMaterial({ color: linear(c), roughness: rough, metalness: metal, side: T.DoubleSide });
    m.onBeforeCompile = s => {
      s.fragmentShader = s.fragmentShader.replace('#include <output_fragment>', `
        float rim = pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.);
        outgoingLight += rim * (.10 + diffuseColor.rgb * .55) * smoothstep(-.5, .7, normal.y + normal.x * .4);
        #include <output_fragment>`);
    };
    return m;
  });
  const flat = c => cached('flat' + c, () => new T.MeshBasicMaterial({ color: linear(c), side: T.DoubleSide }));
  const glass = new T.MeshStandardMaterial({ color: '#dff4ff', transparent: true, opacity: .14, roughness: .05, depthWrite: false });
  const outline = new T.ShaderMaterial({
    side: T.BackSide,
    uniforms: { w: { value: .014 }, ink: { value: linear(INK) } },
    vertexShader: `uniform float w; void main(){
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.);
      vec3 n = normalize(normalMatrix * normal);
      p.xy += normalize(n.xy + 1e-5) * w * p.w * min(1., length(n.xy) * 2.);
      gl_Position = p; }`,
    fragmentShader: 'uniform vec3 ink; void main(){ gl_FragColor = linearToOutputTexel(vec4(ink,1.)); }',
  });

  /* ---------- shapes ---------- */
  const ball = new T.SphereGeometry(1, 36, 26);
  const dome = new T.SphereGeometry(1, 36, 16, 0, PI * 2, 0, PI / 2);
  // A cube with very soft corners. `waist` narrows it towards the bottom.
  const block = waist => cached('block' + waist, () => {
    const g = new T.SphereGeometry(1, 36, 26), p = g.attributes.position, n = g.attributes.normal, v = new T.Vector3(), e = 4;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      v.multiplyScalar(1 / (Math.abs(v.x) ** e + Math.abs(v.y) ** e + Math.abs(v.z) ** e) ** (1 / e));
      const s = 1 - waist * (1 - v.y) / 2;
      p.setXYZ(i, v.x * s, v.y, v.z * s);
      v.set(v.x ** 3, v.y ** 3 - waist * .4, v.z ** 3).normalize();
      n.setXYZ(i, v.x, v.y, v.z);
    }
    return g;
  });
  const brick = block(0), trunk = block(.24);
  const pill = (r, len) => cached(`pill${r},${len}`, () => new T.CapsuleGeometry(r, len, 8, 20));
  const cone = (r, h) => cached(`cone${r},${h}`, () => new T.ConeGeometry(r, h, 24));
  const tube = (r, h, r2 = r) => cached(`tube${r},${h},${r2}`, () => new T.CylinderGeometry(r, r2, h, 28));
  const ring = (r, w, a = PI * 2) => cached(`ring${r},${w},${a}`, () => new T.TorusGeometry(r, w, 12, 40, a));
  // A strip of a sphere that faces the camera.
  const band = (wide, from, tall) => cached(`band${wide},${from},${tall}`, () =>
    new T.SphereGeometry(1, 32, 12, PI / 2 - wide / 2, wide, from, tall));
  const path = (pts, r) => cached(`path${pts},${r}`, () =>
    new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), 24, r, 10));
  // A tapering lock: full at the root, pointed at the tip. Used for hair, brows, horns and ears.
  const lock = (pts, r, squash = 1) => cached(`lock${pts},${r},${squash}`, () => {
    const c = new T.CatmullRomCurve3(pts.map(p => new T.Vector3(...p))), seg = 20, rad = 14;
    const g = new T.TubeGeometry(c, seg, r, rad), p = g.attributes.position, v = new T.Vector3();
    for (let i = 0; i <= seg; i++) {
      const o = c.getPointAt(i / seg), k = Math.sqrt(1 - (i / seg) ** 2) * (.82 + .3 * Math.sin(i / seg * PI)) + .004;
      for (let j = 0; j <= rad; j++) {
        const n = i * (rad + 1) + j;
        v.fromBufferAttribute(p, n).sub(o).multiplyScalar(k); v.z *= squash; v.add(o);
        p.setXYZ(n, v.x, v.y, v.z);
      }
    }
    g.computeVertexNormals();
    return g;
  });

  const poly = pts => { const s = new T.Shape(); pts.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); return s; };
  const spin = (n, r) => poly(Array.from({ length: n }, (_, i) => {
    const a = PI / 2 + (i * 2 * PI) / n; return [Math.cos(a) * r(i), Math.sin(a) * r(i)];
  }));
  const curve = draw => { const s = new T.Shape(); draw(s); return s; };
  const SHAPES = {
    bolt: () => poly([[.25, 1], [-.6, -.1], [-.05, -.1], [-.3, -1], [.6, .2], [.05, .2]]),
    star: () => spin(10, i => (i % 2 ? .48 : 1)),
    hex: () => spin(6, () => .9),
    moon: () => curve(s => { s.absarc(0, 0, .95, .9, 5.4, false); s.absarc(.42, 0, .75, 4.9, 1.4, true); }),
    heart: () => curve(s => { s.moveTo(0, -.9); s.bezierCurveTo(-1.5, .1, -.8, 1.3, 0, .45); s.bezierCurveTo(.8, 1.3, 1.5, .1, 0, -.9); }),
    drop: () => curve(s => { s.moveTo(0, 1); s.bezierCurveTo(.3, .4, .7, .1, .7, -.3); s.bezierCurveTo(.7, -1.2, -.7, -1.2, -.7, -.3); s.bezierCurveTo(-.7, .1, -.3, .4, 0, 1); }),
    flame: () => curve(s => { s.moveTo(.1, 1); s.bezierCurveTo(.2, .4, .8, .2, .7, -.4); s.bezierCurveTo(.6, -1.1, -.6, -1.1, -.7, -.4); s.bezierCurveTo(-.75, 0, -.5, .2, -.4, .5); s.bezierCurveTo(-.1, .3, 0, .6, .1, 1); }),
    leaf: () => curve(s => { s.moveTo(-.7, -.8); s.bezierCurveTo(-1.1, .4, 0, 1, .9, .9); s.bezierCurveTo(1, 0, .4, -1.1, -.7, -.8); }),
    kite: () => poly([[0, 1.15], [1, .1], [0, -1], [-1, .1]]),
  };
  const cut = (name, depth) => cached(`cut${name},${depth}`, () => {
    const g = new T.ExtrudeGeometry(SHAPES[name](), { depth, bevelEnabled: false, curveSegments: 14 });
    return g.translate(0, 0, -depth / 2);
  });
  // Cloth: a thin slab hanging from y = 0 that widens and bows as it falls.
  const cloth = (w, h, flare, bow) => cached(`cloth${w},${h},${flare},${bow}`, () => {
    const g = new T.BoxGeometry(w, h, .05, 12, 12, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = .5 - p.getY(i) / h, x = p.getX(i);
      p.setXYZ(i, x * (1 + flare * t), -t * h, p.getZ(i) - bow * t * t + x * x * .25 + Math.cos(x * 9) * .035 * t);
    }
    g.computeVertexNormals();
    g.drop = h;
    return g;
  });
  // Hard-edged shapes need shared normals, or their outline splits at the corners.
  const hull = g => g.hull || (g.hull = (() => {
    const c = g.clone(), p = c.attributes.position, n = c.attributes.normal, sum = new Map();
    const key = i => [p.getX(i), p.getY(i), p.getZ(i)].map(v => v.toFixed(3)).join();
    for (let i = 0; i < p.count; i++) {
      const k = key(i), v = sum.get(k) || sum.set(k, new T.Vector3()).get(k);
      v.x += n.getX(i); v.y += n.getY(i); v.z += n.getZ(i);
    }
    for (let i = 0; i < p.count; i++) { const v = sum.get(key(i)); n.setXYZ(i, v.x, v.y, v.z); }
    c.normalizeNormals();
    return c;
  })());

  const group = (parent, x = 0, y = 0, z = 0) => { const g = new T.Group(); g.position.set(x, y, z); parent.add(g); return g; };
  function add(parent, geo, color, pos = [0, 0, 0], size = 1, rot = [0, 0, 0], opt = {}) {
    const mesh = new T.Mesh(geo, opt.mat || (opt.flat ? flat(color) : vinyl(color, opt.rough, opt.metal)));
    mesh.position.set(...pos);
    Array.isArray(size) ? mesh.scale.set(...size) : mesh.scale.setScalar(size);
    mesh.rotation.set(...rot);
    if (!opt.flat && !opt.mat && !opt.bare) mesh.add(new T.Mesh(hull(geo), outline));
    parent.add(mesh);
    return mesh;
  }
  const sides = fn => [-1, 1].forEach(fn);
  const BARE = { bare: true }, FLAT = { flat: true }, SHINY = { rough: .2 }, NONE = [0, 0, 0];

  /* ---------- head ---------- */
  const HEAD = [.84, .76, .74];
  const onFace = (x, y, lift = 0, k = 1) =>
    [x, y, HEAD[2] * k * Math.sqrt(Math.max(0, 1 - (x / HEAD[0] / k) ** 2 - (y / HEAD[1] / k) ** 2)) + lift];

  function buildHead(h, s, m) {
    const [skin, suit, second, accent, hair] = s.colors, kind = s.head;
    const furry = kind === 'critter', covered = kind === 'mask' || kind === 'helmet';
    const face = kind === 'mask' || furry ? suit : skin;
    if (kind !== 'helmet') add(h, ball, face, NONE, HEAD, NONE, { rough: kind === 'mask' ? .35 : .55 });

    if (kind === 'mask') {
      add(h, band(.4, .1, 1.1), second, NONE, HEAD.map(v => v * 1.012), NONE, BARE);
      add(h, ring(.5, .05), second, [0, -.6, 0], [1, .9, 1], [PI / 2, 0, 0]);
    }
    if (kind === 'helmet') {
      add(h, ball, suit, NONE, [.94, .86, .84], NONE, SHINY);
      add(h, band(2.05, 1.08, 1.02), second, NONE, [.965, .885, .865], NONE, BARE);
      add(h, band(1.8, 1.2, .78), INK, NONE, [.975, .895, .88], NONE, SHINY);
      add(h, band(.55, 1.26, .1), '#8f86c9', NONE, [.985, .905, .89], [0, -.5, 0], FLAT);
      sides(d => {
        add(h, tube(.24, .14), accent, [d * .93, -.02, 0], 1, [0, 0, PI / 2], SHINY);
        add(h, tube(.12, .06), second, [d * 1.02, -.02, 0], 1, [0, 0, PI / 2]);
        add(h, pill(.03, .12), INK, [d * .15, -.64, .62], 1, [.6, 0, 0], FLAT);
      });
    }
    if (kind === 'hood') {
      add(h, ball, suit, [0, .05, -.2], [.97, .93, .84], NONE, { rough: .7 });
      add(h, ring(.66, .075), second, [0, -.02, .4], [1, .93, 1], [-.06, 0, 0]);
      add(h, lock([[0, .2, -.4], [0, .82, -.62], [0, 1.08, -1.05]], .5), suit, NONE, 1, NONE, { rough: .7 });
    }
    if (kind === 'bubble') {
      add(h, ball, '', [0, .06, 0], 1.1, NONE, { mat: glass });
      add(h, ring(1.08, .03), '#ffffff', [0, .06, 0], 1, NONE, BARE);
      add(h, ring(.6, .13), second, [0, -.74, 0], 1, [PI / 2, 0, 0], SHINY);
      add(h, pill(.045, .3), '#ffffff', [-.72, .62, .5], 1, [0, 0, -.75], FLAT);
      add(h, ball, '#ffffff', [-.9, .3, .5], .05, NONE, FLAT);
    }
    if (furry) {
      sides(d => {
        add(h, ball, second, [d * .13, -.25, .63], [.2, .16, .16], NONE, BARE);
        [0, 1].forEach(i => add(h, pill(.011, .24), INK, [d * .46, -.2 - i * .1, .66], 1, [0, d * .4, PI / 2 - d * (.12 - i * .28)], FLAT));
      });
      add(h, ball, blend(suit, '#ffffff', .25), [0, .3, .62], [.2, .24, .07], [-.45, 0, 0], BARE);
      add(h, ball, INK, [0, -.14, .8], [.1, .07, .06], NONE, SHINY);
    }
    if (kind === 'cap') {
      add(h, dome, suit, [0, .1, -.04], [.93, .84, .86], [-.1, 0, 0]);
      add(h, ring(.905, .05), second, [0, .11, -.04], [1, .92, 1], [PI / 2 - .1, 0, 0], BARE);
      add(h, ball, second, [0, .16, .82], [.6, .065, .42], [.16, 0, 0]);
      add(h, ball, accent, [0, .95, -.12], .09);
      add(h, cut('star', .16), accent, [0, .48, .76], .17, [-.5, 0, 0], FLAT);
    }
    if (['bare', 'bubble', 'cap'].includes(kind)) sides(d => {
      add(h, ball, skin, [d * .84, -.1, 0], [.13, .17, .1], NONE, { rough: .55 });
      add(h, ball, blend(skin, '#b3263a', .3), [d * .88, -.1, .07], [.06, .09, .04], NONE, BARE);
    });
    if (['bare', 'bubble', 'cap', 'critter'].includes(kind)) buildHair(h, s.hair, hair, accent, kind, m);
    if (!covered && !furry) {
      add(h, ball, blend(skin, '#b3263a', .16), onFace(0, -.2, .02), [.065, .05, .06], NONE, BARE);
      sides(d => add(h, ball, blend(skin, '#ff3355', .34), onFace(d * .47, -.27, -.012), [.12, .07, .03], [0, d * .6, 0], FLAT));
    }
    buildEyes(h, s, kind === 'cap' ? -.1 : -.03, covered, face, m);
    if (!covered) buildMouth(h, s.mouth, furry, m);
    buildTop(h, s.top, s.colors, kind, m);
    buildExtra(h, s.extra, s.colors, covered, furry);
  }

  function buildHair(h, style, color, accent, head, m) {
    if (style === 'none') return;
    const fur = { rough: .5 }, strand = (pts, r, sq) => add(h, lock(pts, r, sq), color, NONE, 1, NONE, fur);
    if (head === 'critter') { // a mane frames the face instead of covering it
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * PI * 2, x = Math.cos(a), y = Math.sin(a);
        strand([[x * .6, y * .55, -.15], [x * .95, y * .86, -.2], [x * 1.14 + y * .1, y * 1.04 - x * .1, -.3]], .26);
      }
      return;
    }
    const under = head === 'cap';
    add(h, ball, color, [0, .12, -.17], [.9, .78, .77], NONE, fur);
    const fringe = list => !under && list.forEach(([a, b, c, r]) => strand([a, b, c], r, .7));
    if (style === 'short') {
      fringe([[[.42, .62, .4], [.1, .66, .62], [-.3, .42, .72], .2], [[.5, .56, .32], [.35, .5, .62], [.06, .34, .78], .16], [[.5, .5, .3], [.66, .34, .46], [.66, .06, .48], .14], [[-.3, .64, .36], [-.6, .42, .46], [-.72, .08, .4], .16]]);
      if (!under) strand([[.1, .8, -.1], [-.02, 1.02, .02], [-.24, 1.04, .16]], .13);
    }
    if (style === 'spiky' && !under) {
      [[-1, .25, .05], [-.82, .72, 0], [-.36, 1.02, .05], [.16, 1.1, 0], [.62, .88, 0], [.96, .42, .05], [-.6, .7, -.6], [.5, .8, -.6]].forEach(([x, y, z]) =>
        strand([[x * .45, y * .5 + .1, z * .6], [x * .85, y * .86 + .06, z], [x * 1.16 - .06, y * 1.2, z + .05]], .27));
      fringe([[[.3, .68, .36], [.14, .62, .68], [-.04, .28, .8], .17], [[-.2, .68, .36], [-.36, .54, .62], [-.42, .22, .7], .17], [[.52, .56, .3], [.58, .4, .56], [.5, .12, .64], .15]]);
    }
    if (style === 'afro' && !under) for (let i = 0; i < 46; i++) {
      const y = 1 - i / 34, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.4, x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (y > -.35 && !(z > .25 && y < .52)) add(h, ball, color, [x * .92, y * .86 + .16, z * .82 - .1], .25, NONE, fur);
    }
    if (style === 'ponytail' || style === 'braid') {
      fringe([[[-.4, .64, .36], [.06, .66, .64], [.5, .3, .62], .22], [[-.46, .6, .34], [-.2, .56, .68], [.16, .4, .77], .15], [[-.4, .62, .3], [-.68, .36, .42], [-.72, -.06, .4], .15], [[.5, .5, .3], [.72, .2, .36], [.72, -.14, .36], .12]]);
      const tail = group(h, .42, .6, -.56);
      if (style === 'ponytail') {
        add(tail, ring(.15, .07), accent, [.06, .06, -.04], 1, [.5, .9, 0]);
        add(tail, lock([[0, 0, 0], [.42, .3, -.1], [.72, -.1, -.1], [.62, -.72, 0], [.78, -1.02, .08]], .25), color, NONE, 1, NONE, fur);
      } else {
        for (let i = 0; i < 6; i++) add(tail, ball, color, [.36 + Math.sin(i * .7) * .16, -.12 - i * .21, .12 + i * .05], [.19 - i * .012, .15, .17], [0, 0, i % 2 ? .4 : -.4], fur);
        add(tail, ring(.09, .05), accent, [.28, -1.36, .4], 1, [PI / 2, 0, 0]);
        add(tail, lock([[.28, -1.36, .4], [.26, -1.5, .42], [.2, -1.62, .42]], .12), color, NONE, 1, NONE, fur);
      }
      m.wobbly.push([tail, 1]);
    }
    if (style === 'bob') {
      sides(d => {
        strand([[d * .5, .6, 0], [d * .9, .16, .02], [d * .9, -.36, .08], [d * .64, -.62, .24]], .25);
        strand([[d * .4, .5, -.4], [d * .86, 0, -.36], [d * .72, -.62, -.3]], .3);
      });
      fringe([[[.5, .62, .3], [.2, .64, .62], [-.3, .3, .74], .2], [[.4, .62, .3], [.46, .5, .6], [.2, .22, .78], .17], [[-.3, .66, .3], [-.56, .44, .54], [-.62, .12, .56], .17], [[.5, .56, .28], [.68, .34, .46], [.62, .06, .54], .14]]);
    }
    if (style === 'buns') {
      if (!under) sides(d => {
        const bun = group(h, d * .62, .74, -.12);
        add(bun, ball, color, [d * .08, .16, 0], .3, NONE, fur);
        add(bun, lock([[d * .3, .1, .12], [d * .1, .4, .2], [-d * .12, .24, .2]], .09), color, NONE, 1, NONE, fur);
        add(bun, ring(.19, .06), accent, [-d * .03, -.02, 0], 1, [PI / 2, d * .5, 0]);
        m.wobbly.push([bun, .25]);
      });
      fringe([[[0, .72, .28], [.3, .6, .58], [.62, .2, .56], .2], [[0, .72, .28], [-.3, .6, .58], [-.62, .2, .56], .2], [[.02, .7, .34], [.1, .62, .66], [.24, .36, .76], .12], [[-.5, .5, .3], [-.72, .16, .38], [-.68, -.16, .42], .1], [[.5, .5, .3], [.72, .16, .38], [.68, -.16, .42], .1]]);
    }
  }

  function buildEyes(h, s, y, covered, lidColor, m) {
    const { eyes: style, colors: [, , , accent] } = s, k = s.head === 'helmet' ? 1.17 : 1;
    if (style === 'visor') {
      const shape = HEAD.map(v => v * k * 1.05);
      add(h, band(1.9, 1.3, .5), INK, [0, 0, 0], shape, NONE, BARE);
      add(h, band(1.78, 1.35, .4), '#eefaff', [0, 0, .012], shape, NONE, SHINY);
      m.scan = add(h, band(.42, 1.42, .26), accent, [0, 0, .024], shape, NONE, FLAT);
      return;
    }
    sides((d, i) => {
      const e = group(h, ...onFace(d * .31, y, -.035, k)); e.rotation.y = d * .34;
      if (style === 'goggles') {
        add(e, tube(.27, .18), accent, [0, 0, .05], 1, [PI / 2, 0, 0], SHINY);
        add(e, ring(.255, .05), blend(accent, INK, .35), [0, 0, .14], 1, NONE, BARE);
        add(e, ball, '#e9fbff', [0, 0, .12], [.225, .225, .05], NONE, SHINY);
      }
      const g = group(e, 0, 0, style === 'goggles' ? .12 : 0), eye = { g, d };
      if (style === 'glow' || (covered && style !== 'goggles')) { // lenses: blank, but they still squint and widen
        g.scale.set(.225, .17, .09);
        const fierce = style !== 'bright';
        g.rotation.z = d * (fierce ? .42 : .1);
        if (s.head !== 'helmet') add(g, ball, INK, [0, 0, -.1], [1.2, 1.25, 1], NONE, FLAT);
        add(g, ball, style === 'glow' ? '#ffffff' : accent, [0, 0, .14], 1, NONE, FLAT);
        if (style !== 'glow') add(g, ball, '#ffffff', [0, 0, .3], [.72, .7, 1], NONE, FLAT);
        eye.lens = fierce ? .135 : .17;
      } else {
        g.scale.set(.19, .235, .085);
        if (style === 'goggles') g.scale.multiplyScalar(.82);
        add(g, ball, INK, [0, 0, -.16], [1.07, 1.06, 1], NONE, FLAT);
        add(g, ball, '#ffffff', NONE, 1, NONE, FLAT);
        eye.iris = group(g);
        add(eye.iris, ball, blend(accent, INK, .45), [0, -.04, .6], [.66, .7, .5], NONE, FLAT);
        add(eye.iris, ball, accent, [0, -.12, .72], [.54, .54, .46], NONE, FLAT);
        add(eye.iris, ball, INK, [0, -.04, .9], [.34, .4, .36], NONE, FLAT);
        add(eye.iris, ball, '#ffffff', [-.2, .24, 1.22], [.2, .19, .1], NONE, FLAT);
        add(eye.iris, ball, '#ffffff', [.2, -.28, 1.22], [.1, .09, .1], NONE, FLAT);
        eye.lid = group(g);
        add(eye.lid, dome, blend(lidColor, INK, .05), [0, 0, 0], [1.1, 1.1, 1.5], NONE, FLAT);
        add(eye.lid, ring(1, .075, PI), INK, NONE, [1.12, 1.52, 1.4], [PI / 2, 0, 0], FLAT);
        eye.lash = add(g, path([[-.95, .05, .95], [-.5, -.42, 1.35], [0, -.58, 1.5], [.5, -.42, 1.35], [.95, .05, .95]], .1), INK, NONE, 1, NONE, FLAT);
        eye.rest = { bright: 0, fierce: .3, sleepy: .48, goggles: .1 }[style] || 0;
        eye.tilt = style === 'fierce' ? d * .3 : 0;
      }
      m.eyes.push(eye);
    });
    if (style === 'goggles') add(h, ring(.83 * k, .06), INK, [0, y, 0], [1.02, .92, 1], [PI / 2, 0, 0], BARE);
    if (!covered && style !== 'glow') sides(d => {
      const fierce = style === 'fierce', b = group(h, ...onFace(d * .33, y + (fierce ? .25 : .31), .02));
      add(b, lock([[-d * .15, fierce ? -.06 : 0, .03], [0, fierce ? .02 : .045, .03], [d * .17, fierce ? .05 : -.02, -.06]], .05), INK, NONE, 1, NONE, FLAT);
      b.base = b.position.y;
      m.brows.push(b);
    });
  }

  function buildMouth(h, style, furry, m) {
    const z = furry ? .13 : .012, y = furry ? -.36 : -.41;
    const curves = { smile: [[-.14, .05], [0, -.03], [.14, .05]], smirk: [[-.1, -.01], [.04, -.01], [.16, .08]], stern: [[-.12, -.02], [0, .02], [.12, -.02]], grin: [[-.17, .06], [0, -.02], [.17, .06]] };
    m.lips = add(h, path(curves[style].map(([x, dy]) => onFace(x, y + dy, z)), .022), INK, NONE, 1, NONE, FLAT);
    const g = group(h, ...onFace(0, y + .03, z + .01)); g.rotation.x = .42;
    const half = cached('half', () => new T.CircleGeometry(1, 28, PI, PI));
    add(g, half, INK, NONE, [.2, .21, 1], NONE, FLAT);
    add(g, half, '#ff5a6e', [0, -.1, .012], [.11, .07, 1], [0, 0, PI], FLAT);
    add(g, half, '#ffffff', [0, -.008, .016], [.165, .06, 1], NONE, FLAT);
    m.mouth = g; m.smiling = style === 'grin' ? .75 : 0;
  }

  function buildTop(h, style, [, suit, second, accent], head, m) {
    const g = group(h, 0, head === 'helmet' ? .08 : head === 'bubble' ? .36 : head === 'cap' ? .12 : 0, 0);
    if (style === 'antenna') sides(d => {
      const a = group(g, d * .32, .68, 0); a.rotation.z = -d * .28;
      add(a, pill(.035, .42), INK, [0, .24, 0], 1, NONE, BARE);
      add(a, ball, accent, [0, .54, 0], .12, NONE, SHINY);
      m.wobbly.push([a, 1.4]);
    });
    if (style === 'horns') sides(d => {
      add(g, lock([[d * .46, .5, .1], [d * .88, .74, .12], [d * .98, 1.06, .14], [d * .8, 1.3, .16]], .2), accent);
      add(g, ring(.17, .05), second, [d * .64, .62, .1], 1, [1.3, d * .6, 0]);
    });
    if (style === 'ears') sides(d => {
      const e = group(g, d * .54, .52, 0); e.rotation.z = -d * .36;
      add(e, lock([[0, 0, 0], [0, .34, 0], [d * .03, .68, .02]], .3, .55), suit);
      add(e, lock([[0, .04, .12], [0, .3, .13], [d * .02, .54, .09]], .17, .4), second, NONE, 1, NONE, BARE);
      m.ears.push([e, d]);
    });
    if (style === 'halo') m.halo = add(g, ring(.48, .06), accent, [0, 1.1, -.1], 1, [1.25, 0, 0], SHINY);
    if (style === 'fin') [[.5, .3, .2], [.62, 0, .3], [.5, -.36, .3]].forEach(([y, z, r], i) =>
      add(g, lock([[0, y, z], [0, y + .42, z - .06], [0, y + .56 - i * .05, z - .36]], r, 1), accent, NONE, [.42, 1, 1]));
    if (style === 'sprout') {
      const p = group(g, 0, .74, 0);
      add(p, path([[0, 0, 0], [.02, .16, 0], [0, .34, 0]], .04), '#3fa34d', NONE, 1, NONE, BARE);
      sides(d => add(p, lock([[0, .32, 0], [d * .22, .48, .04], [d * .5, .42, .06]], .14, .5), '#7ed957'));
      m.wobbly.push([p, 1]);
    }
  }

  function buildExtra(h, style, [skin, , second, accent, hair], covered, furry) {
    if (covered || furry) return;
    if (style === 'freckles') sides(d => [[.36, -.2], [.48, -.17], [.43, -.28]].forEach(([x, y]) => add(h, ball, blend(skin, '#5a2413', .5), onFace(d * x, y, .005), [.022, .022, .01], NONE, FLAT)));
    if (style === 'moustache') sides(d => add(h, lock([[d * .02, -.29, .7], [d * .2, -.33, .74], [d * .4, -.2, .68]], .085), hair));
    if (style === 'beard') {
      sides(d => { add(h, lock([[d * .74, -.04, .22], [d * .68, -.46, .38], [d * .18, -.8, .5]], .17), hair); add(h, lock([[d * .02, -.29, .7], [d * .2, -.33, .72], [d * .36, -.26, .66]], .07), hair); });
      add(h, lock([[0, -.58, .42], [0, -.84, .52], [.03, -1.06, .5]], .28), hair);
    }
    if (style === 'bindi') add(h, ball, accent, onFace(0, .2, .01), [.045, .06, .02], NONE, FLAT);
    if (style === 'patch') {
      add(h, ball, INK, onFace(-.31, -.03, .045), [.24, .25, .06], [0, -.34, 0], SHINY);
      add(h, ring(.8, .025), INK, [0, .13, -.01], [1.05, .95, 1], [PI / 2, -.3, 0], BARE);
    }
    if (style === 'earrings') sides(d => { add(h, ball, accent, [d * .88, -.3, .06], .06, NONE, SHINY); add(h, ring(.08, .025), accent, [d * .88, -.42, .06], 1, NONE, SHINY); });
    if (style === 'glasses') {
      sides(d => add(h, ring(.26, .03), second, onFace(d * .31, -.03, .09), 1, [0, d * .25, 0], BARE));
      add(h, pill(.022, .06), second, [0, 0, .82], 1, [0, 0, PI / 2], BARE);
    }
  }

  /* ---------- body ---------- */
  //            width  limb  height
  const BUILD = { hero: [1, 1, 0], slim: [.84, .86, .02], heavy: [1.24, 1.18, 0], titan: [1.48, 1.42, .05] };

  function buildTorso(b, s, [skin, suit, second, accent], wide) {
    const t = group(b, 0, 1.16, 0); t.scale.x = wide;
    add(t, trunk, suit, NONE, [.47, .44, .34]);
    add(t, ball, s.suit === 'plain' ? suit : second, [0, -.36, 0], [.39, .2, .3]);
    add(t, brick, accent, [0, -.27, 0], [.395, .065, .31], NONE, BARE);
    add(t, brick, second === accent ? suit : second, [0, -.27, .31], [.11 / wide, .095, .05], NONE, SHINY);
    add(b, ring(.25, .075), s.suit === 'plain' ? accent : second, [0, 1.57, .02], [1.1, .95, 1], [PI / 2, 0, 0]);
    if (s.suit === 'panel') add(t, trunk, second, [0, .04, .035], [.29, .39, .33], NONE, BARE);
    if (s.suit === 'armor') {
      sides(d => add(t, trunk, second, [d * .2, .16, .07], [.235, .22, .33], [0, d * .12, 0], SHINY));
      [0, 1].forEach(i => add(t, pill(.035, .34), second, [0, -.08 - i * .09, .31], 1, [0, 0, PI / 2], BARE));
    }
    if (s.suit === 'racer') sides(d => add(t, trunk, second, [d * .27, .02, .03], [.07, .42, .325], NONE, BARE));
    if (s.suit === 'jacket') {
      add(t, trunk, second, [0, .02, .032], [.16, .42, .325], NONE, BARE);
      sides(d => {
        add(t, lock([[d * .1, -.1, .36], [d * .2, .16, .38], [d * .3, .42, .26]], .1, .5), accent);
        add(t, ball, accent, [d * .24, -.14, .34], .03, NONE, FLAT);
      });
    }
    if (s.suit === 'spots') [[-.3, .24], [.32, .14], [-.33, -.1], [.26, -.14], [.02, .34]].forEach(([x, y]) =>
      add(t, ball, second, [x, y, .315 - Math.abs(y) * .05], [.08 / wide, .08, .03], NONE, FLAT));
    if (s.emblem !== 'none') {
      const z = s.suit === 'armor' ? .41 : .365;
      add(b, tube(.205, .05), '#ffffff', [0, 1.28, z], 1, [PI / 2, 0, 0], SHINY);
      add(b, cut(s.emblem, .3), accent === '#ffffff' ? suit : blend(suit, INK, .1), [0, 1.28, z + .025], [.14, .14, .14], NONE, FLAT);
    }
  }

  function buildBack(b, s, [, suit, second, accent], wide, m) {
    const g = group(b, 0, 1.5, -.3), kind = s.back;
    const drape = (parent, geo, color, pos, rot, flow) => {
      const mesh = add(parent, geo, color, pos, 1, rot, { rough: .65 });
      m.cloth.push({ mesh, geo, flow });
      return mesh;
    };
    if (kind === 'cape') {
      drape(g, cloth(1.0 * Math.sqrt(wide), 1.42, .85, .35), second, [0, .03, -.04], NONE, 1);
      sides(d => add(b, ball, accent, [d * .33 * wide, 1.52, .2], .1, NONE, SHINY));
    }
    if (kind === 'scarf') {
      add(b, ring(.33, .14), accent, [0, 1.56, .02], [1.1, 1, 1], [PI / 2, 0, 0]);
      add(b, ring(.3, .1), blend(accent, INK, .12), [0, 1.46, .06], [1.1, 1, 1], [PI / 2 + .12, 0, 0]);
      drape(g, cloth(.26, 1.05, .5, .08), accent, [.28, .06, 0], [-.2, 0, 1.0], 1.6);
      drape(g, cloth(.24, .85, .5, .08), accent, [.22, .02, -.08], [-.2, 0, .55], 1.6);
    }
    if (kind === 'wings') sides(d => {
      const w = group(g, d * .16, -.08, -.06);
      [[1.5, .62, .24], [1.36, .2, .22], [1.1, -.2, .2], [.8, -.5, .17]].forEach(([x, y, r], i) =>
        add(w, lock([[0, -.04 * i, 0], [d * x * .5, y * .75 + .1, -.04 * i], [d * x, y, -.06 * i]], r, .4), i % 2 ? accent : second));
      m.wings.push([w, d]);
    });
    if (kind === 'jetpack') {
      add(g, brick, suit, [0, -.28, -.12], [.28, .26, .12]);
      sides(d => {
        add(g, pill(.2, .42), second, [d * .46, -.2, -.14], 1, NONE, SHINY);
        add(g, ring(.205, .04), accent, [d * .46, -.1, -.14], 1, [PI / 2, 0, 0]);
        add(g, dome, accent, [d * .46, .03, -.14], [.2, .26, .2], NONE, SHINY);
        add(g, tube(.1, .16, .17), INK, [d * .46, -.58, -.14]);
        const f = group(g, d * .46, -.66, -.14);
        add(f, lock([[0, 0, 0], [0, -.25, 0], [0, -.52, 0]], .13), '#ff8a1f', NONE, 1, NONE, FLAT);
        add(f, lock([[0, 0, .03], [0, -.14, .03], [0, -.3, .03]], .08), '#ffe14d', NONE, 1, NONE, FLAT);
        m.flames.push(f);
      });
    }
    if (kind === 'tail') {
      const t = group(g, 0, -.66, 0);
      add(t, path([[0, 0, 0], [.55, -.2, -.2], [1.0, .1, -.22], [1.02, .62, -.18]], .1), suit);
      add(t, lock([[1.02, .52, -.18], [1.06, .86, -.18], [.92, 1.14, -.16]], .2), accent);
      m.tail = t;
    }
    if (kind === 'shell') {
      add(g, ball, accent, [0, -.36, -.1], [.82, .82, .46], NONE, SHINY);
      add(g, ring(.75, .1), second, [0, -.36, .04], [1.06, 1.06, 1]);
    }
    if (kind === 'kite') {
      const k = group(g, 0, 0, -.2);
      add(k, cut('kite', .06), accent, NONE, 1.25);
      add(k, cut('kite', .07), second, [0, 0, .02], [.78, .78, 1], NONE, BARE);
      add(k, cut('kite', .08), suit, [0, .02, .03], [.4, .4, 1], NONE, BARE);
      m.wobbly.push([k, .35]);
    }
  }

  function buildGear(m, s, [, suit, second, accent]) {
    const g = group(m.hand), wood = '#8a5a34';
    if (s.gear === 'staff') {
      add(g, tube(.05, 2.1), wood, [0, .22, .06]);
      [-.2, .1].forEach(y => add(g, ring(.055, .03), accent, [0, y, .06], 1, [PI / 2, 0, 0], BARE));
      sides(d => add(g, lock([[0, 1.18, .06], [d * .28, 1.32, .06], [d * .16, 1.68, .06]], .09), second));
      add(g, ball, accent, [0, 1.5, .06], .18, NONE, { rough: .1 });
    }
    if (s.gear === 'orb') {
      m.orb = group(g, 0, .52, .06);
      add(m.orb, ball, accent, NONE, .21, NONE, { rough: .1 });
      add(m.orb, ball, '#ffffff', [-.07, .08, .18], [.06, .05, .02], NONE, FLAT);
      m.orbit = add(m.orb, ring(.35, .028), second, NONE, 1, [1.25, .3, 0], BARE);
    }
    if (s.gear === 'hammer') {
      add(g, tube(.055, 1.1), wood, [0, .3, .06]);
      add(g, brick, '#b9c3d6', [0, .92, .06], [.26, .2, .2], NONE, { rough: .25, metal: .3 });
      sides(d => add(g, tube(.23, .12), accent, [d * .31, .92, .06], 1, [0, 0, PI / 2], SHINY));
    }
    if (s.gear === 'book') {
      add(g, brick, accent, [0, .16, .2], [.27, .33, .085], [0, -.15, 0]);
      add(g, brick, '#ffffff', [.035, .16, .2], [.26, .29, .06], [0, -.15, 0], BARE);
      add(g, cut('star', .1), '#ffffff', [-.01, .18, .29], .12, [0, -.15, 0], FLAT);
    }
    if (s.gear === 'mug') {
      add(g, tube(.18, .32), '#ffffff', [0, .14, .22], 1, NONE, SHINY);
      add(g, ring(.1, .032), '#ffffff', [.22, .14, .22]);
      add(g, tube(.15, .02), '#b5713c', [0, .3, .22], 1, NONE, BARE);
      m.steam = true;
    }
    if (s.gear === 'shield') {
      add(g, ball, second, [0, 0, .22], [.52, .52, .12], NONE, SHINY);
      add(g, ring(.46, .06), accent, [0, 0, .26], 1, NONE, SHINY);
      add(g, cut('star', .14), accent, [0, 0, .35], .25, NONE, FLAT);
    }
    if (s.gear === 'drone') {
      const d = m.drone = group(m.b, 1.2, 2.7, .1);
      add(d, ball, suit, NONE, [.26, .21, .21], NONE, SHINY);
      add(d, ball, '#ffffff', [0, 0, .15], [.14, .14, .09], NONE, FLAT);
      add(d, ball, INK, [0, 0, .23], .065, NONE, FLAT);
      add(d, pill(.03, .1), INK, [0, .24, 0], 1, NONE, BARE);
      m.rotor = add(d, ball, accent, [0, .33, 0], [.4, .03, .08]);
      sides(k => add(d, lock([[k * .2, -.02, 0], [k * .34, -.06, 0], [k * .36, -.24, .03]], .06), second));
    }
  }

  function build(spec, alive = false) {
    const m = { spec, seed: Math.random() * 60, wobbly: [], eyes: [], brows: [], ears: [], wings: [], flames: [], cloth: [], fx: [], arms: [], legs: [] };
    const root = m.root = new T.Group(), turn = m.turn = group(root, 0, 1.5, 0), b = m.b = group(turn, 0, -1.5, 0);
    const [wide, limb, rise] = BUILD[spec.build], c = spec.colors, [, suit, second, accent] = c;
    buildTorso(b, spec, c, wide);
    sides(d => {
      const hip = group(b, d * .2 * wide, .8, 0), knee = group(hip, 0, -.28, 0);
      const tights = ['plain', 'spots'].includes(spec.suit) ? suit : second;
      add(hip, pill(.165, .16), tights, [0, -.13, 0], [limb, 1, limb]);
      add(knee, pill(.14, .12), tights, [0, -.08, 0], [limb, 1, limb]);
      add(knee, tube(.185, .2, .155), accent, [0, -.2, 0], [limb, 1, limb], NONE, SHINY);
      add(knee, brick, accent, [0, -.38, .08], [.19 * limb, .12, .28], NONE, SHINY);
      add(knee, brick, '#ffffff', [0, -.475, .08], [.2 * limb, .04, .295]);
      m.legs.push({ hip, knee, d });

      const arm = group(b, d * (.44 * wide + .05), 1.44, 0), elbow = group(arm, 0, -.29, 0);
      const sleeve = spec.suit === 'racer' ? second : suit;
      add(arm, pill(.125, .2), sleeve, [0, -.12, 0], [limb, 1, limb]);
      if (spec.suit === 'armor') add(arm, ball, accent, [d * .04, .02, 0], [.25 * limb, .2, .25], NONE, SHINY);
      add(elbow, pill(.115, .14), sleeve, [0, -.08, 0], [limb, 1, limb]);
      add(elbow, tube(.135, .15, .185), accent, [0, -.2, 0], [limb, 1, limb], NONE, SHINY);
      const fist = group(elbow, 0, -.39, 0), L = Math.sqrt(limb);
      add(fist, ball, accent, NONE, [.19 * L, .2 * L, .17 * L], NONE, SHINY);
      add(fist, pill(.062, .09), accent, [-d * .08, .02, .15 * L], 1, [0, 0, d * .9], SHINY);
      m.arms.push({ arm, elbow, fist, d });
    });
    m.hand = group(m.arms[1].fist, 0, 0, .06);
    m.neck = group(b, 0, 1.52 + rise, .02);
    buildHead(group(m.neck, 0, .78, .02), spec, m);
    buildBack(b, spec, c, wide, m);
    buildGear(m, spec, c);
    if (alive) for (const k of m.cloth) { // moving cloth needs its own copy of the points
      k.shell = k.mesh.children[0];
      k.mesh.geometry = k.geo.clone(); k.shell.geometry = hull(k.geo).clone();
    }
    m.sway = [0, 0]; m.lift = [0, 0]; m.gaze = [0, 0]; m.alpha = 1; m.shake = 0; m.fade = {};
    m.alive = alive; m.awake = 0; m.nextIdle = rand(2.5, 7); m.nextBlink = rand(1, 4);
    return m;
  }
  function dispose(m) { if (m.alive) m.cloth.forEach(k => { k.mesh.geometry.dispose(); k.shell.geometry.dispose(); }); }

  /* ---------- poses ----------
     arm: [swing forward, lift out, bend out, bend forward]   leg: [swing forward, spread, knee] */
  const rest = () => ({ x: 0, y: 0, yaw: -.14, pitch: 0, lean: 0, squash: 0, nod: 0, tilt: 0, turn: 0, lids: 0, brow: 0, mouth: 0, gear: 0,
    arms: [[.1, .42, -.1, .35], [.1, .42, -.1, .35]], legs: [[0, .07, 0], [0, .07, 0]] });
  const STANCE = {
    ready: () => {},
    wave: (p, t) => { p.arms[1] = [.1, 2.0, .55 + Math.sin(t * 6.5) * .4, 0]; p.tilt = -.08; },
    hips: p => { p.arms = [[-.1, 1.0, -1.75, .25], [-.1, 1.0, -1.75, .25]]; p.lean = .03; p.legs = [[0, .12, 0], [0, .14, 0]]; },
    flex: (p, t) => { const k = Math.sin(t * 2.4) * .16; p.arms = [[.05, 1.55, 1.5 + k, 0], [.05, 1.55, 1.5 + k, 0]]; p.legs = [[0, .18, 0], [0, .18, 0]]; },
    float: (p, t) => { p.y = .26 + Math.sin(t * 1.9) * .08; p.arms = [[.1, 1.0 + Math.sin(t * 1.9) * .1, .25, .1], [.1, 1.0 + Math.sin(t * 1.9 + .6) * .1, .25, .1]]; p.legs = [[-.1, .08, .35], [.5, .05, 1.35]]; p.lean = Math.sin(t * 1.1) * .06; },
    champion: p => { p.arms = [[-.1, 1.0, -1.75, .25], [.15, 2.75, -.1, 0]]; p.legs = [[0, .16, 0], [0, .16, 0]]; p.nod = -.12; },
    sneaky: (p, t) => { p.y = -.09; p.pitch = .16; p.legs = [[.5, .16, .8], [.3, .2, .75]]; p.arms = [[.7, .5, .1, 1.2], [.7, .5, .1, 1.2]]; p.turn = Math.sin(t * .8) * .35; },
  };
  const carry = (p, gear) => { // hold things where they can be seen
    if (gear === 'staff') p.arms[1] = [.3, .72, .1, .5];
    if (gear === 'hammer') p.arms[1] = [.3, .62, .1, .9];
    if (gear === 'book' || gear === 'mug') p.arms[1] = [.35, .38, -.1, 1.25];
    if (gear === 'orb') p.arms[1] = [.3, .85, .35, .75];
    if (gear === 'shield') p.arms[1] = [.5, .55, .1, .7];
  };

  /* ---------- moves: k runs 0 → 1, p is the pose to change ---------- */
  const both = (p, a) => { p.arms = [a.slice(), a.slice()]; };
  const crouch = (p, w) => { p.y -= .16 * w; p.squash -= .07 * w; p.legs.forEach(l => { l[0] = mix(l[0], .75, w); l[2] = mix(l[2], 1.35, w); }); };
  const MOVES = {
    hop: [.8, (k, p) => { crouch(p, bump(k, 0, .15, .18, .28) + bump(k, .74, .8, .84, 1)); const a = arc(k, .22, .78); p.y += a * .55; p.squash += a * .08; p.arms.forEach(l => (l[1] += a * 1.7)); p.mouth = a; p.brow = a; }],
    flip: [1.15, (k, p, m) => {
      crouch(p, bump(k, 0, .16, .2, .28) + bump(k, .76, .82, .86, 1));
      const a = arc(k, .22, .79); p.y += a * .62; p.pitch = -ease(k, .24, .76) * PI * 2;
      const tuck = bump(k, .28, .4, .6, .74);
      p.legs.forEach(l => { l[0] = mix(l[0], 1.7, tuck); l[2] = mix(l[2], 2, tuck); });
      p.arms.forEach(l => { l[0] = mix(l[0], 1.4, tuck); l[1] = mix(l[1], bump(k, .84, .9, 1, 1.1) ? 2.4 : .4, Math.max(tuck, ease(k, .84, .9))); });
      p.mouth = ease(k, .8, .86); once(m, k, .78, () => dust(m));
    }],
    spin: [1.3, (k, p, m) => {
      const w = bump(k, 0, .15, .85, 1); crouch(p, bump(k, 0, .08, .1, .18));
      p.yaw += ease(k, .08, .92) * PI * 6; both(p, [0, mix(.5, 1.5, w), 0, 0]);
      p.y += .12 * w; p.legs[1] = [mix(0, .7, w), .05, mix(0, 1.5, w)]; p.squash += .06 * w;
      if (w > .5) every(m, .05, () => spark(m, 'line', rand(-.2, .2), rand(.3, 2.6), { vx: rand(-4, 4), color: m.spec.colors[3], life: .3, size: .45 }));
      p.tilt = Math.sin(k * 60) * .06 * ease(k, .9, .95) * (1 - k) * 10;
    }],
    dash: [1.5, (k, p, m) => {
      const w = bump(k, 0, .1, .88, 1), t = k * 46;
      p.yaw = mix(p.yaw, 1.15, w); p.pitch = .3 * w; run(p, t, w);
      const out = ease(k, .18, .46) ** 2, back = ease(k, .52, .86);
      p.x = k < .5 ? out * 4.2 : (1 - back) * -4.2;
      if (w > .6) every(m, .04, () => { spark(m, 'line', p.x - .5, rand(.3, 2.4), { vx: -5, color: '#ffffff', life: .3, size: .6 }); spark(m, 'puff', p.x - .3, .1, { vx: -1.5, vy: .5, size: .13 }); });
    }],
    flexing: [1.9, (k, p, m) => {
      const a = bump(k, 0, .1, .4, .5), c = bump(k, .48, .58, .92, 1), hit = Math.sin(k * 70) * .035;
      crouch(p, .5 * (bump(k, .0, .06, .08, .16) + bump(k, .46, .52, .54, .62)));
      if (a > .01) blendArms(p, [[.05, 1.6, 1.75 + hit, 0], [.05, 1.6, 1.75 + hit, 0]], a);
      if (c > .01) { blendArms(p, [[.5, 1.0, -1.25 + hit, .5], [.5, 1.0, -1.25 + hit, .5]], c); p.pitch = .16 * c; p.turn = .35 * c; }
      p.squash += .05 * (a + c); p.legs.forEach(l => (l[1] = mix(l[1], .24, Math.max(a, c)))); p.mouth = c; p.brow = -a;
      once(m, k, .12, () => glint(m, 1, 2.2)); once(m, k, .6, () => glint(m, -.95, 1.9));
    }],
    slam: [1.5, (k, p, m) => {
      crouch(p, bump(k, 0, .18, .2, .28) + bump(k, .54, .58, .8, 1) * 1.15);
      const a = k < .42 ? ease(k, .2, .42) : 1 - ease(k, .46, .56) ** 2; p.y += a * .75;
      const up = bump(k, .1, .3, .46, .55), down = bump(k, .5, .56, .82, .98);
      blendArms(p, [[.2, 2.8, 0, 0], [.2, 2.8, 0, 0]], up); blendArms(p, [[1.15, .25, 0, .2], [1.15, .25, 0, .2]], down);
      p.pitch = -.15 * up + .34 * down; p.gear = .5 * up - 1.3 * down; p.mouth = Math.max(up, down); p.brow = -1;
      once(m, k, .55, () => { m.shake = 1; dust(m, 14); spark(m, 'ring', 0, .05, { size: .4, grow: 5, life: .5, color: m.spec.colors[3] }); });
    }],
    zap: [1.6, (k, p, m) => {
      const c = bump(k, 0, .2, .4, .46), f = bump(k, .42, .48, .84, .98);
      crouch(p, .7 * c); blendArms(p, [[.9, .2, -.5, 1.4], [.9, .2, -.5, 1.4]], c); blendArms(p, [[.5, 1.5, .1, .1], [.5, 1.5, .1, .1]], f);
      p.x += Math.sin(k * 190) * .02 * (c + f); p.y += f * .18; p.squash += f * .05; p.mouth = f; p.brow = c ? -1 : 1; p.lids = c * .4;
      if (c > .3) every(m, .06, () => spark(m, 'dot', rand(-1.2, 1.2), rand(.6, 2.4), { to: [0, 1.4], life: .3, size: .09, color: m.spec.colors[3] }));
      if (f > .4) every(m, .05, () => { const d = Math.random() < .5 ? -1 : 1; spark(m, 'bolt', d * 1.05, rand(1.2, 1.9), { size: rand(.35, .7), rot: d * rand(1, 2.2), life: .16, color: '#ffe14d' }); });
    }],
    magic: [2, (k, p, m) => {
      const w = bump(k, 0, .25, .8, 1), b = bump(k, .5, .58, .8, 1);
      p.y += .45 * w + Math.sin(k * 14) * .03; blendArms(p, [[.4, .7, 0, .8], [.4, .7, 0, .8]], w); blendArms(p, [[.1, 2.5, .2, 0], [.1, 2.5, .2, 0]], b);
      p.legs = [[-.1 * w, .08, .4 * w], [.4 * w, .05, 1.2 * w]]; p.nod = -.2 * b; p.lids = .9 * bump(k, .12, .22, .42, .5); p.mouth = b;
      if (w > .3 && k < .55) every(m, .045, () => { const a = k * 22; spark(m, 'star', Math.cos(a) * 1.25, 1.5 + Math.sin(a) * .4 + p.y, { size: .13, life: .5, color: m.spec.colors[3] }); });
      once(m, k, .54, () => { for (let i = 0; i < 18; i++) { const a = i / 18 * PI * 2; spark(m, 'star', 0, 2, { vx: Math.cos(a) * 3, vy: Math.sin(a) * 2.4, size: rand(.1, .2), life: .8, color: m.spec.colors[i % 3 + 1] }); } });
    }],
    vanish: [2, (k, p, m) => {
      crouch(p, bump(k, 0, .15, .9, 1) * (k < .3 || k > .66 ? .9 : 0)); blendArms(p, [[.9, .3, -.6, 1.5], [.9, .3, -.6, 1.5]], bump(k, 0, .14, .24, .4));
      const poof = () => { for (let i = 0; i < 16; i++) spark(m, 'puff', rand(-.6, .6), rand(.3, 2.7), { vx: rand(-1.6, 1.6), vy: rand(-.2, 1.4), size: rand(.18, .4), life: .65, color: i % 3 ? '#ffffff' : m.spec.colors[2] }); };
      once(m, k, .24, poof); once(m, k, .62, poof);
      m.alpha = k > .26 && k < .64 ? 0 : 1;
      const hi = bump(k, .68, .76, .92, 1); p.arms[1] = p.arms[1].map((v, i) => mix(v, [.1, 2.1, .6 + Math.sin(k * 60) * .35, 0][i], hi)); p.mouth = hi; p.brow = hi;
    }],
    dance: [3.2, (k, p, m) => {
      const w = bump(k, 0, .06, .92, 1), t = k * PI * 12, s = Math.sin(t / 2), two = k > .5;
      p.y += Math.abs(Math.sin(t / 2)) * .12 * w; p.x += Math.sin(t / 4) * .28 * w; p.lean += s * .13 * w; p.tilt -= s * .2 * w; p.yaw += Math.sin(t / 4) * .35 * w;
      blendArms(p, two ? [[.1, 1.9 + s * .7, .4, 0], [.1, 1.9 - s * .7, .4, 0]] : [[.8, .5, .1, 1.1 + s * .7], [.8, .5, .1, 1.1 - s * .7]], w);
      p.legs = [[Math.max(0, s) * .7 * w, .1, Math.max(0, s) * 1.1 * w], [Math.max(0, -s) * .7 * w, .1, Math.max(0, -s) * 1.1 * w]];
      p.mouth = .6 * w; p.lids = two ? .25 * w : 0;
      every(m, .32, () => spark(m, 'note', rand(-1.3, 1.3), rand(1.8, 2.8), { vy: .8, vx: rand(-.3, .3), size: .34, life: 1, color: m.spec.colors[3] }));
    }],
    idea: [2, (k, p, m) => {
      const t = bump(k, 0, .12, .44, .5), e = bump(k, .48, .54, .88, 1);
      p.arms[0] = p.arms[0].map((v, i) => mix(v, [.9, .1, -.35, 2.0][i], t)); p.tilt = .2 * t; p.turn = -.25 * t; p.nod = -.1 * t; p.lids = .35 * t;
      p.arms[0] = p.arms[0].map((v, i) => mix(v, [.2, 2.75, 0, 0][i], e)); p.y += arc(k, .5, .66) * .3; p.mouth = e; p.brow = e * 1.4; p.legs.forEach((l, i) => i || (l[0] += Math.max(0, Math.sin(k * 40)) * .15 * t));
      if (t > .5) every(m, .3, () => spark(m, 'dot', .75 + m.fx.length * .03, 3.1, { size: .09, vy: .35, vx: .2, life: .8, color: '#ffffff' }));
      once(m, k, .5, () => spark(m, 'bulb', 0, 3.72, { size: .3, life: .85 }));
    }],
    // the ones below are picked by the app, not in the lab
    land: [.55, (k, p, m) => { crouch(p, (1 - ease(k, .1, 1)) * 1.1); p.arms.forEach(a => (a[1] = mix(a[1], 1.3, 1 - ease(k, 0, .8)))); once(m, k, 0, () => dust(m)); }],
    arrive: [1.1, (k, p, m) => { // the classic one-knee landing
      const drop = 1 - ease(k, 0, .22), low = bump(k, .16, .24, .55, .9); p.y += drop * 2.6; crouch(p, low * 1.5);
      blendArms(p, [[1.0, .3, 0, .1], [-.7, 1.1, 0, 0]], low); p.pitch = .28 * low; p.nod = .25 * bump(k, .16, .24, .45, .6); p.brow = -low; p.mouth = ease(k, .85, 1) * (1 - ease(k, .95, 1));
      once(m, k, .2, () => { m.shake = .8; dust(m, 14); spark(m, 'ring', 0, .05, { size: .3, grow: 4, life: .45, color: '#ffffff' }); });
    }],
    look: [2.2, (k, p) => { const w = bump(k, 0, .15, .85, 1); p.turn += Math.sin(k * PI * 2) * .7 * w; p.tilt += .1 * w; p.brow = w * .6; }],
    stretch: [2.2, (k, p) => { const w = bump(k, 0, .3, .7, 1); blendArms(p, [[.1, 2.85, -.2, 0], [.1, 2.85, -.2, 0]], w); p.squash += .09 * w; p.nod -= .25 * w; p.lids = w; p.mouth = w * .9; p.lean += Math.sin(k * 9) * .06 * w; }],
    tap: [2.2, (k, p) => { const w = bump(k, 0, .15, .85, 1); p.arms = p.arms.map((a, i) => i ? a : a.map((v, j) => mix(v, [-.1, 1.0, -1.75, .25][j], w))); p.legs[0][0] += Math.max(0, Math.sin(k * 44)) * .22 * w; p.lids = .3 * w; p.tilt = .12 * w; }],
    hello: [1.6, (k, p) => { const w = bump(k, 0, .15, .8, 1); p.arms[0] = p.arms[0].map((v, j) => mix(v, [.1, 2.0, .6 + Math.sin(k * 34) * .42, 0][j], w)); p.tilt += .14 * w; p.mouth = w * .8; p.brow = w; }],
    startle: [.7, (k, p) => { const w = bump(k, 0, .08, .5, 1); p.y += arc(k, 0, .45) * .35; p.arms.forEach(a => (a[1] += 1.2 * w)); p.mouth = w; p.brow = 1.5 * w; }],
  };
  const FIDGETS = ['look', 'look', 'stretch', 'tap', 'hello', 'hop'];
  const blendArms = (p, to, w) => { p.arms = p.arms.map((a, i) => a.map((v, j) => mix(v, to[i][j], w))); };
  const run = (p, t, w) => {
    const s = Math.sin(t), c = Math.cos(t); p.y += Math.abs(c) * .13 * w;
    p.legs = [[s * 1.05 * w, .04, (.35 + Math.max(0, -c) * 1.4) * w], [-s * 1.05 * w, .04, (.35 + Math.max(0, c) * 1.4) * w]];
    blendArms(p, [[-s * 1.1, .25, 0, 1.5], [s * 1.1, .25, 0, 1.5]], w);
  };
  // Things a hero keeps doing until told otherwise.
  const STATES = {
    run: (p, t, m) => { p.yaw = 1.15 * (m.face || 1); p.pitch = .22; p.lean = 0; run(p, t * 15, 1); p.brow = -.4; every(m, .09, () => spark(m, 'puff', -.3 * (m.face || 1), .1, { vx: -1.2 * (m.face || 1), vy: .5, size: .14 })); },
    fly: (p, t, m) => { p.y = .3; p.yaw = .5 * (m.face || 0); p.pitch = .12; p.arms = [[.1, 2.6, 0, 0], [.1, 2.6, 0, 0]]; p.legs = [[-.35, .06, .5], [-.1, .06, .3]]; p.mouth = .7; every(m, .05, () => spark(m, 'line', rand(-.7, .7), .2, { vy: -3, size: .5, life: .25, up: true, color: '#ffffff' })); },
    held: (p, t, m) => { const s = Math.sin(t * 13); p.y = .2; p.arms = [[.1, 2.5 + s * .3, .2, 0], [.1, 2.5 - s * .3, .2, 0]]; p.legs = [[s * .7, .16, .5 + s * .4], [-s * .7, .16, .5 - s * .4]]; p.mouth = .9; p.brow = 1.4; p.lean += clamp(-(m.drag || 0) * .05, -.6, .6); every(m, .4, () => spark(m, 'sweat', rand(.7, 1) * (Math.random() < .5 ? -1 : 1), 2.9, { vy: .6, size: .14, life: .5, color: '#7fd4ff' })); },
    sleep: (p, t, m) => { p.y -= .12; p.legs = [[.62, .16, 1.15], [.62, .16, 1.15]]; p.arms = [[.25, .2, 0, .3], [.25, .2, 0, .3]]; p.nod = .38 + Math.sin(t * 1.5) * .06; p.tilt = .16; p.lids = 1; p.brow = .3; p.mouth = .12 + Math.max(0, Math.sin(t * 1.5)) * .2; every(m, 1.1, () => spark(m, 'zzz', .6, 2.9, { vx: .3, vy: .55, size: .3, life: 1.8, color: '#ffffff' })); },
  };

  const lerpPose = (a, b, w) => {
    const o = {};
    for (const k in a) o[k] = Array.isArray(a[k]) ? a[k].map((r, i) => r.map((v, j) => mix(v, b[k][i][j], w))) : mix(a[k], b[k], w);
    return o;
  };
  const once = (m, k, at, fn) => { if (k >= at && !m.fired?.has(at)) { (m.fired ||= new Set()).add(at); if (m.alive) fn(); } };
  const every = (m, gap, fn) => { if (m.alive && m.clock - (m.lastSpark || 0) > gap) { m.lastSpark = m.clock; fn(); } };

  function play(m, name) {
    if (!MOVES[name]) return;
    if (m.sleeping) { m.sleeping = false; name = 'startle'; }
    m.act = name; m.k = 0; m.fired = new Set(); m.alpha = 1; m.awake = 0;
  }
  const setState = (m, state, face = 0) => { m.state = state; m.face = face; m.awake = 0; };
  const talk = (m, sec) => (m.talking = sec);

  /* ---------- one frame ---------- */
  const q = new T.Quaternion(), q2 = new T.Quaternion(), e1 = new T.Euler();
  function update(m, dt, { look = [0, 0], calm = false, still = false, alert = false } = {}) {
    m.clock = (m.clock ?? m.seed) + dt;
    const t = calm ? 1 : m.clock, s = m.spec;
    let p = rest();
    STANCE[s.stance](p, t);
    if (s.stance !== 'wave' && s.stance !== 'champion') carry(p, s.gear);

    // breathing and shifting weight
    const breath = Math.sin(t * 2.1);
    p.squash += breath * .012; p.arms.forEach(a => (a[1] += breath * .035)); p.nod += breath * .015;
    p.lean += Math.sin(t * .7) * .025; p.tilt += Math.sin(t * .9) * .035;
    if (!calm) {
      m.awake = alert || look[0] !== m.lastLook ? 0 : m.awake + dt; m.lastLook = look[0];
      if (!still && m.alive && !m.act && !m.state) {
        if (!m.sleeping && m.awake > 45) m.sleeping = true;
        else if (m.sleeping && m.awake < 1) play(m, 'startle');
        if (!m.sleeping && (m.nextIdle -= dt) < 0) { play(m, FIDGETS[Math.floor(rand(0, FIDGETS.length))]); m.nextIdle = rand(5, 11); }
      }
      if (m.act) {
        const [len, fn] = MOVES[m.act];
        m.k += dt / len;
        if (m.k >= 1) { m.act = null; m.alpha = 1; } else fn(m.k, p, m);
      }
      // states fade in and out instead of snapping
      const on = m.state || (m.sleeping ? 'sleep' : null);
      for (const name in STATES) {
        const w = m.fade[name] = clamp((m.fade[name] || 0) + (on === name ? dt : -dt) / (name === 'sleep' ? .9 : .14));
        if (w > 0) { const to = { ...p, arms: p.arms, legs: p.legs }; STATES[name](to, t, m); p = lerpPose(p, to, ease(w)); }
      }
    }
    if (m.talking > 0) { m.talking -= dt; p.mouth = Math.max(p.mouth, .25 + .6 * Math.abs(Math.sin(t * 11) * Math.sin(t * 4.3))); p.nod += Math.sin(t * 8) * .03; }

    // body
    const oldX = m.root.position.x, oldY = m.root.position.y;
    m.root.position.set(p.x, p.y, 0);
    m.root.scale.set(1 - p.squash * .6, 1 + p.squash, 1 - p.squash * .6);
    m.root.rotation.y = p.yaw + look[0] * .2;
    m.turn.rotation.set(p.pitch, 0, p.lean);
    m.gaze = m.gaze.map((v, i) => v + (look[i] - v) * Math.min(1, dt * 9 + (calm ? 1 : 0)));
    m.neck.rotation.set(p.nod - look[1] * .24 - p.pitch % (PI * 2) * .3 * (Math.abs(p.pitch) < 1), p.turn + look[0] * .5, p.tilt - p.lean * .5);
    m.arms.forEach(({ arm, elbow, d }, i) => {
      const [swing, out, bend, fwd] = p.arms[i];
      arm.rotation.set(-swing, 0, d * (out < 1.9 ? out : 1.9 + (out - 1.9) * .4)); // past this, hands hide behind the head
      elbow.rotation.set(-fwd, 0, d * bend);
    });
    m.legs.forEach(({ hip, knee, d }, i) => { const [swing, out, bend] = p.legs[i]; hip.rotation.set(-swing, 0, d * out); knee.rotation.set(bend, 0, 0); });
    // keep whatever is in the hand upright
    q.copy(m.arms[1].arm.quaternion).multiply(m.arms[1].elbow.quaternion).invert();
    m.hand.quaternion.copy(q).multiply(q2.setFromEuler(e1.set(.12 - p.gear, 0, p.lean)));

    // face
    if (!calm && (m.nextBlink -= dt) < -.13) m.nextBlink = Math.random() < .2 ? .12 : rand(1.4, 4.5);
    const blink = m.nextBlink < 0 ? 1 : 0;
    m.eyes.forEach(e => {
      if (e.lens) { e.g.scale.y = e.lens * Math.max(.1, 1 - Math.max(blink, p.lids) * .9 + p.brow * .25); return; }
      const shut = Math.max(blink, p.lids, e.rest - Math.max(0, p.brow) * .4);
      e.lid.rotation.set(mix(-1.25, 1.0, clamp(shut)), 0, 0); e.lid.parent.rotation.z = e.tilt * -.5 * (1 - blink);
      e.iris.position.set(m.gaze[0] * .28, m.gaze[1] * .2, 0);
      e.iris.visible = !(e.lash.visible = shut > .8);
      const wide = 1 + Math.max(0, p.brow) * .07;
      e.iris.scale.set(1 / wide, 1 / wide, 1);
    });
    m.brows.forEach(b => (b.position.y = b.base + p.brow * .07 - p.lids * .03));
    if (m.mouth) {
      const open = Math.max(p.mouth, m.smiling);
      m.mouth.visible = open > .1; m.lips.visible = !m.mouth.visible;
      m.mouth.scale.set(.75 + open * .4, .3 + open * .85, 1);
    }
    if (m.scan) m.scan.rotation.y = Math.sin(t * 1.6) * .55 + m.gaze[0] * .3;

    // loose parts follow the body a moment later
    if (!calm && dt) {
      const yawSpeed = clamp((p.yaw - (m.oldYaw ?? p.yaw)) / dt, -14, 14); m.oldYaw = p.yaw;
      spring(m.sway, clamp(-(p.x - oldX) / dt * .28 - yawSpeed * .06 - p.lean * 2 + (m.state === 'held' ? -(m.drag || 0) * .05 : 0), -1.6, 1.6), dt, 70, 7);
      spring(m.lift, clamp(-(p.y - oldY) / dt * .22 + Math.abs(yawSpeed) * .05 + (m.state === 'run' ? 1.1 : m.state === 'fly' ? .9 : 0), -.25, 1.5), dt, 60, 7);
    }
    const [sway] = m.sway, [lift] = m.lift;
    m.wobbly.forEach(([o, k]) => { o.rotation.z = (o.home ??= o.rotation.z) + (sway * .4 + Math.sin(t * 2.3 + m.seed) * .05) * k; o.rotation.x = -lift * .35 * k; });
    m.ears.forEach(([o, d]) => { const twitch = Math.sin(t * 1.3 + d) > .97 ? Math.sin(t * 40) * .2 : 0; o.rotation.z = -d * (.36 + lift * .3 + p.lids * .25 - p.brow * .08) + twitch; });
    m.wings.forEach(([o, d]) => { const flap = m.act || m.state ? Math.sin(t * 22) * .45 : Math.sin(t * 2.6) * .14; o.rotation.set(0, d * (.2 + flap * .6), d * (flap * .5 - .05)); });
    if (m.tail) m.tail.rotation.set(0, Math.sin(t * 2.2) * .3, Math.sin(t * 2.2 + 1) * .12 + sway * .2);
    m.flames.forEach((f, i) => { const on = p.y > .1 ? 1.5 : .7; f.scale.set(1, on * (1 + Math.sin(t * 34 + i * 2) * .18), 1); });
    if (m.halo) { m.halo.position.y = 1.1 + Math.sin(t * 2) * .04 + lift * .06; m.halo.rotation.z = t * .6; }
    if (m.orb) { m.orb.position.y = .52 + Math.sin(t * 2.4) * .06; m.orbit.rotation.z = t * 1.8; m.orbit.rotation.x = 1.25 + Math.sin(t) * .2; }
    if (m.drone) { m.drone.position.set(1.2 + Math.sin(t * 1.1) * .1 - p.x * .3, 2.7 + Math.sin(t * 2.7) * .09, .1); m.drone.rotation.set(0, look[0] * .5, sway * .3 + Math.sin(t * 1.1) * .1); m.rotor.rotation.y = t * 26; }
    if (m.steam && !m.act && !m.state) every(m, .7, () => spark(m, 'steam', .72 + rand(-.05, .05), 1.65, { vy: .5, size: .12, life: 1.1, color: '#ffffff' }));
    if (m.alive && !calm) m.cloth.forEach(k => flow(k, t, sway, lift));
    m.shake = Math.max(0, m.shake - dt * 3.2);
    m.air = p.y; m.px = p.x;
    m.fx = m.fx.filter(f => (f.age += dt) < f.life);
    m.fx.forEach(f => { f.x += f.vx * dt; f.y += f.vy * dt; });
  }
  function spring(s, goal, dt, stiff, damp) { const n = Math.ceil(dt / .012); for (let i = 0; i < n; i++) { s[1] += ((goal - s[0]) * stiff - s[1] * damp) * dt / n; s[0] += s[1] * dt / n; } }
  function flow({ mesh, shell, geo, flow }, t, sway, lift) {
    const a = geo.attributes.position.array, b = mesh.geometry.attributes.position, c = shell.geometry.attributes.position, h = geo.drop, L = Math.max(lift, -.15);
    for (let i = 0; i < a.length; i += 3) {
      const x = a[i], k = -a[i + 1] / h, k2 = k * k;
      const ripple = Math.sin(t * 3.4 - k * 5 + x * 3) * .07 * k * flow * (1 + Math.abs(L) * 1.5 + Math.abs(sway));
      b.array[i] = c.array[i] = x + sway * .55 * k2 + ripple * .4;
      b.array[i + 1] = c.array[i + 1] = a[i + 1] + (Math.max(0, L) * .62 + Math.abs(sway) * .16) * k2;
      b.array[i + 2] = c.array[i + 2] = a[i + 2] - L * .7 * k + ripple;
    }
    b.needsUpdate = c.needsUpdate = true;
  }

  /* ---------- sparks, dust and other comic effects (drawn in 2D) ---------- */
  function spark(m, kind, x, y, o = {}) {
    const f = { kind, x, y, vx: 0, vy: 0, size: .2, life: .5, age: 0, rot: 0, grow: 0, color: '#ffffff', ...o };
    if (f.to) { f.vx = (f.to[0] - x) / f.life; f.vy = (f.to[1] - y) / f.life; }
    if (m.fx.length < 90) m.fx.push(f);
  }
  const dust = (m, n = 8) => { for (let i = 0; i < n; i++) { const d = i % 2 ? 1 : -1; spark(m, 'puff', (m.px || 0) + d * rand(.2, .6), rand(.02, .15), { vx: d * rand(.8, 2.6), vy: rand(.1, .9), size: rand(.1, .24), life: rand(.35, .6) }); } };
  const glint = (m, x, y) => { spark(m, 'glint', x, y, { size: .45, life: .5 }); };
  const starPath = (c, n, r, inner) => { c.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -PI / 2 + i * PI / n, q = i % 2 ? r * inner : r; c.lineTo(Math.cos(a) * q, Math.sin(a) * q); } c.closePath(); };
  function drawFx(c, f, u) {
    const k = f.age / f.life, s = f.size * u;
    c.save(); c.translate(f.x * u, -f.y * u); c.rotate(f.rot);
    c.lineJoin = c.lineCap = 'round'; c.lineWidth = Math.max(1.2, .032 * u); c.strokeStyle = INK; c.fillStyle = f.color;
    const ink = () => { c.stroke(); c.fill(); };
    if (f.kind === 'puff') { const r = s * (k < .3 ? .6 + k * 1.6 : 1.1 * (1 - (k - .3) / .7)); c.beginPath(); c.arc(0, 0, Math.max(.1, r), 0, 7); ink(); }
    if (f.kind === 'star') { c.rotate(f.age * 5); starPath(c, 5, s * (1 - k * k), .48); ink(); }
    if (f.kind === 'glint') { const r = s * Math.sin(k * PI); c.rotate(k); starPath(c, 4, r, .2); ink(); }
    if (f.kind === 'dot') { c.beginPath(); c.arc(0, 0, s * (1 - k * .5), 0, 7); ink(); }
    if (f.kind === 'line') { c.globalAlpha = 1 - k; c.lineWidth *= 1.4; c.strokeStyle = f.color; c.beginPath(); c.moveTo(f.up ? 0 : -s / 2, f.up ? -s / 2 : 0); c.lineTo(f.up ? 0 : s / 2, f.up ? s / 2 : 0); c.stroke(); }
    if (f.kind === 'ring') { c.globalAlpha = 1 - k; c.lineWidth = .1 * u * (1 - k) + 1; c.strokeStyle = f.color; c.beginPath(); c.ellipse(0, 0, s + f.grow * f.age * u, (s + f.grow * f.age * u) * .24, 0, 0, 7); c.stroke(); }
    if (f.kind === 'bolt') { c.beginPath(); [[.1, 1], [-.22, .05], [.02, .1], [-.12, -.9], [.24, .18], [0, .14]].forEach(([x, y]) => c.lineTo(x * s, -y * s)); c.closePath(); ink(); }
    if (f.kind === 'sweat') { c.beginPath(); c.moveTo(0, -s); c.quadraticCurveTo(s, s * .6, 0, s * .7); c.quadraticCurveTo(-s, s * .6, 0, -s); ink(); }
    if (f.kind === 'steam') { c.globalAlpha = .8 * Math.sin(k * PI); c.strokeStyle = f.color; c.lineWidth *= 1.6; c.beginPath(); c.moveTo(0, s); c.quadraticCurveTo(s * .9, 0, 0, -s * .6); c.quadraticCurveTo(-s * .9, -s * 1.3, 0, -s * 2); c.stroke(); }
    if (f.kind === 'note' || f.kind === 'zzz') {
      c.globalAlpha = k > .7 ? (1 - k) / .3 : 1; c.rotate(Math.sin(f.age * 4) * .2);
      c.font = `900 ${s * (f.kind === 'zzz' ? .6 + k * .8 : 1.3)}px "Barlow Condensed", Impact, sans-serif`; c.lineWidth *= 2.4;
      const text = f.kind === 'zzz' ? 'Z' : '♪'; c.strokeText(text, 0, 0); c.fillText(text, 0, 0);
    }
    if (f.kind === 'bulb') {
      const g = Math.min(1, k * 7) * (k > .88 ? (1 - k) / .12 : 1) * (k < .14 ? 1.15 : 1); c.scale(g || .01, g || .01);
      c.strokeStyle = '#ffd92e'; for (let i = 0; i < 8; i++) { const a = i * PI / 4; c.beginPath(); c.moveTo(Math.cos(a) * s * 1.15, Math.sin(a) * s * 1.15); c.lineTo(Math.cos(a) * s * 1.45, Math.sin(a) * s * 1.45); c.stroke(); }
      c.strokeStyle = INK; c.fillStyle = '#b9c3d6'; c.beginPath(); c.rect(-s * .3, s * .5, s * .6, s * .45); ink();
      c.fillStyle = '#ffe14d'; c.beginPath(); c.arc(0, 0, s * .72, 0, 7); ink();
    }
    c.restore();
  }

  /* ---------- drawing ---------- */
  let gl = null;
  const scene = new T.Scene();
  try {
    gl = new T.WebGLRenderer({ alpha: true, antialias: true });
    gl.setSize(BUF, BUF, false);
    gl.outputEncoding = T.sRGBEncoding;
    gl.setClearColor(0, 0);
    // A tiny photo studio: soft boxes that show up as highlights on the plastic.
    const studio = new T.Scene(), box = (c, x, y, z, w, h, power) => {
      const l = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(power), side: T.DoubleSide }));
      l.position.set(x, y, z); l.lookAt(0, 0, 0); studio.add(l);
    };
    studio.background = new T.Color('#6f6a80');
    box('#ffffff', -4, 5, 5, 3.4, 3.4, 9); box('#ffffff', 5, 2, 3, 1.4, 5, 4); box('#ffffff', 0, 7, 0, 6, 6, 2.4); box('#8a7bff', 0, -6, 0, 10, 10, .7);
    scene.environment = new T.PMREMGenerator(gl).fromScene(studio, .02).texture;
    gl.setScissorTest(true);
  } catch { /* no WebGL: canvases stay blank and the page says so */ }
  const sun = new T.DirectionalLight('#fff6ea', .62); sun.position.set(-3, 5, 6);
  scene.add(new T.HemisphereLight('#ffffff', '#a99be8', .22), sun);
  const VIEW = 4.62, MID = 1.9;
  const cam = new T.PerspectiveCamera(2 * Math.atan(VIEW / 2 / 12.4) * 180 / PI, 1, 1, 40);
  cam.position.set(0, MID + .3, 12.4); cam.lookAt(0, MID, 0);

  function draw(m, canvas) {
    if (!gl) return;
    const wide = canvas.clientWidth || 150;
    const dpr = clamp(devicePixelRatio || 1, wide < 320 ? 1.5 : 1, 2); // small heroes are drawn larger, then shrunk, for smooth edges
    const px = Math.max(64, Math.min(BUF, Math.round(wide * dpr)));
    if (canvas.width !== px) canvas.width = canvas.height = px;
    gl.setViewport(0, 0, px, px); gl.setScissor(0, 0, px, px);
    // Small drawings need a proportionally thicker line.
    outline.uniforms.w.value = clamp(2.1 * dpr / px * 1.5, .0085, .02);
    scene.add(m.root); gl.render(scene, cam); scene.remove(m.root);
    const c = canvas.getContext('2d'), u = px / VIEW;
    c.clearRect(0, 0, px, px);
    c.save();
    if (m.shake) c.translate(Math.round(Math.sin(m.shake * 40) * m.shake * u * .06), Math.round(Math.cos(m.shake * 33) * m.shake * u * .06));
    const ground = px / 2 + MID * u, size = clamp(1 - (m.air || 0) * .35, .3, 1) * m.alpha;
    if (!m.noShadow) { c.fillStyle = '#17122b3d'; c.beginPath(); c.ellipse(px / 2 + (m.px || 0) * u, ground + .02 * u, .78 * u * size, .13 * u * size, 0, 0, 7); c.fill(); }
    if (m.alpha) c.drawImage(gl.domElement, 0, BUF - px, px, px, 0, 0, px, px);
    c.translate(px / 2, ground);
    m.fx.forEach(f => drawFx(c, f, u));
    c.restore();
  }
  return { build, dispose, update, play, setState, talk, draw, ok: !!gl };
})();
