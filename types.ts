import * as THREE from 'three';

export enum GameState {
  MENU = 'MENU',
  PLAYING = 'PLAYING',
  GAME_OVER = 'GAME_OVER'
}

export type ShapeType = 'BOX' | 'SPHERE' | 'CONE' | 'TORUS' | 'HEART' | 'BOMB';

export interface GameObject {
  id: string;
  type: ShapeType;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  rotation: THREE.Euler;
  rotationSpeed: THREE.Vector3;
  color: THREE.Color;
  scale: number;
  active: boolean;
}

export interface ParticleData {
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  life: number;
  color: THREE.Color;
  scale: number;
}
