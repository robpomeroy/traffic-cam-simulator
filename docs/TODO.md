# TODO — Deferred Follow-Up Items

Tracked backlog of deferred improvements from Phase 2c (`v0.3.2`) reviews (`findings/20261230-1628.md`). Remove entries as they land in follow-up PRs.

## High Priority

- [ ] **Blender emissive taillight / material-ID pass for heavy vehicles** *(from #1)*
  - Add an emissive taillight or material-ID render pass in `tools/sprite-baker/bake_vehicles.py` so dark-lens and burgundy vehicles get clean brake-light overlays without RGB-heuristic bleed onto red bodywork.
  - Regenerate and publish `brakeOverlaySrc` for `mercedes-sprinter`, `scania-hgv-lorry`, and `london-aec-bus` across `rear`, `rear-10`, and `rear-20` (and verify with `tests/fleetManifest.test.ts`).
- [ ] **Decompose `scripts/process-batch.mjs` & expand pipeline/client coverage** *(from #4, #11)*
  - Refactor `main()` (currently ~450 lines) into focused, independently testable helpers (`processBaseAngle`, `processYawAngles`, `mergeAndCommitFleet`, `pruneStaleBrakes`) with explicit inputs/outputs rather than shared mutable closure state.
  - Add `scripts/lib/**/*.mjs` to `vitest.config.ts` coverage `include`, and add unit/integration tests for `process-batch.mjs` and `bake.mjs`.
  - Add targeted tests for uncovered branches in `src/client/app.ts`, `src/client/compositorManager.ts`, and `src/engine/vehicles/catalog.ts` to lift global branch coverage comfortably above `88%` (currently `85.55%`) and consider per-file coverage floors.

## Polish & Optional Tuning

- [ ] **Re-encode `london-aec-bus` WebPs under tighter payload budget** *(from #13)*
  - Cap maximum sprite height (e.g., `fit: 'inside'`, `640×960`) or tune WebP quality (`quality: 84–88`, `effort: 6`) in `tools/sprite-baker/bake.mjs` to shrink `london-aec-bus` sprites (currently `60–85.5 KB` each, ~`438 KB` across 6 views) toward `45–50 KB` per view.
- [ ] **Fleet weight & crabbing cleanup** *(from #9)*
  - Decide whether to retire or lower `ukWeight` on the legacy single-angle `batch-2d` `uk-hgv-lorry` (`ukWeight: 12`) now that multi-yaw `scania-hgv-lorry` (`ukWeight: 14`) is live, and optionally lower classic `london-aec-bus` (`ukWeight: 8`, ~`2.3%`) to `4` (~`1.1%`).
- [ ] **Separate `stripNormalMapsIds` from `clearNormalsIds` in `tools/sprite-baker/bake_vehicles.py`** *(from #10)*
  - Avoid unconditionally unlinking `BSDF_PRINCIPLED` `Normal` maps when only custom split normals need clearing.
- [ ] **Optional Blender paint-mask pass on neutral CC-BY cars** *(from Phase 2c)*
  - Evaluate whether a Blender material-ID paint-mask pass enables clean `allowRecolor: true` UK paint palettes on neutral existing models (e.g. `toyota-yaris`, `kia-sportage`, `volvo-xc60`) with zero bleed onto glass, grilles, or headlights.
- [ ] **Modern double-decker bus replacement** *(optional)*
  - If a clean, finished CC0/CC-BY modern UK double-decker bus `.glb` (e.g. Enviro400 / New Routemaster, not a WIP blockout) becomes available, bake it at `0° / 10° / 20°` alongside or in place of the vintage AEC RT bus.
