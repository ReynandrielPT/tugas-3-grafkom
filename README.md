# Kepler Orbit Simulator (Three.js)

Interactive, browser-based two-body Keplerian orbit simulation with a polished control panel. Adjust masses and orbital elements and see the orbit and motion update in real time. Supports loading a Blender-exported GLB for the planet model.

## Features

- Three.js scene with OrbitControls and nice space styling
- Keplerian motion (closed-form solution) using SI units internally
- Editable elements: a, e, i, Ω, ω, M₀
- Editable masses: central body (star) M and planet m (affects μ and period)
- Play / Pause / Stop and a speed slider (1 → 1e6 sim seconds per real second)
- Orbit path line with toggle
- Planet radius control (scales GLB or fallback sphere)
- Load a Blender model at `assets/models/planet.glb` (GLB/GLTF)

## Project structure

- `index.html` — page layout with canvas and control panel; loads Three.js from CDN
- `styles.css` — UI and layout styling
- `src/orbit.js` — orbital mechanics helpers (Kepler solver, transforms, path generation)
- `src/main.js` — app wiring: scene, UI events, animation loop, GLB loading
- `assets/models/` — place your `planet.glb` here (optional)

## Run locally

Because models and modules are loaded via HTTP, use a local server (don't open index.html directly).

Option 1: VS Code Live Server extension (recommended)

- Right-click `index.html` → "Open with Live Server"

Option 2: Node http-server

```powershell
npm i -g http-server ; http-server -p 5173
```

Then open http://localhost:5173 in your browser.

## Using Blender models

1. Export your planet as GLB (File → Export → glTF 2.0 → Format: GLB Binary)
2. Copy it to `assets/models/planet.glb`
3. The app will auto-load it; radius control scales the model

Tip: Keep the model roughly unit-sized; scaling is applied at runtime.

## Controls overview

- Mass M (kg): central star mass
- Mass m (kg): orbiting body mass
- Radius (km): visual radius of planet (scales model)
- a (km): semi-major axis
- e: eccentricity (0..0.95)
- i, Ω, ω, M₀ (deg): standard orbital elements
- Speed: simulation time multiplier
- Play / Pause / Stop: control the animation; Stop resets to t=0

## Notes

- Units: Inputs are km for distance-oriented parameters and kg for masses; physics uses SI (m, kg, s) internally. Scene distances are scaled (1 scene unit = 1e9 m) for visibility.
- Kepler solver uses Newton's method; stable for e < ~0.95.
- For highly eccentric orbits, consider decreasing speed to avoid visual skipping.

## License

MIT
