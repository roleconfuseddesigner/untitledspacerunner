# Decision log

Newest last. Each entry says what was chosen and why.

## Set by the owner in the Stage 1 brief
- **Stack:** Three.js, TypeScript and Vite. The engine choice is reviewed in
  Stage 3.
- **Graphics:** WebGPU, falling back to WebGL2, with a URL option to force
  WebGL2.
- **Controls:** build both Flick and Drag, then compare them by playing.
- **Structure:** game rules stay separate from graphics, with a fixed timestep
  and seeded randomness.
- **Hosting:** GitHub Pages.

## Step 0
- **Reference images are stored in `reference/`** with descriptive names and
  are not used by the game. They guide Stage 4.

## Waiting for approval
- The Stage 1 plan.
- How Stage 1 reaches the live site (which branch GitHub Pages publishes).
