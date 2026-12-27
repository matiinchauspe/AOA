# The village draws with PixiJS v8 on WebGL

The village moves from Canvas 2D to PixiJS v8 on its WebGL renderer (not WebGPU). The map was GPU-fill bound at DPR 2 (about 42 fps of 120): its full-screen blended passes cost more than its JS did. Pixi replaces them with cheap equivalents, such as a container tint for night, and adds light, shadows and particles. The model, camera, layout and hit-testing stay renderer-independent.

## Considered Options

- **Phaser 4**: rejected because it owns the loop and the scenes.
- **three.js**: rejected because it is a 3D engine for a 2D vector map.
- **Raw WebGL2**: rejected because it means writing our own tessellator.
- **Canvas 2D in a worker**: rejected because it brings no visual gain.

## Consequences

- The port runs in two stages. First Pixi looks identical to Canvas, behind `?engine=pixi`, with screenshot parity painter by painter. Then Canvas is deleted and the new effects are added.
- `@xterm/addon-webgl` stays out: it would compete with Pixi for WebGL contexts and it leaks its context on dispose.
