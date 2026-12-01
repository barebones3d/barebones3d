---
trigger: glob
globs: "generator/src/**"
---

# Barebones 3D Computational Geometry & Mesh Rules

1. **Dual-Architecture Engine**:
   - **Pattern A (Math Lofting, NO CSG)**: Gears, pulleys, shafts, screws, nozzles. Winding: outer shell `(p00, p10, p11), (p00, p11, p01)`; internal bores `(b00, b01, b10), (b10, b01, b11)`. Always use `triangulateCap()` from `../utils/meshMath` (never raw `THREE.ShapeUtils.triangulateShape`) and decouple planar cap vertices for crisp normals.
   - **Pattern B (Defensive CSG via `three-bvh-csg`)**: Prismatic brackets/housings. Cutters must overshoot boundaries by `>= 2.0mm` (never coplanar). Dispose all intermediate brushes/geometries.
2. **Filleting (`src/utils/filletMath.ts`) — NEVER naive 3D CSG bevels**:
   - Method 1: `createFilletedLProfile`, `createRoundedRectShape` (clamp inner fillets to `0.85 * min_wall`).
   - Method 2: Oversized cylindrical/conical lead-in chamfer cutters (`0.5–1.0mm` 45° entry cones).
   - Method 3: `createInternalFilletWedge(radius, length)` via boolean `ADDITION`.
   - Method 4: `createOversizedCornerCutter(radius, height, margin=2.0)` via boolean `SUBTRACTION`.
3. **Gears & Tolerances**:
   - Involute gears (`computeInvoluteGear2D`) must have multi-sample root fillets; herringbone gears use odd slice counts (apex at `z = 0`).
   - Printer compensation (`printer_compensation`, default `0.15mm`): expand internal bores `(D + comp)/2`, contract external shafts `(D - comp)/2`.
4. **Polygon Budget & Shading**:
   - Main bores: 28–32 segs; screw holes: 16–24 segs; fillet arcs: 12–16 segs (never 64+ in CSG).
   - Always finish with `toCreasedNormals(rawGeometry, THREE.MathUtils.degToRad(32))`.
