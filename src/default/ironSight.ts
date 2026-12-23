import {
  BoxGeometry,
  BufferGeometry,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Shape,
} from 'three';

type Point = [number, number, number];

export interface IronSightAttachment {
  rear: Group;
  front: Group;
  dispose(): void;
}

function addBlock(
  parent: Group,
  geometries: BufferGeometry[],
  size: Point,
  position: Point,
  material: MeshStandardMaterial,
): void {
  const geometry = new BoxGeometry(size[0], size[1], size[2]);
  geometries.push(geometry);
  const mesh = new Mesh(geometry, material);
  mesh.position.set(position[0], position[1], position[2]);
  parent.add(mesh);
}

export function createIronSight(): IronSightAttachment {
  const material = new MeshStandardMaterial({ color: 0x14171a, roughness: 0.65, metalness: 0.5 });
  const geometries: BufferGeometry[] = [];

  const rear = new Group();
  addBlock(rear, geometries, [0.048, 0.03, 0.05], [0, -0.003, -0.015], material);

  const notchShape = new Shape();
  const halfWidth = 0.019;
  const leafHeight = 0.032;
  const notchHalf = 0.007;
  const notchCenterY = 0.018;
  notchShape.moveTo(-halfWidth, 0);
  notchShape.lineTo(halfWidth, 0);
  notchShape.lineTo(halfWidth, leafHeight);
  notchShape.lineTo(notchHalf, leafHeight);
  notchShape.lineTo(notchHalf, notchCenterY);
  notchShape.absarc(0, notchCenterY, notchHalf, 0, Math.PI, true);
  notchShape.lineTo(-notchHalf, leafHeight);
  notchShape.lineTo(-halfWidth, leafHeight);
  notchShape.closePath();
  const notchGeometry = new ExtrudeGeometry(notchShape, {
    depth: 0.028,
    bevelEnabled: false,
    curveSegments: 8,
  });
  notchGeometry.translate(0, 0, -0.014);
  geometries.push(notchGeometry);
  const notchMesh = new Mesh(notchGeometry, material);
  notchMesh.position.set(0, 0.01, -0.015);
  rear.add(notchMesh);

  const front = new Group();
  addBlock(front, geometries, [0.03, 0.022, 0.03], [0, 0, 0.003], material);
  addBlock(front, geometries, [0.004, 0.024, 0.005], [0, 0.023, 0], material);

  const addCurvedEar = (sign: number): void => {
    const shape = new Shape();
    const x = (value: number): number => value * sign;
    shape.moveTo(x(0.01), 0);
    shape.quadraticCurveTo(x(0.008), 0.006, x(0.01), 0.013);
    shape.quadraticCurveTo(x(0.011), 0.024, x(0.01), 0.0335);
    shape.quadraticCurveTo(x(0.013), 0.03, x(0.015), 0.022);
    shape.quadraticCurveTo(x(0.018), 0.01, x(0.014), 0);
    shape.closePath();
    const geometry = new ExtrudeGeometry(shape, {
      depth: 0.014,
      bevelEnabled: false,
      curveSegments: 6,
    });
    geometry.translate(0, 0, -0.007);
    geometries.push(geometry);
    const mesh = new Mesh(geometry, material);
    mesh.position.set(0, 0.011, 0.003);
    front.add(mesh);
  };
  addCurvedEar(-1);
  addCurvedEar(1);
  rear.scale.setScalar(0.65);
  front.scale.setScalar(0.65);

  return {
    rear,
    front,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      material.dispose();
    },
  };
}
