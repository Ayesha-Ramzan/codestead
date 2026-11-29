import * as THREE from 'three';
import type { Bounds, Road } from './layout';

const pose = new THREE.Matrix4();

function boxAt(mesh: THREE.InstancedMesh, index: number, x: number, y: number, z: number, w: number, h: number, d: number) {
  mesh.setMatrixAt(index, pose.makeScale(w, h, d).setPosition(x, y, z));
}

function slab(mesh: THREE.InstancedMesh, index: number, bounds: Bounds, y: number, h: number) {
  const { x, z, w, d } = bounds;
  boxAt(mesh, index, x + w / 2, y, z + d / 2, w, h, d);
}

function markings(group: THREE.Group, vertices: number[], color: string, opacity: number) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  group.add(new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity })));
}

export function makeStreets(roads: Road[], parks: Bounds[], box: THREE.BoxGeometry) {
  const group = new THREE.Group();
  const pavement = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#e4e4e1' }), roads.length);
  const laneMarks: number[] = [];
  const edgeMarks: number[] = [];
  const crosswalks: number[] = [];
  roads.forEach((road, index) => {
    slab(pavement, index, road, .017, .024);
    const alongX = road.axis === 'x';
    const length = alongX ? road.w : road.d;
    const width = alongX ? road.d : road.w;
    if (width < 1.75 || length < 5) return;
    const write = (set: number[], along: number, across: number) => {
      if (alongX) set.push(road.x + along, .043, road.z + across);
      else set.push(road.x + across, .043, road.z + along);
    };
    for (const distance of [width * .18, width * .82]) {
      write(edgeMarks, 0, distance);
      write(edgeMarks, length, distance);
    }
    for (let start = Math.min(width, 4); start < length - width; start += road.primary ? 4.2 : 3.2) {
      write(laneMarks, start, width / 2);
      write(laneMarks, Math.min(start + 1.65, length - width), width / 2);
    }
    if (road.primary && width >= 3.6 && length > 15) {
      for (const inset of [2.3, length - 3.4]) {
        for (let across = width * .24; across < width * .82; across += .35) {
          write(crosswalks, inset, across);
          write(crosswalks, inset + .95, across);
        }
      }
    }
  });
  group.add(pavement);
  markings(group, edgeMarks, '#ffffff', .9);
  markings(group, laneMarks, '#f59e0b', .8);
  markings(group, crosswalks, '#ffffff', .95);

  if (parks.length) {
    const garden = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#e3eadf' }), parks.length);
    const walkway = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#f4f4f5' }), parks.length * 2);
    const trees: { x: number; z: number; height: number }[] = [];
    parks.forEach((park, index) => {
      const { x, z, w, d } = park;
      slab(garden, index, park, .078, .12);
      boxAt(walkway, index * 2, x + w / 2, .146, z + d / 2, w * .87, .016, .66);
      boxAt(walkway, index * 2 + 1, x + w / 2, .146, z + d / 2, .66, .016, d * .84);
      for (let row = 0; row < 4; row++) {
        for (let col = 0; col < 2; col++) {
          trees.push({ x: x + w * (.24 + col * .52), z: z + d * (.16 + row * .225), height: 1.1 + (row + col) % 3 * .26 });
        }
      }
    });
    const trunks = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#a47c5b' }), trees.length);
    const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), new THREE.MeshLambertMaterial(), trees.length);
    for (const [index, { x, z, height }] of trees.entries()) {
      boxAt(trunks, index, x, height * .42, z, .28, height * .84, .28);
      boxAt(canopy, index, x, height * 1.38, z, .83, height * .77, .83);
      canopy.setColorAt(index, new THREE.Color(index % 2 ? '#9cb59a' : '#b5c9b0'));
    }
    group.add(garden, walkway, trunks, canopy);
  }

  const avenues = roads.filter(road => road.primary && (road.axis === 'x' ? road.w : road.d) >= 15).slice(0, 20);
  const carBodies = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial(), avenues.length * 2);
  const carGlints = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color: '#ffffff' }), avenues.length * 2);
  for (let index = 0; index < avenues.length * 2; index++) carBodies.setColorAt(index, new THREE.Color(index % 3 === 0 ? '#f43f5e' : '#52525b'));
  carBodies.frustumCulled = carGlints.frustumCulled = false;
  group.add(carBodies, carGlints);

  function traffic(seconds: number) {
    for (const [index, road] of avenues.entries()) {
      const alongX = road.axis === 'x';
      const length = alongX ? road.w : road.d;
      for (let lane = 0; lane < 2; lane++) {
        const id = index * 2 + lane;
        const progress = (seconds * (2.2 + id % 4 * .37) + id * 47.7) % (length - 3);
        const distance = lane ? length - progress - 1.5 : progress + 1.5;
        const side = lane ? .65 : .36;
        const x = road.x + (alongX ? distance : road.w * side);
        const z = road.z + (alongX ? road.d * side : distance);
        boxAt(carBodies, id, x, .15, z, alongX ? 1.36 : .64, .24, alongX ? .64 : 1.36);
        const front = lane ? -.61 : .61;
        boxAt(carGlints, id, x + (alongX ? front : 0), .18, z + (alongX ? 0 : front), alongX ? .16 : .6, .09, alongX ? .6 : .16);
      }
    }
    carBodies.instanceMatrix.needsUpdate = carGlints.instanceMatrix.needsUpdate = true;
  }

  traffic(0);
  return { group, traffic };
}
