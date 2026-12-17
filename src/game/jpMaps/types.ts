import type * as THREE from 'three';

export interface Grade {
  exposure: number;
  bloom: [number, number, number];
  vignette: number;
  saturation: number;
  contrast: number;
  tint: [number, number, number];
  grain: number;
}

export interface SceneModule {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  grade: Grade;
  update(t: number, dt: number, pointer: { x: number; y: number }): void;
  dispose?(): void;
}
