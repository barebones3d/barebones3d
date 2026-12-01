---
name: new-cad-generator
description: Step-by-step SOP to create, register, wire UI controls, test 2-manifold invariants, and deploy a new parametric CAD generator in barebones3d.
---

# New CAD Generator SOP

1. Choose **Pattern A** (rotational/helical math lofting) or **Pattern B** (defensive CSG) per `@.agents/rules/cad-geometry-standards.md`.
2. Add typed param interface + register `PRIMITIVE_CATALOG` entry (snake_case `id`, category, `isMathLofted`) in `generator/src/generators/types.ts`.
3. Implement `generate<PartName>(params): GeneratedMeshResult` in `generator/src/generators/<partName>.ts` with clamped defaults and `computeMeshVolume`/`estimateWeightGrams`; export in `generator/src/generators/index.ts`.
4. Wire controls in `ParameterSidebar.tsx`, presets in `PresetsBar.tsx`, and URL/default state in `App.tsx`.
5. Add min/default/max test cases in `generator/test_generators.ts` and run `./scripts/agent-run.sh verify`.
6. Run `./scripts/agent-run.sh build` and deploy via `npm run deploy`.
