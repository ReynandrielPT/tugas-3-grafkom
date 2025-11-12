import { G, positionAtTime, orbitPeriod, generateOrbitPath } from "./orbit.js";

const METERS_PER_UNIT = 1e9;

export function initApp({ THREE, OrbitControls, GLTFLoader }) {
  const OBLIQUITY_DEG = 66.56;
  const AXIS_AZIMUTH_DEG = 0;
  const canvas = document.getElementById("scene");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
  });
  renderer.physicallyCorrectLights = false;
  const MAX_PR = 1.0;
  let basePixelRatio = Math.min(window.devicePixelRatio || 1, MAX_PR);
  let pixelRatioScale = 1.0;
  function applyPixelRatio() {
    renderer.setPixelRatio(Math.max(0.5, basePixelRatio * pixelRatioScale));
  }
  applyPixelRatio();
  resize();

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x02040a, 0.001);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const camera = new THREE.PerspectiveCamera(
    55,
    canvas.clientWidth / canvas.clientHeight,
    0.001,
    1e6
  );
  camera.position.set(0, 5, 14);
  scene.add(camera);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = false;
  controls.dampingFactor = 0.05;
  controls.rotateSpeed = 0.5;
  controls.zoomSpeed = 0.8;
  controls.panSpeed = 0.8;

  const ambient = new THREE.AmbientLight(0xffffff, 0.2);
  scene.add(ambient);
  const sunLight = new THREE.DirectionalLight(0xffffff, 1.2);
  sunLight.position.set(0, 0, 5);
  sunLight.castShadow = false;
  scene.add(sunLight);

  (async () => {
    const pmrem = new THREE.PMREMGenerator(renderer);
    pmrem.compileEquirectangularShader();
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.0;
    try {
      const { RGBELoader } = await import(
        "https://unpkg.com/three@0.153.0/examples/jsm/loaders/RGBELoader.js"
      );
      const hdr = await new RGBELoader().loadAsync(
        "./HDR_refined_galactic_plane_and_nebulae_2.hdr"
      );
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const envTex = pmrem.fromEquirectangular(hdr).texture;
      scene.environment = envTex;
      scene.background = envTex;
    } catch (e) {
      try {
        const tex = await new THREE.TextureLoader().loadAsync(
          "./vecteezy_abstract-background-modern-technology-banner-digital_7210111.jpg"
        );
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.mapping = THREE.EquirectangularReflectionMapping;
        const envTex = pmrem.fromEquirectangular(tex).texture;
        scene.environment = envTex;
        scene.background = tex;
      } catch (e2) {}
    }
  })();

  const systemGroup = new THREE.Group();
  scene.add(systemGroup);
  systemGroup.rotation.x = -Math.PI / 2;

  const starGroup = new THREE.Group();
  systemGroup.add(starGroup);
  const starGeom = new THREE.SphereGeometry(0.4, 32, 16);
  const starMat = new THREE.MeshBasicMaterial({ color: 0xffe6a5 });
  const star = new THREE.Mesh(starGeom, starMat);
  star.name = "StarPlaceholder";
  starGroup.add(star);
  starGroup.add(sunLight);

  const planetGroup = new THREE.Group();
  systemGroup.add(planetGroup);
  const planetSpinTilt = new THREE.Group();
  const planetSpin = new THREE.Group();
  planetSpinTilt.add(planetSpin);
  planetGroup.add(planetSpinTilt);
  if (sunLight && sunLight.isDirectionalLight) {
    sunLight.target = planetGroup;
  }
  function applyAxialTilt() {
    const ob = THREE.MathUtils.degToRad(OBLIQUITY_DEG);
    const az = THREE.MathUtils.degToRad(AXIS_AZIMUTH_DEG);
    const q = new THREE.Quaternion();
    const qY = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      az
    );
    const qX = new THREE.Quaternion().setFromAxisAngle(
      new THREE.Vector3(1, 0, 0),
      ob
    );
    q.multiply(qY).multiply(qX);
    planetSpinTilt.quaternion.copy(q);
  }

  const planetSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.2, 48, 24),
    new THREE.MeshStandardMaterial({
      color: 0x6db1ff,
      roughness: 0.65,
      metalness: 0.0,
      emissive: 0x0b0b0b,
      emissiveIntensity: 0.1,
      envMapIntensity: 1.0,
    })
  );
  planetSphere.castShadow = false;
  planetSphere.receiveShadow = false;
  planetSpin.add(planetSphere);

  // Day-side spotlight: attached to Earth, positioned on Sun-facing side and aimed at Earth center
  const dayLight = new THREE.SpotLight(
    0xffffff,
    3.0, // brighter day side
    0,
    Math.PI * 0.9, // very wide initial cone (still clamped per-frame)
    0.8, // softer edge for wider feel
    1.2
  );
  dayLight.castShadow = false;
  planetGroup.add(dayLight);
  const dayLightTarget = new THREE.Object3D();
  scene.add(dayLightTarget);
  dayLight.target = dayLightTarget;

  // GLTF loader and helpers (same sequential-candidate method as test/site)
  const loader = new GLTFLoader();
  let currentSunModel = null;
  let sunBaseMaxDim = null; // base bounding-box max dimension at scale 1

  function centerToOrigin(object) {
    // Center model to local origin so orbit transform is correct
    // Ensure matrices are up to date before measuring
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object);
    const centerWorld = box.getCenter(new THREE.Vector3());
    // Convert the world-space center to the object's local space before offsetting
    const centerLocal = object.worldToLocal(centerWorld.clone());
    object.position.sub(centerLocal);
  }

  // Re-center helper that you can call after scale changes
  function recenterAfterTransform(object) {
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object);
    const centerWorld = box.getCenter(new THREE.Vector3());
    const centerLocal = object.worldToLocal(centerWorld.clone());
    object.position.sub(centerLocal);
  }

  // Recenter an object while temporarily detaching it from its tilted/spun parents
  // to avoid parent rotations influencing the computed center.
  function recenterIndependently(object) {
    const parent = object.parent;
    if (!parent) {
      recenterAfterTransform(object);
      return;
    }
    parent.remove(object);
    scene.add(object);
    object.updateWorldMatrix(true, true);
    const box = new THREE.Box3().setFromObject(object);
    const center = box.getCenter(new THREE.Vector3());
    object.position.sub(center);
    object.updateWorldMatrix(true, true);
    scene.remove(object);
    parent.add(object);
  }

  // Bake the pivot to the true geometric center by translating mesh geometries.
  function bakePivotAtCenter(root) {
    root.updateWorldMatrix(true, true);
    // Compute world-space center of the full hierarchy
    const box = new THREE.Box3().setFromObject(root);
    const centerWorld = box.getCenter(new THREE.Vector3());
    // Translate each mesh's geometry so that the global center moves to local origin
    root.traverse((o) => {
      if (o.isMesh && o.geometry) {
        // Clone geometry to avoid mutating shared buffers
        o.geometry = o.geometry.clone();
        const centerInMeshLocal = o.worldToLocal(centerWorld.clone());
        o.geometry.translate(
          -centerInMeshLocal.x,
          -centerInMeshLocal.y,
          -centerInMeshLocal.z
        );
        // Keep existing mesh.position/rotation/scale; geometry shift compensates globally
      }
    });
    // Ensure root stays at origin relative to its parent
    root.position.set(0, 0, 0);
    root.updateWorldMatrix(true, true);
  }

  function tryLoadFirst(urls, onProgress) {
    return new Promise((resolve, reject) => {
      let i = 0;
      const next = () => {
        if (i >= urls.length) return reject(new Error("No candidate found"));
        const url = urls[i++];
        loader.load(
          url,
          (gltf) => resolve({ url, gltf }),
          onProgress,
          () => next()
        );
      };
      next();
    });
  }

  // Load Sun GLTF (load-first like test/site): try candidates under assets
  (async () => {
    const sunCandidates = [
      "assets/models/sun/scene.gltf",
      "assets/models/sun/Sun.gltf",
      "assets/models/sun/sun.gltf",
    ];
    try {
      const { gltf } = await tryLoadFirst(sunCandidates);
      const sunModel = gltf.scene || gltf.scenes?.[0];
      if (sunModel) {
        sunModel.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            o.receiveShadow = false;
          }
        });
        centerToOrigin(sunModel);
        // Replace placeholder with loaded sun
        starGroup.clear();
        starGroup.add(sunModel);
        // Record base size at scale=1 and scale realistically per UI radius
        const box = new THREE.Box3().setFromObject(sunModel);
        const size = box.getSize(new THREE.Vector3());
        sunBaseMaxDim = Math.max(size.x, size.y, size.z) || 1;
        currentSunModel = sunModel;
        scaleSunModel();
        // Ensure camera framing still makes sense after adding/scaling the sun
        fitCameraToOrbit();
      }
    } catch (e) {}
  })();

  // Load Planet GLTF (sequential candidates like the test loader)
  (async () => {
    // Candidate paths (ordered). Removed leading ./ to avoid path resolution issues.
    const planetCandidates = [
      "assets/models/planet_earth/scene.gltf",
      "assets/models/planet_earth/scene.glb",
      "assets/models/planet_earth/model.gltf",
      "assets/models/planet_earth/model.glb",
      "assets/models/planet.gltf",
      "assets/models/planet.glb",
    ];
    try {
      const { gltf } = await tryLoadFirst(planetCandidates);
      const model = gltf.scene || gltf.scenes?.[0];
      if (model) {
        model.traverse((o) => {
          if (o.isMesh) {
            o.castShadow = false;
            o.receiveShadow = false;
            if (o.material && o.material.isMeshStandardMaterial) {
              o.material.roughness = Math.min(
                0.9,
                Math.max(0.3, o.material.roughness ?? 0.65)
              );
              o.material.metalness = 0.0;
              o.material.envMapIntensity = 1.0;
              o.material.emissive = new THREE.Color(0x0b0b0b);
              o.material.emissiveIntensity = 0.1;
              o.material.toneMapped = true; // use global tone mapping
              o.material.needsUpdate = true;
            }
            // keep default layers only
          }
        });
        // Bake pivot so spin happens around true center regardless of hierarchy
        bakePivotAtCenter(model);
        // Do not forcibly rotate the model; many GLTFs are already Y-up.
        // If your asset is Z-up, consider enabling a Z->Y rotation here.
        planetSpin.add(model);
        planetSphere.visible = false; // hide fallback
        currentModel = model;
        // Record base size at scale=1 then scale per radius
        const box = new THREE.Box3().setFromObject(model);
        const size = box.getSize(new THREE.Vector3());
        planetBaseMaxDim = Math.max(size.x, size.y, size.z) || 1;
        scaleSunModel();
        scalePlanetModel();
      }
    } catch {
      // keep fallback sphere
    }
  })();

  // Orbit path line
  let orbitLine = new THREE.LineLoop(
    new THREE.BufferGeometry(),
    new THREE.LineBasicMaterial({
      color: 0x3a86ff,
      transparent: true,
      opacity: 0.8,
    })
  );
  systemGroup.add(orbitLine);

  // State
  const els = getElementsFromUI();
  let mu = G * (els.massCentral + els.massPlanet);
  let tSim = 0; // seconds
  let running = false;
  let speedFactor = sliderToSpeed(
    parseFloat(document.getElementById("speed").value)
  );
  let currentModel = null; // GLB
  let planetBaseMaxDim = null; // base bounding-box max dimension at scale 1

  // Setup UI events
  hookUI();
  rebuildOrbit();
  fitCameraToOrbit();
  scaleSunModel();
  scalePlanetModel();
  applyAxialTilt();

  // Animate
  let lastT = performance.now();
  // Dynamic performance monitoring
  let frames = 0;
  let lastPerfT = performance.now();
  let envTextureRef = null; // will store environment map when loaded
  let envEnabled = true;
  // WASD camera movement state
  const keys = new Set();
  window.addEventListener("keydown", (e) => {
    keys.add(e.code);
  });
  window.addEventListener("keyup", (e) => {
    keys.delete(e.code);
  });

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

    // Simple heliocentric placement: Sun fixed at origin, planet at pos
    planetGroup.position.set(
      posM.x / METERS_PER_UNIT,
      posM.y / METERS_PER_UNIT,
      posM.z / METERS_PER_UNIT
    );
    starGroup.position.set(0, 0, 0);

    // Telemetry: distance and orbital speed
    const rMeters = Math.hypot(posM.x, posM.y, posM.z);
    const aMeters = els.aKm * 1000;
    const v = Math.sqrt(Math.max(0, mu * (2 / rMeters - 1 / aMeters))); // m/s
    const distOut = document.getElementById("orbDistOut");
    const velOut = document.getElementById("orbVelOut");
    if (distOut)
      distOut.textContent =
        (rMeters / 1000).toLocaleString("en-US", { maximumFractionDigits: 0 }) +
        " km";
    if (velOut) velOut.textContent = (v / 1000).toFixed(2) + " km/s";

    // Spin the planet about its axis with Earth's sidereal day
    const EARTH_SIDEREAL_DAY_SEC = 86164; // seconds
    const spinAngle =
      (tSim % EARTH_SIDEREAL_DAY_SEC) *
      ((2 * Math.PI) / EARTH_SIDEREAL_DAY_SEC);
    // Rotate around local Y axis after applying obliquity in parent (planetSpinTilt)
    planetSpin.rotation.y = spinAngle;

    // WASD free-move for camera (moves both camera and controls.target)
    updateCameraWASD(dt);

    // Update day-side spotlight so the lit hemisphere faces the Sun
    // Compute world positions
    const earthWorld = planetGroup.getWorldPosition(new THREE.Vector3());
    const sunWorld = starGroup.getWorldPosition(new THREE.Vector3());
    // Direction from Earth to Sun
    const dirES = new THREE.Vector3().subVectors(sunWorld, earthWorld);
    const dist = dirES.length();
    if (dist > 0.00001) {
      dirES.normalize();
      // Approx visual radius in scene units
      const radiusUnits =
        ((els.radiusKm * 1000) / METERS_PER_UNIT) * (els.earthScale || 1);
      // Place the spotlight farther from the surface so the footprint is larger
      const offset = Math.max(radiusUnits * 2.5, 0.1);
      const desiredWorldPos = new THREE.Vector3()
        .copy(earthWorld)
        .addScaledVector(dirES, offset);
      // Convert to planetGroup local to keep the light parented to Earth
      const desiredLocal = planetGroup.worldToLocal(desiredWorldPos.clone());
      dayLight.position.copy(desiredLocal);
      // Aim the spotlight at Earth's center
      dayLightTarget.position.copy(earthWorld);
      // Adjust cone to roughly cover the lit hemisphere as distance changes
      const maxAngle = Math.PI * 0.95; // allow very wide cone
      const computed = Math.atan2(radiusUnits * 1.6, offset);
      dayLight.angle = Math.min(maxAngle, Math.max(1.2, computed));
    }

    // Render
    renderer.setClearColor(0x050a18, 1);
    renderer.render(scene, camera);

    // Perf sampling ~once per second
    frames++;
    if (now - lastPerfT > 1000) {
      const fps = (frames * 1000) / (now - lastPerfT);
      frames = 0;
      lastPerfT = now;

      if (fps < 50 && pixelRatioScale > 0.7) {
        pixelRatioScale = Math.max(0.6, pixelRatioScale - 0.1);
        applyPixelRatio();
      } else if (fps > 58 && pixelRatioScale < 1.0) {
        pixelRatioScale = Math.min(1.0, pixelRatioScale + 0.05);
        applyPixelRatio();
      }
    }
  });

  // Helpers
  function resize() {
    // Match renderer size to canvas' displayed size to avoid cropping/stretching
    const w = Math.max(1, canvas.clientWidth);
    const h = Math.max(1, canvas.clientHeight);
    renderer.setSize(w, h, false);
  }

  function updateCameraWASD(dt) {
    if (!keys.size) return;
    // Direction from camera to target
    const fwd = new THREE.Vector3()
      .subVectors(controls.target, camera.position)
      .normalize();
    const right = new THREE.Vector3().crossVectors(fwd, camera.up).normalize();
    const up = camera.up.clone().normalize();
    const move = new THREE.Vector3();
    if (keys.has("KeyW")) move.add(fwd);
    if (keys.has("KeyS")) move.addScaledVector(fwd, -1);
    if (keys.has("KeyD")) move.add(right);
    if (keys.has("KeyA")) move.addScaledVector(right, -1);
    if (keys.has("KeyE")) move.add(up);
    if (keys.has("KeyQ")) move.addScaledVector(up, -1);
    if (move.lengthSq() === 0) return;
    move.normalize();
    // Speed scales with camera-target distance to feel consistent
    const dist = camera.position.distanceTo(controls.target);
    let speed = Math.max(0.5, dist * 0.6); // units per second
    if (keys.has("ShiftLeft") || keys.has("ShiftRight")) speed *= 2;
    const step = speed * dt;
    camera.position.addScaledVector(move, step);
    controls.target.addScaledVector(move, step);
  }
  window.addEventListener("resize", () => {
    resize();
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  });
  // Observe canvas size changes due to CSS grid/panel changes
  if ("ResizeObserver" in window) {
    const ro = new ResizeObserver(() => {
      resize();
      camera.aspect = canvas.clientWidth / canvas.clientHeight;
      camera.updateProjectionMatrix();
    });
    ro.observe(canvas);
  }

  function sliderToSpeed(v) {
    // Map [1..7] -> [10, 100, 1k, 10k, 100k, 1M, 10M]
    const idx = Math.round(v);
    return Math.pow(10, idx);
  }

  function updateSpeedOutput() {
    const num = document.getElementById("speedNum");
    if (num) {
      num.value = Number.isFinite(speedFactor) ? speedFactor : 0;
    }
  }

  function getElementsFromUI() {
    return {
      massCentral: parseFloat(document.getElementById("massCentral").value),
      massPlanet: parseFloat(document.getElementById("massPlanet").value),
      sunRadiusKm: parseFloat(document.getElementById("radiusSun").value),
      sunScale: parseFloat(document.getElementById("sunScale")?.value || 1),
      radiusKm: parseFloat(document.getElementById("radiusPlanet").value),
      earthScale: parseFloat(document.getElementById("earthScale")?.value || 1),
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

    // Generate the classic heliocentric orbit path (Sun fixed at origin)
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
    controls.minDistance = Math.max(0.2, aUnits * 0.05);
    controls.maxDistance = Math.max(5, aUnits * 6);

    // Update period readout
    const T = orbitPeriod(mu, els.aKm);
    const out = document.getElementById("periodOut");
    if (out) out.textContent = formatDuration(T);
  }

  // Fit camera to current orbit scale to ensure visibility and keep interaction smooth
  function fitCameraToOrbit() {
    const aUnits = (els.aKm * 1000) / METERS_PER_UNIT;
    const dist = Math.max(8, aUnits * 2.2);
    camera.position.set(0, Math.max(2, aUnits * 0.25), dist);
    camera.near = Math.max(0.001, aUnits * 0.001);
    camera.far = Math.max(100, aUnits * 50);
    camera.updateProjectionMatrix();
  }

  function formatDuration(sec) {
    if (!Number.isFinite(sec) || sec <= 0) return "—";
    const day = 86400;
    const year = 365.25 * day;
    if (sec >= year * 2) {
      const y = sec / year;
      return y.toFixed(2) + " years";
    }
    if (sec >= day * 2) {
      const d = sec / day;
      return d.toFixed(2) + " days";
    }
    const hour = 3600;
    if (sec >= hour * 2) {
      const h = sec / hour;
      return h.toFixed(2) + " hours";
    }
    const min = 60;
    if (sec >= min * 2) {
      const m = sec / min;
      return m.toFixed(1) + " minutes";
    }
    return sec.toFixed(0) + " s";
  }

  function scalePlanetModel() {
    const radiusUnits = (els.radiusKm * 1000) / METERS_PER_UNIT;
    // Fallback sphere has base radius 0.2
    const sFallback = Math.max(
      (radiusUnits * (els.earthScale || 1)) / 0.2,
      0.1
    );
    planetSphere.scale.setScalar(sFallback);
    if (currentModel && planetBaseMaxDim) {
      const targetDiameter =
        2 * Math.max(radiusUnits, 0.002) * (els.earthScale || 1);
      const s = targetDiameter / planetBaseMaxDim;
      currentModel.scale.setScalar(s);
      // No recenter needed; pivot baked into geometry
    }
  }

  function scaleSunModel() {
    const radiusUnits = (els.sunRadiusKm * 1000) / METERS_PER_UNIT;
    if (currentSunModel && sunBaseMaxDim) {
      const targetDiameter =
        2 * Math.max(radiusUnits, 0.01) * (els.sunScale || 1);
      const s = targetDiameter / sunBaseMaxDim;
      currentSunModel.scale.setScalar(s);
    } else {
      // Scale placeholder sphere (base radius 0.4)
      const sPlaceholder = Math.max(
        (radiusUnits * (els.sunScale || 1)) / 0.4,
        0.5
      );
      star.scale.setScalar(sPlaceholder);
    }
  }

  // Bind a range slider with a paired number input using id pattern: baseId + 'Num'
  function bindRangeNumber(baseId) {
    const rng = document.getElementById(baseId);
    const num = document.getElementById(baseId + "Num");
    if (!rng || !num) return;

    // Initial sync from slider
    num.value = rng.value;

    function clampToAttrs(inputEl, val) {
      const min = inputEl.min !== "" ? parseFloat(inputEl.min) : -Infinity;
      const max = inputEl.max !== "" ? parseFloat(inputEl.max) : Infinity;
      if (!Number.isFinite(val)) val = 0;
      return Math.min(max, Math.max(min, val));
    }

    // When slider moves, mirror to number and propagate change
    rng.addEventListener("input", () => {
      num.value = rng.value;
      // trigger existing 'change' listeners for this base id
      rng.dispatchEvent(new Event("change"));
    });

    // When number types, clamp and mirror to slider and propagate change
    num.addEventListener("input", () => {
      let v = parseFloat(num.value);
      v = clampToAttrs(num, v);
      num.value = v;
      rng.value = v;
      rng.dispatchEvent(new Event("change"));
    });
  }

  // Special binding for speed slider (log scale) and number input
  function bindSpeed() {
    const rng = document.getElementById("speed");
    const num = document.getElementById("speedNum");
    if (!rng || !num) return;

    // Initialize number from current speedFactor
    num.value = Number.isFinite(speedFactor) ? speedFactor : 0;

    rng.addEventListener("input", (e) => {
      const idx = parseFloat(rng.value);
      speedFactor = sliderToSpeed(idx);
      // reflect numeric value
      num.value = speedFactor;
      updateSpeedOutput();
    });

    num.addEventListener("input", () => {
      let v = parseFloat(num.value);
      if (!Number.isFinite(v)) v = 10;
      // clamp to >=10
      v = Math.max(10, v);
      num.value = v;
      // map numeric speed to slider index via log10, clamp [1..7]
      const idx = Math.min(7, Math.max(1, Math.log10(v)));
      rng.value = idx;
      speedFactor = v;
      updateSpeedOutput();
    });

    // Ensure initial output sync
    updateSpeedOutput();
  }

  function hookUI() {
    // Buttons
    document.getElementById("btn-play").addEventListener("click", () => {
      running = true;
    });
    document.getElementById("btn-pause").addEventListener("click", () => {
      running = false;
    });
    document.getElementById("btn-reset").addEventListener("click", () => {
      running = false;
      tSim = 0;
    });

    // Speed
    bindSpeed();

    // Show orbit
    document.getElementById("showOrbit").addEventListener("change", (e) => {
      orbitLine.visible = e.target.checked;
    });

    // Elements and masses
    // Bind dual inputs for sliders with numeric fields
    [
      "massCentral",
      "radiusSun",
      "sunScale",
      "massPlanet",
      "radiusPlanet",
      "earthScale",
      // Orbital elements dual inputs
      "a",
      "e",
      "i",
      "Omega",
      "omega",
      "M0",
    ].forEach(bindRangeNumber);

    const ids = [
      "massCentral",
      "radiusSun",
      "sunScale",
      "massPlanet",
      "radiusPlanet",
      "earthScale",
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
        if (id === "radiusSun") scaleSunModel();
        if (id === "earthScale") scalePlanetModel();
        if (id === "sunScale") scaleSunModel();
        rebuildOrbit();
        if (id === "a") fitCameraToOrbit();
      });
    });
  }
}
