import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { gsap, reducedMotion } from '../../lib/motion';
import { useTheme } from '../../lib/theme';
import { openingSpan, pointOnWall, polygonInsidePolygon, projectOnWall, snap, validateOpening, wallAngleAt, wallLength, wallSegmentsFor, visibleWalls } from '../../blueprint/geometry';
import { roofFootprintPoints } from '../../blueprint/roof';
import type { Floor, FurnitureItem, Human, Opening, Pt, Wall } from '../../blueprint/types';

type SceneProps = {
  floor: Floor;
  /** Every floor in the project; used to stack the building preview. */
  floors?: Floor[];
  stacked?: boolean;
  wallHeight: number;
  /** Opacity for every floor except the one being viewed. */
  ghostOpacity?: number;
  /** Drafting render mode for the 3D viewport. */
  renderMode?: 'wireframe' | 'shaded' | 'technical';
  /** Multiplies the opacity of every surface (read-only view control). */
  surfaceOpacity?: number;
  /** Show the drafting grid under the room. */
  showGrid?: boolean;
  /** Show each floor's roof; hiding it reveals the rooms below. */
  showRoof?: boolean;
  selectedId: string | null;
  onSelect: (kind: 'furniture' | 'opening', id: string) => void;
  onMoveFurniture: (id: string, x: number, y: number) => void;
  onMoveOpening: (id: string, offset: number) => void;
  /** Whole-room orbit: spin continuously, step by 30°, or return to the start view. */
  autoRotate?: boolean;
  orbitCommand?: { id: number; delta: number } | null;
  resetKey?: number;
};

const FURNITURE_COLOURS: Record<string, string> = {
  Seating: '#3c3c37',
  Tables: '#8a8172',
  Storage: '#6f685c',
  Lighting: '#a89f8e',
  Plant: '#4a5047',
  Textile: '#bdb6a6',
};

function wallSegments(floor: Floor, wall: Wall): Array<[number, number]> {
  return wallSegmentsFor(floor, wall);
}

function wallPoint(wall: Wall, offset: number) {
  const p = pointOnWall(wall, offset);
  return { x: p.x / 1000, z: p.y / 1000 };
}


type MaterialWithOriginal = THREE.Material & {
  color?: THREE.Color;
  map?: THREE.Texture | null;
  roughness?: number;
  metalness?: number;
  emissive?: THREE.Color;
  wireframe?: boolean;
  transparent?: boolean;
  opacity?: number;
};

function SceneRenderMode({
  mode,
  surfaceOpacity = 1,
}: {
  mode: 'wireframe' | 'shaded' | 'technical';
  surfaceOpacity?: number;
}) {
  const { scene, invalidate } = useThree();
  const theme = useTheme();
  const shade = Math.max(0.05, Math.min(1, surfaceOpacity));
  const technicalColor = '#f2f0e9';
  useEffect(() => {
    scene.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.isMesh) return;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material) continue;
        const mat = material as MaterialWithOriginal;
        const original = (mat.userData.kothaRenderOriginal ?? {
          wireframe: Boolean(mat.wireframe),
          color: mat.color?.clone(),
          map: mat.map ?? null,
          roughness: mat.roughness,
          metalness: mat.metalness,
          emissive: mat.emissive?.clone(),
          transparent: Boolean(mat.transparent),
          opacity: mat.opacity ?? 1,
        }) as {
          wireframe: boolean;
          color?: THREE.Color;
          map: THREE.Texture | null;
          roughness?: number;
          metalness?: number;
          emissive?: THREE.Color;
          transparent: boolean;
          opacity: number;
        };
        mat.userData.kothaRenderOriginal = original;
        // Invisible helpers (the ground plane that only catches drags) must
        // stay invisible in every mode; forcing their opacity to 1 painted a
        // giant slab over the scene, especially obvious in dark mode.
        if (original.opacity === 0) {
          mat.opacity = 0;
          mat.transparent = true;
          mat.depthWrite = false;
          mat.needsUpdate = true;
          continue;
        }
        if (mode === 'shaded') {
          if (typeof mat.wireframe === 'boolean') mat.wireframe = original.wireframe;
          if (mat.color && original.color) mat.color.copy(original.color);
          if ('map' in mat) mat.map = original.map;
          if (typeof mat.roughness === 'number' && typeof original.roughness === 'number') mat.roughness = original.roughness;
          if (typeof mat.metalness === 'number' && typeof original.metalness === 'number') mat.metalness = original.metalness;
          if (mat.emissive && original.emissive) mat.emissive.copy(original.emissive);
          mat.opacity = original.opacity * shade;
          mat.transparent = original.transparent || shade < 1;
        } else if (mode === 'wireframe') {
          if (typeof mat.wireframe === 'boolean') mat.wireframe = true;
          if (mat.color) mat.color.set(theme === 'dark' ? '#f2f0e9' : '#141414');
          if ('map' in mat) mat.map = null;
          mat.opacity = shade;
          mat.transparent = shade < 1;
        } else {
          if (typeof mat.wireframe === 'boolean') mat.wireframe = false;
          if (mat.color) mat.color.set(technicalColor);
          if ('map' in mat) mat.map = null;
          if (typeof mat.roughness === 'number') mat.roughness = 1;
          if (typeof mat.metalness === 'number') mat.metalness = 0;
          if (mat.emissive) mat.emissive.set('#000000');
          mat.opacity = shade;
          mat.transparent = shade < 1;
        }
        mat.depthWrite = mat.opacity >= 0.99;
        mat.needsUpdate = true;
      }
    });
    invalidate();
  }, [mode, shade, technicalColor, scene, invalidate, scene.children.length]);
  return null;
}

function WallMesh({
  wall,
  floor,
  height,
  colour = '#e8e4da',
  ghost = false,
  opacity = 0.16,
}: {
  wall: Wall;
  floor: Floor;
  height: number;
  colour?: string;
  ghost?: boolean;
  opacity?: number;
}) {
  const shade = ghost ? opacity : 1;
  return (
    <group>
      {wallSegments(floor, wall).map(([from, to], index) => {
        const a = wallPoint(wall, from);
        const b = wallPoint(wall, to);
        const length = Math.hypot(b.x - a.x, b.z - a.z);
        if (length < 0.001) return null;
        const mid = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
        const segmentAngle = Math.atan2(b.z - a.z, b.x - a.x);
        return (
          <mesh
            key={`${wall.id}-${index}`}
            position={[mid.x, height / 2000, mid.z]}
            rotation={[0, -segmentAngle, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[length, height / 1000, wall.thickness / 1000]} />
            <meshStandardMaterial
              color={colour}
              roughness={0.96}
              transparent={shade < 1}
              opacity={shade}
              depthWrite={shade >= 1}
            />
          </mesh>
        );
      })}
    </group>
  );
}

function OpeningMesh({
  opening,
  floor,
  height,
  offset,
  colour = '#e8e4da',
  opacity = 1,
}: {
  opening: Opening;
  floor: Floor;
  height: number;
  offset?: number;
  colour?: string;
  opacity?: number;
}) {
  const span = openingSpan(floor, opening);
  if (!span) return null;
  const { wall } = span;
  const angle = wallAngleAt(wall, offset ?? opening.offset);
  const center = wallPoint(wall, offset ?? opening.offset);
  const width = opening.width / 1000;
  const sill = opening.sill / 1000;
  const head = (opening.sill + opening.height) / 1000;
  const above = Math.max(0.05, height / 1000 - head);
  const shade = Math.max(0.04, opacity);
  const style = opening.style ?? (opening.kind === 'door' ? 'single' : 'casement');
  const panels = Math.max(1, Math.round(opening.panels ?? (opening.kind === 'window' ? 2 : 1)));
  const material = (tone = colour) => (
    <meshStandardMaterial
      color={tone}
      roughness={0.96}
      transparent={shade < 1}
      opacity={shade}
      depthWrite={shade >= 1}
    />
  );
  const leafMaterial = (
    <meshStandardMaterial
      color="#9a8a70"
      roughness={0.68}
      transparent={shade < 1}
      opacity={shade}
      depthWrite={shade >= 1}
    />
  );
  const glassMaterial = (
    <meshStandardMaterial
      color="#cdd5d2"
      transparent
      opacity={0.32 * shade}
      roughness={0.05}
      depthWrite={false}
    />
  );

  const leaves = () => {
    if (opening.kind !== 'door') return null;
    if (style === 'opening') return null;
    if (style === 'sliding') {
      return (
        <>
          {[0, 1].map((side) => (
            <mesh key={side} position={[side === 0 ? -width * 0.25 : width * 0.25, head / 2, side === 0 ? -0.03 : 0.03]} castShadow>
              <boxGeometry args={[width * 0.52, Math.max(0.1, head - 0.02), 0.025]} />
              {leafMaterial}
            </mesh>
          ))}
        </>
      );
    }
    if (style === 'double') {
      return (
        <>
          {[0, 1].map((side) => (
            <group key={side} position={[side === 0 ? -width / 2 : width / 2, 0, 0]} rotation={[0, (side === 0 ? 1 : -1) * opening.swing * 1.2, 0]}>
              <mesh position={[side === 0 ? width / 4 : -width / 4, head / 2, 0]} castShadow receiveShadow>
                <boxGeometry args={[Math.max(0.02, width / 2 - 0.02), Math.max(0.1, head - 0.02), 0.04]} />
                {leafMaterial}
              </mesh>
            </group>
          ))}
        </>
      );
    }
    if (style === 'folding') {
      return (
        <>
          {[0, 1, 2].map((index) => (
            <group key={index} position={[-width / 2 + (width / 3) * index, 0, 0]} rotation={[0, (index % 2 === 0 ? 1 : -1) * opening.swing * 0.62, 0]}>
              <mesh position={[width / 6, head / 2, 0]} castShadow>
                <boxGeometry args={[Math.max(0.02, width / 3 - 0.01), Math.max(0.1, head - 0.02), 0.035]} />
                {leafMaterial}
              </mesh>
            </group>
          ))}
        </>
      );
    }
    // Single swing, pocket and unknown styles keep one clear leaf.
    return (
      <group position={[-width / 2, 0, 0]} rotation={[0, opening.swing * 1.32, 0]}>
        <mesh position={[width / 2, head / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[Math.max(0.02, width - 0.02), Math.max(0.1, head - 0.02), 0.04]} />
          {leafMaterial}
        </mesh>
      </group>
    );
  };

  return (
    <group position={[center.x, 0, center.z]} rotation={[0, -angle, 0]}>
      {sill > 0.01 ? (
        <mesh position={[0, sill / 2, 0]} castShadow>
          <boxGeometry args={[width, sill, wall.thickness / 1000]} />
          {material()}
        </mesh>
      ) : null}
      {opening.kind === 'window' ? (
        <>
          <mesh position={[0, sill + (head - sill) / 2, 0]}>
            <boxGeometry args={[width, head - sill, 0.02]} />
            {glassMaterial}
          </mesh>
          {Array.from({ length: panels - 1 }, (_, index) => (
            <mesh key={`mullion-${index}`} position={[-width / 2 + (width / panels) * (index + 1), sill + (head - sill) / 2, 0]}>
              <boxGeometry args={[0.035, head - sill, 0.05]} />
              {material('#8a8375')}
            </mesh>
          ))}
        </>
      ) : null}
      {leaves()}
      {opening.kind === 'door' ? (
        <mesh position={[0, 0.006, 0]} receiveShadow>
          <boxGeometry args={[width, 0.012, wall.thickness / 1000]} />
          {material('#b3a894')}
        </mesh>
      ) : null}
      <mesh position={[0, head + above / 2, 0]} castShadow>
        <boxGeometry args={[width, above, wall.thickness / 1000]} />
        {material()}
      </mesh>
    </group>
  );
}

function StairMesh({ room, height }: { room: { points: Array<{ x: number; y: number }> }; height: number }) {
  const xs = room.points.map((p) => p.x / 1000);
  const ys = room.points.map((p) => p.y / 1000);
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const z0 = Math.min(...ys);
  const z1 = Math.max(...ys);
  const horizontal = x1 - x0 >= z1 - z0;
  const length = horizontal ? x1 - x0 : z1 - z0;
  const width = horizontal ? z1 - z0 : x1 - x0;
  const steps = Math.max(6, Math.min(18, Math.round(length / 0.28)));
  const rise = height / 1000 / steps;
  return (
    <group>
      {Array.from({ length: steps }, (_, i) => {
        const run = (length / steps) * (i + 1);
        const y = rise * (i + 1);
        return (
          <mesh
            key={i}
            position={[
              horizontal ? x0 + run / 2 : (x0 + x1) / 2,
              y / 2,
              horizontal ? (z0 + z1) / 2 : z0 + run / 2,
            ]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[horizontal ? run : width, y, horizontal ? width : run]} />
            <meshStandardMaterial color={i % 2 ? '#c4bdb0' : '#cfc8ba'} roughness={0.95} />
          </mesh>
        );
      })}
    </group>
  );
}

function RoomFloor({
  floor,
  colour,
  height,
  ghost = false,
  opacity = 0.16,
  voids = [],
}: {
  floor: Floor;
  colour?: string;
  height: number;
  ghost?: boolean;
  opacity?: number;
  /** Stair polygons from the floor below; the slab is cut over each one. */
  voids?: Pt[][];
}) {
  const shade = ghost ? opacity : 1;
  return (
    <group>
      {floor.rooms.map((room) => {
        const shape = new THREE.Shape();
        room.points.forEach((point, index) => {
          if (index === 0) shape.moveTo(point.x / 1000, point.y / 1000);
          else shape.lineTo(point.x / 1000, point.y / 1000);
        });
        shape.closePath();
        if (room.kind !== 'balcony') {
          voids.forEach((voidPoints) => {
            if (!polygonInsidePolygon(voidPoints, room.points)) return;
            const hole = new THREE.Path();
            voidPoints.forEach((point, index) => {
              if (index === 0) hole.moveTo(point.x / 1000, point.y / 1000);
              else hole.lineTo(point.x / 1000, point.y / 1000);
            });
            hole.closePath();
            shape.holes.push(hole);
          });
        }
        const balcony = room.kind === 'balcony';
        return (
          <group key={room.id}>
            <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, balcony ? 0.02 : 0, 0]} receiveShadow>
              <shapeGeometry args={[shape]} />
              <meshStandardMaterial
                color={
                  room.kind === 'stair'
                    ? '#b9b2a3'
                    : (room.floorColor ?? colour ?? '#d9d4c9')
                }
                roughness={0.97}
                side={THREE.DoubleSide}
                transparent={shade < 1}
                opacity={balcony ? shade * 0.85 : shade}
                depthWrite={shade >= 1}
              />
            </mesh>
            {balcony
              ? room.points.map((point, index) => {
                  const next = room.points[(index + 1) % room.points.length];
                  const a = { x: point.x / 1000, z: point.y / 1000 };
                  const b = { x: next.x / 1000, z: next.y / 1000 };
                  const length = Math.hypot(b.x - a.x, b.z - a.z);
                  const angle = Math.atan2(b.z - a.z, b.x - a.x);
                  return (
                    <mesh
                      key={`rail-${index}`}
                      position={[(a.x + b.x) / 2, 0.52, (a.z + b.z) / 2]}
                      rotation={[0, -angle, 0]}
                      castShadow
                    >
                      <boxGeometry args={[length, 1.02, 0.05]} />
                      <meshStandardMaterial
                        color="#8f887a"
                        roughness={0.55}
                        transparent
                        opacity={0.42 * shade}
                        depthWrite={false}
                      />
                    </mesh>
                  );
                })
              : null}
            {room.kind === 'stair' && !ghost ? <StairMesh room={room} height={height} /> : null}
          </group>
        );
      })}
    </group>
  );
}

function HumanMesh({ human }: { human: Human }) {
  const x = human.x / 1000;
  const z = human.y / 1000;
  const h = Math.max(0.8, human.height / 1000);
  const body = h * 0.8;
  const colour = '#8a8375';
  return (
    <group position={[x, 0, z]} rotation={[0, (-human.rotation * Math.PI) / 180, 0]}>
      <mesh position={[0, body / 2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.12, 0.19, body, 14]} />
        <meshStandardMaterial color={colour} roughness={0.95} />
      </mesh>
      <mesh position={[0, h - 0.1, 0]} castShadow>
        <sphereGeometry args={[0.1, 18, 18]} />
        <meshStandardMaterial color={colour} roughness={0.9} />
      </mesh>
    </group>
  );
}

function FurnitureMesh({
  item,
  selected,
  preview,
  onPointerDown,
}: {
  item: FurnitureItem;
  selected: boolean;
  preview: { x: number; y: number } | null;
  onPointerDown: (event: ThreeEvent<PointerEvent>, item: FurnitureItem) => void;
}) {
  const x = (preview?.x ?? item.x) / 1000;
  const planZ = (preview?.y ?? item.y) / 1000;
  const elevation = (item.z ?? 0) / 1000;
  const w = item.w / 1000;
  const d = item.d / 1000;
  const h = item.h / 1000;
  const colour = selected ? '#151513' : (FURNITURE_COLOURS[item.category] ?? '#6f685c');
  const category = item.category.toLowerCase();
  const material = (
    <meshStandardMaterial
      color={colour}
      roughness={0.9}
      emissive={selected ? new THREE.Color('#2a2a26') : undefined}
      emissiveIntensity={selected ? 0.4 : 0}
    />
  );

  let body: React.ReactNode;
  if (category.includes('seating')) {
    const back = Math.max(0.08, d * 0.18);
    const arm = Math.max(0.06, w * 0.12);
    body = (
      <>
        <mesh position={[0, h * 0.24, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h * 0.48, d]} />
          {material}
        </mesh>
        <mesh position={[0, h * 0.62, -d / 2 + back / 2]} castShadow>
          <boxGeometry args={[w, h * 0.68, back]} />
          {material}
        </mesh>
        {[-1, 1].map((side) => (
          <mesh key={side} position={[side * (w / 2 - arm / 2), h * 0.34, 0]} castShadow>
            <boxGeometry args={[arm, h * 0.62, d]} />
            {material}
          </mesh>
        ))}
      </>
    );
  } else if (category.includes('table')) {
    const leg = Math.max(0.05, Math.min(w, d) * 0.07);
    body = (
      <>
        <mesh position={[0, h - 0.04, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, 0.08, d]} />
          {material}
        </mesh>
        {[
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ].map(([sx, sz], index) => (
          <mesh key={index} position={[sx * (w / 2 - leg), (h - 0.08) / 2, sz * (d / 2 - leg)]} castShadow>
            <boxGeometry args={[leg, h - 0.08, leg]} />
            {material}
          </mesh>
        ))}
      </>
    );
  } else if (category.includes('storage')) {
    body = (
      <>
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <boxGeometry args={[w, h, d]} />
          {material}
        </mesh>
        <mesh position={[0, h / 2, d / 2 + 0.004]}>
          <boxGeometry args={[w * 0.92, h * 0.9, 0.008]} />
          <meshStandardMaterial color={colour} roughness={0.7} metalness={0.05} />
        </mesh>
        <mesh position={[0, h / 2, d / 2 + 0.01]}>
          <boxGeometry args={[0.01, h * 0.86, 0.006]} />
          <meshStandardMaterial color="#1c1c1a" roughness={0.6} />
        </mesh>
      </>
    );
  } else if (category.includes('light')) {
    const radius = Math.max(0.06, Math.min(w, d) / 2);
    body = (
      <>
        <mesh position={[0, h * 0.35, 0]} castShadow>
          <cylinderGeometry args={[0.018, 0.022, h * 0.7, 10]} />
          {material}
        </mesh>
        <mesh position={[0, h * 0.78, 0]} castShadow>
          <cylinderGeometry args={[radius, radius * 0.72, h * 0.28, 16]} />
          {material}
        </mesh>
      </>
    );
  } else if (category.includes('plant')) {
    const radius = Math.max(0.08, Math.min(w, d) / 2);
    body = (
      <>
        <mesh position={[0, h * 0.16, 0]} castShadow>
          <cylinderGeometry args={[radius * 0.72, radius * 0.55, h * 0.32, 16]} />
          <meshStandardMaterial color="#8a8172" roughness={0.95} />
        </mesh>
        <mesh position={[0, h * 0.62, 0]} castShadow>
          <sphereGeometry args={[radius, 16, 12]} />
          <meshStandardMaterial color={selected ? '#151513' : '#4a5047'} roughness={0.95} />
        </mesh>
      </>
    );
  } else if (category.includes('textile')) {
    body = (
      <mesh position={[0, 0.012, 0]} receiveShadow>
        <boxGeometry args={[w, 0.024, d]} />
        {material}
      </mesh>
    );
  } else {
    body = (
      <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
        <boxGeometry args={[w, h, d]} />
        {material}
      </mesh>
    );
  }

  return (
    <group
      position={[x, elevation, planZ]}
      rotation={[0, (-item.rotation * Math.PI) / 180, 0]}
      onPointerDown={(event) => onPointerDown(event, item)}
    >
      {body}
    </group>
  );
}

function RoofMesh({
  floor,
  height,
  opacity = 1,
}: {
  floor: Floor;
  height: number;
  opacity?: number;
}) {
  const roof = floor.roof;
  if (!roof) return null;
  const points = roofFootprintPoints(floor, roof);
  if (points.length < 3) return null;
  const xs = points.map((point) => point.x / 1000);
  const ys = points.map((point) => point.y / 1000);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...ys);
  const maxZ = Math.max(...ys);
  const over = roof.overhang / 1000;
  const w = Math.max(1, maxX - minX + over * 2);
  const d = Math.max(1, maxZ - minZ + over * 2);
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const pitch = (Math.max(0, roof.pitch) * Math.PI) / 180;
  const shade = Math.max(0.03, opacity);
  const material = (
    <meshStandardMaterial
      color="#b6ad9c"
      roughness={0.9}
      side={THREE.DoubleSide}
      transparent={shade < 1}
      opacity={shade}
      depthWrite={shade >= 1}
    />
  );
  const y = height / 1000;

  if (roof.type === 'flat') {
    return (
      <group position={[cx, y + 0.07, cz]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[w, 0.14, d]} />
          {material}
        </mesh>
      </group>
    );
  }

  if (roof.type === 'shed') {
    const rise = Math.tan(pitch) * d;
    return (
      <group position={[cx, y + 0.07 + rise / 2, cz]} rotation={[pitch, 0, 0]}>
        <mesh castShadow receiveShadow>
          <boxGeometry args={[w, 0.12, d]} />
          {material}
        </mesh>
      </group>
    );
  }

  if (roof.type === 'gable') {
    const halfD = d / 2;
    const rise = Math.tan(pitch) * halfD;
    return (
      <group position={[cx, y + 0.07, cz]}>
        {[-1, 1].map((side) => (
          <mesh
            key={side}
            position={[0, rise / 2, (side * halfD) / 2]}
            rotation={[side * pitch, 0, 0]}
            castShadow
            receiveShadow
          >
            <boxGeometry args={[w, 0.12, halfD + 0.04]} />
            {material}
          </mesh>
        ))}
      </group>
    );
  }

  if (roof.type === 'custom') {
    // Asymmetric gable: ridge slides across the depth, eave lift raises the roof.
    const ridge = Math.max(0.08, Math.min(0.92, roof.ridge ?? 0.5));
    const ridgeZ = (ridge - 0.5) * d;
    const spanBack = Math.max(0.2, d / 2 - ridgeZ);
    const spanFront = Math.max(0.2, d / 2 + ridgeZ);
    const rise = Math.tan(pitch) * (d / 2);
    const lift = Math.max(0, roof.lift ?? 0) / 1000;
    const slope = (span: number, side: 1 | -1) => {
      const angle = Math.atan2(rise, span);
      return (
        <mesh
          key={side}
          position={[0, rise / 2, ridgeZ + (side * span) / 2]}
          rotation={[side * angle, 0, 0]}
          castShadow
          receiveShadow
        >
          <boxGeometry args={[w, 0.12, Math.hypot(span, rise)]} />
          {material}
        </mesh>
      );
    };
    return (
      <group position={[cx, y + 0.07 + lift, cz]}>
        {slope(spanFront, -1)}
        {slope(spanBack, 1)}
      </group>
    );
  }

  const radius = Math.hypot(w, d) / 2;
  const rise = Math.tan(pitch) * Math.min(w, d) / 2;
  return (
    <mesh
      position={[cx, y + 0.07 + rise / 2, cz]}
      rotation={[0, Math.PI / 4, 0]}
      scale={[w / (2 * radius), 1, d / (2 * radius)]}
      castShadow
      receiveShadow
    >
      <coneGeometry args={[radius, Math.max(0.2, rise), 4]} />
      {material}
    </mesh>
  );
}

type OrbitControlsHandle = OrbitControlsImpl;
function CameraRig({
  controls,
  cx,
  cy,
  cz,
  span,
  orbitCommand,
  resetKey,
}: {
  controls: { current: OrbitControlsHandle | null };
  cx: number;
  cy: number;
  cz: number;
  span: number;
  orbitCommand: { id: number; delta: number } | null;
  resetKey: number;
}) {
  const { camera } = useThree();
  const home = useRef<{ position: THREE.Vector3; target: THREE.Vector3 } | null>(null);
  const seenCommand = useRef(-1);
  const seenReset = useRef(-1);
  const tweening = useRef(false);
  const keys = useRef(new Set<string>());

  // Free-roam keys: W/S walk, A/D turn in place, Q/E lift, Shift for speed.
  // Dragging with the left mouse button still orbits (OrbitControls).
  useEffect(() => {
    const typing = () => {
      const el = document.activeElement as HTMLElement | null;
      return Boolean(
        el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable),
      );
    };
    const onDown = (event: KeyboardEvent) => {
      if (typing() || event.metaKey || event.ctrlKey || event.altKey) return;
      const key = event.key.toLowerCase();
      if (!['w', 'a', 's', 'd', 'q', 'e', 'shift'].includes(key)) return;
      keys.current.add(key);
      if (key !== 'shift') event.preventDefault();
    };
    const onUp = (event: KeyboardEvent) => keys.current.delete(event.key.toLowerCase());
    const onBlur = () => keys.current.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  useFrame((_, delta) => {
    const handle = controls.current;
    if (!handle || tweening.current) return;
    const held = keys.current;
    const forward = (held.has('w') ? 1 : 0) - (held.has('s') ? 1 : 0);
    const turn = (held.has('a') ? 1 : 0) - (held.has('d') ? 1 : 0);
    const lift = (held.has('e') ? 1 : 0) - (held.has('q') ? 1 : 0);
    if (!forward && !turn && !lift) return;

    const step = Math.min(delta, 0.05) * (held.has('shift') ? 7 : 3);
    const direction = handle.target.clone().sub(camera.position);
    direction.y = 0;
    if (direction.lengthSq() < 0.0001) direction.set(0, 0, -1);
    direction.normalize();

    if (forward) {
      const move = direction.multiplyScalar(forward * step);
      camera.position.add(move);
      handle.target.add(move);
    }

    if (turn) {
      const offset = camera.position.clone().sub(handle.target);
      offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), turn * step * 0.55);
      camera.position.copy(handle.target).add(offset);
    }

    if (lift) {
      camera.position.y = Math.max(0.35, camera.position.y + lift * step * 0.6);
      handle.target.y = Math.max(0.35, handle.target.y + lift * step * 0.6);
    }

    handle.update();
  });

  const frame = useMemo(() => {
    const distance = Math.max(8, span * 1.55);
    return {
      position: new THREE.Vector3(
        cx + distance * 0.56,
        cy + distance * 0.48,
        cz + distance * 0.78,
      ),
      target: new THREE.Vector3(cx, cy, cz),
    };
  }, [cx, cy, cz, span]);

  useEffect(() => {
    home.current = frame;
    camera.position.copy(frame.position);
    const handle = controls.current;
    if (handle) {
      handle.target.copy(frame.target);
      handle.update();
    }
  }, [camera, controls, frame]);

  const animate = (position: THREE.Vector3) => {
    const handle = controls.current;
    if (!handle) return;
    if (reducedMotion()) {
      camera.position.copy(position);
      handle.update();
      return;
    }
    tweening.current = true;
    handle.enabled = false;
    gsap.killTweensOf(camera.position);
    gsap.to(camera.position, {
      x: position.x,
      y: position.y,
      z: position.z,
      duration: 0.75,
      ease: 'power2.inOut',
      onUpdate: () => handle.update(),
      onComplete: () => {
        tweening.current = false;
        handle.enabled = true;
      },
    });
  };

  useEffect(() => {
    if (!orbitCommand || seenCommand.current === orbitCommand.id) return;
    seenCommand.current = orbitCommand.id;
    const handle = controls.current;
    if (!handle || tweening.current) return;
    const offset = camera.position.clone().sub(handle.target);
    offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), (orbitCommand.delta * Math.PI) / 180);
    animate(handle.target.clone().add(offset));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orbitCommand]);

  useEffect(() => {
    if (seenReset.current === resetKey) return;
    seenReset.current = resetKey;
    const handle = controls.current;
    if (!handle || !home.current) return;
    handle.target.copy(home.current.target);
    animate(home.current.position);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  return null;
}

function Scene({
  floor,
  floors,
  stacked,
  wallHeight,
  ghostOpacity = 0.16,
  showGrid = true,
  showRoof = true,
  selectedId,
  onSelect,
  onMoveFurniture,
  onMoveOpening,
  autoRotate = false,
  orbitCommand = null,
  resetKey = 0,
}: SceneProps) {
  const theme = useTheme();
  const [drag, setDrag] = useState<
    | { kind: 'furniture'; id: string; x: number; y: number }
    | { kind: 'opening'; id: string; wallId: string; offset: number }
    | null
  >(null);
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const shown = stacked && floors && floors.length > 1 ? floors : [floor];
  const activeDocIndex = floors ? floors.findIndex((entry) => entry.id === floor.id) : 0;
  const lowerFloors = !stacked && floors && activeDocIndex > 0 ? floors.slice(0, activeDocIndex) : [];
  const step = wallHeight / 1000;
  const activeIndex = Math.max(0, shown.findIndex((entry) => entry.id === floor.id));
  const totalHeight = shown.length * step;

  const bounds = useMemo(() => {
    const points: Array<{ x: number; y: number }> = [];
    shown.forEach((entry) => {
      entry.walls.forEach((wall) => {
        points.push(wall.a, wall.b);
        if (wall.curve) points.push(wall.curve);
      });
      entry.rooms.forEach((room) => points.push(...room.points));
    });
    if (!points.length) return { cx: 2, cz: 2, span: 8 };
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return {
      cx: (minX + maxX) / 2000,
      cz: (minY + maxY) / 2000,
      span: Math.max(4, Math.max(maxX - minX, maxY - minY) / 1000),
    };
  }, [shown]);

  const beginDrag = (event: ThreeEvent<PointerEvent>, item: FurnitureItem) => {
    event.stopPropagation();
    onSelect('furniture', item.id);
    setDrag({ kind: 'furniture', id: item.id, x: item.x, y: item.y });
  };

  const beginOpeningDrag = (event: ThreeEvent<PointerEvent>, opening: Opening) => {
    event.stopPropagation();
    onSelect('opening', opening.id);
    setDrag({ kind: 'opening', id: opening.id, wallId: opening.wallId, offset: opening.offset });
  };

  const groundMove = (event: ThreeEvent<PointerEvent>) => {
    if (!drag) return;
    event.stopPropagation();
    if (drag.kind === 'furniture') {
      setDrag({ ...drag, x: event.point.x * 1000, y: event.point.z * 1000 });
      return;
    }
    const wall = floor.walls.find((entry) => entry.id === drag.wallId);
    const opening = floor.openings.find((entry) => entry.id === drag.id);
    if (!wall || !opening) return;
    const hit = projectOnWall(wall, { x: event.point.x * 1000, y: event.point.z * 1000 });
    const offset = snap(Math.max(0, Math.min(wallLength(wall), hit.offset)), 50);
    if (validateOpening(floor, wall.id, offset, opening.width, opening.id).ok) {
      setDrag({ ...drag, offset });
    }
  };

  const groundUp = () => {
    if (!drag) return;
    if (drag.kind === 'furniture') {
      onMoveFurniture(drag.id, drag.x, drag.y);
    } else {
      onMoveOpening(drag.id, drag.offset);
    }
    setDrag(null);
  };

  const previewOffset = (opening: Opening) =>
    drag?.kind === 'opening' && drag.id === opening.id ? drag.offset : undefined;

  return (
    <>
      <color attach="background" args={[theme === 'dark' ? '#141412' : '#f1f0ec']} />
      <ambientLight intensity={0.85} />
      <hemisphereLight args={['#ffffff', '#cfc9bd', 0.6]} />
      <directionalLight
        position={[bounds.cx + 6, totalHeight + 9, bounds.cz + 5]}
        intensity={1.8}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <directionalLight position={[bounds.cx - 5, totalHeight + 4, bounds.cz - 4]} intensity={0.4} />

      {showGrid ? (
        <gridHelper
          args={[Math.max(12, bounds.span * 2), 24, theme === 'dark' ? '#4a4942' : '#b9b4a8', theme === 'dark' ? '#2a2a24' : '#ddd9d0']}
          position={[bounds.cx, 0, bounds.cz]}
        />
      ) : null}

      {lowerFloors.map((entry, index) => (
        <group key={`ghost-${entry.id}`} position={[0, -(lowerFloors.length - index) * step, 0]}>
          <RoomFloor
            floor={entry}
            colour={entry.floorColor}
            height={wallHeight}
            ghost
            opacity={ghostOpacity}
            voids={index > 0 ? lowerFloors[index - 1].rooms.filter((room) => room.kind === 'stair').map((room) => room.points) : []}
          />
          {visibleWalls(entry).map((wall) => (
            <WallMesh key={wall.id} wall={wall} floor={entry} height={wallHeight} colour={entry.wallColor} ghost opacity={ghostOpacity} />
          ))}
        </group>
      ))}

      {shown.map((entry, index) => {
        const y = index * step;
        const isActive = entry.id === floor.id;
        const docIndex = floors ? floors.findIndex((item) => item.id === entry.id) : -1;
        const lower = docIndex > 0 && floors ? floors[docIndex - 1] : null;
        const voids = lower
          ? lower.rooms.filter((room) => room.kind === 'stair').map((room) => room.points)
          : [];
        return (
          <group key={entry.id} position={[0, y, 0]}>
            <RoomFloor
              floor={entry}
              colour={entry.floorColor}
              height={wallHeight}
              ghost={!isActive}
              opacity={ghostOpacity}
              voids={voids}
            />
            {visibleWalls(entry).map((wall) => (
              <WallMesh
                key={wall.id}
                wall={wall}
                floor={entry}
                height={wallHeight}
                colour={entry.wallColor}
                ghost={!isActive}
                opacity={ghostOpacity}
              />
            ))}
            {entry.openings.map((opening) => (
              <OpeningMesh
                key={opening.id}
                opening={opening}
                floor={entry}
                height={wallHeight}
                offset={isActive ? previewOffset(opening) : undefined}
                colour={entry.wallColor}
                opacity={isActive ? 1 : ghostOpacity}
              />
            ))}
            {isActive
              ? entry.furniture.map((item) => (
                  <FurnitureMesh
                    key={item.id}
                    item={item}
                    selected={selectedId === item.id}
                    preview={
                      drag?.kind === 'furniture' && drag.id === item.id
                        ? { x: drag.x, y: drag.y }
                        : null
                    }
                    onPointerDown={beginDrag}
                  />
                ))
              : null}
            {isActive
              ? (entry.humans ?? []).map((human) => <HumanMesh key={human.id} human={human} />)
              : null}
            {showRoof ? (
              <RoofMesh floor={entry} height={wallHeight} opacity={isActive ? 1 : ghostOpacity} />
            ) : null}
            {isActive
              ? entry.openings.map((opening) => {
                  const centre = wallPoint(
                    entry.walls.find((w) => w.id === opening.wallId) ?? entry.walls[0],
                    previewOffset(opening) ?? opening.offset,
                  );
                  return (
                    <mesh
                      key={`handle-${opening.id}`}
                      position={[centre.x, opening.sill / 1000 + 0.35, centre.z]}
                      onPointerDown={(event) => beginOpeningDrag(event, opening)}
                    >
                      <sphereGeometry args={[0.09, 12, 12]} />
                      <meshStandardMaterial color={selectedId === opening.id ? '#111111' : '#8a8375'} />
                    </mesh>
                  );
                })
              : null}
          </group>
        );
      })}

      {/* Ground plane catches the pointer while a piece is being dragged. */}
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[bounds.cx, activeIndex * step + 0.002, bounds.cz]}
        onPointerMove={groundMove}
        onPointerUp={groundUp}
      >
        <planeGeometry args={[bounds.span * 3, bounds.span * 3]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>

      <OrbitControls
        ref={controlsRef}
        target={[bounds.cx, Math.max(1.1, totalHeight / 2), bounds.cz]}
        minDistance={2.5}
        maxDistance={Math.max(80, bounds.span * 2.4)}
        maxPolarAngle={Math.PI / 2.05}
        enableDamping
        autoRotate={autoRotate}
        autoRotateSpeed={0.65}
      />

      <CameraRig
        controls={controlsRef}
        cx={bounds.cx}
        cy={Math.max(1.1, totalHeight / 2)}
        cz={bounds.cz}
        span={bounds.span}
        orbitCommand={orbitCommand}
        resetKey={resetKey}
      />
    </>
  );
}

export function Scene3D(props: SceneProps) {
  return (
    <Canvas
      shadows
      dpr={[1, 1.6]}
      camera={{ fov: 40, near: 0.1, far: 600, position: [9, 8, 11] }}
      style={{ background: 'transparent' }}
      onCreated={({ gl }) => {
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.02;
      }}
    >
      <Scene {...props} />
      <SceneRenderMode mode={props.renderMode ?? 'shaded'} surfaceOpacity={props.surfaceOpacity ?? 1} />
    </Canvas>
  );
}
