import * as THREE from 'three';
import { Evaluator, Brush, ADDITION, SUBTRACTION } from 'three-bvh-csg';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RackTrackStopClipParams, GeneratedMeshResult } from './types';
import { computeMeshVolume, estimateWeightGrams } from '../utils/meshMath';
import { createRoundedRectShape } from '../utils/filletMath';

/**
 * Generates a Dishwasher Upper Rack Slide Rail Track Stop Clip
 * (Whirlpool / KitchenAid / Maytag WPW10508950 / W10508950 compatible)
 * using defensive CSG:
 * - Rounded outer U-channel clip body with reinforced solid end-stop bumper
 * - Precision internal rail track channel with printer clearance
 * - Dual snap-lock internal detent ribs for positive retention on the steel slide rail
 * - Top tactile thumb-release grip ribs
 */
export function generateRackTrackStopClip(params: RackTrackStopClipParams): GeneratedMeshResult {
  const {
    clipLength = 56.5,
    clipWidth = 14.5,
    clipHeight = 15.5,
    railSlotWidth = 6.2,
    railSlotDepth = 10.5,
    stopEndThickness = 8.0,
    detentBumpSize = 1.1,
    cornerRadius = 2.0,
    printer_compensation = 0.15,
  } = params;

  const L = Math.max(32, clipLength);
  const W = Math.max(9.5, clipWidth);
  const H = Math.max(10.0, clipHeight);
  const slotW = Math.max(3.0, Math.min(W - 3.6, railSlotWidth + printer_compensation));
  const slotD = Math.max(5.0, Math.min(H - 2.8, railSlotDepth + printer_compensation));
  const stopT = Math.max(4.0, Math.min(L * 0.4, stopEndThickness));
  const detent = Math.max(0.4, Math.min(slotW * 0.3, detentBumpSize));
  const rCorner = Math.max(0.5, Math.min(cornerRadius, W * 0.35, L * 0.15));

  const evaluator = new Evaluator();
  evaluator.useGroups = false;

  const disposables: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    disposables.push(g);
    return g;
  };

  // 1. Rounded Outer Housing Body (Z from 0 to H)
  const bodyShape = createRoundedRectShape(L, W, rCorner);
  const bodyGeom = track(
    new THREE.ExtrudeGeometry(bodyShape, {
      depth: H,
      bevelEnabled: false,
      curveSegments: 12,
    })
  );
  let body = new Brush(bodyGeom);
  body.updateMatrixWorld();

  // 2. Subtract Open-Bottom U-Channel Track Slot (leaves solid end bumper at +X of thickness stopT)
  const slotLen = L - stopT;
  const overshootX = 2.5;
  const overshootZ = 2.5;
  const slotGeom = track(new THREE.BoxGeometry(slotLen + overshootX, slotW, slotD + overshootZ));
  // X spans from -L/2 - overshootX to L/2 - stopT
  slotGeom.translate((-L / 2 - overshootX + (L / 2 - stopT)) / 2, 0, (slotD - overshootZ) / 2);
  const slotBrush = new Brush(slotGeom);
  slotBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, slotBrush, SUBTRACTION);
  body.updateMatrixWorld();

  // 3. Add Internal Snap-Lock Retention Detent Ribs near open entry (-X)
  // Positioned along the inner walls of the U-channel, overlapping outer walls by 1.5mm
  const detentX = -L / 2 + 8.5;
  const detentLen = 5.5;
  const detentZ = 2.5;
  const detentH = 3.2;
  const wallEmbed = 1.5;

  for (const side of [-1, 1]) {
    const ribGeom = track(new THREE.BoxGeometry(detentLen, detent + wallEmbed, detentH));
    ribGeom.translate(detentX, side * (slotW / 2 - detent / 2 + wallEmbed / 2), detentZ);
    const ribBrush = new Brush(ribGeom);
    ribBrush.updateMatrixWorld();
    body = evaluator.evaluate(body, ribBrush, ADDITION);
    body.updateMatrixWorld();
  }

  // 4. Add Top Tactile Grip Ribs + Reinforced Stop End Cap Ridge (+X)
  const numRibs = 3;
  const ribStartX = -L / 2 + 6.0;
  for (let i = 0; i < numRibs; i++) {
    const ribGeom = track(new THREE.BoxGeometry(2.4, W * 0.72, 2.2));
    ribGeom.translate(ribStartX + i * 5.0, 0, H + 0.3);
    const ribBrush = new Brush(ribGeom);
    ribBrush.updateMatrixWorld();
    body = evaluator.evaluate(body, ribBrush, ADDITION);
    body.updateMatrixWorld();
  }

  // 5. Subtract Side Flexure Relief Slots on the entry wings so clip snaps cleanly over steel rail
  const flexCutLen = Math.max(8.0, slotLen * 0.32);
  const flexCutGeom = track(new THREE.BoxGeometry(flexCutLen + 2.0, W + 4.0, 2.2));
  flexCutGeom.translate(-L / 2 + flexCutLen / 2 - 1.0, 0, slotD - 1.2);
  const flexCutBrush = new Brush(flexCutGeom);
  flexCutBrush.updateMatrixWorld();
  body = evaluator.evaluate(body, flexCutBrush, SUBTRACTION);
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
  const estimatedPrintWeightGrams = estimateWeightGrams(volume, 0.5);

  return {
    geometry,
    dimensions,
    triangles: (geometry.index ? geometry.index.count : geometry.attributes.position.count) / 3,
    vertices: geometry.attributes.position.count,
    estimatedPrintWeightGrams,
  };
}
