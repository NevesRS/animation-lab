import { Box3, Group, Matrix4, Quaternion, Vector3 } from 'three';
import type { Object3D, PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { loadObjFiles } from './modelLoader';
import type { ImportedModel } from './modelLoader';

interface JointPose {
  p: [number, number, number];
  q: [number, number, number, number];
  s: [number, number, number];
}

interface Keyframe {
  time: number;
  pose: Record<string, JointPose>;
}

interface Joint {
  name: string;
  label: string;
  node: Object3D;
}

interface Snapshot {
  keyframes: Keyframe[];
  time: number;
}

type SliderAxis = 'p' | 'r' | 's';
const AXES = ['x', 'y', 'z'] as const;
const EPSILON = 0.0005;
const CAMERA_DISTANCE = 4.2;

const clonePose = (pose: Record<string, JointPose>): Record<string, JointPose> =>
  JSON.parse(JSON.stringify(pose)) as Record<string, JointPose>;

const cloneKeyframes = (keyframes: Keyframe[]): Keyframe[] =>
  keyframes.map((frame) => ({ time: frame.time, pose: clonePose(frame.pose) }));

function formatMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export class Editor {
  private readonly scene: Scene;
  private readonly camera: PerspectiveCamera;
  private readonly fitRoot = new Group();
  private readonly multiProxy = new Group();
  private readonly lastProxyMatrix = new Matrix4();
  private readonly transform: TransformControls;
  private readonly orbit: OrbitControls;
  private readonly disposers: (() => void)[] = [];
  private readonly joints: Joint[] = [];
  private readonly sliders: {
    axis: SliderAxis;
    index: number;
    range: HTMLInputElement;
    number: HTMLInputElement;
  }[] = [];
  private readonly undoStack: Snapshot[] = [];
  private readonly redoStack: Snapshot[] = [];
  private model: ImportedModel | null = null;
  private basePose: Record<string, JointPose> = {};
  private keyframes: Keyframe[] = [];
  private historyPending = false;
  private time = 0;
  private playing = false;
  private loop = true;
  private speed = 1;
  private selected = 0;
  private selectedIndices = [0];
  private sliderRange = 1;
  private loading = false;

  private readonly treeHost = document.querySelector<HTMLElement>('#fkTree')!;
  private readonly slidersHost = document.querySelector<HTMLElement>('#fkSliders')!;
  private readonly track = document.querySelector<HTMLElement>('#fkTrack')!;
  private readonly markersHost = document.querySelector<HTMLElement>('#fkMarkers')!;
  private readonly playhead = document.querySelector<HTMLElement>('#fkPlayhead')!;
  private readonly timeOut = document.querySelector<HTMLOutputElement>('#fkTimeOut')!;
  private readonly playButton = document.querySelector<HTMLButtonElement>('#fkPlay')!;
  private readonly speedInput = document.querySelector<HTMLInputElement>('#fkSpeed')!;
  private readonly speedOut = document.querySelector<HTMLOutputElement>('#fkSpeedOut')!;
  private readonly clipInput = document.querySelector<HTMLInputElement>('#clipName')!;
  private readonly fileInput = document.querySelector<HTMLInputElement>('#fileInput')!;
  private readonly modelStatus = document.querySelector<HTMLElement>('#modelStatus')!;
  private readonly fileList = document.querySelector<HTMLElement>('#fileList')!;
  private readonly emptyHint = document.querySelector<HTMLElement>('#emptyHint')!;

  constructor(scene: Scene, camera: PerspectiveCamera, renderer: WebGLRenderer) {
    this.scene = scene;
    this.camera = camera;
    this.scene.add(this.fitRoot);
    this.scene.add(this.multiProxy);

    this.transform = new TransformControls(camera, renderer.domElement);
    this.transform.setSize(0.75);
    this.transform.addEventListener('dragging-changed', (event) => {
      this.historyPending = false;
      const dragging = (event as { value: boolean }).value;
      if (dragging) this.setPlaying(false);
      this.orbit.enabled = !dragging;
    });
    this.transform.addEventListener('objectChange', () => {
      if (this.selectedIndices.length > 1) {
        this.applyMultiTransform();
      } else {
        this.captureEdited();
        this.syncSliders();
      }
    });
    this.scene.add(this.transform.getHelper());

    this.orbit = new OrbitControls(camera, renderer.domElement);
    this.orbit.enableDamping = true;
    this.orbit.dampingFactor = 0.08;
    this.orbit.screenSpacePanning = true;
    this.orbit.target.set(0, 0, 0);

    this.bindUi();
    this.resetCamera();
    this.renderTimeline();
    this.showEmptyUi();
    const localModels = import.meta.glob<{ createModel?: () => ImportedModel }>(
      './models/entry.ts',
      { eager: true },
    );
    const factory = Object.values(localModels)[0]?.createModel;
    if (factory) {
      this.installModel(factory());
      this.setStatus('Modelos locais carregados.', true);
    }
  }

  dispose(): void {
    this.transform.detach();
    this.transform.dispose();
    this.scene.remove(this.transform.getHelper());
    this.scene.remove(this.multiProxy);
    this.scene.remove(this.fitRoot);
    this.orbit.dispose();
    for (const dispose of this.disposers) dispose();
    this.disposeModel();
  }

  update(delta: number): void {
    if (this.orbit.enabled) this.orbit.update();
    if (this.selectedIndices.length > 1 && !this.transform.dragging) {
      this.placeMultiProxy();
    }
    if (this.playing && this.keyframes.length > 1) {
      this.time += (delta * this.speed) / 6.6;
      if (this.time >= 1) {
        if (this.loop) this.time %= 1;
        else {
          this.time = 1;
          this.setPlaying(false);
        }
      }
      this.applyPose(this.time);
      this.updateTimeUi();
    }
  }

  resetCamera(): void {
    this.orbit.target.set(0, 0, 0);
    this.camera.position.set(0, 0, CAMERA_DISTANCE);
    this.camera.lookAt(0, 0, 0);
    this.orbit.update();
  }

  private bindUi(): void {
    const on = <K extends keyof HTMLElementEventMap>(
      target: EventTarget | null,
      event: K,
      handler: (event: HTMLElementEventMap[K]) => void,
    ): void => {
      target?.addEventListener(event, handler as EventListener);
      this.disposers.push(() => target?.removeEventListener(event, handler as EventListener));
    };

    const loadButton = document.querySelector<HTMLButtonElement>('#loadObj');
    on(loadButton, 'click', () => this.fileInput.click());
    on(this.fileInput, 'change', () => void this.handleFiles());
    on(document.querySelector('#clearModels'), 'click', () => this.clearModel());
    on(document.querySelector('#fkMove'), 'click', () => this.transform.setMode('translate'));
    on(document.querySelector('#fkRotate'), 'click', () => this.transform.setMode('rotate'));
    on(document.querySelector('#fkScale'), 'click', () => this.transform.setMode('scale'));
    on(document.querySelector('#cameraReset'), 'click', () => this.resetCamera());
    on(this.playButton, 'click', () => this.setPlaying(!this.playing));
    on(this.speedInput, 'input', () => {
      this.speed = Number(this.speedInput.value);
      this.speedOut.textContent = `${this.speed.toFixed(2)}x`;
    });
    on(document.querySelector('#fkLoop'), 'change', (event) => {
      this.loop = (event.target as HTMLInputElement).checked;
    });
    on(document.querySelector('#fkAdd'), 'click', () => this.addStage());
    on(document.querySelector('#fkDup'), 'click', () => this.duplicateStage());
    on(document.querySelector('#fkDel'), 'click', () => this.removeStage());
    on(document.querySelector('#fkReset'), 'click', () => this.resetKeyframes());
    on(document.querySelector('#fkDownload'), 'click', () => this.downloadJson());
    const importInput = document.querySelector<HTMLInputElement>('#fkImport')!;
    on(document.querySelector('#fkImportBtn'), 'click', () => importInput.click());
    on(importInput, 'change', () => void this.importJson(importInput));
    on(window, 'keydown', (event) => this.handleKey(event));
    this.bindTimelinePointer();
  }

  private bindTimelinePointer(): void {
    this.track.addEventListener('pointerdown', (event) => {
      if (!this.model || (event.target as HTMLElement).closest('.timeline-marker')) return;
      this.setPlaying(false);
      this.time = this.pointerToTime(event);
      this.applyPose(this.time);
      this.updateTimeUi();
      const move = (moveEvent: PointerEvent): void => {
        this.time = this.pointerToTime(moveEvent);
        this.applyPose(this.time);
        this.updateTimeUi();
      };
      const up = (): void => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  private async handleFiles(): Promise<void> {
    const files = Array.from(this.fileInput.files ?? []);
    this.fileInput.value = '';
    if (files.length === 0 || this.loading) return;
    this.loading = true;
    this.setStatus('Carregando OBJs...');
    try {
      const imported = await loadObjFiles(files);
      this.installModel(imported);
      this.setStatus(
        `Carregado: ${imported.files.length} arquivo(s), ${imported.joints.length + 1} nó(s).`,
        true,
      );
    } catch (error) {
      this.setStatus((error as Error).message);
    } finally {
      this.loading = false;
    }
  }

  private installModel(imported: ImportedModel): void {
    this.setPlaying(false);
    this.transform.detach();
    this.disposeModel();
    this.model = imported;
    this.joints.length = 0;
    this.fitRoot.add(imported.root);
    for (const joint of imported.joints) {
      this.joints.push({ name: joint.name, label: joint.label, node: joint.node });
    }
    this.joints.unshift({ name: 'root', label: 'Modelo (raiz)', node: imported.root });

    imported.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(imported.root);
    const center = bounds.getCenter(new Vector3());
    const size = bounds.getSize(new Vector3());
    const radius = Math.max(size.length() / 2, 0.001);
    const fitScale = 1.7 / radius;
    this.fitRoot.scale.setScalar(fitScale);
    this.fitRoot.position.copy(center).multiplyScalar(-fitScale);
    this.fitRoot.updateMatrixWorld(true);
    this.sliderRange = Math.max(1, radius * 2);
    this.resetCamera();

    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.basePose = this.capturePose();
    this.keyframes = [{ time: 0, pose: clonePose(this.basePose) }];
    this.time = 0;
    this.selectedIndices = [0];
    this.selected = 0;

    this.fileList.innerHTML = '';
    for (const info of imported.files) {
      const item = document.createElement('li');
      const sizeText = info.size > 0 ? `, ${formatMb(info.size)}` : '';
      item.textContent = `${info.name} — ${info.objects} objeto(s)${sizeText}`;
      this.fileList.appendChild(item);
    }
    this.emptyHint.classList.add('hidden');
    this.buildTree();
    this.selectJoint(0);
    this.renderTimeline();
  }

  private clearModel(): void {
    this.setPlaying(false);
    this.transform.detach();
    this.disposeModel();
    this.joints.length = 0;
    this.basePose = {};
    this.keyframes = [];
    this.undoStack.length = 0;
    this.redoStack.length = 0;
    this.time = 0;
    this.fileList.innerHTML = '';
    this.treeHost.innerHTML = '';
    this.slidersHost.innerHTML = '';
    this.setStatus('');
    this.showEmptyUi();
    this.resetCamera();
    this.renderTimeline();
  }

  private disposeModel(): void {
    if (!this.model) return;
    this.fitRoot.remove(this.model.root);
    this.model.dispose();
    this.model = null;
  }

  private showEmptyUi(): void {
    this.emptyHint.classList.remove('hidden');
    this.sliders.length = 0;
    this.slidersHost.innerHTML =
      '<div class="multi-hint">Carregue um ou mais OBJs para editar as juntas.</div>';
    this.timeOut.textContent = '0.000';
    this.playhead.style.left = '0%';
  }

  private setStatus(message: string, ok = false): void {
    this.modelStatus.textContent = message;
    this.modelStatus.classList.toggle('ok', ok);
  }

  private handleKey(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON';
    if (event.code === 'Space' && !typing) {
      if (!this.model) return;
      event.preventDefault();
      this.setPlaying(!this.playing);
      return;
    }
    if ((event.code === 'Delete' || event.code === 'Backspace') && !typing) {
      if (!this.model) return;
      event.preventDefault();
      this.removeStage();
      return;
    }
    if (!event.ctrlKey && !event.metaKey) return;
    const key = event.key.toLowerCase();
    if (key === 'z') {
      event.preventDefault();
      if (event.shiftKey) this.redo();
      else this.undo();
    } else if (key === 'y') {
      event.preventDefault();
      this.redo();
    }
  }

  private capturePose(): Record<string, JointPose> {
    const pose: Record<string, JointPose> = {};
    for (const joint of this.joints) {
      const node = joint.node;
      pose[joint.name] = {
        p: [node.position.x, node.position.y, node.position.z],
        q: [node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w],
        s: [node.scale.x, node.scale.y, node.scale.z],
      };
    }
    return pose;
  }

  private applyPose(time: number): void {
    if (this.keyframes.length === 0) return;
    let prev = this.keyframes[0];
    let next = this.keyframes[this.keyframes.length - 1];
    if (time <= prev.time) {
      next = prev;
    } else if (time >= next.time) {
      prev = next;
    } else {
      for (let i = 0; i < this.keyframes.length - 1; i += 1) {
        if (time >= this.keyframes[i].time && time <= this.keyframes[i + 1].time) {
          prev = this.keyframes[i];
          next = this.keyframes[i + 1];
          break;
        }
      }
    }
    const span = next.time - prev.time;
    let t = span > EPSILON ? (time - prev.time) / span : 0;
    t = t * t * (3 - 2 * t);
    const qa = new Quaternion();
    const qb = new Quaternion();
    for (const joint of this.joints) {
      const a = prev.pose[joint.name] ?? this.basePose[joint.name];
      const b = next.pose[joint.name] ?? a;
      if (!a || !b) continue;
      joint.node.position.set(
        a.p[0] + (b.p[0] - a.p[0]) * t,
        a.p[1] + (b.p[1] - a.p[1]) * t,
        a.p[2] + (b.p[2] - a.p[2]) * t,
      );
      qa.set(a.q[0], a.q[1], a.q[2], a.q[3]);
      qb.set(b.q[0], b.q[1], b.q[2], b.q[3]);
      joint.node.quaternion.copy(qa.slerp(qb, t));
      joint.node.scale.set(
        a.s[0] + (b.s[0] - a.s[0]) * t,
        a.s[1] + (b.s[1] - a.s[1]) * t,
        a.s[2] + (b.s[2] - a.s[2]) * t,
      );
    }
  }

  private captureEdited(): void {
    this.setPlaying(false);
    if (!this.historyPending) {
      this.pushUndo();
      this.historyPending = true;
    }
    let frame = this.keyframes.find((k) => Math.abs(k.time - this.time) < EPSILON);
    if (!frame) {
      frame = { time: this.time, pose: this.capturePose() };
      this.keyframes.push(frame);
      this.keyframes.sort((a, b) => a.time - b.time);
    }
    frame.pose = this.capturePose();
    this.renderTimeline();
    this.updateTimeUi();
  }

  private snapshot(): Snapshot {
    return { keyframes: cloneKeyframes(this.keyframes), time: this.time };
  }

  private pushUndo(): void {
    this.undoStack.push(this.snapshot());
    if (this.undoStack.length > 100) this.undoStack.shift();
    this.redoStack.length = 0;
  }

  private restore(snapshot: Snapshot): void {
    this.keyframes = cloneKeyframes(snapshot.keyframes);
    this.time = snapshot.time;
    this.applyPose(this.time);
    this.renderTimeline();
    this.syncSliders();
  }

  private undo(): void {
    if (this.undoStack.length === 0) return;
    this.setPlaying(false);
    const current = this.snapshot();
    const previous = this.undoStack.pop()!;
    this.redoStack.push(current);
    this.restore(previous);
    this.historyPending = false;
  }

  private redo(): void {
    if (this.redoStack.length === 0) return;
    this.setPlaying(false);
    const current = this.snapshot();
    const next = this.redoStack.pop()!;
    this.undoStack.push(current);
    this.restore(next);
    this.historyPending = false;
  }

  private setPlaying(playing: boolean): void {
    this.playing = playing;
    this.playButton.textContent = playing ? 'Pausar' : 'Tocar';
  }

  private pointerToTime(event: PointerEvent): number {
    const rect = this.track.getBoundingClientRect();
    return Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
  }

  private pointerTimeFromClient(clientX: number): number {
    const rect = this.track.getBoundingClientRect();
    return Math.min(1, Math.max(0, (clientX - rect.left) / Math.max(1, rect.width)));
  }

  private updateTimeUi(): void {
    this.timeOut.textContent = this.time.toFixed(3);
    this.playhead.style.left = `${this.time * 100}%`;
    this.markersHost.querySelectorAll<HTMLElement>('.timeline-marker').forEach((marker) => {
      const time = Number(marker.dataset.time ?? '0');
      marker.classList.toggle('active', Math.abs(time - this.time) < EPSILON);
    });
  }

  private renderTimeline(): void {
    this.markersHost.innerHTML = '';
    for (const frame of this.keyframes) {
      const marker = document.createElement('button');
      marker.type = 'button';
      marker.className = 'timeline-marker';
      marker.dataset.time = String(frame.time);
      marker.style.left = `${frame.time * 100}%`;
      marker.title = frame.time.toFixed(3);
      marker.addEventListener('click', (event) => {
        event.stopPropagation();
        this.setPlaying(false);
        this.time = frame.time;
        this.applyPose(this.time);
        this.updateTimeUi();
      });
      marker.addEventListener('pointerdown', (event) => {
        event.stopPropagation();
        this.setPlaying(false);
        this.time = frame.time;
        this.applyPose(this.time);
        this.updateTimeUi();
        let moved = false;
        const move = (moveEvent: PointerEvent): void => {
          if (!moved) {
            this.pushUndo();
            moved = true;
          }
          frame.time = this.pointerTimeFromClient(moveEvent.clientX);
          this.keyframes.sort((a, b) => a.time - b.time);
          this.time = frame.time;
          this.applyPose(this.time);
          this.renderTimeline();
          this.updateTimeUi();
        };
        const up = (): void => {
          this.historyPending = false;
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      });
      this.markersHost.appendChild(marker);
    }
    this.updateTimeUi();
  }

  private addStage(): void {
    if (!this.model) return;
    this.setPlaying(false);
    if (this.keyframes.some((k) => Math.abs(k.time - this.time) < EPSILON)) return;
    this.pushUndo();
    this.keyframes.push({ time: this.time, pose: this.capturePose() });
    this.keyframes.sort((a, b) => a.time - b.time);
    this.renderTimeline();
    this.historyPending = false;
  }

  private duplicateStage(): void {
    if (!this.model) return;
    this.setPlaying(false);
    const source =
      this.keyframes.find((k) => Math.abs(k.time - this.time) < EPSILON) ?? this.keyframes[0];
    if (!source) return;
    this.pushUndo();
    let nextTime = Math.min(1, this.time + 0.05);
    if (nextTime > 0.999) nextTime = Math.max(0, this.time - 0.05);
    this.time = nextTime;
    this.keyframes.push({ time: nextTime, pose: clonePose(source.pose) });
    this.keyframes.sort((a, b) => a.time - b.time);
    this.applyPose(this.time);
    this.renderTimeline();
    this.historyPending = false;
  }

  private removeStage(): void {
    if (!this.model) return;
    this.setPlaying(false);
    if (this.keyframes.length <= 1) return;
    this.pushUndo();
    const index = this.keyframes.findIndex((k) => Math.abs(k.time - this.time) < EPSILON);
    if (index >= 0) this.keyframes.splice(index, 1);
    if (this.keyframes.length === 0) {
      this.keyframes.push({ time: 0, pose: clonePose(this.basePose) });
    }
    this.time = this.keyframes[Math.min(index, this.keyframes.length - 1)]?.time ?? 0;
    this.applyPose(this.time);
    this.renderTimeline();
    this.historyPending = false;
  }

  private resetKeyframes(): void {
    if (!this.model) return;
    this.setPlaying(false);
    this.pushUndo();
    this.time = 0;
    this.keyframes = [{ time: 0, pose: clonePose(this.basePose) }];
    this.applyPose(0);
    this.renderTimeline();
    this.syncSliders();
    this.historyPending = false;
  }

  private parentJointName(joint: Joint): string | null {
    let parent = joint.node.parent;
    while (parent && parent !== this.scene) {
      const found = this.joints.find((candidate) => candidate.node === parent);
      if (found) return found.name;
      parent = parent.parent;
    }
    return null;
  }

  private downloadJson(): void {
    if (!this.model) {
      this.setStatus('Carregue um OBJ antes de exportar.');
      return;
    }
    const data = {
      version: 1,
      clip: this.clipInput.value.trim() || 'clip',
      joints: this.joints.map((joint) => joint.name),
      nodes: this.joints.map((joint) => ({
        id: joint.name,
        label: joint.label,
        parent: this.parentJointName(joint),
        rest: this.basePose[joint.name] ?? null,
      })),
      keyframes: this.keyframes,
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${data.clip}-animation.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private async importJson(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (!this.model) {
      this.setStatus('Carregue os OBJs equivalentes antes de importar a animação.');
      return;
    }
    this.setPlaying(false);
    try {
      const raw = JSON.parse(await file.text()) as {
        clip?: string;
        keyframes?: Keyframe[];
      };
      if (!Array.isArray(raw.keyframes) || raw.keyframes.length === 0) {
        this.setStatus('JSON sem keyframes.');
        return;
      }
      const names = new Set(this.joints.map((joint) => joint.name));
      const imported: Keyframe[] = [];
      for (const frame of raw.keyframes) {
        if (typeof frame.time !== 'number' || !frame.pose) continue;
        const pose: Record<string, JointPose> = clonePose(this.basePose);
        for (const [name, value] of Object.entries(frame.pose)) {
          if (!names.has(name)) continue;
          if (!Array.isArray(value.p) || !Array.isArray(value.q) || !Array.isArray(value.s)) {
            continue;
          }
          pose[name] = {
            p: [value.p[0], value.p[1], value.p[2]],
            q: [value.q[0], value.q[1], value.q[2], value.q[3]],
            s: [value.s[0], value.s[1], value.s[2]],
          };
        }
        imported.push({ time: Math.min(1, Math.max(0, frame.time)), pose });
      }
      if (imported.length === 0) {
        this.setStatus('Nenhum keyframe válido encontrado.');
        return;
      }
      this.pushUndo();
      this.keyframes = imported;
      this.keyframes.sort((a, b) => a.time - b.time);
      this.time = 0;
      if (typeof raw.clip === 'string' && raw.clip.trim()) this.clipInput.value = raw.clip;
      this.applyPose(0);
      this.renderTimeline();
      this.syncSliders();
      this.historyPending = false;
      this.setStatus(`Animação importada: ${imported.length} keyframe(s).`, true);
    } catch (error) {
      this.setStatus(`JSON inválido: ${(error as Error).message}`);
    }
  }

  private buildTree(): void {
    this.treeHost.innerHTML = '';
    if (this.joints.length === 0) return;
    const children = new Map<Joint, Joint[]>();
    const roots: Joint[] = [];
    for (const joint of this.joints) {
      const parentName = this.parentJointName(joint);
      const parent = parentName ? this.joints.find((item) => item.name === parentName) : null;
      if (parent) {
        const list = children.get(parent) ?? [];
        list.push(joint);
        children.set(parent, list);
      } else {
        roots.push(joint);
      }
    }
    const render = (joint: Joint, depth: number): HTMLElement => {
      const node = document.createElement('div');
      node.className = 'tree-node';
      const row = document.createElement('div');
      row.className = 'tree-row';
      row.style.paddingLeft = `${depth * 14 + 4}px`;
      row.dataset.joint = String(this.joints.indexOf(joint));
      const childList = children.get(joint) ?? [];
      if (childList.length > 0) {
        const toggle = document.createElement('button');
        toggle.type = 'button';
        toggle.className = 'tree-toggle';
        toggle.textContent = '▾';
        toggle.addEventListener('click', (event) => {
          event.stopPropagation();
          const list = node.querySelector<HTMLElement>(':scope > .tree-children');
          const collapsed = list?.classList.toggle('collapsed') ?? false;
          toggle.textContent = collapsed ? '▸' : '▾';
        });
        row.appendChild(toggle);
      } else {
        const spacer = document.createElement('span');
        spacer.className = 'tree-spacer';
        row.appendChild(spacer);
      }
      const label = document.createElement('span');
      label.className = 'tree-label';
      label.textContent = joint.label;
      row.appendChild(label);
      row.title = joint.name;
      row.addEventListener('click', (event) => {
        this.selectJoint(this.joints.indexOf(joint), event.ctrlKey || event.metaKey);
      });
      node.appendChild(row);
      if (childList.length > 0) {
        const list = document.createElement('div');
        list.className = 'tree-children';
        for (const child of childList) list.appendChild(render(child, depth + 1));
        node.appendChild(list);
      }
      return node;
    };
    for (const joint of roots) this.treeHost.appendChild(render(joint, 0));
  }

  private isAncestor(ancestor: Object3D, node: Object3D): boolean {
    let current = node.parent;
    while (current) {
      if (current === ancestor) return true;
      current = current.parent;
    }
    return false;
  }

  private effectiveSelectedNodes(): Object3D[] {
    const nodes = this.selectedIndices.map((index) => this.joints[index].node);
    return nodes.filter(
      (node) => !nodes.some((other) => other !== node && this.isAncestor(other, node)),
    );
  }

  private placeMultiProxy(): void {
    const nodes = this.effectiveSelectedNodes();
    if (nodes.length === 0) return;
    this.scene.updateMatrixWorld(true);
    const center = new Vector3();
    for (const node of nodes) {
      const pos = new Vector3();
      node.getWorldPosition(pos);
      center.add(pos);
    }
    center.multiplyScalar(1 / nodes.length);
    this.multiProxy.position.copy(center);
    this.multiProxy.quaternion.identity();
    this.multiProxy.scale.set(1, 1, 1);
    this.multiProxy.updateMatrixWorld(true);
    this.lastProxyMatrix.copy(this.multiProxy.matrixWorld);
  }

  private applyMultiTransform(): void {
    const current = new Matrix4().copy(this.multiProxy.matrixWorld);
    const inverseLast = new Matrix4().copy(this.lastProxyMatrix).invert();
    const delta = new Matrix4().multiplyMatrices(current, inverseLast);
    this.scene.updateMatrixWorld(true);
    for (const node of this.effectiveSelectedNodes()) {
      const world = new Matrix4().multiplyMatrices(delta, node.matrixWorld.clone());
      const parent = node.parent;
      if (!parent) continue;
      const local = new Matrix4().copy(parent.matrixWorld).invert().multiply(world);
      local.decompose(node.position, node.quaternion, node.scale);
      node.updateMatrixWorld(true);
    }
    this.lastProxyMatrix.copy(current);
    this.captureEdited();
  }

  private selectJoint(index: number, additive = false): void {
    if (this.joints.length === 0) return;
    const next = Math.min(this.joints.length - 1, Math.max(0, index));
    if (!additive) {
      this.selectedIndices = [next];
    } else {
      const at = this.selectedIndices.indexOf(next);
      if (at >= 0) {
        if (this.selectedIndices.length > 1) this.selectedIndices.splice(at, 1);
      } else {
        this.selectedIndices.push(next);
      }
    }
    this.selected = next;
    const chosen = new Set(this.selectedIndices);
    this.treeHost.querySelectorAll<HTMLElement>('.tree-row').forEach((row) => {
      row.classList.toggle('selected', chosen.has(Number(row.dataset.joint)));
    });
    if (this.selectedIndices.length > 1) {
      this.placeMultiProxy();
      this.transform.attach(this.multiProxy);
      this.sliders.length = 0;
      this.slidersHost.innerHTML =
        '<div class="multi-hint">Seleção múltipla: use o gizmo Mover/Girar/Escalar para transformar as juntas juntas.</div>';
    } else {
      this.transform.attach(this.joints[this.selected].node);
      this.buildSliders();
      this.syncSliders();
    }
  }

  private buildSliders(): void {
    if (this.joints.length === 0) return;
    this.slidersHost.innerHTML = '';
    this.sliders.length = 0;
    const range = this.sliderRange;
    const posStep = Math.max(range / 1000, 0.001);
    const rows: {
      label: string;
      axis: SliderAxis;
      index: number;
      min: number;
      max: number;
      step: number;
    }[] = [];
    AXES.forEach((axisName, index) => {
      rows.push({ label: `posição.${axisName}`, axis: 'p', index, min: -range, max: range, step: posStep });
    });
    AXES.forEach((axisName, index) => {
      rows.push({ label: `rotação.${axisName} (graus)`, axis: 'r', index, min: -180, max: 180, step: 1 });
    });
    AXES.forEach((axisName, index) => {
      rows.push({ label: `escala.${axisName}`, axis: 's', index, min: 0.1, max: 3, step: 0.01 });
    });
    for (const row of rows) {
      const wrap = document.createElement('div');
      wrap.className = 'param-row';
      const label = document.createElement('label');
      label.textContent = row.label;
      const rangeInput = document.createElement('input');
      rangeInput.type = 'range';
      rangeInput.min = String(row.min);
      rangeInput.max = String(row.max);
      rangeInput.step = String(row.step);
      const number = document.createElement('input');
      number.type = 'number';
      number.step = String(row.step);
      const apply = (raw: string): void => {
        const parsed = Number(raw);
        if (!Number.isFinite(parsed)) return;
        this.applySlider(row.axis, row.index, parsed);
      };
      const beginEdit = (): void => {
        this.historyPending = false;
      };
      const endEdit = (): void => {
        this.historyPending = false;
      };
      rangeInput.addEventListener('pointerdown', beginEdit);
      rangeInput.addEventListener('focus', beginEdit);
      rangeInput.addEventListener('pointerup', endEdit);
      rangeInput.addEventListener('keyup', endEdit);
      rangeInput.addEventListener('blur', endEdit);
      rangeInput.addEventListener('input', () => {
        number.value = rangeInput.value;
        apply(rangeInput.value);
      });
      number.addEventListener('focus', beginEdit);
      number.addEventListener('keyup', endEdit);
      number.addEventListener('blur', endEdit);
      number.addEventListener('input', () => {
        if (number.value === '' || number.value === '-') return;
        rangeInput.value = number.value;
        apply(number.value);
      });
      wrap.append(label, rangeInput, number);
      this.slidersHost.appendChild(wrap);
      this.sliders.push({ axis: row.axis, index: row.index, range: rangeInput, number });
    }
  }

  private applySlider(axis: SliderAxis, index: number, value: number): void {
    const node = this.joints[this.selected].node;
    if (axis === 'p') node.position.setComponent(index, value);
    else if (axis === 's') node.scale.setComponent(index, value);
    else node.rotation[AXES[index]] = (value * Math.PI) / 180;
    this.captureEdited();
  }

  private syncSliders(): void {
    if (this.joints.length === 0) return;
    const node = this.joints[this.selected]?.node;
    if (!node) return;
    for (const slider of this.sliders) {
      let value = 0;
      if (slider.axis === 'p') value = node.position.getComponent(slider.index);
      else if (slider.axis === 's') value = node.scale.getComponent(slider.index);
      else value = (node.rotation[AXES[slider.index]] * 180) / Math.PI;
      slider.range.value = String(value);
      slider.number.value = String(Number(value.toFixed(4)));
    }
  }
}
