---
trigger: model_decision
description: Testing, build, sync, and Cloudflare Pages deployment rules for barebones3d CAD generators and site guides.
---

# Barebones 3D Verification & Deployment Rules

- **Headless 2-Manifold Verification (`generator/test_generators.ts`)**: Cover default, min-fillet, and max-fillet params with `validateMesh(..., isMathLofted)` enforcing Euler `V - E + F = 2 - 2g`, 0 open edges, 0 non-manifold edges, 0 flipped winding edges, `V > 0`, and valid STL export (`>= 84` bytes).
- **Site Sync**: After `npm run build:generator`, run `npm run sync:site` to update `site/generator/` and `site/generator.html`. Reflect `PRIMITIVE_CATALOG.length` dynamically in `Header.tsx`.
- **Deploy**: `CLOUDFLARE_ACCOUNT_ID=c7f49bafead82d5c6d15477b5cdeb10e npx wrangler pages deploy site --project-name barebones3d --branch main` and push with `gh auth switch --user barebones3d`.
