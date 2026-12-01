# barebones3d

Parametric 3D CAD generator (Three.js + `three-bvh-csg` in `generator/`) + Cloudflare Pages site (`site/`, Bare Bones 3D LLC).

## Commands
- `./scripts/agent-run.sh verify` — Run `npm run typecheck`, `npm test`, and `npm run build`
- `./scripts/agent-run.sh test` — Run `npm test` + `npm run test:generator`
- `./scripts/agent-run.sh build` — Build generator, sync to `site/generator/`, build guides
- `npm run deploy` — Build & deploy `site/` via Wrangler (`barebones3d` project)

## Invariants
- **Watertight 2-Manifold & <16ms**: Zero naked/non-manifold edges, positive signed volume, sub-16ms browser generation, `GeneratedMeshResult` metadata rounded to 2 decimals.
- **Geometry Patterns**: Use Pattern A (direct math lofting + `triangulateCap()`) for rotational/helical parts, or Pattern B (`three-bvh-csg` with oversized `+2.0mm` cutters & `toCreasedNormals(..., 32°)`) for prismatic parts.
- **No Naive 3D CSG Fillets**: Use the 4 helpers in `@generator/src/utils/filletMath.ts`.
- **No Native Browsing**: Delegate specs/research to `scripts/research.py` or `v-research`.

## Deeper Rules & SOP
- @.agents/rules/cad-geometry-standards.md
- @.agents/rules/cad-generator-workflow.md
- @.agents/skills/new-cad-generator/SKILL.md
