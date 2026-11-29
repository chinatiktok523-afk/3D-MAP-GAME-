import type * as THREE from 'three';
import type { ElevatorState, MallNavSpec } from './simulatorSystems';

export interface SignalVisualGroup {
  x: number;
  z: number;
  offsetSec: number;
  nsRed: THREE.MeshBasicMaterial;
  nsYellow: THREE.MeshBasicMaterial;
  nsGreen: THREE.MeshBasicMaterial;
  ewRed: THREE.MeshBasicMaterial;
  ewYellow: THREE.MeshBasicMaterial;
  ewGreen: THREE.MeshBasicMaterial;
}

export interface MallNavData {
  name: string;
  nav: MallNavSpec;
  elevatorState: ElevatorState;
  clothesSpots: Array<{ x: number; y: number; z: number }>;
  perfumeShoeSpots: Array<{ x: number; y: number; z: number }>;
  watchSpots: Array<{ x: number; y: number; z: number }>;
  cashierSpots: Array<{ x: number; y: number; z: number; yaw: number }>;
  foodCourtSpots: Array<{ x: number; y: number; z: number }>;
}
