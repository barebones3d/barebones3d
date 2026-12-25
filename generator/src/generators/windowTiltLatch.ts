import * as THREE from 'three';
import { Evaluator, Brush, ADDITION, SUBTRACTION } from 'three-bvh-csg';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  WindowTiltLatchParams,
  GeneratedMeshResult,
  SCREW_CLEARANCE_DIAMETERS,
  SCREW_COUNTERSINK_HEAD_DIAMETERS,
} from './types';
import { computeMeshVolume, estimateWeightGrams } from '../utils/meshMath';
import { createRoundedRectShape } from '../utils/filletMath';

/**
 * Generates a Double-Hung Window Sash Tilt Latch (Prime-Line F 2627 / 26-243 style)
 * using defensive CSG:
 * - Rounded sash mounting housing with calibrated screw spacing
 * - Beveled spring-engagement jamb locking nose wedge
 * - Raised ergonomic thumb release pull ridge
 * - Dual mounting screw holes with optional 90-degree flathead countersinks
 */
export function generateWindowTiltLatch(params: WindowTiltLatchParams): GeneratedMeshResult {
  const {
    bodyLength = 74.6,
    bodyWidth = 28.6,
    bodyHeight = 10.5,
    noseProjection = 7.0,
    noseWidth = 15.0,
    holeCenterSpacing = 55.6,
    screwSize = 'M4',
    hasCountersink = true,
    thumbTabHeight = 4.5,
    cornerRadius = 2.5,
    printer_compensation = 0.15,
  } = params;

  const L = Math.max(40, bodyLength);
  const W = Math.max(14, bodyWidth);
  const H = Math.max(6.5, bodyHeight);
  const noseProj = Math.max(3.0, noseProjection);
  const noseW = Math.max(8.0, Math.min(W * 0.85, noseWidth));
  const rCorner = Math.max(0.5, Math.min(cornerRadius, W * 0.35, L * 0.15));

  const screwDia = SCREW_CLEARANCE_DIAMETERS[screwSize] + printer_compensation;
  const rScrew = screwDia / 2;
  const csDia = SCREW_COUNTERSINK_HEAD_DIAMETERS[screwSize] + printer_compensation;
  const rCs = csDia / 2;

  const evaluator = new Evaluator();
  evaluator.useGroups = false;

  const disposables: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // 1. Main Housing Base Body (Z from 0 to H)
  const baseShape = createRoundedRectShape(L, W, rCorner);
  const baseGeom = track(
    new THREE.ExtrudeGeometry(baseShape, {
      depth: H,
      bevelEnabled: false,
      curveSegments: 12,
    })
  );
  let body = new Brush(baseGeom);
  body.updateMatrixWorld();

  // 2. Beveled Locking Nose Extending at -X face
  // Profile in XZ plane (extruded along Y by noseW)
  const noseH = Math.max(4.5, H * 0.72);
  const noseOverlap = 4.0;
  const noseShape = new THREE.Shape();
  noseShape.moveTo(-L / 2 + noseOverlap, 0);
  noseShape.lineTo(-L / 2 + noseOverlap, noseH);
  noseShape.lineTo(-L / 2 - noseProj * 0.25, noseH);
  noseShape.lineTo(-L / 2 - noseProj, noseH * 0.28);
  noseShape.lineTo(-L / 2 - noseProj, 0);
  noseShape.closePath();

  const noseGeom = track(
    new THREE.ExtrudeGeometry(noseShape, {
      depth: noseW,
      bevelEnabled: false,
    })
  );
  // Rotate so shape XY becomes XZ: rotateX(-PI/2) maps +Y -> +Z and +Z -> -Y
  noseGeom.rotateX(-Math.PI / 2);
  noseGeom.translate(0, noseW / 2, 0);
  const noseBrush = new Brush(noseGeom);
  noseBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, noseBrush, ADDITION);
  body.updateMatrixWorld();

  // 3. Raised Ergonomic Thumb Release Pull Ridge near +X end
  const tabH = Math.max(2.0, thumbTabHeight);
  const tabLen = Math.max(10.0, L * 0.22);
  const tabWidth = Math.max(8.0, W * 0.65);
  const tabOverlap = 2.0;
  const tabShape = createRoundedRectShape(tabLen, tabWidth, Math.min(2.0, tabLen * 0.2));
  const tabGeom = track(
    new THREE.ExtrudeGeometry(tabShape, {
      depth: tabH + tabOverlap,
      bevelEnabled: false,
      curveSegments: 10,
    })
  );
  tabGeom.translate(L / 2 - tabLen / 2 - 4.0, 0, H - tabOverlap);
  const tabBrush = new Brush(tabGeom);
  tabBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, tabBrush, ADDITION);
  body.updateMatrixWorld();

  // 4. Dual Mounting Screw Holes + Countersinks (clamped safely inside body)
  const maxSafeSpacing = Math.max(16, L - tabLen - 14);
  const spacing = Math.min(maxSafeSpacing, Math.max(16, holeCenterSpacing));
  const holeXPositions = [-spacing / 2, spacing / 2];

  for (const hx of holeXPositions) {
    // Oversized +2.0mm through-hole cutter
    const holeGeom = track(new THREE.CylinderGeometry(rScrew, rScrew, H + 4.0, 20));
    holeGeom.rotateX(Math.PI / 2);
    holeGeom.translate(hx, 0, H / 2);
    const holeBrush = new Brush(holeGeom);
    holeBrush.updateMatrixWorld();
    body = evaluator.evaluate(body, holeBrush, SUBTRACTION);
    body.updateMatrixWorld();

    if (hasCountersink) {
      const csDepth = Math.max(1.5, rCs - rScrew + 0.5);
      const csOvershoot = 2.0;
      const topR = rCs + csOvershoot;
      const csGeom = track(new THREE.CylinderGeometry(topR, rScrew, csDepth + csOvershoot, 20));
      csGeom.rotateX(Math.PI / 2);
      csGeom.translate(hx, 0, H + csOvershoot / 2 - csDepth / 2);
      const csBrush = new Brush(csGeom);
      csBrush.updateMatrixWorld();
      body = evaluator.evaluate(body, csBrush, SUBTRACTION);
      body.updateMatrixWorld();
    }
  }

  let geometry = body.geometry.clone();
  geometry = toCreasedNormals(geometry, THREE.MathUtils.degToRad(32));
  geometry.computeBoundingBox();

  for (const g of disposables) g.dispose();

  const bbox = geometry.boundingBox || new THREE.Box3();
  const dimensions = {
    x: Number((bbox.max.x - bbox.min.x).toFixed(2)),
    y: Number((bbox.max.y - bbox.min.y).toFixed(2)),
    z: Number((bbox.max.z - bbox.min.z).toFixed(2)),
  };

  const volume = computeMeshVolume(geometry);
  const estimatedPrintWeightGrams = estimateWeightGrams(volume, 0.4);

  return {
    geometry,
    dimensions,
    triangles: (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3,
    vertices: geometry.attributes.position.count,
    estimatedPrintWeightGrams,
  };
}
