import { Group, MeshStandardMaterial } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';

export const MAX_OBJ_FILES = 4;
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 12 * 1024 * 1024;
const MAX_TRIANGLES = 150000;

export interface ImportedJointDef {
  name: string;
  label: string;
  node: Object3D;
  sourceFile: string;
}

export interface ImportedFileInfo {
  name: string;
  size: number;
  objects: number;
}

export interface ImportedModel {
  root: Group;
  joints: ImportedJointDef[];
  files: ImportedFileInfo[];
  dispose(): void;
}

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function sanitizeName(value: string): string {
  const clean = value.trim().replace(/\s+/g, '_').replace(/[^A-Za-z0-9_.-]/g, '_');
  return clean || 'part';
}

export async function loadObjFiles(fileList: File[]): Promise<ImportedModel> {
  if (fileList.length === 0) throw new Error('Nenhum arquivo selecionado.');
  if (fileList.length > MAX_OBJ_FILES) {
    throw new Error(`Máximo de ${MAX_OBJ_FILES} arquivos OBJ (foram enviados ${fileList.length}).`);
  }
  let totalBytes = 0;
  for (const file of fileList) {
    if (file.size > MAX_FILE_BYTES) {
      throw new Error(
        `"${file.name}" tem ${formatMb(file.size)}; o limite por arquivo é ${formatMb(MAX_FILE_BYTES)}.`,
      );
    }
    totalBytes += file.size;
  }
  if (totalBytes > MAX_TOTAL_BYTES) {
    throw new Error(
      `Total de ${formatMb(totalBytes)} excede o limite de ${formatMb(MAX_TOTAL_BYTES)}.`,
    );
  }

  const root = new Group();
  root.name = 'root';
  const joints: ImportedJointDef[] = [];
  const files: ImportedFileInfo[] = [];
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  const sourceMaterials = new Set<Material>();
  const usedNames = new Set<string>(['root']);
  let totalTriangles = 0;

  const uniqueName = (raw: string): string => {
    const base = sanitizeName(raw);
    let name = base;
    let suffix = 2;
    while (usedNames.has(name)) {
      name = `${base}_${suffix}`;
      suffix += 1;
    }
    usedNames.add(name);
    return name;
  };

  const palette = [0x8a99ab, 0x738a7c, 0x9b8168, 0x7d82a8];
  const loader = new OBJLoader();

  for (let fileIndex = 0; fileIndex < fileList.length; fileIndex += 1) {
    const file = fileList[fileIndex];
    let parsed: Group;
    try {
      parsed = loader.parse(await file.text());
    } catch (error) {
      throw new Error(`Falha ao ler "${file.name}": ${(error as Error).message}`);
    }
    const baseName = file.name.replace(/\.obj$/i, '');
    const material = new MeshStandardMaterial({
      color: palette[fileIndex % palette.length],
      roughness: 0.8,
      metalness: 0.08,
    });
    materials.push(material);
    let objects = 0;
    let triangles = 0;

    const sourceChildren = [...parsed.children];
    for (let index = 0; index < sourceChildren.length; index += 1) {
      const child = sourceChildren[index];
      const originalName = child.name || (sourceChildren.length === 1 ? baseName : `${baseName}_${index + 1}`);
      const id = uniqueName(originalName);
      child.name = id;
      root.add(child);
      joints.push({ name: id, label: originalName, node: child, sourceFile: file.name });
      objects += 1;

      const visit = (node: Object3D, parentName: string): void => {
        const mesh = node as {
          isMesh?: boolean;
          geometry?: BufferGeometry;
          material?: Material | Material[];
          frustumCulled?: boolean;
        };
        if (mesh.isMesh) {
          if (mesh.geometry) {
            geometries.push(mesh.geometry);
            triangles += (mesh.geometry.getAttribute('position')?.count ?? 0) / 3;
          }
          if (mesh.material) {
            const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            for (const old of list) sourceMaterials.add(old);
          }
          mesh.material = material;
          mesh.frustumCulled = false;
        }
        for (const nested of node.children) {
          if (nested === undefined) continue;
          const originalNestedName = nested.name || `${parentName}_child`;
          const nestedId = uniqueName(originalNestedName);
          nested.name = nestedId;
          joints.push({
            name: nestedId,
            label: originalNestedName,
            node: nested,
            sourceFile: file.name,
          });
          objects += 1;
          visit(nested, nestedId);
        }
      };
      visit(child, id);
    }

    totalTriangles += triangles;
    if (totalTriangles > MAX_TRIANGLES) {
      throw new Error(`Os modelos passam de ${MAX_TRIANGLES} triângulos; reduza os OBJs.`);
    }
    files.push({ name: file.name, size: file.size, objects });
  }

  if (joints.length === 0) {
    throw new Error('Os OBJs não contêm objetos/malhas visíveis.');
  }

  for (const old of sourceMaterials) old.dispose();

  return {
    root,
    joints,
    files,
    dispose(): void {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}
