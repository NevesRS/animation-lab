import {
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Matrix3,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Vector3,
} from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import type { Material } from 'three';
import { createIronSight } from './ironSight';
import type { WeaponModel } from './types';
import objSource from './AK47.obj?raw';

const SCALE = 0.5;
const Z_OFFSET = -0.08;

function createMaterials(): Record<string, MeshStandardMaterial> {
  return {
    Wood: new MeshStandardMaterial({ color: 0x7d4a24, roughness: 0.82 }),
    Metal: new MeshStandardMaterial({ color: 0x33373d, roughness: 0.58, metalness: 0.45 }),
    Bullet: new MeshStandardMaterial({ color: 0xc9a64a, roughness: 0.35, metalness: 0.8 }),
    Case: new MeshStandardMaterial({ color: 0xb08d3f, roughness: 0.4, metalness: 0.75 }),
  };
}

function findSourceMesh(root: Object3D): Mesh {
  let found: Mesh | null = null;
  root.traverse((node) => {
    if (!found && (node as Mesh).isMesh) found = node as Mesh;
  });
  if (!found) throw new Error('AK47.obj sem malha');
  return found;
}

function materialNameAt(mesh: Mesh, geometry: BufferGeometry, vertexIndex: number): string {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
  let materialIndex = 0;
  for (const group of geometry.groups) {
    if (vertexIndex >= group.start && vertexIndex < group.start + group.count) {
      materialIndex = group.materialIndex ?? 0;
      break;
    }
  }
  return materials[materialIndex]?.name || 'Metal';
}

function findMagazineTriangles(position: Float32Array): {
  triangleRoots: number[];
  magazineRoot: number;
} {
  const triCount = position.length / 9;
  const welded = new Map<string, number>();
  const parent: number[] = [];

  const idOf = (index: number): number => {
    const key = `${position[index * 3].toFixed(4)},${position[index * 3 + 1].toFixed(4)},${position[index * 3 + 2].toFixed(4)}`;
    let id = welded.get(key);
    if (id === undefined) {
      id = parent.length;
      welded.set(key, id);
      parent.push(id);
    }
    return id;
  };

  const find = (id: number): number => {
    let root = id;
    while (parent[root] !== root) root = parent[root];
    while (parent[id] !== root) {
      const next = parent[id];
      parent[id] = root;
      id = next;
    }
    return root;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const triangleRoot: number[] = [];
  for (let t = 0; t < triCount; t += 1) {
    const a = idOf(t * 3);
    const b = idOf(t * 3 + 1);
    const c = idOf(t * 3 + 2);
    union(a, b);
    union(a, c);
    triangleRoot.push(a);
  }

  const minYByRoot = new Map<number, number>();
  for (let t = 0; t < triCount; t += 1) {
    const root = find(triangleRoot[t]);
    let minY = minYByRoot.get(root) ?? Infinity;
    for (let k = 0; k < 3; k += 1) {
      minY = Math.min(minY, position[(t * 3 + k) * 3 + 1]);
    }
    minYByRoot.set(root, minY);
  }

  let magazineRoot = -1;
  let lowestY = Infinity;
  minYByRoot.forEach((minY, root) => {
    if (minY < lowestY) {
      lowestY = minY;
      magazineRoot = root;
    }
  });
  if (lowestY > -0.35) magazineRoot = -1;

  return {
    triangleRoots: triangleRoot.map((root) => find(root)),
    magazineRoot,
  };
}

export function createAkRifle(): WeaponModel {
  const group = new Group();
  const sourceRoot = new OBJLoader().parse(objSource);
  const sourceMesh = findSourceMesh(sourceRoot);
  const sourceGeometry = sourceMesh.geometry;
  const positionAttr = sourceGeometry.getAttribute('position');
  const normalAttr = sourceGeometry.getAttribute('normal');
  const uvAttr = sourceGeometry.getAttribute('uv');
  const positions = positionAttr.array as Float32Array;
  const normals = normalAttr?.array as Float32Array | undefined;
  const uvs = uvAttr?.array as Float32Array | undefined;
  const triCount = positions.length / 9;

  const { triangleRoots, magazineRoot } = findMagazineTriangles(positions);

  const bake = new Matrix4().makeRotationY(-Math.PI / 2);
  bake.multiply(new Matrix4().makeScale(SCALE, SCALE, SCALE));
  bake.setPosition(0, 0, Z_OFFSET);
  const normalMatrix = new Matrix3().getNormalMatrix(bake);
  const v = new Vector3();
  const n = new Vector3();

  const buckets = new Map<string, { pos: number[]; norm: number[]; uv: number[] }>();
  for (let t = 0; t < triCount; t += 1) {
    const isMagazine = magazineRoot >= 0 && triangleRoots[t] === magazineRoot;
    const matName = materialNameAt(sourceMesh, sourceGeometry, t * 3);
    const key = `${isMagazine ? 'mag' : 'gun'}:${matName}`;
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = { pos: [], norm: [], uv: [] };
      buckets.set(key, bucket);
    }
    for (let k = 0; k < 3; k += 1) {
      const i = t * 3 + k;
      v.set(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]).applyMatrix4(bake);
      bucket.pos.push(v.x, v.y, v.z);
      if (normals) {
        n.set(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2])
          .applyMatrix3(normalMatrix)
          .normalize();
        bucket.norm.push(n.x, n.y, n.z);
      }
      if (uvs) bucket.uv.push(uvs[i * 2], uvs[i * 2 + 1]);
    }
  }

  const materials = createMaterials();
  materials.Bolt = new MeshStandardMaterial({ color: 0x7a808a, roughness: 0.42, metalness: 0.7 });
  const geometries: BufferGeometry[] = [];
  const rifle = new Group();
  const magazine = new Group();
  const bolt = new Group();
  group.add(rifle);
  group.add(magazine);
  group.add(bolt);

  buckets.forEach((bucket, key) => {
    const [part, matName] = key.split(':');
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(bucket.pos, 3));
    if (bucket.norm.length > 0) {
      geometry.setAttribute('normal', new Float32BufferAttribute(bucket.norm, 3));
    } else {
      geometry.computeVertexNormals();
    }
    if (bucket.uv.length > 0) {
      geometry.setAttribute('uv', new Float32BufferAttribute(bucket.uv, 2));
    }
    geometries.push(geometry);
    const material = materials[matName] ?? materials.Metal;
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    if (part === 'mag') magazine.add(mesh);
    else rifle.add(mesh);
  });

  const sourceMaterials = Array.isArray(sourceMesh.material)
    ? sourceMesh.material
    : [sourceMesh.material];
  sourceGeometry.dispose();
  for (const material of sourceMaterials as Material[]) material.dispose();

  const sightRearMount = new Object3D();
  sightRearMount.position.set(0, 0.137, -0.17);
  const sightFrontMount = new Object3D();
  sightFrontMount.position.set(0, 0.137, -0.715);
  group.add(sightRearMount);
  group.add(sightFrontMount);

  const ironSight = createIronSight();
  sightRearMount.add(ironSight.rear);
  sightFrontMount.add(ironSight.front);

  const boltPlateGeometry = new BoxGeometry(0.004, 0.014, 0.05);
  const boltPlate = new Mesh(boltPlateGeometry, materials.Bolt);
  boltPlate.position.set(0.0275, 0.072, -0.15);
  bolt.add(boltPlate);
  const boltHandleGeometry = new BoxGeometry(0.036, 0.008, 0.005);
  const boltHandle = new Mesh(boltHandleGeometry, materials.Bolt);
  boltHandle.position.set(0.046, 0.072, -0.13);
  bolt.add(boltHandle);
  geometries.push(boltPlateGeometry, boltHandleGeometry);

  const ejectionPort = new Object3D();
  ejectionPort.position.set(0.05, 0.07, -0.02);
  group.add(ejectionPort);

  const muzzle = new Object3D();
  muzzle.position.set(0.002, 0.074, -0.78);
  group.add(muzzle);

  return {
    group,
    bolt,
    magazine,
    ejectionPort,
    muzzle,
    attachmentMounts: {
      sightRear: sightRearMount,
      sightFront: sightFrontMount,
    },
    dispose(): void {
      ironSight.dispose();
      for (const geometry of geometries) geometry.dispose();
      for (const material of Object.values(materials)) material.dispose();
    },
  };
}
