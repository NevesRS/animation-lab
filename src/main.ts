import './style.css';
import {
  AmbientLight,
  Color,
  DirectionalLight,
  GridHelper,
  PerspectiveCamera,
  Scene,
  WebGLRenderer,
} from 'three';
import { Editor } from './editor';

const viewport = document.querySelector<HTMLElement>('#viewport')!;
const renderer = new WebGLRenderer({ antialias: true });
renderer.setPixelRatio(window.devicePixelRatio);
viewport.appendChild(renderer.domElement);

const scene = new Scene();
scene.background = new Color(0x121821);
scene.add(new AmbientLight(0xffffff, 1.15));
const keyLight = new DirectionalLight(0xffffff, 1.5);
keyLight.position.set(3, 4, 5);
scene.add(keyLight);
const rimLight = new DirectionalLight(0x88aaff, 0.6);
rimLight.position.set(-3, -2, -4);
scene.add(rimLight);
const grid = new GridHelper(10, 20, 0x2d3f56, 0x1b2838);
grid.position.y = -1.8;
scene.add(grid);

const camera = new PerspectiveCamera(45, 1, 0.01, 100);
scene.add(camera);
camera.position.set(0, 0, 4.2);
camera.lookAt(0, 0, 0);

const editor = new Editor(scene, camera, renderer);
editor.loadDefaultModel();

function resize(): void {
  const width = Math.max(1, viewport.clientWidth);
  const height = Math.max(1, viewport.clientHeight);
  renderer.setSize(width, height);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

window.addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now: number): void {
  const delta = Math.min((now - last) / 1000, 0.1);
  last = now;
  editor.update(delta);
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
