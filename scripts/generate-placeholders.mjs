// Генератор тестовых GLB-заглушек для трёх демонстрационных реакций.
// Запуск: npm run placeholders
// Файлы public/models/*.glb можно заменить на экспорт из Blender
// с теми же именами и хотя бы одним анимационным клипом.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = resolve(__dirname, "../public/models");

const COLORS = {
  H: [0.93, 0.95, 0.98, 1],
  O: [0.86, 0.15, 0.15, 1],
  Mg: [0.68, 0.74, 0.72, 1],
  S: [0.98, 0.80, 0.18, 1],
  Fe: [0.48, 0.52, 0.58, 1],
};

const RADII = { H: 0.065, O: 0.105, Mg: 0.1, S: 0.095, Fe: 0.1 };

// Описание сцен: узлы (атомы) и траектории по ключевым кадрам.
const TIMES = [0, 0.7, 1.9, 3.0, 4.2];

const REACTIONS = {
  "water": {
    nodes: [
      { element: "O", from: [-0.56, 0.04, 0], to: [-0.3, 0.05, 0], arc: [0, 0.22, 0.12] },
      { element: "H", from: [-0.78, 0.2, 0.02], to: [-0.42, 0.22, 0.02], arc: [0, 0.1, 0.1] },
      { element: "H", from: [-0.82, -0.14, -0.02], to: [-0.18, 0.23, -0.01], arc: [-0.05, 0.3, 0.14] },
      { element: "O", from: [0.56, 0.04, 0], to: [0.3, 0.05, 0], arc: [0, 0.22, 0.12] },
      { element: "H", from: [0.78, 0.2, 0.02], to: [0.42, 0.22, 0.02], arc: [0, 0.1, 0.1] },
      { element: "H", from: [0.82, -0.14, -0.02], to: [0.18, 0.23, -0.01], arc: [0.05, 0.3, 0.14] },
    ],
  },
  "magnesium-oxide": {
    nodes: [
      { element: "Mg", from: [-0.66, 0.02, 0], to: [-0.34, 0.03, 0], arc: [-0.08, 0.16, 0.1] },
      { element: "Mg", from: [0.66, 0.02, 0], to: [0.34, 0.03, 0], arc: [0.08, 0.16, 0.1] },
      { element: "O", from: [-0.14, 0.06, 0.02], to: [-0.17, 0.05, 0.02], arc: [0, 0.26, 0.16] },
      { element: "O", from: [0.14, 0.06, -0.02], to: [0.17, 0.05, -0.02], arc: [0, 0.26, 0.16] },
    ],
  },
  "iron-sulfide": {
    nodes: [
      { element: "Fe", from: [-0.62, 0.0, 0], to: [-0.3, 0.02, 0], arc: [-0.06, 0.16, 0.1] },
      { element: "S", from: [-0.24, 0.08, 0.02], to: [-0.11, 0.04, 0.02], arc: [0, 0.2, 0.12] },
      { element: "Fe", from: [0.62, 0.0, 0], to: [0.3, 0.02, 0], arc: [0.06, 0.16, 0.1] },
      { element: "S", from: [0.24, 0.08, -0.02], to: [0.11, 0.04, -0.02], arc: [0, 0.2, 0.12] },
    ],
  },
};

function smooth(t) {
  return t * t * (3 - 2 * t);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function positionAt(node, keyframeIndex) {
  const last = TIMES.length - 1;
  if (keyframeIndex === 0 || keyframeIndex === last) {
    return keyframeIndex === 0 ? node.from : node.to;
  }
  const u = keyframeIndex / last;
  const t = smooth(u);
  const lift = Math.sin(Math.PI * u);
  return [
    lerp(node.from[0], node.to[0], t) + node.arc[0] * lift,
    lerp(node.from[1], node.to[1], t) + node.arc[1] * lift,
    lerp(node.from[2], node.to[2], t) + node.arc[2] * lift,
  ];
}

function createSphere(latSegments = 18, lonSegments = 26) {
  const positions = [];
  const normals = [];
  const indices = [];

  for (let lat = 0; lat <= latSegments; lat += 1) {
    const theta = (lat / latSegments) * Math.PI;
    const sinTheta = Math.sin(theta);
    const cosTheta = Math.cos(theta);
    for (let lon = 0; lon <= lonSegments; lon += 1) {
      const phi = (lon / lonSegments) * Math.PI * 2;
      const x = sinTheta * Math.cos(phi);
      const y = cosTheta;
      const z = sinTheta * Math.sin(phi);
      positions.push(x, y, z);
      normals.push(x, y, z);
    }
  }

  for (let lat = 0; lat < latSegments; lat += 1) {
    for (let lon = 0; lon < lonSegments; lon += 1) {
      const a = lat * (lonSegments + 1) + lon;
      const b = a + lonSegments + 1;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  return { positions: new Float32Array(positions), normals: new Float32Array(normals), indices: new Uint16Array(indices) };
}

function pad4(length) {
  return (4 - (length % 4)) % 4;
}

function buildGlb(name, definition) {
  const sphere = createSphere();
  const chunks = [];
  let byteOffset = 0;

  const bufferViews = [];
  const accessors = [];

  function addView(typedArray, target) {
    const bytes = Buffer.from(typedArray.buffer, typedArray.byteOffset, typedArray.byteLength);
    const offset = byteOffset;
    chunks.push(bytes);
    const padding = pad4(bytes.length);
    if (padding) chunks.push(Buffer.alloc(padding));
    byteOffset += bytes.length + padding;
    const view = { buffer: 0, byteOffset: offset, byteLength: bytes.length };
    if (target) view.target = target;
    bufferViews.push(view);
    return bufferViews.length - 1;
  }

  function addAccessor(view, componentType, count, type, extra = {}) {
    accessors.push({ bufferView: view, componentType, count, type, ...extra });
    return accessors.length - 1;
  }

  const posView = addView(sphere.positions, 34962);
  const posAccessor = addAccessor(posView, 5126, sphere.positions.length / 3, "VEC3", {
    min: [-1, -1, -1],
    max: [1, 1, 1],
  });
  const normView = addView(sphere.normals, 34962);
  const normAccessor = addAccessor(normView, 5126, sphere.normals.length / 3, "VEC3");
  const idxView = addView(sphere.indices, 34963);
  const idxAccessor = addAccessor(idxView, 5123, sphere.indices.length, "SCALAR");

  const timeView = addView(new Float32Array(TIMES), null);
  const timeAccessor = addAccessor(timeView, 5126, TIMES.length, "SCALAR", {
    min: [TIMES[0]],
    max: [TIMES[TIMES.length - 1]],
  });

  const elements = [...new Set(definition.nodes.map((node) => node.element))];
  const materials = elements.map((element) => ({
    name: element,
    pbrMetallicRoughness: {
      baseColorFactor: COLORS[element],
      metallicFactor: 0.05,
      roughnessFactor: 0.42,
    },
  }));
  const materialIndex = new Map(elements.map((element, index) => [element, index]));
  const meshes = elements.map((element) => ({
    name: `Sphere_${element}`,
    primitives: [
      {
        attributes: { POSITION: posAccessor, NORMAL: normAccessor },
        indices: idxAccessor,
        material: materialIndex.get(element),
      },
    ],
  }));

  const nodes = [];
  const channels = [];
  const samplers = [];

  definition.nodes.forEach((node, index) => {
    const radius = RADII[node.element];
    const output = new Float32Array(TIMES.length * 3);
    for (let k = 0; k < TIMES.length; k += 1) {
      const [x, y, z] = positionAt(node, k);
      output[k * 3] = x;
      output[k * 3 + 1] = y;
      output[k * 3 + 2] = z;
    }
    const outView = addView(output, null);
    const outAccessor = addAccessor(outView, 5126, TIMES.length, "VEC3");

    nodes.push({
      name: `${node.element}_${index + 1}`,
      mesh: materialIndex.get(node.element),
      scale: [radius, radius, radius],
      translation: [output[0], output[1], output[2]],
    });
    samplers.push({ input: timeAccessor, output: outAccessor, interpolation: "LINEAR" });
    channels.push({ sampler: index, target: { node: index, path: "translation" } });
  });

  const gltf = {
    asset: { version: "2.0", generator: "chemistry-ar placeholder generator" },
    scene: 0,
    scenes: [{ name: name, nodes: nodes.map((_, index) => index) }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: 0 }],
    animations: [{ name: "Reaction", channels, samplers }],
  };

  const bin = Buffer.concat(chunks);
  gltf.buffers[0].byteLength = bin.length;

  let jsonBuffer = Buffer.from(JSON.stringify(gltf), "utf8");
  const jsonPadding = pad4(jsonBuffer.length);
  if (jsonPadding) jsonBuffer = Buffer.concat([jsonBuffer, Buffer.alloc(jsonPadding, 0x20)]);

  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(12 + 8 + jsonBuffer.length + 8 + bin.length, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4e4f534a, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(bin.length, 0);
  binHeader.writeUInt32LE(0x004e4942, 4);

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, bin]);
}

mkdirSync(OUT_DIR, { recursive: true });
for (const [name, definition] of Object.entries(REACTIONS)) {
  const glb = buildGlb(name, definition);
  const target = resolve(OUT_DIR, `${name}.glb`);
  writeFileSync(target, glb);
  console.log(`created ${name}.glb (${glb.length} bytes)`);
}
