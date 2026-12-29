# Browser games: three.js and Phaser

Seen on 2026-12-29: three 0.188.0, Phaser 4.3.0. Read `node_modules/<name>/package.json` for the version in use.

## Both
- Use a bundler or an import map. Relative addresses, so the build also works in a subfolder.
- HUD in DOM over the canvas, unless pixel art asks for it inside. Keep it under about 20 to 25% of the screen and the centre free.
- The first screen is the game or its start screen, not a landing page.
- Hooks from the start (see `verify.md`): `window.__ready`, `render_game_to_text`, `advanceTime`, `?seed=1&scene=boss`.
- Resume the `AudioContext` in a click or key handler. iOS suspends it again when the page returns.
- Resize: update the renderer, the camera aspect and the HUD; clamp `devicePixelRatio` to about 2 (ours).
- `play_game` turns other hosts off. Install libraries in the project instead of loading them from a CDN, or pass the host.

## three.js
- Never write for `three.min.js` r128. Addons are `three/addons/...`.
- `WebGLRenderer` is the safe default. `WebGPURenderer` comes from `three/webgpu` and TSL from `three/tsl`; call `await renderer.init()` or use `setAnimationLoop`. It falls back to WebGL 2 without a warning, and headless Chrome on Windows captures WebGPU as black: use `window: true` in `play_game`, or `forceWebGL: true` only for the picture, and check the real backend once in a window.
- Renamed: `Clock` to `Timer` (call `update()`), `PostProcessing` to `RenderPipeline`, `PCFSoftShadowMap` to `PCFShadowMap`, `outputEncoding` to `outputColorSpace`.
- Removed in r188: `SSAOPass`, `SAOPass`, `GTAOPass`, `SSRPass`, `TAARenderPass`, `Water2`, `Refractor`, `GammaCorrectionShader`. Ambient occlusion is now `ao()` or `ssao()` in TSL, only with `WebGPURenderer`.
- r188: `AmbientLight` and `HemisphereLight` now also reflect in PBR materials, and `LightProbe` no longer lights. Old light values will look different.
- Rapier for 3D physics. GLB for models.
- Instancing for repeated objects (ours). Log `renderer.info.render.calls` and `.triangles`. "About 100 draw calls" is a community rule, not an official limit.
- Dispose geometries, materials and textures on restart, or memory grows at each run (ours).
- Camera: test it against walls, inside narrow places and on both sides of a doorway. Cameras inside scenery were a common failure of generated games.
- Z-fighting, seen in OpenAI's own game: raise `near`, separate coplanar faces (ours).

## Phaser 4
The package brings its own notes in `node_modules/phaser/skills/`: read the one for the feature.
- `preFX`, `postFX` and pipelines are gone: `enableFilters()` and `filters.internal` or `.external`, WebGL only.
- `setTintFill` only logs an error: `setTint(c).setTintMode(Phaser.TintModes.FILL)`.
- `Math.TAU` is now 2π (it was π/2) and `PI2` is `undefined`, which gives silent NaN.
- `Geom.Point` became `Math.Vector2`; `setMask` only works in Canvas.
- A Render Texture stays empty without `rt.render()`.
- 4.3: camera lerp no longer depends on the frame rate, and Matter rest thresholds changed: retune old values.
- To step it by hand, `Game.step(time, delta)` and `headlessStep` exist. Stopping `game.loop` and calling `game.step(t += 1000 / 60, 1000 / 60)` in a loop is a way to write `advanceTime` (unverified).

## Size
Portals: Poki asks for at most 5 MB before play and 8 MB in total, and loses players after 10 s of loading. CrazyGames accepts 50 MB, 20 MB on phones.
