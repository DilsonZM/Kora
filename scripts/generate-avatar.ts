/**
 * Generador reproducible del avatar 3D de Kora.
 * Produce `public/models/avatar.glb`: un rostro humano estilizado con detalles
 * robóticos sutiles y blendshapes para animación facial (lip-sync, sonrisa, cejas).
 *
 * Licencia: CC0 (generado proceduralmente por este script, sin dependencias externas).
 * Uso: bun run scripts/generate-avatar.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

type Vec3 = [number, number, number];

interface Geometry {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

interface SphereOptions {
  radius: number;
  widthSegments: number;
  heightSegments: number;
  scale?: Vec3;
  center?: Vec3;
}

function uvSphere({
  radius,
  widthSegments,
  heightSegments,
  scale = [1, 1, 1],
  center = [0, 0, 0],
}: SphereOptions): Geometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegments; iy++) {
    const v = iy / heightSegments;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    for (let ix = 0; ix <= widthSegments; ix++) {
      const u = ix / widthSegments;
      const theta = u * Math.PI * 2;
      const x = sinPhi * Math.cos(theta);
      const y = cosPhi;
      const z = sinPhi * Math.sin(theta);
      positions.push(
        x * radius * scale[0] + center[0],
        y * radius * scale[1] + center[1],
        z * radius * scale[2] + center[2],
      );
      const nx = x / scale[0];
      const ny = y / scale[1];
      const nz = z / scale[2];
      const len = Math.hypot(nx, ny, nz) || 1;
      normals.push(nx / len, ny / len, nz / len);
    }
  }

  const rowLen = widthSegments + 1;
  for (let iy = 0; iy < heightSegments; iy++) {
    for (let ix = 0; ix < widthSegments; ix++) {
      const a = iy * rowLen + ix;
      const b = a + 1;
      const c = a + rowLen;
      const d = c + 1;
      if (iy !== 0) indices.push(a, c, b);
      if (iy !== heightSegments - 1) indices.push(b, c, d);
    }
  }

  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    indices: new Uint32Array(indices),
  };
}

function cylinderGeometry(
  radius: number,
  height: number,
  segments: number,
  center: Vec3,
  axis: 'x' | 'y' | 'z' = 'y',
): Geometry {
  const g = uvSphere({
    radius: 1,
    widthSegments: segments,
    heightSegments: 8,
    scale: [1, 1, 1],
    center: [0, 0, 0],
  });
  // Aproximación: no usamos cilindro exacto; generamos discos pequeños con esfera achatada.
  const scale: Vec3 =
    axis === 'y'
      ? [radius, height, radius]
      : axis === 'x'
        ? [height, radius, radius]
        : [radius, radius, height];
  const outPositions = new Float32Array(g.positions.length);
  for (let i = 0; i < g.positions.length; i += 3) {
    outPositions[i] = g.positions[i] * scale[0] + center[0];
    outPositions[i + 1] = g.positions[i + 1] * scale[1] + center[1];
    outPositions[i + 2] = g.positions[i + 2] * scale[2] + center[2];
  }
  const outNormals = new Float32Array(g.normals.length);
  for (let i = 0; i < g.normals.length; i += 3) {
    const nx = g.normals[i] / scale[0];
    const ny = g.normals[i + 1] / scale[1];
    const nz = g.normals[i + 2] / scale[2];
    const len = Math.hypot(nx, ny, nz) || 1;
    outNormals[i] = nx / len;
    outNormals[i + 1] = ny / len;
    outNormals[i + 2] = nz / len;
  }
  return { positions: outPositions, normals: outNormals, indices: g.indices };
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function gaussian(distance: number, sigma: number): number {
  return Math.exp(-(distance * distance) / (2 * sigma * sigma));
}

interface MorphSpec {
  name: string;
  delta: (p: Vec3, n: Vec3) => Vec3;
}

const HEAD_RADIUS = 1;
const HEAD_SCALE: Vec3 = [0.86, 1.02, 0.9];
const HEAD_CENTER: Vec3 = [0, 0.18, 0];

const morphs: MorphSpec[] = [
  // Abre la mandíbula / boca (lip-sync).
  {
    name: 'jawOpen',
    delta: (p) => {
      const lower = smoothstep(0.08, -0.42, p[1]);
      const front = smoothstep(0.0, 0.55, p[2]);
      const w = lower * front;
      return [0, -0.34 * w, -0.14 * w];
    },
  },
  // Sonrisa: esquinas de la boca hacia arriba y afuera.
  {
    name: 'smile',
    delta: (p) => {
      const mouthY = -0.14;
      const corner =
        gaussian(Math.abs(Math.abs(p[0]) - 0.3), 0.22) *
        gaussian(p[1] - mouthY, 0.28) *
        smoothstep(0.15, 0.6, p[2]);
      return [Math.sign(p[0]) * 0.12 * corner, 0.13 * corner, -0.03 * corner];
    },
  },
  // Boca ancha / estirada (sonidos E, I).
  {
    name: 'mouthWide',
    delta: (p) => {
      const mouthY = -0.13;
      const w = gaussian(p[1] - mouthY, 0.2) * smoothstep(0.15, 0.6, p[2]);
      return [Math.sign(p[0]) * 0.16 * w, 0.02 * w, -0.02 * w];
    },
  },
  // Boca redonda (sonidos O, U).
  {
    name: 'mouthRound',
    delta: (p) => {
      const mouthY = -0.13;
      const w = gaussian(Math.hypot(p[0] * 0.7, p[1] - mouthY), 0.24) * smoothstep(0.15, 0.6, p[2]);
      return [-p[0] * 0.35 * w, 0.04 * w, 0.12 * w];
    },
  },
  // Cejas arriba (sorpresa, énfasis).
  {
    name: 'browUp',
    delta: (p) => {
      const browLine = 0.46;
      const w =
        gaussian(p[1] - browLine, 0.13) * smoothstep(0.2, 0.55, p[2]) * gaussian(Math.abs(p[0]), 0.42);
      return [0, 0.12 * w, 0.01 * w];
    },
  },
  // Cejas fruncidas (duda / concentración).
  {
    name: 'browDown',
    delta: (p) => {
      const browLine = 0.46;
      const w =
        gaussian(p[1] - browLine, 0.12) * smoothstep(0.2, 0.55, p[2]) * gaussian(Math.abs(p[0]) - 0.12, 0.26);
      return [Math.sign(p[0]) * -0.02 * w, -0.1 * w, 0];
    },
  },
];

interface MaterialDef {
  name: string;
  baseColor: [number, number, number, number];
  metallic: number;
  roughness: number;
  emissive?: [number, number, number];
}

const materials: MaterialDef[] = [
  { name: 'Skin', baseColor: [0.86, 0.67, 0.55, 1], metallic: 0.0, roughness: 0.62 },
  { name: 'EyeWhite', baseColor: [0.96, 0.97, 0.99, 1], metallic: 0.0, roughness: 0.18 },
  { name: 'Pupil', baseColor: [0.08, 0.25, 0.42, 1], metallic: 0.0, roughness: 0.12 },
  { name: 'Metal', baseColor: [0.56, 0.63, 0.74, 1], metallic: 0.92, roughness: 0.28 },
  { name: 'Mouth', baseColor: [0.2, 0.09, 0.09, 1], metallic: 0.0, roughness: 0.7 },
  { name: 'Brow', baseColor: [0.23, 0.16, 0.12, 1], metallic: 0.0, roughness: 0.75 },
  {
    name: 'Glow',
    baseColor: [0.4, 0.78, 1.0, 1],
    metallic: 0.0,
    roughness: 0.2,
    emissive: [0.25, 0.65, 1.0],
  },
];

// ------------------------------------------------------------------ Bin builder
class BinBuilder {
  chunks: Uint8Array[] = [];
  byteLength = 0;
  bufferViews: any[] = [];
  accessors: any[] = [];

  align() {
    while (this.byteLength % 4 !== 0) {
      this.chunks.push(new Uint8Array(1));
      this.byteLength += 1;
    }
  }

  addBufferView(data: Uint8Array, target?: number): number {
    this.align();
    const byteOffset = this.byteLength;
    this.chunks.push(data);
    this.byteLength += data.byteLength;
    const view: any = { buffer: 0, byteOffset, byteLength: data.byteLength };
    if (target) view.target = target;
    this.bufferViews.push(view);
    return this.bufferViews.length - 1;
  }

  addVec3Accessor(values: number[] | Float32Array, target: number, withMinMax = true): number {
    const arr = values instanceof Float32Array ? values : new Float32Array(values);
    const bytes = new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength);
    const bufferView = this.addBufferView(bytes.slice(), target);
    const count = arr.length / 3;
    let min: Vec3 | null = null;
    let max: Vec3 | null = null;
    if (withMinMax) {
      min = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
      max = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
      for (let i = 0; i < arr.length; i += 3) {
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], arr[i + k]);
          max[k] = Math.max(max[k], arr[i + k]);
        }
      }
    }
    const accessor: any = { bufferView, componentType: 5126, count, type: 'VEC3' };
    if (min && max) {
      accessor.min = min;
      accessor.max = max;
    }
    this.accessors.push(accessor);
    return this.accessors.length - 1;
  }

  addIndexAccessor(indices: Uint32Array): number {
    const bytes = new Uint8Array(indices.buffer, indices.byteOffset, indices.byteLength);
    const bufferView = this.addBufferView(bytes.slice(), 34963);
    this.accessors.push({ bufferView, componentType: 5125, count: indices.length, type: 'SCALAR' });
    return this.accessors.length - 1;
  }

  concat(): Uint8Array {
    const out = new Uint8Array(this.byteLength);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return out;
  }
}

const bin = new BinBuilder();
const nodes: any[] = [];
const meshes: any[] = [];

function addMeshNode(
  name: string,
  geometry: Geometry,
  materialIndex: number,
  options: {
    morphTargets?: Float32Array[];
    morphNames?: string[];
    translation?: Vec3;
    rotation?: Vec3;
    scale?: Vec3;
    weights?: number[];
  } = {},
) {
  const attributes: any = {
    POSITION: bin.addVec3Accessor(geometry.positions, 34962),
    NORMAL: bin.addVec3Accessor(geometry.normals, 34962),
  };
  const primitive: any = {
    attributes,
    indices: bin.addIndexAccessor(geometry.indices),
    material: materialIndex,
  };
  if (options.morphTargets && options.morphTargets.length > 0) {
    primitive.targets = options.morphTargets.map((delta) => ({
      POSITION: bin.addVec3Accessor(delta, 34962),
    }));
  }
  const mesh: any = {
    name,
    primitives: [primitive],
  };
  if (options.morphNames && options.morphNames.length > 0) {
    mesh.extras = { targetNames: options.morphNames };
    mesh.weights = options.weights ?? options.morphNames.map(() => 0);
  }
  meshes.push(mesh);
  const meshIndex = meshes.length - 1;
  const node: any = { name, mesh: meshIndex };
  if (options.translation) node.translation = options.translation;
  if (options.rotation) node.rotation = options.rotation;
  if (options.scale) node.scale = options.scale;
  nodes.push(node);
  return nodes.length - 1;
}

// ------------------------------------------------------------------ Head con blendshapes
const head = uvSphere({
  radius: HEAD_RADIUS,
  widthSegments: 36,
  heightSegments: 26,
  scale: HEAD_SCALE,
  center: HEAD_CENTER,
});
const morphDeltas: Float32Array[] = [];
for (const spec of morphs) {
  const delta = new Float32Array(head.positions.length);
  for (let i = 0; i < head.positions.length; i += 3) {
    const p: Vec3 = [head.positions[i], head.positions[i + 1], head.positions[i + 2]];
    const n: Vec3 = [head.normals[i], head.normals[i + 1], head.normals[i + 2]];
    const d = spec.delta(p, n);
    delta[i] = d[0];
    delta[i + 1] = d[1];
    delta[i + 2] = d[2];
  }
  morphDeltas.push(delta);
}
const headNode = addMeshNode('Head', head, 0, {
  morphTargets: morphDeltas,
  morphNames: morphs.map((m) => m.name),
});

// ------------------------------------------------------------------ Ojos, pupilas, cejas, boca
const eyePositions: Vec3[] = [
  [-0.3, 0.17, 0.73],
  [0.3, 0.17, 0.73],
];
const eyeGeoms = eyePositions.map((c) =>
  uvSphere({ radius: 0.135, widthSegments: 20, heightSegments: 14, scale: [1, 1, 0.75], center: c }),
);
const pupilGeoms = eyePositions.map((c) =>
  uvSphere({
    radius: 0.07,
    widthSegments: 16,
    heightSegments: 12,
    scale: [1, 1, 0.6],
    center: [c[0], c[1], c[2] + 0.085],
  }),
);
const browGeoms = eyePositions.map((c) =>
  uvSphere({
    radius: 1,
    widthSegments: 18,
    heightSegments: 10,
    scale: [0.2, 0.035, 0.06],
    center: [c[0], c[1] + 0.22, c[2] + 0.02],
  }),
);
const mouthGeom = uvSphere({
  radius: 1,
  widthSegments: 20,
  heightSegments: 10,
  scale: [0.2, 0.045, 0.05],
  center: [0, -0.16, 0.78],
});

const eyeL = addMeshNode('EyeL', eyeGeoms[0], 1);
const eyeR = addMeshNode('EyeR', eyeGeoms[1], 1);
const pupilL = addMeshNode('PupilL', pupilGeoms[0], 2);
const pupilR = addMeshNode('PupilR', pupilGeoms[1], 2);
const browL = addMeshNode('BrowL', browGeoms[0], 5);
const browR = addMeshNode('BrowR', browGeoms[1], 5);
const mouthNode = addMeshNode('Mouth', mouthGeom, 4);

// ------------------------------------------------------------------ Detalles robóticos sutiles
// Auriculares metálicos
const earL = addMeshNode('EarL', cylinderGeometry(0.13, 0.05, 16, [-0.88, 0.14, 0.0], 'x'), 3);
const earR = addMeshNode('EarR', cylinderGeometry(0.13, 0.05, 16, [0.88, 0.14, 0.0], 'x'), 3);
// Aro de luz en el auricular (detalle sutil)
const glowL = addMeshNode('GlowL', cylinderGeometry(0.045, 0.015, 12, [-0.93, 0.14, 0.0], 'x'), 6);
const glowR = addMeshNode('GlowR', cylinderGeometry(0.045, 0.015, 12, [0.93, 0.14, 0.0], 'x'), 6);
// Cuello y anillo metálico
const neck = addMeshNode('Neck', cylinderGeometry(0.3, 0.32, 20, [0, -0.78, 0], 'y'), 3);
const neckRing = addMeshNode('NeckRing', cylinderGeometry(0.36, 0.035, 24, [0, -0.6, 0], 'y'), 3);
// Antena corta con punta luminosa
const antenna = addMeshNode('Antenna', cylinderGeometry(0.018, 0.2, 10, [0.0, 1.22, -0.08], 'y'), 3);
const antennaTip = addMeshNode(
  'AntennaTip',
  uvSphere({ radius: 0.045, widthSegments: 12, heightSegments: 8, center: [0.0, 1.44, -0.08] }),
  6,
);

// ------------------------------------------------------------------ Ensamblar glTF
const gltf: any = {
  asset: { version: '2.0', generator: 'Kora procedural avatar (CC0)' },
  scene: 0,
  scenes: [
    {
      name: 'KoraAvatar',
      nodes: [
        headNode,
        eyeL,
        eyeR,
        pupilL,
        pupilR,
        browL,
        browR,
        mouthNode,
        earL,
        earR,
        glowL,
        glowR,
        neck,
        neckRing,
        antenna,
        antennaTip,
      ],
    },
  ],
  nodes,
  meshes,
  materials: materials.map((m) => ({
    name: m.name,
    pbrMetallicRoughness: {
      baseColorFactor: m.baseColor,
      metallicFactor: m.metallic,
      roughnessFactor: m.roughness,
    },
    emissiveFactor: m.emissive ?? [0, 0, 0],
  })),
  accessors: bin.accessors,
  bufferViews: bin.bufferViews,
  buffers: [{ byteLength: 0 }],
};

const binBytes = bin.concat();
gltf.buffers[0].byteLength = binBytes.byteLength;

const encoder = new TextEncoder();
const jsonBytesRaw = encoder.encode(JSON.stringify(gltf));
const jsonPad = (4 - (jsonBytesRaw.byteLength % 4)) % 4;
const jsonBytes = new Uint8Array(jsonBytesRaw.byteLength + jsonPad);
jsonBytes.set(jsonBytesRaw);
jsonBytes.fill(0x20, jsonBytesRaw.byteLength);
const binPad = (4 - (binBytes.byteLength % 4)) % 4;
const binPadded = new Uint8Array(binBytes.byteLength + binPad);
binPadded.set(binBytes);

const totalLength = 12 + 8 + jsonBytes.byteLength + 8 + binPadded.byteLength;
const header = new ArrayBuffer(12);
const hv = new DataView(header);
hv.setUint32(0, 0x46546c67, true);
hv.setUint32(4, 2, true);
hv.setUint32(8, totalLength, true);

const jsonHeader = new Uint8Array(8);
const jv = new DataView(jsonHeader.buffer);
jv.setUint32(0, jsonBytes.byteLength, true);
jv.setUint32(4, 0x4e4f534a, true);

const binHeader = new Uint8Array(8);
const bv = new DataView(binHeader.buffer);
bv.setUint32(0, binPadded.byteLength, true);
bv.setUint32(4, 0x004e4942, true);

const glb = new Uint8Array(totalLength);
let offset = 0;
glb.set(new Uint8Array(header), offset);
offset += 12;
glb.set(jsonHeader, offset);
offset += 8;
glb.set(jsonBytes, offset);
offset += jsonBytes.byteLength;
glb.set(binHeader, offset);
offset += 8;
glb.set(binPadded, offset);

const outDir = join(process.cwd(), 'public', 'models');
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, 'avatar.glb');
writeFileSync(outPath, glb);
console.log(
  `Avatar GLB generado: ${outPath} (${(glb.byteLength / 1024).toFixed(1)} KB, ${morphs.length} blendshapes, ${head.positions.length / 3} vértices)`,
);
