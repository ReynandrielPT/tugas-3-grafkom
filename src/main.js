// Main app wiring Three.js + UI + Orbit dynamics
import { G, positionAtTime, orbitPeriod, generateOrbitPath } from "./orbit.js";

// Scale: convert meters to scene units (so 1e9 m -> 1 unit)
const METERS_PER_UNIT = 1e9;

export function initApp({ THREE, OrbitControls, GLTFLoader }) {
  // Canvas and renderer
  const canvas = document.getElementById("scene");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  resize();

  // Scene and camera
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x02040a, 0.015);
  const camera = new THREE.PerspectiveCamera(
    55,
    canvas.clientWidth / canvas.clientHeight,
    0.001,
    1e6
  );
  camera.position.set(0, 5, 14);
  scene.add(camera);

  // Controls
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;

  // Lights
  const ambient = new THREE.AmbientLight(0x88aaff, 0.2);
  scene.add(ambient);
  const sunLight = new THREE.PointLight(0xffffff, 4, 0, 2);
  sunLight.position.set(0, 0, 0);
  scene.add(sunLight);

  // Star (central body)
  const starGeom = new THREE.SphereGeometry(0.4, 32, 16);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffe6a5 });
  const star = new THREE.Mesh(starGeom, starMat);
  scene.add(star);

  // Planet placeholder (fallback)
  const planetGroup = new THREE.Group();
  scene.add(planetGroup);

  const planetSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 48, 24),
    new THREE.MeshStandardMaterial({
      color: 0x6db1ff,
      roughness: 0.7,
      metalness: 0.1,
    })
  );
  planetSphere.castShadow = false;
  planetSphere.receiveShadow = false;
  planetGroup.add(planetSphere);

  // Try load Blender GLB model
  const loader = new GLTFLoader();
  loader.load(
    "./assets/models/planet.glb",
    (gltf) => {
      const model = gltf.scene;
      model.traverse((o) => {
        if (o.isMesh) {
          o.castShadow = false;
          o.receiveShadow = false;
        }
      });
      model.visible = true;
      planetGroup.add(model);
      planetSphere.visible = false; // hide fallback
      currentModel = model;
      scalePlanetModel();
    },
    undefined,
    () => {
      /* keep fallback sphere */
    }
  );

  // Orbit path line
  let orbitLine = new THREE.Line(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({
      color: 0x3a86ff,
      transparent: true,
      opacity: 0.8,
    })
  );
  scene.add(orbitLine);

  // State
  const els = getElementsFromUI();
  let mu = G * (els.massCentral + els.massPlanet);
  let tSim = 0; // seconds
  let running = false;
  let speedFactor = sliderToSpeed(
    parseFloat(document.getElementById("speed").value)
  );
  let currentModel = null; // GLB

  // Setup UI events
  hookUI();
  rebuildOrbit();
  scalePlanetModel();

  // Animate
  let lastT = performance.now();
  renderer.setAnimationLoop(() => {
    const now = performance.now();
    const dt = (now - lastT) / 1000; // real seconds
    lastT = now;

    if (running) tSim += dt * speedFactor;

    // Update position
    const posM = positionAtTime(
      {
        aKm: els.aKm,
        e: els.e,
        iDeg: els.iDeg,
        OmegaDeg: els.OmegaDeg,
        omegaDeg: els.omegaDeg,
        M0Deg: els.M0Deg,
        mu,
      },
      tSim,
      0
    );

    planetGroup.position.set(
      posM.x / METERS_PER_UNIT,
      posM.y / METERS_PER_UNIT,
      posM.z / METERS_PER_UNIT
    );

    // Keep camera controls smooth
    controls.update();

    // Render
    renderer.setClearColor(0x050a18, 1);
    renderer.render(scene, camera);
  });

  // Helpers
  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h); // canvas CSS is handled by CSS; renderer size is pixels
  }
  window.addEventListener("resize", () => {
    resize();
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  });

  function sliderToSpeed(v) {
    // Map [0..6] -> [1, 10, 100, 1k, 10k, 100k, 1M]
    const idx = Math.round(v);
    return Math.pow(10, idx);
  }

  function updateSpeedOutput() {
    const out = document.getElementById("speedOut");
    const s = speedFactor;
    const units =
      s >= 1e6
        ? "1,000,000"
        : s >= 1e5
        ? "100,000"
        : s >= 1e4
        ? "10,000"
        : s >= 1e3
        ? "1,000"
        : s >= 1e2
        ? "100"
        : s >= 10
        ? "10"
        : "1";
    out.textContent = units;
  }

  function getElementsFromUI() {
    return {
      massCentral: parseFloat(document.getElementById("massCentral").value),
      massPlanet: parseFloat(document.getElementById("massPlanet").value),
      radiusKm: parseFloat(document.getElementById("radiusPlanet").value),
      aKm: parseFloat(document.getElementById("a").value),
      e: parseFloat(document.getElementById("e").value),
      iDeg: parseFloat(document.getElementById("i").value),
      OmegaDeg: parseFloat(document.getElementById("Omega").value),
      omegaDeg: parseFloat(document.getElementById("omega").value),
      M0Deg: parseFloat(document.getElementById("M0").value),
    };
  }

  function rebuildOrbit() {
    // Update mu and period
    mu = G * (els.massCentral + els.massPlanet);

    // Generate orbit path
    const pts = generateOrbitPath(
      {
        aKm: els.aKm,
        e: els.e,
        iDeg: els.iDeg,
        OmegaDeg: els.OmegaDeg,
        omegaDeg: els.omegaDeg,
        mu,
      },
      1024
    );

    // Convert to scene units
    for (let i = 0; i < pts.length; i++) pts[i] /= METERS_PER_UNIT;

    const geom = new THREE.BufferGeometry();
    geom.setAttribute("position", new THREE.BufferAttribute(pts, 3));
    geom.setDrawRange(0, pts.length / 3);
    orbitLine.geometry.dispose();
    orbitLine.geometry = geom;

    // Optionally fit camera to orbit a bit
    const aUnits = (els.aKm * 1000) / METERS_PER_UNIT;
    controls.maxDistance = aUnits * 10;
  }

  function scalePlanetModel() {
    const radiusUnits = (els.radiusKm * 1000) / METERS_PER_UNIT;
    const s = Math.max(radiusUnits, 0.02); // ensure visible
    planetSphere.scale.setScalar(s / 0.2); // base sphere radius 0.2
    if (currentModel) {
      // Try to normalize model size roughly: assume model comes at radius ~1
      currentModel.scale.setScalar(s);
    }
  }

  function hookUI() {
    // Buttons
    document.getElementById("btn-play").addEventListener("click", () => {
      running = true;
    });
    document.getElementById("btn-pause").addEventListener("click", () => {
      running = false;
    });
    document.getElementById("btn-stop").addEventListener("click", () => {
      running = false;
      tSim = 0;
    });

    // Speed
    const speedEl = document.getElementById("speed");
    speedEl.addEventListener("input", (e) => {
      speedFactor = sliderToSpeed(parseFloat(e.target.value));
      updateSpeedOutput();
    });
    updateSpeedOutput();

    // Show orbit
    document.getElementById("showOrbit").addEventListener("change", (e) => {
      orbitLine.visible = e.target.checked;
    });

    // Elements and masses
    const ids = [
      "massCentral",
      "massPlanet",
      "radiusPlanet",
      "a",
      "e",
      "i",
      "Omega",
      "omega",
      "M0",
    ];
    ids.forEach((id) => {
      document.getElementById(id).addEventListener("change", () => {
        Object.assign(els, getElementsFromUI());
        if (id === "radiusPlanet") scalePlanetModel();
        rebuildOrbit();
      });
    });
  }
}
