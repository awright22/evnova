/**
 * The shader a rock is drawn with.
 *
 * A belt's rock is a lump with a lit side. Its outline is the one the
 * simulation's rock already has — eleven radii round a centre — so the drawn
 * rock is the rock a rig's beam stops on; inside that outline it is a dome
 * roughened by noise, pitted, and lit from the system's star like everything
 * else out there. An ice belt's rocks are paler and glint; an ore belt's are
 * dark with rust in the seams.
 *
 * Run once per rock into a small texture (`rockArt.ts`).
 */

import { NOISE_GLSL } from './worldShader.ts';

export const ROCK_FRAGMENT = /* glsl */ `
precision highp float;

in vec2 vP;
out vec4 finalColor;

uniform vec4 uColor;
uniform vec3 uLight;
uniform vec3 uSun;
uniform vec3 uTone;      // the rock's own grey
uniform vec3 uVein;      // what runs through it
uniform vec3 uSeed;
uniform vec4 uR0;        // the outline's radii, as fractions of the nominal
uniform vec4 uR1;
uniform vec4 uR2;
uniform float uGlint;    // 0 for ore, toward 1 for ice
uniform float uPx;

${NOISE_GLSL}

const float TAU = 6.28318530718;
const float POINTS = 11.0;

// The radius at one of the outline's points. Written as steps rather than
// as an array lookup: a driver that will not index an array by a variable
// would refuse the whole shader, and a rock would be nothing at all.
float radiusAt(float k) {
  k = mod(k, POINTS);
  float r = uR0.x;
  r = mix(r, uR0.y, step(0.5, k));
  r = mix(r, uR0.z, step(1.5, k));
  r = mix(r, uR0.w, step(2.5, k));
  r = mix(r, uR1.x, step(3.5, k));
  r = mix(r, uR1.y, step(4.5, k));
  r = mix(r, uR1.z, step(5.5, k));
  r = mix(r, uR1.w, step(6.5, k));
  r = mix(r, uR2.x, step(7.5, k));
  r = mix(r, uR2.y, step(8.5, k));
  r = mix(r, uR2.z, step(9.5, k));
  return r;
}

float outline(float angle) {
  float f = fract(angle / TAU) * POINTS;
  float i = floor(f);
  float t = fract(f);
  t = t * t * (3.0 - 2.0 * t);
  return mix(radiusAt(i), radiusAt(i + 1.0), t);
}

float lump(vec3 q) {
  return fbm(q * 1.6, 5) * 0.9 + craters(q * 2.1, 0.45) * 0.35 - ridged(q * 2.4 + 4.0, 3) * 0.18;
}

void main() {
  vec2 p = vP;
  float r = length(p);
  float angle = atan(p.y, p.x);
  // The simulation's outline, chipped a little at a finer scale.
  float edge = outline(angle) * (1.0 + 0.07 * (vnoise(vec3(cos(angle) * 2.6, sin(angle) * 2.6, uSeed.x)) - 0.5));
  float d = r / edge;
  float aa = uPx * 1.25 / edge;
  if (d >= 1.0 + aa) {
    finalColor = vec4(0.0);
    return;
  }

  float dd = min(d, 1.0);
  float z = sqrt(max(0.0, 1.0 - dd * dd));
  vec3 n = normalize(vec3(p / edge, z * 0.85 + 0.12));
  vec3 q = vec3(p * 1.3, z) + uSeed;

  float h = lump(q);
  float e = 0.03;
  float hx = lump(q + vec3(e, 0.0, 0.0));
  float hy = lump(q + vec3(0.0, e, 0.0));
  vec3 nb = normalize(n - vec3(hx - h, hy - h, 0.0) / e * 0.3);

  float seam = smoothstep(0.6, 0.9, ridged(q * 2.4 + 4.0, 3));
  vec3 albedo = uTone * (0.6 + 0.6 * fbm(q * 3.2 + 9.0, 4));
  albedo = mix(albedo, uVein, seam * 0.55);

  float ndl = dot(nb, uLight);
  float shade = clamp(ndl * 1.1 + 0.04, 0.0, 1.0);
  vec3 col = albedo * uSun * shade + albedo * vec3(0.03, 0.035, 0.05);
  vec3 halfway = normalize(uLight + vec3(0.0, 0.0, 1.0));
  col += uSun * pow(max(dot(nb, halfway), 0.0), 40.0) * uGlint * (0.3 + 0.7 * seam);
  // A cool rim on the far side, so a rock in shadow still parts from the void.
  float rim = pow(1.0 - z, 2.5) * max(-dot(normalize(p + 1e-5), uLight.xy), 0.0);
  col += vec3(0.16, 0.2, 0.28) * rim * 0.5;

  float cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, d);
  finalColor = vec4(col * cover, cover) * uColor;
}
`;
