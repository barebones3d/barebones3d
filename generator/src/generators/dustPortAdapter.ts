import * as THREE from 'three';
import { DustPortAdapterParams, GeneratedMeshResult } from './types';
import { computeMeshVolume, estimateWeightGrams } from '../utils/meshMath';

/**
 * Generates a Parametric Stepped Shop-Vac & Power Tool Dust Port Adapter
 * (e.g. Bosch VAC002 35mm metric to 1-1/4" & 1-1/2" vac hose)
 * using Pattern A Mathematical Coaxial Lofting:
 * - Zero CSG errors, guaranteed 2-manifold closed genus-1 solid (chi = 0)
 * - Friction press-fit taper on both tool and vacuum sleeves
 * - Central reinforcement stop collar flange
 * - Chamfered lead-in entry rims on both ends
 */
export function generateDustPortAdapter(params: DustPortAdapterParams): GeneratedMeshResult {
  const {
    port1InnerDia = 30.0,
    port1OuterDia = 35.0,
    port2InnerDia = 31.75,
    port2OuterDia = 38.1,
    port1Length = 40.0,
    port2Length = 42.0,
    transitionLength = 20.0,
    taperAngleDeg = 1.2,
    flangeOuterExtra = 4.5,
    printer_compensation = 0.15,
  } = params;

  const minWall = 1.8;

  const r1InBase = Math.max(8.0, (port1InnerDia + printer_compensation) / 2);
  const r1OutBase = Math.max(r1InBase + minWall, (port1OuterDia - printer_compensation * 0.5) / 2);

  const r2InBase = Math.max(8.0, (port2InnerDia + printer_compensation) / 2);
  const r2OutBase = Math.max(r2InBase + minWall, (port2OuterDia - printer_compensation * 0.5) / 2);

  const L1 = Math.max(15.0, port1Length);
  const Lt = Math.max(8.0, transitionLength);
  const L2 = Math.max(15.0, port2Length);
  const totalL = L1 + Lt + L2;

  const taperSlope = Math.tan(THREE.MathUtils.degToRad(Math.max(0, Math.min(3.5, taperAngleDeg))));
  const flangeR = Math.max(r1OutBase, r2OutBase) + Math.max(2.0, flangeOuterExtra);

  // Build axial profile rings along Z from 0 to totalL
  // Each station: { z, rIn, rOut }
  interface Station {
    z: number;
    rIn: number;
    rOut: number;
  }

  const stations: Station[] = [];
  const leadChamfer = 0.8;
  const collarWidth = Math.min(Lt * 0.35, 5.0);

  // Port 1 (z = 0 to L1): slight outward taper from tip (z=0) toward collar (z=L1)
  const r1OutTip = Math.max(r1InBase + minWall, r1OutBase - L1 * taperSlope * 0.5);
  const r1OutCollar = r1OutBase + L1 * taperSlope * 0.5;
  stations.push({ z: 0, rIn: r1InBase + leadChamfer * 0.5, rOut: Math.max(r1InBase + minWall, r1OutTip - leadChamfer) });
  stations.push({ z: leadChamfer, rIn: r1InBase, rOut: r1OutTip });
  stations.push({ z: L1 * 0.5, rIn: r1InBase, rOut: (r1OutTip + r1OutCollar) * 0.5 });
  stations.push({ z: L1, rIn: r1InBase, rOut: r1OutCollar });

  // Center Stop Flange + Smooth Transition Cone (z = L1 to L1 + Lt)
  const zCollarStart = L1 + 1.5;
  const zCollarEnd = L1 + 1.5 + collarWidth;
  const rMidIn = (r1InBase + r2InBase) * 0.5;
  stations.push({ z: zCollarStart, rIn: r1InBase + (r2InBase - r1InBase) * 0.15, rOut: flangeR });
  stations.push({ z: zCollarEnd, rIn: rMidIn, rOut: flangeR });

  const r2OutCollar = r2OutBase + L2 * taperSlope * 0.5;
  const r2OutTip = Math.max(r2InBase + minWall, r2OutBase - L2 * taperSlope * 0.5);

  const transSteps = 4;
  const transStartZ = zCollarEnd;
  const transEndZ = L1 + Lt;
  for (let i = 1; i <= transSteps; i++) {
    const t = i / transSteps;
    const z = transStartZ + (transEndZ - transStartZ) * t;
    const smoothT = t * t * (3 - 2 * t);
    const rIn = rMidIn + (r2InBase - rMidIn) * smoothT;
    const rOutStart = Math.max(r2OutCollar, r1OutCollar);
    const rOut = rOutStart + (r2OutCollar - rOutStart) * smoothT;
    stations.push({ z, rIn, rOut: Math.max(rIn + minWall, rOut) });
  }

  // Port 2 (z = L1 + Lt to totalL): tapers toward tip (z=totalL)
  stations.push({ z: L1 + Lt + L2 * 0.5, rIn: r2InBase, rOut: (r2OutCollar + r2OutTip) * 0.5 });
  stations.push({ z: totalL - leadChamfer, rIn: r2InBase, rOut: r2OutTip });
  stations.push({ z: totalL, rIn: r2InBase + leadChamfer * 0.5, rOut: Math.max(r2InBase + minWall, r2OutTip - leadChamfer) });

  const numSegs = 48;
  const positions: number[] = [];
  const indices: number[] = [];

  const addQuad = (a: number, b: number, c: number, d: number) => {
    indices.push(a, b, c);
    indices.push(a, c, d);
  };

  // Emit outer rings (0..stations.length-1) and inner rings (stations.length..2*stations.length-1)
  const outerRingStart: number[] = [];
  const innerRingStart: number[] = [];

  for (const st of stations) {
    outerRingStart.push(positions.length / 3);
    for (let i = 0; i < numSegs; i++) {
      const a = (i / numSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * st.rOut, Math.sin(a) * st.rOut, st.z);
    }
  }

  for (const st of stations) {
    innerRingStart.push(positions.length / 3);
    for (let i = 0; i < numSegs; i++) {
      const a = (i / numSegs) * Math.PI * 2;
      positions.push(Math.cos(a) * st.rIn, Math.sin(a) * st.rIn, st.z);
    }
  }

  // Outer wall quads (CCW looking from outside)
  for (let s = 0; s < stations.length - 1; s++) {
    const r0 = outerRingStart[s];
    const r1 = outerRingStart[s + 1];
    for (let i = 0; i < numSegs; i++) {
      const next = (i + 1) % numSegs;
      addQuad(r0 + i, r0 + next, r1 + next, r1 + i);
    }
  }

  // Inner bore wall quads (facing inward toward Z axis)
  for (let s = 0; s < stations.length - 1; s++) {
    const r0 = innerRingStart[s];
    const r1 = innerRingStart[s + 1];
    for (let i = 0; i < numSegs; i++) {
      const next = (i + 1) % numSegs;
      addQuad(r0 + i, r1 + i, r1 + next, r0 + next);
    }
  }

  // Bottom annular cap at z = 0 (normal -Z)
  {
    const o0 = outerRingStart[0];
    const i0 = innerRingStart[0];
    for (let i = 0; i < numSegs; i++) {
      const next = (i + 1) % numSegs;
      addQuad(o0 + next, o0 + i, i0 + i, i0 + next);
    }
  }

  // Top annular cap at z = totalL (normal +Z)
  {
    const last = stations.length - 1;
    const oTop = outerRingStart[last];
    const iTop = innerRingStart[last];
    for (let i = 0; i < numSegs; i++) {
      const next = (i + 1) % numSegs;
      addQuad(oTop + i, oTop + next, iTop + next, iTop + i);
    }
  }

  const rawGeom = new THREE.BufferGeometry();
  rawGeom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  rawGeom.setIndex(indices);
  rawGeom.computeVertexNormals();
  rawGeom.computeBoundingBox();

  const bbox = rawGeom.boundingBox || new THREE.Box3();
  const dimensions = {
    x: Number((bbox.max.x - bbox.min.x).toFixed(2)),
    y: Number((bbox.max.y - bbox.min.y).toFixed(2)),
    z: Number((bbox.max.z - bbox.min.z).toFixed(2)),
  };

  const volume = computeMeshVolume(rawGeom);
  const estimatedPrintWeightGrams = estimateWeightGrams(volume, 0.35);

  return {
    geometry: rawGeom,
    dimensions,
    triangles: indices.length / 3,
    vertices: positions.length / 3,
    estimatedPrintWeightGrams,
  };
}
