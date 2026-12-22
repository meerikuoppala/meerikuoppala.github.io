/* The landscape behind the two short films on the main pages.
   Build, next to CNAME:  npm i --no-save three@0.188.0 esbuild@0.28.2
     npx esbuild src/shore.js --bundle --minify --format=iife --global-name=Shore --outfile=shore.js

   One shore, driven by a few numbers. In "intro", uT says how far the town has
   grown over the wild shore and uM how far the machines have grown over
   everything. In "oceans", uD counts doublings: 2^uD machines stand on the
   shore, the sea level (uLevel) falls, and uBoil makes the water boil.
   Every tree, house and machine carries "gates" saying when it appears and when
   it is displaced, so any moment can be drawn, forwards or backwards.
   film.js plays it: create(canvas) builds the scene, draw(film, step, seconds) draws a moment. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export function create(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  const small = Math.min(innerWidth, innerHeight) < 600;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;

  // numbers every shader can read
  const U = {
    uTime: { value: 0 }, // seconds
    uSea: { value: 0 }, //  0 in "intro", 1 in "oceans"
    uT: { value: 0 }, //    town
    uM: { value: 0 }, //    machines
    uD: { value: 0 }, //    doublings
    uLevel: { value: 0 }, // sea level
    uBoil: { value: 0 },
    uDry: { value: 0 }, //  how withered the plants are
    uBed: { value: null }, // depth of the sea floor, as a texture
    uNight: { value: 0 },
    uTop: { value: new THREE.Color() }, // sky overhead
    uHor: { value: new THREE.Color() }, // sky at the horizon
    uFog: { value: new THREE.Vector2(38, 105) },
  };

  /* ---------- helpers ---------- */
  const random = (seed, factor) => () => (seed = (seed * factor) % 2147483647) / 2147483647;
  const rnd = random(7, 16807);
  const dice = random(11, 48271); // a second row of numbers, so that changing "oceans" leaves the town as it is
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => {
    const t = clamp((v - a) / (b - a));
    return t * t * (3 - 2 * t);
  };
  const hash = (x, y) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x, y) => {
    const i = Math.floor(x),
      j = Math.floor(y),
      f = x - i,
      g = y - j;
    const u = f * f * (3 - 2 * f),
      v = g * g * (3 - 2 * g);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  };
  const C = (h) => new THREE.Color(h);
  const HASH = 'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }';

  /* ---------- the land ---------- */
  // the shoreline, for the scene and again for the shaders: keep the two the same
  const shoreZ = (x) => 5 + 3.2 * Math.sin(x * 0.085 + 0.4) + 1.3 * Math.sin(x * 0.23) + 5 * Math.exp(-((x - 21) ** 2) / 50);
  const SHORE = 'float shore(float x){ return 5. + 3.2*sin(x*.085+.4) + 1.3*sin(x*.23) + 5.*exp(-(x-21.)*(x-21.)/50.); }';
  // islands: x, z, radius at the waterline, height above it
  const ISLES = [
    [7, 35, 3.6, 1.5],
    [44, 37, 5.5, 2.2],
    [27, 60, 6, 1.7],
    [66, 27, 6.5, 2.6],
    [-9, 32, 2.2, 0.7],
    [80, 62, 9, 3],
  ];
  const seabed = (x, z, o) => {
    let y = -1.2 * smooth(0, 5, o) - 7.4 * smooth(4, 44, o) - 2.4 * noise(x * 0.085 + 20, z * 0.085) * smooth(3, 16, o);
    for (const [ix, iz, r, h] of ISLES) {
      const q = (Math.hypot(x - ix, z - iz) * (0.8 + 0.4 * noise(x * 0.35 + ix, z * 0.35))) / r;
      if (q < 3.2) y = Math.max(y, h * (1 - q * q));
    }
    return y;
  };
  const height = (x, z) => {
    const d = shoreZ(x) - z;
    if (d < 0) return seabed(x, z, -d);
    const hill = smooth(9, 42, d);
    return 0.35 * smooth(0, 3, d) + hill * (1.2 + 6 * noise(x * 0.055 + 9, z * 0.055) + 2.2 * noise(x * 0.16, z * 0.16));
  };
  // when the town and the machines reach a place (0 to 1), spreading out from their middles
  const TOWN = [-5, shoreZ(-5) - 7],
    CORE = [21, shoreZ(21) - 5];
  const townAt = (x, z) => Math.hypot((x - TOWN[0]) * 0.72, z - TOWN[1]) / 29 + (noise(x * 0.22, z * 0.22) - 0.5) * 0.34;
  const machAt = (x, z) =>
    clamp(Math.hypot(x - CORE[0], (z - CORE[1]) * 1.15) / 76 + (noise(x * 0.12 + 40, z * 0.12) - 0.5) * 0.09, 0.012, 0.93);
  const OFF = 99; // a gate that never opens; -OFF is one that always is

  // the land is divided into cells, each with room for a house, a machine or some trees
  const cell = 1.25;
  function eachCell(visit) {
    for (let i = -46; i <= 46; i++) for (let j = -42; j <= 24; j++) visit(i * cell, j * cell);
  }

  // "oceans": number the land cells outwards from the first data centre, so that n doublings cover 2^n of them
  const FIRST = [17 * cell, 7 * cell];
  const spread = (x, z) => Math.hypot(x - FIRST[0], (z - FIRST[1]) * 1.1) * (0.75 + 0.5 * noise(x * 0.14 + 70, z * 0.14));
  const ranks = [];
  eachCell((x, z) => {
    if (shoreZ(x) - z >= 0.4) ranks.push(spread(x, z));
  });
  ranks.sort((a, b) => a - b);
  const doublingAt = (x, z) => {
    const v = spread(x, z);
    let a = 0,
      b = ranks.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (ranks[m] < v) a = m + 1;
      else b = m;
    }
    return Math.log2(a + 1);
  };

  /* aGate: when the town brings a thing and removes it, then when the machines do.
     aAlt, in "oceans": the doubling that removes it, or brings it if it is a machine. */
  const GATE = `
    attribute vec4 aGate; attribute float aAlt; uniform float uT, uM, uSea, uD;
    float grow(float u, float t, float w){ return smoothstep(0., 1., (u - t) / w); }
    float gate(){
      float here = grow(uT, aGate.x, .07) * (1. - grow(uT, aGate.y, .05));
      if (uSea > .5) return here * (aGate.z > -50. ? grow(uD, aAlt, .7) : 1. - grow(uD, aAlt - .4, .5));
      return here * grow(uM, aGate.z, .05) * (1. - grow(uM, aGate.w, .03)); }`;
  /* Rewrite one of three.js's own materials. Each edit puts code before or after one of its shader chunks, or in its place. */
  const extend = (material, key, vertex, fragment = {}) => {
    const edit = (source, edits) => {
      for (const [chunk, code] of Object.entries(edits))
        source = source.replace(`#include <${chunk}>`, () => code.replace('CHUNK', `#include <${chunk}>`));
      return source;
    };
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, U);
      shader.vertexShader = edit(shader.vertexShader, vertex);
      shader.fragmentShader = edit(shader.fragmentShader, fragment);
    };
    material.customProgramCacheKey = () => key;
    return material;
  };
  // make a material obey the gates; `look` is extra colouring
  const gated = (material, look) => {
    if (!look)
      return extend(material, 'gate', { common: `CHUNK\n${GATE}`, begin_vertex: 'vec3 transformed = position * gate();' });
    return extend(
      material,
      look,
      {
        common: `CHUNK\n${GATE}\nvarying vec3 vW;`,
        begin_vertex: 'vec3 transformed = position * gate();\nvW = (modelMatrix * instanceMatrix * vec4(position, 1.)).xyz;',
      },
      {
        common: 'CHUNK\nvarying vec3 vW; uniform float uNight, uDry;',
        emissivemap_fragment: `CHUNK\n${look}`,
      },
    );
  };

  const scene = new THREE.Scene();
  const onlyIntro = new THREE.Group(),
    onlyOceans = new THREE.Group();
  scene.add(onlyIntro, onlyOceans);
  const dummy = new THREE.Object3D();

  // draw one shape many times. An item: x, y, z, r (turn), sx, sy, sz (size), c (colour), g and a (gates)
  function scatter(geo, mat, items, { parent = scene, shadow = true } = {}) {
    const mesh = new THREE.InstancedMesh(geo, mat, items.length);
    const gates = new Float32Array(items.length * 4),
      alt = new Float32Array(items.length),
      white = C('#fff');
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, it.r || 0, 0);
      dummy.scale.set(it.sx || 1, it.sy || 1, it.sz || it.sx || 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, it.c || white);
      gates.set(it.g, i * 4);
      alt[i] = it.a ?? OFF;
    });
    geo.setAttribute('aGate', new THREE.InstancedBufferAttribute(gates, 4));
    geo.setAttribute('aAlt', new THREE.InstancedBufferAttribute(alt, 1));
    mesh.frustumCulled = false;
    if (shadow) {
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = gated(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }));
    }
    parent.add(mesh);
    return mesh;
  }
  const paint = (geo, hex) => {
    const g = geo.index ? geo.toNonIndexed() : geo,
      c = C(hex),
      n = g.attributes.position.count,
      a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const box = (w, h, d, x, y, z, hex, rx = 0, rz = 0) => {
    const g = new THREE.BoxGeometry(w, h, d);
    g.rotateX(rx);
    g.rotateZ(rz);
    g.translate(x, y, z);
    return paint(g, hex);
  };
  const flat = () => new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  const WITHER = `
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.30, .235, .18) * (.75 + .8 * diffuseColor.g), uDry);`;

  /* ground: the land, then a coarser sea floor that joins it under water */
  const floorTint = (c, y) =>
    c
      .lerp(C('#a2968a'), smooth(-0.1, -1.4, y))
      .lerp(C('#7d7a75'), smooth(-1.4, -5, y))
      .lerp(C('#64686a'), smooth(-5, -10, y));
  const CRACKS = `
    vec2 h22(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1,311.7)), dot(p, vec2(269.5,183.3)))) * 43758.5453); }
    float cracks(vec3 g){   // the sea floor dries and splits as the water leaves it
      float dry = smoothstep(.2, 2.6, g.y - uLevel) * smoothstep(-.3, -1., g.y) * smoothstep(85., 30., length(g - cameraPosition)); if (dry < .01) return 1.;
      vec2 p = g.xz * .8, i = floor(p), f = fract(p); float a = 9., b = 9.;
      for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); float d = length(o + h22(i + o) - f); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      return 1. - .42 * dry * (1. - smoothstep(.02, .1, b - a)); }`;
  function ground(W, D, nx, nz, cx, cz) {
    const g = new THREE.PlaneGeometry(W, D, nx, nz);
    g.rotateX(-Math.PI / 2);
    g.translate(cx, 0, cz);
    const p = g.attributes.position,
      wild = [],
      urban = [],
      when = []; // colours before and after the town, and when things reach it
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        d = shoreZ(x) - z,
        y = height(x, z);
      p.setY(i, y);
      const sand = C('#cbb7a4'),
        grass = C('#93a283').lerp(C('#66806c'), noise(x * 0.18, z * 0.18));
      const a = sand.clone().lerp(grass, smooth(2.2, 4.2, d + noise(x * 0.5, z * 0.5) * 1.6));
      const b = sand.clone().lerp(C('#b9bda6').lerp(C('#a4ad92'), noise(x * 0.4, z * 0.4)), smooth(2.4, 4.2, d));
      if (d < 0) {
        const c = y > 0.25 ? C('#a9a79a').lerp(grass, smooth(0.5, 1.1, y)) : floorTint(sand.clone(), y);
        a.copy(c);
        b.copy(c);
      }
      wild.push(a.r, a.g, a.b);
      urban.push(b.r, b.g, b.b);
      when.push(townAt(x, z), machAt(x, z), d > 0 ? doublingAt(x, z) : OFF);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(wild, 3));
    g.setAttribute('aUrban', new THREE.Float32BufferAttribute(urban, 3));
    g.setAttribute('aWhen', new THREE.Float32BufferAttribute(when, 3));
    const m = extend(
      flat(),
      'ground',
      {
        common: 'CHUNK\nattribute vec3 aUrban, aWhen; uniform float uT, uM, uD, uSea; varying vec3 vG;',
        color_vertex: `CHUNK
        vColor.rgb = mix(vColor.rgb, aUrban, smoothstep(0., .1, uT - aWhen.x) * step(aWhen.x, 1.));
        vColor.rgb = mix(vColor.rgb, vec3(.035, .05, .06), uSea > .5 ? smoothstep(0., .5, uD - aWhen.z) : smoothstep(0., .04, uM - aWhen.y));
        vG = position;`,
      },
      {
        common: `CHUNK\nvarying vec3 vG; uniform float uSea, uLevel;${CRACKS}`,
        color_fragment: 'CHUNK\nif (uSea > .5 && uLevel < -.5) diffuseColor.rgb *= cracks(vG);',
      },
    );
    g.computeVertexNormals();
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    return mesh;
  }
  scene.add(ground(180, 78, 200, 100, 0, -23));
  onlyOceans.add(ground(250, 126, 138, 70, 34, 77.8));

  /* sea and sky */
  const BED = { x: -95, z: -10, w: 250, d: 150 }; // the area covered by uBed
  {
    // depth of the sea floor, for the waterline as the level falls
    const nx = 256,
      nz = 160,
      d = new Uint16Array(nx * nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++)
        d[j * nx + i] = THREE.DataUtils.toHalfFloat(height(BED.x + ((i + 0.5) / nx) * BED.w, BED.z + ((j + 0.5) / nz) * BED.d));
    const t = new THREE.DataTexture(d, nx, nz, THREE.RedFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    U.uBed.value = t;
  }
  const sea = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 360, 1, 1).rotateX(-Math.PI / 2).translate(0, 0, 90),
    new THREE.ShaderMaterial({
      uniforms: U,
      vertexShader:
        'varying vec3 vW; void main(){ vW = (modelMatrix * vec4(position,1.)).xyz; gl_Position = projectionMatrix * viewMatrix * vec4(vW,1.); }',
      fragmentShader: `varying vec3 vW; uniform float uTime, uNight, uM, uSea, uBoil; uniform vec3 uTop, uHor; uniform vec2 uFog; uniform sampler2D uBed;
      ${SHORE} ${HASH}
      float bubbles(vec2 p, float t){   // rings that swell and burst
        vec2 i = floor(p), f = fract(p) - .5; float h = hash(i), a = fract(t * (.5 + h * .7) + h * 7.);
        float r = length(f - (vec2(hash(i + 3.1), hash(i + 7.7)) - .5) * .5);
        return (smoothstep(.09, .02, abs(r - a * .36)) + .5 * smoothstep(a * .36, .0, r)) * (1. - a); }
      void main(){
        float d = vW.z - shore(vW.x), dist = length(vW - cameraPosition);
        if (uSea > .5) d = (vW.y - texture2D(uBed, (vW.xz - vec2(${BED.x}, ${BED.z})) / vec2(${BED.w}, ${BED.d})).r) * 4.;
        float w = sin(vW.z*2.3 + sin(vW.x*.6 + uTime*.35)*1.3 + uTime*.8) * sin(vW.x*.9 - vW.z*.35 + uTime*.3);
        float fres = pow(1. - clamp((cameraPosition.y - vW.y) / dist, 0., 1.), 3.);
        vec3 deep = mix(vec3(.10,.20,.25), uTop, .38), c = mix(deep, uHor, .22 + fres*.55);
        c += (smoothstep(.55, .95, w) * .07 - smoothstep(.5, 1., -w) * .03) * (1. - smoothstep(20., 60., dist)) * (1. - uNight*.7);
        c = mix(c, vec3(.60,.66,.65), uBoil * .5);
        c += uBoil * .34 * (bubbles(vW.xz * .75, uTime) * smoothstep(110., 40., dist) + bubbles(vW.xz * 1.9 + 9., uTime * 1.4) * smoothstep(60., 20., dist));
        float swash = d - 1.1 - .45*sin(uTime*.55 + vW.x*.22);
        c = mix(c, mix(vec3(.8,.75,.68), uHor, .4) * (1. - uNight*.65), (1. - smoothstep(0., 2.4, d)) * .5);
        c = mix(c, vec3(.93,.95,.95) * (1. - uNight*.7), smoothstep(.16, .0, abs(swash)) * .75);
        if (uSea < .5) c = mix(c, vec3(.03,.045,.055), smoothstep(0., .06, uM + .02 - length(vec2(vW.x - 21., (vW.z - ${CORE[1].toFixed(2)}) * 1.15)) / 76.));
        gl_FragColor = vec4(mix(c, uHor, smoothstep(uFog.x, uFog.y, dist)), 1.);
        #include <colorspace_fragment>
      }`,
    }),
  );
  sea.position.y = -0.06;
  scene.add(sea);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(200, 24, 16),
    new THREE.ShaderMaterial({
      uniforms: U,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader:
        'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `varying vec3 vP; uniform vec3 uTop, uHor; uniform float uNight;
      ${HASH}
      void main(){ vec3 n = normalize(vP); float t = smoothstep(.0, .42, n.y);
        vec3 c = mix(uHor, uTop, t);
        vec2 g = vec2(atan(n.x, n.z)*70., n.y*90.), id = floor(g), f = fract(g) - .5;
        c += step(.985, hash(id)) * smoothstep(.12, .0, length(f)) * uNight * t * .8;
        gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        gl_FragColor.rgb += (hash(gl_FragCoord.xy) - .5) / 160.; }`,
    }),
  );
  sky.renderOrder = -1;
  scene.add(sky);

  /* living and built things, one land cell at a time */
  const trees = [],
    birches = [],
    houses = [],
    blocks = [],
    windows = [],
    machines = [];
  const walls = ['#a2503f', '#a2503f', '#f1ece2', '#f1ece2', '#d9b46a', '#8fa3a4', '#c98f8f'].map(C);
  eachCell((x, z) => {
    const d = shoreZ(x) - z;
    if (z < -52) return;
    const tt = townAt(x, z),
      tm = machAt(x, z),
      y = height(x, z),
      td = d >= 0.4 ? doublingAt(x, z) : OFF;
    const r = rnd(),
      far = clamp(-z / 50);
    machines.push({
      x,
      y: Math.max(y, -0.2) - 0.3,
      z,
      sx: 1.12,
      sy: 0.9 + 2.3 * Math.pow(rnd(), 2.2) + 0.3,
      g: [-OFF, OFF, tm, OFF],
      a: td,
      c: C('#27343b').lerp(C('#4a5b64'), rnd()),
    });
    if (d < 3.4) return;
    const isTown = tt < 0.97 && y < 5.4;
    const built = isTown && rnd() < 0.95 - tt * 0.3;
    const wood = noise(x * 0.13 + 3, z * 0.13 + 8);
    const nTree = wood > 0.33 ? (r < 0.35 ? 3 : 2) : r < 0.3 ? 1 : 0;
    for (let k = 0; k < nTree + (far > 0.4 ? 1 : 0); k++) {
      const tx = x + (rnd() - 0.5) * 1.2,
        tz = z + (rnd() - 0.5) * 1.2,
        s = 0.75 + rnd() * 0.75;
      if (shoreZ(tx) - tz < 3) continue;
      const birch = rnd() < 0.16;
      const c = birch ? C('#8fa06b').lerp(C('#b0ad72'), rnd()) : C('#2c4a42').lerp(C('#55755f'), rnd() * 0.8);
      const keep = !built && rnd() < 0.3;
      (birch ? birches : trees).push({
        x: tx,
        y: height(tx, tz) - 0.05,
        z: tz,
        r: rnd() * 6,
        sx: s,
        sy: s * (0.95 + rnd() * 0.45),
        c,
        g: [-OFF, isTown && !keep ? tt - 0.03 : OFF, -OFF, tm - 0.02],
        a: td,
      });
    }
    if (!built) return;
    const core = tt < 0.24 && rnd() < 0.6,
      rot = (rnd() < 0.5 ? 0 : Math.PI / 2) + (rnd() - 0.5) * 0.16;
    const jx = x + (rnd() - 0.5) * 0.2,
      jz = z + (rnd() - 0.5) * 0.2,
      gate = [Math.max(tt, 0.02), OFF, -OFF, tm - 0.012];
    const c = walls[Math.floor(rnd() * walls.length)];
    if (core) {
      const h = 1.1 + rnd() * 1.5;
      blocks.push({ x: jx, y: y - 0.1, z: jz, sx: 0.92, sy: h, sz: 0.7, c: C('#ece7dd').lerp(c, 0.25), g: gate, a: td });
      for (let f = 0; f < Math.floor(h / 0.34); f++)
        for (let q = -1; q <= 1; q++)
          if (rnd() < 0.62)
            windows.push({
              x: jx + q * 0.27,
              y: y + 0.1 + f * 0.33,
              z: jz + 0.36,
              g: [gate[0] + 0.03, OFF, -OFF, tm - 0.03 - rnd() * 0.05],
              a: td - 0.1,
            });
    } else {
      const s = 0.72 + rnd() * 0.3;
      houses.push({ x: jx, y: y - 0.06, z: jz, r: rot, sx: s, sy: s * (0.95 + rnd() * 0.25), c, g: gate, a: td });
      const side = Math.abs(rot) < 0.8 ? 0.36 : 0.51;
      for (const q of [-0.2, 0.18])
        if (rnd() < 0.75)
          windows.push({
            x: jx + q * s,
            y: y + 0.17 * s,
            z: jz + side * s + 0.015,
            sx: 1.05,
            g: [gate[0] + 0.03, OFF, -OFF, tm - 0.03 - rnd() * 0.05],
            a: td - 0.1,
          });
    }
  });
  const cone = (r, h, y, hex) => {
    const g = new THREE.ConeGeometry(r, h, 6);
    g.translate(0, y + h / 2, 0);
    return paint(g, hex);
  };
  const pine = () =>
    mergeGeometries([
      cone(0.46, 1.0, 0.22, '#e6e6e6'),
      cone(0.35, 0.95, 0.75, '#ffffff'),
      box(0.09, 0.3, 0.09, 0, 0.12, 0, '#8d7a6a'),
    ]);
  scatter(pine(), gated(flat(), WITHER), trees);
  {
    const crown = new THREE.IcosahedronGeometry(0.42, 0);
    crown.scale(1, 1.35, 1);
    crown.translate(0, 1.05, 0);
    scatter(
      mergeGeometries([paint(crown, '#ffffff'), box(0.07, 0.7, 0.07, 0, 0.3, 0, '#f4f1ea')]),
      gated(flat(), WITHER),
      birches,
    );
  }
  const roof = () => {
    const s = new THREE.Shape([new THREE.Vector2(-0.42, 0), new THREE.Vector2(0.42, 0), new THREE.Vector2(0, 0.38)]);
    const g = new THREE.ExtrudeGeometry(s, { depth: 1.08, bevelEnabled: false });
    g.translate(0, 0.52, -0.54);
    g.rotateY(Math.PI / 2);
    return paint(g, '#5a5f63');
  };
  scatter(
    mergeGeometries([box(1, 0.54, 0.7, 0, 0.27, 0, '#ffffff'), roof(), box(0.12, 0.3, 0.12, 0.25, 0.86, 0.08, '#6a6462')]),
    gated(flat()),
    houses,
  );
  scatter(
    mergeGeometries([box(1, 1, 1, 0, 0.5, 0, '#ffffff'), box(1.04, 0.05, 1.05, 0, 1.0, 0, '#6b7174')]),
    gated(flat()),
    blocks,
  );
  {
    const y = height(TOWN[0], TOWN[1]);
    const spire = new THREE.ConeGeometry(0.42, 2.0, 4);
    spire.rotateY(Math.PI / 4);
    spire.translate(-0.95, 3.6, 0);
    const nave = roof();
    nave.scale(1.75, 1.9, 1.75);
    nave.translate(0.25, 0.2, 0);
    scatter(
      mergeGeometries([
        box(1.9, 1.2, 1.15, 0.25, 0.6, 0, '#f4f0e8'),
        nave,
        box(0.62, 2.6, 0.62, -0.95, 1.3, 0, '#f4f0e8'),
        paint(spire, '#46545a'),
      ]),
      gated(flat()),
      [
        {
          x: TOWN[0],
          y: y - 0.05,
          z: TOWN[1] + 3.0,
          r: -0.35,
          sx: 1.25,
          g: [0.1, OFF, -OFF, machAt(...TOWN) - 0.01],
          a: doublingAt(...TOWN),
        },
      ],
    );
  }
  scatter(
    new THREE.PlaneGeometry(0.13, 0.15),
    extend(
      new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }),
      'windows',
      { common: `CHUNK\n${GATE}`, begin_vertex: 'vec3 transformed = position * gate();' },
      {
        common: 'CHUNK\nuniform float uNight;',
        opaque_fragment: 'outgoingLight = mix(vec3(.06,.10,.13), vec3(1.0,.74,.42), uNight);\nCHUNK',
      },
    ),
    windows,
    { shadow: false },
  );

  const VENTS = `
    float slot = step(.62, fract(vW.y * 4.2)); diffuseColor.rgb *= 1. - .38 * slot;
    vec2 lq = vec2((vW.x + vW.z) * 5.6, vW.y * 4.2), li = floor(lq), lf = fract(lq) - vec2(.5, .3);
    float lh = fract(sin(dot(li, vec2(12.99, 78.23))) * 43758.5);
    totalEmissiveRadiance += vec3(.62,.84,.9) * step(.955, lh) * smoothstep(.2, .05, length(lf)) * (.25 + .75 * uNight);`;
  scatter(
    mergeGeometries([
      box(1, 1, 1, 0, 0.5, 0, '#ffffff'),
      box(0.3, 0.08, 0.3, -0.2, 1.03, 0.2, '#a9b7bc'),
      box(0.3, 0.08, 0.3, 0.2, 1.03, -0.2, '#a9b7bc'),
    ]),
    gated(flat(), VENTS),
    machines,
  );

  /* elk on the beach, then people and boats */
  {
    const b = '#6b5748',
      d = '#4d3f36',
      l = '#b8aca0';
    const elk = mergeGeometries([
      box(0.95, 0.42, 0.34, 0, 0.98, 0, b),
      box(0.34, 0.5, 0.3, 0.42, 1.12, 0, d),
      box(0.3, 0.2, 0.2, 0.72, 1.36, 0, b),
      box(0.2, 0.15, 0.17, 0.93, 1.27, 0, d),
      ...[
        [-0.38, 0.1],
        [-0.38, -0.1],
        [0.36, 0.1],
        [0.36, -0.1],
      ].map(([x, z]) => box(0.08, 0.82, 0.08, x, 0.41, z, l)),
      box(0.26, 0.05, 0.34, 0.6, 1.56, 0.26, l, -0.35),
      box(0.26, 0.05, 0.34, 0.6, 1.56, -0.26, l, 0.35),
    ]);
    const herd = [
      [-9.5, 1.3, 0.5, 1],
      [-7.6, 1.9, 0.1, 0.86],
      [-6.6, 2.6, -0.5, 0.6],
      [-11.8, 2.4, 2.6, 0.92],
      [-3.6, 2.1, 0.3, 0.8],
      [3, 2.2, 2.9, 0.9],
      [5, 1.6, 0.2, 1],
    ];
    scatter(
      elk,
      gated(flat()),
      herd.map(([x, d2, r, s], i) => ({
        x,
        z: shoreZ(x) - d2,
        y: height(x, shoreZ(x) - d2) - 0.02,
        r,
        sx: s * 0.92,
        g: [-OFF, 0.05 + i * 0.045, -OFF, OFF],
      })),
      { parent: onlyIntro },
    );
    const coats = ['#40606d', '#e9e4da', '#8a4a42', '#d3ab63', '#5b6d62', '#2f3f49'].map(C),
      folk = [];
    for (let i = 0; i < 46; i++) {
      const x = -26 + rnd() * 46,
        dd = 0.9 + rnd() * 2,
        z = shoreZ(x) - dd;
      folk.push({
        x,
        z,
        y: height(x, z),
        r: rnd() * 6,
        sx: 0.85 + rnd() * 0.25,
        c: coats[i % 6],
        g: [0.35 + rnd() * 0.55, OFF, -OFF, machAt(x, z) - 0.05 - rnd() * 0.04],
        a: doublingAt(x, z) - 0.3,
      });
    }
    folk.push({
      x: -1.2,
      z: shoreZ(-1.2) - 0.9,
      y: height(-1.2, shoreZ(-1.2) - 0.9),
      r: 0,
      sx: 1.05,
      c: C('#d47fb4'),
      g: [0.5, OFF, -OFF, machAt(-1.2, shoreZ(-1.2)) - 0.012],
      a: doublingAt(-1.2, shoreZ(-1.2) - 0.9) - 0.1,
    });
    scatter(
      mergeGeometries([
        box(0.17, 0.24, 0.12, 0, 0.36, 0, '#ffffff'),
        box(0.13, 0.25, 0.09, 0, 0.125, 0, '#3a444a'),
        box(0.11, 0.12, 0.11, 0, 0.55, 0, '#d9bba4'),
      ]),
      gated(flat()),
      folk,
    );
    const hull = mergeGeometries([
      box(1.3, 0.24, 0.46, 0, 0.1, 0, '#f3efe6'),
      box(0.5, 0.26, 0.34, -0.2, 0.34, 0, '#a2503f'),
      box(0.04, 1.1, 0.04, 0.2, 0.7, 0, '#54606a'),
    ]);
    scatter(
      hull,
      gated(flat()),
      [
        [-13, 5, 0.3],
        [-9, 8, -0.4],
        [2, 6.5, 0.2],
        [7, 10, 2.8],
        [-20, 7, 0.1],
      ].map(([x, o, r], i) => ({
        x,
        z: shoreZ(x) + o,
        y: -0.08,
        r,
        g: [0.25 + i * 0.12, OFF, -OFF, machAt(x, shoreZ(x) + o) - 0.02],
        a: -OFF,
      })),
    );
  }

  /* birds */
  const birds = [];
  let flock;
  {
    const wing = new THREE.BufferGeometry();
    wing.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 0, 0.09, 0, 0, -0.09, -0.52, 0.16, -0.04, 0, 0, -0.09, 0, 0, 0.09, 0.52, 0.16, -0.04],
        3,
      ),
    );
    for (let i = 0; i < 70; i++)
      birds.push({
        x: 0,
        y: 0,
        z: 0,
        angle: rnd() * 6.28,
        rad: 5 + rnd() * 11,
        h: 6 + rnd() * 5,
        v: 0.1 + rnd() * 0.07,
        f: rnd() * 6,
        c: C('#26343a'),
        g: [-OFF, i < 9 ? OFF : 0.12 + 0.75 * rnd(), -OFF, 0.1 + 0.4 * rnd()],
        a: 6 + 5 * dice(),
      });
    flock = scatter(wing, gated(new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), birds, { shadow: false });
  }
  function flyBirds(t) {
    birds.forEach((b, i) => {
      const a = b.angle + t * b.v;
      dummy.position.set(7 + Math.cos(a) * b.rad * 1.5, b.h - 0.8 + Math.sin(a * 2 + b.f) * 0.8, -2 + Math.sin(a) * b.rad * 0.7);
      dummy.rotation.set(0, -a, 0);
      dummy.scale.set(1, 1.2 * Math.sin(t * 7 + b.f), 1).multiplyScalar(0.8);
      dummy.updateMatrix();
      flock.setMatrixAt(i, dummy.matrix);
    });
    flock.instanceMatrix.needsUpdate = true;
  }

  /* only in "oceans": islands with pines and a lighthouse, ships, steam, and machines on the dry sea floor */
  {
    const pines = [];
    for (const [ix, iz, r, h] of ISLES)
      for (let k = 0; k < r * 5; k++) {
        const a = dice() * 6.28,
          q = Math.sqrt(dice()) * r * 0.8,
          x = ix + Math.cos(a) * q,
          z = iz + Math.sin(a) * q,
          y = height(x, z),
          t = 0.6 + dice() * 0.6;
        if (y < 0.35 || (ix === 7 && Math.hypot(x - ix, z - iz) < 1.2)) continue;
        pines.push({
          x,
          y: y - 0.05,
          z,
          r: dice() * 6,
          sx: t,
          sy: t * 1.25,
          c: C('#2c4a42').lerp(C('#55755f'), dice() * 0.8),
          g: [-OFF, OFF, -OFF, OFF],
        });
      }
    scatter(pine(), gated(flat(), WITHER), pines, { parent: onlyOceans });
  }

  const solid = (geo, x, y, z, r = 0, k = 1) => {
    const m = new THREE.Mesh(geo, flat());
    m.position.set(x, y, z);
    m.rotation.y = r;
    m.scale.setScalar(k);
    m.castShadow = m.receiveShadow = true;
    onlyOceans.add(m);
    return m;
  };
  const drum = (r1, r2, h, y, hex, n = 10) => {
    const g = new THREE.CylinderGeometry(r1, r2, h, n);
    g.translate(0, y + h / 2, 0);
    return paint(g, hex);
  };
  solid(
    mergeGeometries([
      drum(0.34, 0.46, 1.1, 0, '#f4f0e8'),
      drum(0.29, 0.34, 0.8, 1.1, '#a2503f'),
      drum(0.25, 0.29, 0.8, 1.9, '#f4f0e8'),
      drum(0.36, 0.36, 0.08, 2.7, '#46545a'),
      drum(0.2, 0.2, 0.36, 2.78, '#d9e4e6'),
      drum(0.02, 0.3, 0.3, 3.14, '#a2503f'),
    ]),
    ISLES[0][0],
    height(ISLES[0][0], ISLES[0][1]) - 0.1,
    ISLES[0][1],
    0,
    1.15,
  );

  {
    const [x, z] = FIRST,
      y = height(x, z);
    scatter(
      mergeGeometries([
        box(2.6, 1.6, 1.7, 0, 0.8, 0, '#ffffff'),
        box(0.5, 0.9, 0.5, -0.85, 2.0, -0.4, '#ffffff'),
        box(0.5, 0.9, 0.5, -0.1, 2.0, -0.4, '#ffffff'),
      ]),
      gated(flat(), VENTS),
      [{ x, y: y - 0.05, z: z - 0.2, r: 0.12, sx: 1, g: [-OFF, OFF, OFF, OFF], a: -9, c: C('#34454e') }],
    );
    const pipe = new THREE.CylinderGeometry(0.17, 0.17, 4.9, 8);
    pipe.rotateX(Math.PI / 2 + 0.14);
    pipe.translate(0.6, 0.22, 3.2);
    solid(
      mergeGeometries([
        paint(pipe, '#c3ced3'),
        ...[-0.9, -0.3, 0.3, 0.9].map((q) => box(0.42, 0.16, 0.42, q, 1.66, 0.42, '#a9b7bc')),
        ...[1.3, 2.4].map((q) => box(0.5, 0.3, 0.14, 0.6, 0.12, q, '#7c8b92')),
      ]),
      x,
      y - 0.05,
      z - 0.2,
      0.12,
    );
  }

  const keel = (pts, h, y, hex) => {
    // a hull, seen from above, given a height
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z))), {
      depth: h,
      bevelEnabled: false,
    });
    g.rotateX(-Math.PI / 2);
    g.translate(0, y, 0);
    return paint(g, hex);
  };
  const outline = (l, w) => [
    [-l / 2, -w * 0.42],
    [-l * 0.3, -w / 2],
    [l * 0.24, -w / 2],
    [l / 2, 0],
    [l * 0.24, w / 2],
    [-l * 0.3, w / 2],
    [-l / 2, w * 0.42],
  ];
  const sail = (a, b, h, y, z) => {
    const g = new THREE.ExtrudeGeometry(
      new THREE.Shape([new THREE.Vector2(a, 0), new THREE.Vector2(b, 0), new THREE.Vector2(a < b ? a : b, h)]),
      { depth: 0.03, bevelEnabled: false },
    );
    g.translate(0, y, z);
    return paint(g, '#fbf9f4');
  };
  const yacht = mergeGeometries([
    keel(outline(2.1, 0.62), 0.34, -0.12, '#f7f4ee'),
    keel(outline(1.7, 0.4), 0.2, -0.32, '#46545a'),
    box(0.6, 0.16, 0.34, -0.2, 0.3, 0, '#d9d2c5'),
    box(0.05, 2.9, 0.05, 0.15, 1.6, 0, '#54606a'),
    sail(0.1, -0.85, 2.4, 0.55, 0),
    sail(0.22, 0.95, 2.0, 0.42, 0),
  ]);
  const stripe = [];
  for (let i = -8; i <= 6; i++)
    stripe.push(box(0.3, 0.13, 1.88, i * 0.48, 1.3, 0, '#33454d'), box(0.3, 0.13, 1.66, i * 0.44, 1.82, 0, '#33454d'));
  const ferry = mergeGeometries([
    keel(outline(10.6, 2.0), 0.85, 0.05, '#fbf9f4'),
    keel(outline(10.3, 1.9), 0.5, -0.45, '#1f4e5a'),
    box(8, 0.62, 1.84, -0.5, 1.2, 0, '#fbf9f4'),
    box(7.2, 0.5, 1.62, -0.5, 1.76, 0, '#fbf9f4'),
    box(3, 0.4, 1.4, 1.2, 2.2, 0, '#fbf9f4'),
    box(1.1, 0.95, 0.8, -2.2, 2.4, 0, '#1f4e5a'),
    ...stripe,
  ]);
  // [ship, x, z, heading, size, how deep the keel is, which way it falls]
  const ships = [
    [ferry, 17, 28, 2.72, 1, 0.45, 0.26],
    [yacht, 0, 20.5, 0.5, 0.95, 0.32, -0.5],
    [yacht, 12, 19.5, -0.35, 0.8, 0.26, 0.55],
    [yacht, 38, 24, 2.4, 0.9, 0.3, -0.45],
    [yacht, -7, 25, 0.9, 0.7, 0.22, 0.5],
  ].map(([g, x, z, r, k, draft, fall], i) => Object.assign(solid(g, x, 0, z, r, k), { draft, fall, bed: height(x, z), i }));
  function float(level, t, boil) {
    for (const m of ships) {
      const up = level - 0.06,
        down = m.bed + m.draft,
        dry = smooth(0, 1.1, down - up),
        wet = 1 - dry,
        big = m.i ? 1 : 0.4;
      m.position.y = Math.max(
        up + (Math.sin(t * 0.9 + m.i * 2) * 0.05 + Math.sin(t * 5.1 + m.i) * 0.07 * boil * big) * wet,
        down,
      );
      m.rotation.order = 'YXZ';
      m.rotation.x = m.fall * dry + (Math.sin(t * 0.7 + m.i) * 0.025 + Math.sin(t * 3.7 + m.i) * 0.07 * boil * big) * wet;
    }
  }

  // aPuff: phase, when it starts (doublings, or 100 + boiling), speed, how far it rises
  const PUFF = `
    attribute vec4 aPuff; uniform float uTime, uD, uBoil, uLevel;
    float started(){ return aPuff.y > 50. ? smoothstep(aPuff.y - 100., aPuff.y - 99.75, uBoil) * smoothstep(.1, .9, uLevel - instanceMatrix[3].y) : smoothstep(aPuff.y, aPuff.y + .8, uD); }`;
  function instances(geo, mat, items) {
    const m = new THREE.InstancedMesh(geo, mat, items.length),
      a = new Float32Array(items.length * 4);
    items.forEach((it, i) => {
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(it.s);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      a.set([dice(), it.on, it.v, it.up || 0], i * 4);
    });
    geo.setAttribute('aPuff', new THREE.InstancedBufferAttribute(a, 4));
    m.frustumCulled = false;
    onlyOceans.add(m);
    return m;
  }
  {
    const plumes = [];
    for (let k = 0; k < 14; k++)
      plumes.push({
        x: FIRST[0] - (k % 2 ? 0.85 : 0.1),
        y: 2.6,
        z: FIRST[1] - 0.55,
        s: 0.5 + dice() * 0.25,
        on: -1,
        v: 0.11 + dice() * 0.02,
        up: 4.2 + dice(),
      });
    for (const m of machines)
      if (m.a < OFF && m.a > 0.5 && dice() < (m.a < 6 ? 0.3 : 0.03))
        for (let k = 0; k < 7; k++)
          plumes.push({
            x: m.x,
            y: m.y + m.sy,
            z: m.z,
            s: 0.5 + dice() * 0.3,
            on: m.a + 0.4,
            v: 0.1 + dice() * 0.02,
            up: 5.5 + dice() * 2,
          });
    for (let k = 0; k < 340; k++) {
      const q = dice(),
        a = 0.05 + dice() * 1.35,
        r = 24 + 105 * q * q,
        x = -26 + Math.cos(a) * r,
        z = -6 + Math.sin(a) * r;
      if (shoreZ(x) - z > -1.5 || height(x, z) > -0.8 || ISLES.some(([ix, iz, r]) => Math.hypot(ix - x, iz - z) < r * 1.35))
        continue;
      plumes.push({
        x,
        y: height(x, z),
        z,
        s: 1.1 + r * 0.03 + dice() * 1.2,
        on: 100 + dice() * 0.7,
        v: 0.06 + dice() * 0.05,
        up: 4 + r * 0.06 + dice() * 4,
      });
    }
    const m = instances(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        uniforms: U,
        transparent: true,
        depthWrite: false,
        vertexShader:
          PUFF +
          `
        uniform vec2 uFog; varying vec2 vQ; varying float vA, vS, vF;
        void main(){
          float run = uTime * aPuff.z + aPuff.x, ph = fract(run), sea = step(50., aPuff.y), size = length(instanceMatrix[0].xyz) * (.4 + .95 * ph);
          vec4 mv = viewMatrix * vec4(instanceMatrix[3].x + ph * ph * aPuff.w * .35, mix(instanceMatrix[3].y, uLevel, sea) + ph * aPuff.w + size * mix(.35, .95, sea), instanceMatrix[3].z, 1.);
          mv.xy += position.xy * vec2(size, size * 1.35); gl_Position = projectionMatrix * mv;
          vQ = position.xy; vS = aPuff.x * 40. + floor(run) * 5.3; vF = smoothstep(uFog.x, uFog.y, length(mv.xyz));
          vA = started() * smoothstep(0., mix(.08, .25, sea), ph) * (1. - smoothstep(.35, 1., ph)); }`,
        fragmentShader: `uniform vec3 uHor; uniform float uTime, uNight; varying vec2 vQ; varying float vA, vS, vF;
        ${HASH}
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hash(i), hash(i+vec2(1.,0.)), f.x), mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.)), f.x), f.y); }
        void main(){
          vec2 p = vQ * 1.5 + vec2(vS, vS * .7 - uTime * .22); float w = n(p) * .65 + n(p * 2.3) * .35;
          float r = length(vQ), a = smoothstep(1., .1, r + (w - .5) * 1.1) * smoothstep(1., .7, r) * vA * .66; if (a < .004) discard;
          vec3 c = mix(vec3(.72,.75,.76), vec3(1.), smoothstep(-.7, .6, vQ.y + (w - .5))) * (1. - uNight * .3);
          gl_FragColor = vec4(mix(c, uHor, vF * .8), a);
          #include <colorspace_fragment>
        }`,
      }),
      plumes,
    );
    m.renderOrder = 3;
    const domes = [];
    for (let k = 0; k < 420; k++) {
      const q = dice(),
        a = 0.1 + dice() * 1.3,
        r = 17 + 62 * q * q,
        x = -26 + Math.cos(a) * r,
        z = -6 + Math.sin(a) * r;
      if (shoreZ(x) - z > -0.8 || height(x, z) > -0.5) continue;
      domes.push({
        x,
        y: height(x, z),
        z,
        s: 0.14 + r * 0.007 + 0.42 * Math.pow(dice(), 3),
        on: 100 + dice() * 0.6,
        v: 0.5 + dice() * 0.6,
      });
    }
    const bubble = extend(new THREE.MeshLambertMaterial({ color: '#dfe8e8', emissive: '#5d6b6d', flatShading: true }), 'bubble', {
      common: `CHUNK\n${PUFF}`,
      begin_vertex: `
        float ph = fract(uTime * aPuff.z + aPuff.x), grow = started() * smoothstep(0., .75, ph) * step(ph, .9);
        vec3 transformed = position * grow * vec3(1., .8, 1.); transformed.y += (uLevel - .06 - instanceMatrix[3].y) / length(instanceMatrix[1].xyz);`,
    });
    instances(new THREE.IcosahedronGeometry(1, 1), bubble, domes);
    const deep = [];
    for (let i = -20; i <= 60; i++)
      for (let j = 0; j <= 46; j++) {
        const x = i * 1.6,
          z = 4 + j * 1.6,
          o = z - shoreZ(x),
          y = height(x, z);
        if (o < 0.4) continue;
        const far = (o + (noise(x * 0.12 + 5, z * 0.12) - 0.5) * 9) / (5 + 26 * smooth(16, 60, x));
        if (far > 1) continue;
        if (
          Math.abs(height(x + 1.2, z) - y) + Math.abs(height(x, z + 1.2) - y) > 1.3 ||
          ISLES.some(([ix, iz, r]) => Math.hypot(ix - x, iz - z) < r * 2)
        )
          continue;
        if (ships.some((m) => Math.hypot(m.position.x - x, m.position.z - z) < (m.i ? 2.2 : 7))) continue;
        deep.push({
          x,
          y: y - 0.4,
          z,
          sx: 1.42,
          sy: 1.1 + 2.4 * Math.pow(dice(), 2),
          g: [-OFF, OFF, OFF, OFF],
          a: 14.6 + clamp(far) * 1.6,
          c: C('#27343b').lerp(C('#4a5b64'), dice()),
        });
      }
    scatter(box(1, 1, 1, 0, 0.5, 0, '#ffffff'), gated(flat(), VENTS), deep, { parent: onlyOceans });
  }

  const sun = new THREE.DirectionalLight('#fff', 2),
    hemi = new THREE.HemisphereLight('#fff', '#8a8276', 1);
  sun.castShadow = true;
  sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.05;
  Object.assign(sun.shadow.camera, { left: -48, right: 48, top: 36, bottom: -36, near: 1, far: 150 });
  sun.target.position.set(0, 0, -10);
  scene.add(sun, sun.target, hemi);
  scene.fog = new THREE.Fog('#fff', 38, 105);

  /* ---------- the script ---------- */
  // colours of the sky and the sun, sun strength s, light from the sky h, night n, where the sun stands, fog from and to
  const SKY = {
    mist: { top: '#a3b9cb', hor: '#e2e4e2', sun: '#ffeeda', s: 1.7, h: 1.6, n: 0, at: [-38, 26, 26], fog: [38, 105] },
    day: { top: '#8fb1ca', hor: '#dfe8ec', sun: '#fff6e6', s: 2.5, h: 1.6, n: 0, at: [-24, 42, 26], fog: [38, 105] },
    dusk: { top: '#3d5876', hor: '#dcb3b2', sun: '#ffbfa3', s: 1.7, h: 1.0, n: 0.8, at: [-44, 15, 10], fog: [38, 105] },
    night: { top: '#0b1925', hor: '#2c4a59', sun: '#9dbce0', s: 0.95, h: 0.95, n: 1, at: [-30, 34, 22], fog: [38, 105] },
    pale: { top: '#c3cacc', hor: '#e8e9e6', sun: '#ffffff', s: 1.5, h: 1.5, n: 0, at: [-30, 30, 24], fog: [38, 105] },
    sea: { top: '#8fb1ca', hor: '#dde7ec', sun: '#fff3e0', s: 2.8, h: 2.1, n: 0, at: [-34, 36, -46], fog: [60, 190] },
    warm: { top: '#a3b1b6', hor: '#e6e3dc', sun: '#fff0dc', s: 2.6, h: 1.6, n: 0, at: [-34, 36, -46], fog: [50, 175] },
    steam: { top: '#b4bdbf', hor: '#ebe9e3', sun: '#ffffff', s: 2.2, h: 1.8, n: 0, at: [-34, 36, -46], fog: [36, 150] },
    dead: { top: '#8d8273', hor: '#dccfb8', sun: '#ffeccb', s: 2.4, h: 1.0, n: 0, at: [-34, 30, -46], fog: [45, 165] },
  };
  for (const sky of Object.values(SKY)) for (const c of ['top', 'hor', 'sun']) sky[c] = C(sky[c]);
  /* Two scripts, timed in steps (one step per caption). cam: camera, look-at, how far to turn
     towards the coast on narrow screens. set, intro: town, machines, sky.
     set, oceans: doublings, sea level, boiling, sky. white: steps whose caption is set in white. */
  const SCRIPT = {
    intro: {
      white: [2, 3],
      cam: [
        [0.0, [-2, 3.8, 26], [-2, 6.6, 0]],
        [0.45, [-10.5, 1.9, 13.6], [-6.5, 4.1, 0]],
        [0.82, [-9.5, 2.1, 14.6], [-5.5, 4.4, 0]],
        [1.35, [-5, 7.5, 29], [-4, 7.6, -4]],
        [1.85, [3, 10.6, 31], [-1, 8.8, -8]],
        [2.35, [10, 5.2, 28], [16, 7.6, 0]],
        [2.8, [11, 4.8, 26.5], [17, 7.7, 0]],
        [3.2, [4, 6.5, 28.5], [9, 8.4, -1]],
        [3.55, [-2, 7.8, 30], [0, 8.0, -3]],
        [3.9, [-7, 9.2, 30], [-5, 7.8, -5]],
        [4.18, [-10, 11.5, 34], [-4, 10.4, -7]],
        [4.75, [-10, 12.5, 36], [-4, 10.4, -7]],
        [5.3, [-3, 7.5, 31], [-1, 7.6, -4]],
        [6.0, [-2, 7.0, 29.5], [0, 7.4, -4]],
      ],
      set: [
        [0.45, 0, 0, 'mist'],
        [0.82, 0.03, 0, 'mist'],
        [1.35, 0.6, 0, 'day'],
        [1.86, 1, 0, 'day'],
        [2.12, 1, 0.045, 'dusk'],
        [2.8, 1, 0.08, 'dusk'],
        [3.2, 1, 0.2, 'night'],
        [3.55, 1, 0.36, 'night'],
        [3.9, 1, 0.66, 'night'],
        [4.16, 1, 1, 'pale'],
        [4.75, 1, 1, 'pale'],
        [5.3, 1, 0.03, 'day'],
      ],
    },
    oceans: {
      white: [],
      cam: [
        [0.0, [-27, 13.4, -7], [14, 11, 26], 1],
        [0.68, [-24, 12.4, -4.6], [16, 10.2, 25], 1],
        [1.5, [9.4, 4.5, 10.8], [22, 4.0, 11.2], 0.8],
        [1.98, [9.0, 4.4, 10.4], [22, 4.0, 11.3], 0.8],
        [2.95, [-26, 14, -6], [14, 11, 24], 1],
        [3.45, [-25, 13.4, -4.5], [14, 10.4, 26], 1],
        [3.9, [-22, 11.6, -1], [15, 9, 27], 1],
        [4.3, [-14.6, 9.2, 3.6], [17, 6.4, 29], 0],
        [4.8, [-12, 8.2, 5], [18, 5.8, 29.5], 0],
        [5.35, [-26, 13, -6], [14, 11, 26], 1],
        [6.0, [-25, 12.6, -5.4], [15, 11, 26], 1],
      ],
      set: [
        [1.45, 0, 0, 0, 'sea'],
        [2.02, 0, 0, 0, 'sea'],
        [3.0, 13, 0, 0, 'warm'],
        [3.12, 14, 0, 0.1, 'warm'],
        [3.4, 14, -0.5, 1, 'steam'],
        [3.92, 14, -4, 1, 'steam'],
        [4.3, 15.2, -13, 0, 'dead'],
        [4.8, 15.8, -13, 0, 'dead'],
        [5.35, 0, 0, 0, 'sea'],
      ],
    },
  };
  // the two rows around moment p, and how far it is from the first to the second
  const around = (rows, p) => {
    let i = 0;
    while (i < rows.length - 2 && p > rows[i + 1][0]) i++;
    const [a, b] = rows.slice(i, i + 2);
    return [a, b, smooth(a[0], b[0], p)];
  };
  const mix3 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
  const mix = (a, b, k) => a + (b - a) * k;

  const cam = new THREE.PerspectiveCamera(38, 1, 0.3, 500);
  let ratio = Math.min(devicePixelRatio || 1, small ? 1.75 : 2);
  function size() {
    const W = canvas.clientWidth,
      H = canvas.clientHeight;
    if (!W || !H) return;
    cam.aspect = W / H;
    const v = (38 * Math.PI) / 180,
      h = (46 * Math.PI) / 180;
    cam.fov = Math.min(66, (Math.max(v, 2 * Math.atan(Math.tan(h / 2) / cam.aspect)) * 180) / Math.PI);
    cam.updateProjectionMatrix();
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
  }
  function setSky(a, b, k) {
    U.uTop.value.copy(a.top).lerp(b.top, k);
    U.uHor.value.copy(a.hor).lerp(b.hor, k);
    U.uNight.value = mix(a.n, b.n, k);
    scene.fog.color.copy(U.uHor.value);
    sun.color.copy(a.sun).lerp(b.sun, k);
    sun.intensity = mix(a.s, b.s, k);
    hemi.intensity = mix(a.h, b.h, k);
    sun.position.fromArray(mix3(a.at, b.at, k));
    const f = mix3(a.fog, b.fog, k);
    U.uFog.value.fromArray(f);
    scene.fog.near = f[0];
    scene.fog.far = f[1];
  }
  let lit = '';
  function relight(...state) {
    // redraw shadows only when something moved
    const now = [...state, sun.position.x, sun.position.y].map((v) => v.toFixed(3)).join();
    if (now !== lit) {
      lit = now;
      renderer.shadowMap.needsUpdate = true;
    }
  }

  /* draw one moment */
  function draw(film, p, t) {
    const ocean = film === 'oceans',
      { cam: shots, set, white } = SCRIPT[film];
    const [c, d, q] = around(shots, p),
      [a, b, k] = around(set, p);
    U.uTime.value = t;
    U.uSea.value = ocean ? 1 : 0;
    onlyOceans.visible = ocean;
    onlyIntro.visible = !ocean;
    flyBirds(t);
    cam.position.fromArray(mix3(c[1], d[1], q));
    cam.lookAt(...mix3(c[2], d[2], q));
    if (ocean && cam.aspect < 1.2) cam.rotateY(0.2 * smooth(1.2, 0.6, cam.aspect) * mix(c[3], d[3], q));
    sky.position.copy(cam.position);
    setSky(SKY[a.at(-1)], SKY[b.at(-1)], k);
    let times = 1;
    if (ocean) {
      const n = mix(a[1], b[1], k),
        level = mix(a[2], b[2], k);
      U.uT.value = 1.08;
      U.uM.value = -1;
      U.uD.value = n + 0.7;
      U.uLevel.value = level;
      U.uBoil.value = mix(a[3], b[3], k);
      U.uDry.value = smooth(-1.5, -11, level);
      sea.position.y = level - 0.06;
      float(level, t, U.uBoil.value);
      relight(n, level);
      times = 2 ** clamp(Math.round(n), 0, 14);
    } else {
      const town = mix(a[1], b[1], k),
        mach = mix(a[2], b[2], k);
      U.uT.value = town * 1.08;
      U.uM.value = mach;
      U.uLevel.value = 0;
      U.uDry.value = 0;
      sea.position.y = -0.06;
      relight(town, mach);
    }
    renderer.render(scene, cam);
    return { times, white: white.includes(Math.floor(p)) };
  }
  // on slow devices, trade sharpness for smoothness
  function coarser() {
    if (ratio > 0.8) {
      ratio = Math.max(0.8, ratio * 0.75);
      size();
    }
  }

  return { draw, size, coarser };
}
