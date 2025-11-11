// Orbital mechanics helpers (Keplerian two-body)
// Units: SI (m, kg, s). Input for semi-major axis (a) and radius (km) is converted.

export const G = 6.6743e-11; // m^3 kg^-1 s^-2

export function deg2rad(d) {
  return (d * Math.PI) / 180;
}
export function rad2deg(r) {
  return (r * 180) / Math.PI;
}

// Compute mean motion n = sqrt(mu/a^3)
export function meanMotion(mu, a) {
  return Math.sqrt(mu / (a * a * a));
}

// Solve Kepler's equation for E: E - e sin E = M (M in radians)
export function solveKeplerE(M, e, tol = 1e-8, maxIter = 30) {
  // Initial guess: use M for small e, or pi for high e
  let E = e < 0.8 ? M : Math.PI;
  for (let k = 0; k < maxIter; k++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    const dE = -f / fp;
    E += dE;
    if (Math.abs(dE) < tol) break;
  }
  return E;
}

// Position in orbital plane from elements at time t
// elements: { aKm, e, iDeg, OmegaDeg, omegaDeg, M0Deg, mu }
// returns position Vector3 (meters) in inertial frame
export function positionAtTime(elements, t, t0 = 0) {
  const { aKm, e, iDeg, OmegaDeg, omegaDeg, M0Deg, mu } = elements;
  const a = aKm * 1000; // m
  const i = deg2rad(iDeg);
  const Omega = deg2rad(OmegaDeg);
  const omega = deg2rad(omegaDeg);
  const M0 = deg2rad(M0Deg);

  const n = meanMotion(mu, a);
  const M = M0 + n * (t - t0);
  const E = solveKeplerE(normalizeAngle(M), e);

  const cosE = Math.cos(E),
    sinE = Math.sin(E);
  const sqrt1Me2 = Math.sqrt(1 - e * e);

  // Perifocal coordinates (orbital plane)
  const xP = a * (cosE - e);
  const yP = a * (sqrt1Me2 * sinE);

  // Rotation to inertial frame: Rz(Omega) Rx(i) Rz(omega)
  const cosO = Math.cos(Omega),
    sinO = Math.sin(Omega);
  const cosi = Math.cos(i),
    sini = Math.sin(i);
  const cosw = Math.cos(omega),
    sinw = Math.sin(omega);

  // Combine rotation matrix multiplication explicitly for performance
  const x1 = cosw * xP - sinw * yP;
  const y1 = sinw * xP + cosw * yP;

  const x2 = x1;
  const y2 = cosi * y1;
  const z2 = sini * y1;

  const x = cosO * x2 - sinO * y2;
  const y = sinO * x2 + cosO * y2;
  const z = z2;

  return { x, y, z };
}

export function orbitPeriod(mu, aKm) {
  const a = aKm * 1000; // m
  return 2 * Math.PI * Math.sqrt((a * a * a) / mu);
}

export function normalizeAngle(a) {
  let r = a % (2 * Math.PI);
  if (r < 0) r += 2 * Math.PI;
  return r;
}

// Generate orbit path points in inertial frame (Float32Array of xyz in meters)
export function generateOrbitPath(elements, segments = 512) {
  const { aKm, e, iDeg, OmegaDeg, omegaDeg, mu } = elements;
  const a = aKm * 1000; // m
  const i = deg2rad(iDeg);
  const Omega = deg2rad(OmegaDeg);
  const omega = deg2rad(omegaDeg);

  const cosO = Math.cos(Omega),
    sinO = Math.sin(Omega);
  const cosi = Math.cos(i),
    sini = Math.sin(i);
  const cosw = Math.cos(omega),
    sinw = Math.sin(omega);

  const pts = new Float32Array(segments * 3);
  for (let s = 0; s < segments; s++) {
    const M = 2 * Math.PI * (s / segments);
    const E = solveKeplerE(M, e);
    const cosE = Math.cos(E),
      sinE = Math.sin(E);
    const sqrt1Me2 = Math.sqrt(1 - e * e);

    const xP = a * (cosE - e);
    const yP = a * (sqrt1Me2 * sinE);

    const x1 = cosw * xP - sinw * yP;
    const y1 = sinw * xP + cosw * yP;
    const x2 = x1;
    const y2 = cosi * y1;
    const z2 = sini * y1;
    const x = cosO * x2 - sinO * y2;
    const y = sinO * x2 + cosO * y2;
    const z = z2;

    const idx = s * 3;
    pts[idx] = x;
    pts[idx + 1] = y;
    pts[idx + 2] = z;
  }
  return pts;
}
