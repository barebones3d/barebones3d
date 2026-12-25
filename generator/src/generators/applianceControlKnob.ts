import * as THREE from 'three';
import { Evaluator, Brush, ADDITION, SUBTRACTION } from 'three-bvh-csg';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { ApplianceControlKnobParams, GeneratedMeshResult } from './types';
import { computeMeshVolume, estimateWeightGrams, generateBore2D } from '../utils/meshMath';
import { createRoundedRectShape } from '../utils/filletMath';

/**
 * Generates an OEM-Compatible Appliance Stove / Range & Dryer D-Shaft Control Knob
 * (e.g. GE WB03X24818, Whirlpool WPW10339442) using defensive CSG:
 * - Solid outer bezel body with optional flared base skirt & chamfered top
 * - Ergonomic raised pointer grip bar across the front face
 * - Extended rear stem collar with thick split-proof reinforcement wall
 * - Underside bezel clearance recess
 * - Precision calibrated D-shaft bore with printer tolerance compensation
 */
export function generateApplianceControlKnob(params: ApplianceControlKnobParams): GeneratedMeshResult {
  const {
    knobDiameter = 54,
    knobHeight = 28,
    stemExtension = 12,
    shaftDiameter = 6.0,
    dFlatDepth = 1.4,
    boreDepth = 15,
    collarWallThickness = 3.5,
    pointerBarHeight = 9,
    pointerBarWidth = 9.5,
    skirtFlare = 2.0,
    printer_compensation = 0.15,
  } = params;

  const D_knob = Math.max(28, knobDiameter);
  const R_knob = D_knob / 2;
  const H_body = Math.max(14, knobHeight);
  const L_stem = Math.max(2, stemExtension);
  const D_shaft = Math.max(4.0, shaftDiameter);
  const R_shaftComp = (D_shaft + printer_compensation) / 2;
  const wallT = Math.max(2.0, collarWallThickness);
  const R_collar = R_shaftComp + wallT;
  const D_bore = Math.max(6.0, Math.min(H_body + L_stem - 3.0, boreDepth));
  const H_bar = Math.max(3.0, pointerBarHeight);
  const W_bar = Math.max(5.0, Math.min(D_knob * 0.45, pointerBarWidth));
  const flare = Math.max(0, Math.min(8.0, skirtFlare));

  const evaluator = new Evaluator();
  evaluator.useGroups = false;

  const disposables: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // 1. Main Knob Shell via LatheGeometry (around Y in Lathe, then rotated to Z)
  // Profile runs along X (radius) and Y (axial height from z = L_stem up to L_stem + H_body)
  const skirtH = flare > 0.2 ? Math.min(H_body * 0.28, 6.0) : 0;
  const topChamfer = Math.min(H_body * 0.18, 2.5);
  const R_skirt = R_knob + flare;

  const lathePts: THREE.Vector2[] = [
    new THREE.Vector2(0, L_stem),
    new THREE.Vector2(R_skirt, L_stem),
  ];
  if (skirtH > 0) {
    lathePts.push(new THREE.Vector2(R_knob, L_stem + skirtH));
  }
  lathePts.push(new THREE.Vector2(R_knob - 0.5, L_stem + H_body - topChamfer));
  lathePts.push(new THREE.Vector2(R_knob - 0.5 - topChamfer, L_stem + H_body));
  lathePts.push(new THREE.Vector2(0, L_stem + H_body));

  const bodyGeom = track(new THREE.LatheGeometry(lathePts, 48));
  bodyGeom.rotateX(Math.PI / 2); // Lathe Y becomes +Z
  let body = new Brush(bodyGeom);
  body.updateMatrixWorld();

  // 2. Underside Bezel Clearance Recess (leaves outer rim wall >= 3.0mm and inner stem boss intact)
  const rimWall = 3.2;
  const recessOuterR = Math.max(R_collar + 2.5, R_knob - rimWall);
  const recessDepth = Math.max(2.0, H_body - 8.0);
  if (recessOuterR > R_collar + 1.5 && recessDepth > 2.5) {
    const recessGeom = track(new THREE.CylinderGeometry(recessOuterR, recessOuterR, recessDepth + 2.0, 36));
    recessGeom.rotateX(Math.PI / 2);
    recessGeom.translate(0, 0, L_stem + recessDepth / 2 - 1.0);
    const recessBrush = new Brush(recessGeom);
    recessBrush.updateMatrixWorld();
    body = evaluator.evaluate(body, recessBrush, SUBTRACTION);
    body.updateMatrixWorld();
  }

  // 3. Reinforced Stem Collar (from z = 0 up into solid knob core at L_stem + H_body - 3.0)
  const collarTopZ = L_stem + H_body - 3.0;
  const collarGeom = track(new THREE.CylinderGeometry(R_collar, R_collar, collarTopZ, 32));
  collarGeom.rotateX(Math.PI / 2);
  collarGeom.translate(0, 0, collarTopZ / 2);
  const collarBrush = new Brush(collarGeom);
  collarBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, collarBrush, ADDITION);
  body.updateMatrixWorld();

  // 4. Ergonomic Raised Pointer Grip Bar across the top face (oriented along Y axis, pointing +Y)
  const barLength = Math.max(16, (R_knob - topChamfer) * 1.85);
  const barShape = createRoundedRectShape(W_bar, barLength, Math.min(W_bar * 0.35, 3.0));
  const barOverlap = 2.5;
  const barGeom = track(
    new THREE.ExtrudeGeometry(barShape, {
      depth: H_bar + barOverlap,
      bevelEnabled: true,
      bevelThickness: 1.0,
      bevelSize: 0.8,
      bevelSegments: 2,
      curveSegments: 12,
    })
  );
  barGeom.translate(0, 0, L_stem + H_body - barOverlap);
  const barBrush = new Brush(barGeom);
  barBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, barBrush, ADDITION);
  body.updateMatrixWorld();

  // 5. Pointer Indicator Notch at +Y tip of grip bar (visual alignment cue)
  const notchWidth = 2.4;
  const notchGeom = track(new THREE.BoxGeometry(notchWidth, 7.0, H_bar + 4.0));
  notchGeom.translate(0, barLength / 2 - 1.5, L_stem + H_body + H_bar / 2 + 1.0);
  const notchBrush = new Brush(notchGeom);
  notchBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, notchBrush, SUBTRACTION);
  body.updateMatrixWorld();

  // 6. Precision D-Shaft Bore Subtraction from z = -2.0 up to D_bore
  const safeFlatOffset = Math.max(0.2, (D_shaft / 2) - Math.min(dFlatDepth, D_shaft * 0.42));
  const borePts = generateBore2D('d-shaft', D_shaft, safeFlatOffset, printer_compensation, 28);
  const boreShape = new THREE.Shape(borePts);
  const boreExtrudeLen = D_bore + 2.0;
  const boreGeom = track(
    new THREE.ExtrudeGeometry(boreShape, {
      depth: boreExtrudeLen,
      bevelEnabled: false,
      curveSegments: 16,
    })
  );
  boreGeom.translate(0, 0, -2.0);
  const boreBrush = new Brush(boreGeom);
  boreBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, boreBrush, SUBTRACTION);
  body.updateMatrixWorld();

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
  const estimatedPrintWeightGrams = estimateWeightGrams(volume, 0.35);

  return {
    geometry,
    dimensions,
    triangles: (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3,
    vertices: geometry.attributes.position.count,
    estimatedPrintWeightGrams,
  };
}
