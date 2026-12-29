import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 100);
const renderer = new THREE.WebGLRenderer({ antialias: true });
const controls = new OrbitControls(camera, renderer.domElement);
camera.position.set(1.5, 1.5, 2.5);

const knot = new THREE.Mesh(new THREE.TorusKnotGeometry(0.7, 0.25, 160, 24), new THREE.MeshStandardMaterial({ color: 'orange', roughness: 0.3 }));
const light = new THREE.DirectionalLight('white', 3);
light.position.set(2, 3, 4);
scene.add(knot, light, new THREE.AmbientLight('white', 0.4));

function resize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

window.addEventListener('resize', resize);
resize();
document.body.append(renderer.domElement);
renderer.setAnimationLoop((time) => {
  knot.rotation.y = time / 1500;
  controls.update();
  renderer.render(scene, camera);
});
