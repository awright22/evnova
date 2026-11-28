/**
 * The shader a world is drawn with.
 *
 * Spec section 4: procedural shader planets with atmosphere and night-side
 * lights, not photographs. A world is a sphere lit from its system's star:
 * terrain from noise sampled on the sphere itself, so there is no seam and no
 * pinch at a pole; relief from the gradient of that terrain; an atmosphere
 * that scatters at the limb and glows past it; cloud; and, on the night side,
 * the lights of whoever lives there.
 *
 * Five kinds of body share it, picked by `uShape.x`: terra (seas, land, ice
 * caps, cloud), arid (strata, canyons, dust), ice (plains and fracture
 * lines), gas (bands, turbulence, one storm) and moon (maria and craters).
 * A habitat ring, where a berth has one, is drawn round the body in the same
 * pass so that the body hides its far side and shadows the part behind it.
 *
 * It is written to be run once per world into a texture (`world.ts`), not
 * every frame: three terrain evaluations a pixel buy the relief, and the moon
 * walks twenty-seven cells for each of three scales of crater.
 */

/**
 * Noise on a sphere: hashes, value noise, fractal and ridged sums, and
 * craters. Shared by everything drawn as a body — worlds here, rocks in
 * `rockShader.ts` — so that they are cut from the same stuff.
 */
export const NOISE_GLSL = /* glsl */ `
// Hashes without sine (Hoskins): the same on every driver, which a
// sin-based hash is not.
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 hash33(vec3 p3) {
  p3 = fract(p3 * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yxz + 33.33);
  return fract((p3.xxy + p3.yxx) * p3.zyx);
}

float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  vec3 u = f * f * (3.0 - 2.0 * f);
  float a = hash13(i);
  float b = hash13(i + vec3(1.0, 0.0, 0.0));
  float c = hash13(i + vec3(0.0, 1.0, 0.0));
  float d = hash13(i + vec3(1.0, 1.0, 0.0));
  float e = hash13(i + vec3(0.0, 0.0, 1.0));
  float g = hash13(i + vec3(1.0, 0.0, 1.0));
  float h = hash13(i + vec3(0.0, 1.0, 1.0));
  float k = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(a, b, u.x), mix(c, d, u.x), u.y), mix(mix(e, g, u.x), mix(h, k, u.x), u.y), u.z);
}

float fbm(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 7; i++) {
    if (i >= octaves) break;
    sum += amp * vnoise(p);
    norm += amp;
    p = p * 2.03 + vec3(17.1, 3.7, 9.2);
    amp *= 0.5;
  }
  return sum / norm;
}

float ridged(vec3 p, int octaves) {
  float sum = 0.0;
  float amp = 0.5;
  float norm = 0.0;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    float n = 1.0 - abs(vnoise(p) * 2.0 - 1.0);
    sum += amp * n * n;
    norm += amp;
    p = p * 2.07 + vec3(5.3, 11.9, 2.1);
    amp *= 0.5;
  }
  return sum / norm;
}

// Craters at one scale: a bowl inside each scattered point's radius and a
// raised rim round it. Height, negative in the bowl.
float craters(vec3 p, float density) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  float h = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      for (int z = -1; z <= 1; z++) {
        vec3 g = vec3(float(x), float(y), float(z));
        vec3 cell = i + g;
        if (hash13(cell + 7.7) > density) continue;
        vec3 o = hash33(cell);
        float size = hash13(cell + 3.1);
        float radius = 0.1 + 0.38 * size * size;
        float d = length(g + o - f) / radius;
        float bowl = d < 1.0 ? (d * d - 1.0) * 0.6 : 0.0;
        float rim = exp(-pow((d - 1.0) * 5.0, 2.0)) * 0.32;
        h += bowl + rim;
      }
    }
  }
  return h;
}
`;

export const WORLD_VERTEX = /* glsl */ `
in vec2 aPosition;
in vec2 aUV;
out vec2 vP;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
uniform vec4 uWindow;

void main() {
  mat3 mvp = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((mvp * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  // In body radii from the body's centre. The window is where the quad
  // looks: the whole disc and a margin for a bake, or a stretch of limb for
  // a berth's vista.
  vP = uWindow.xy + (aUV * 2.0 - 1.0) * uWindow.zw;
}
`;

export const WORLD_FRAGMENT = /* glsl */ `
precision highp float;

in vec2 vP;
out vec4 finalColor;

uniform vec4 uColor;
uniform vec3 uLight;     // toward the star, unit length, in view space
uniform vec3 uSun;       // the star's light
uniform vec3 uSurface;
uniform vec3 uAccent;
uniform vec4 uShape;     // kind, lights 0..1, ring 0|1, aux (sea level, or band count)
uniform vec3 uSeed;      // where in the noise this world is
uniform mat3 uFrame;     // view space to the world's own, spin included
uniform float uRingTurn; // which way the ring's long axis lies
uniform float uPx;       // body radii per output pixel, for the edges

${NOISE_GLSL}
// What a point on the body is: its height for relief, and what the colour
// needs to know about it. x height, y a kind-specific field, z another.
vec3 terrain(vec3 q, float kind, float aux) {
  if (kind < 0.5) {
    float warp = fbm(q * 1.1, 3);
    float h = fbm(q * 1.7 + warp * 0.9, 6);
    float land = smoothstep(aux - 0.004, aux + 0.004, h);
    return vec3(land * (h - aux) * 2.2, h, land);
  }
  if (kind < 1.5) {
    float h = fbm(q * 2.0 + fbm(q * 1.2, 3) * 0.8, 6);
    float canyon = smoothstep(0.7, 0.95, ridged(q * 2.6 + 9.0, 4));
    return vec3(h * 1.1 - canyon * 0.3, h, canyon);
  }
  if (kind < 2.5) {
    float h = fbm(q * 1.6, 5);
    // Fractures: the level lines of two noise fields, which run long and
    // cross one another as cracks in a shell do.
    float a = abs(fbm(q * 1.3 + 3.0, 4) - 0.5);
    float b = abs(fbm(q * 2.9 + 17.0, 4) - 0.5);
    float line = max(1.0 - smoothstep(0.0, 0.012, a), (1.0 - smoothstep(0.0, 0.009, b)) * 0.6);
    return vec3(h * 0.35 - line * 0.1, h, line);
  }
  if (kind < 3.5) {
    float turb = fbm(q * vec3(1.6, 5.0, 1.6), 5);
    float swirl = fbm(q * 3.5 + turb * 1.5, 4);
    return vec3(0.0, turb, swirl);
  }
  float h = fbm(q * 2.2, 5);
  float c = craters(q * 1.9, 0.5) * 0.6 + craters(q * 5.1 + 13.0, 0.6) * 0.24 + craters(q * 12.0 + 31.0, 0.6) * 0.1;
  return vec3(h * 0.35 + c, h, c);
}

void main() {
  vec2 p = vP;
  float r = length(p);
  float aa = uPx * 1.25;
  float kind = uShape.x;
  vec3 L = uLight;

  // The air: its colour, how far it reaches, how much of it there is.
  vec3 atmo;
  float atmoH;
  float atmoK;
  if (kind < 0.5) { atmo = mix(uAccent, vec3(0.62, 0.74, 0.9), 0.45); atmoH = 0.035; atmoK = 1.0; }
  else if (kind < 1.5) { atmo = mix(uSurface, vec3(0.8, 0.7, 0.6), 0.4); atmoH = 0.024; atmoK = 0.5; }
  else if (kind < 2.5) { atmo = mix(uAccent, vec3(0.8, 0.9, 1.0), 0.6); atmoH = 0.022; atmoK = 0.45; }
  else if (kind < 3.5) { atmo = mix(uSurface, uAccent, 0.5) * 1.2; atmoH = 0.05; atmoK = 1.0; }
  else { atmo = vec3(0.6, 0.65, 0.75); atmoH = 0.01; atmoK = 0.1; }

  vec3 col = vec3(0.0);
  float cover = 0.0;

  if (r < 1.0 + aa) {
    float rr = min(r, 1.0);
    float z = sqrt(max(0.0, 1.0 - rr * rr));
    vec3 n = vec3(p / max(r, 1e-5) * rr, z);
    vec3 s = uFrame * n;
    vec3 q = s + uSeed;
    float aux = uShape.w;

    vec3 t = terrain(q, kind, aux);

    // Relief: tilt the normal down the terrain's slope, measured a step
    // either way across the surface as the viewer sees it.
    vec3 t1 = normalize(cross(n, vec3(0.0, 1.0, 0.001)));
    vec3 t2 = cross(n, t1);
    float e = 0.012;
    float h1 = terrain(uFrame * normalize(n + t1 * e) + uSeed, kind, aux).x;
    float h2 = terrain(uFrame * normalize(n + t2 * e) + uSeed, kind, aux).x;
    float bumpK = kind < 0.5 ? 0.09 : kind < 1.5 ? 0.12 : kind < 2.5 ? 0.1 : kind < 3.5 ? 0.0 : 0.16;
    vec3 nb = normalize(n - (t1 * (h1 - t.x) + t2 * (h2 - t.x)) / e * bumpK);

    vec3 albedo;
    float spec = 0.0;
    float gloss = 30.0;
    float people = 0.0;
    float cloud = 0.0;
    vec3 cloudCol = vec3(0.92, 0.94, 0.97);
    float lat = abs(s.y);

    if (kind < 0.5) {
      float h = t.y;
      float land = t.z;
      vec3 deep = mix(uAccent * 0.36, vec3(0.05, 0.11, 0.2), 0.45);
      vec3 shallow = mix(uAccent * 0.7, vec3(0.16, 0.34, 0.42), 0.35);
      vec3 ocean = mix(deep, shallow, smoothstep(aux - 0.12, aux, h));
      float up = clamp((h - aux) / (1.0 - aux) * 2.4, 0.0, 1.0);
      float moist = fbm(q * 3.1 + 40.0, 4);
      vec3 low = uSurface * mix(vec3(0.62, 0.7, 0.55), vec3(0.85, 0.8, 0.68), moist);
      vec3 landCol = mix(low, uSurface * 1.05, smoothstep(0.25, 0.75, up));
      landCol *= 0.86 + 0.28 * fbm(q * 9.0, 3);
      float cap = smoothstep(0.8, 0.9, lat + (h - 0.5) * 0.35);
      albedo = mix(mix(ocean, landCol, land), vec3(0.86, 0.9, 0.94), cap);
      spec = (1.0 - land) * (1.0 - cap) * 0.3;
      gloss = 140.0;
      people = land * (1.0 - cap) * smoothstep(0.6, 0.15, up);
      cloud = smoothstep(0.52, 0.78, fbm(q * 2.3 + fbm(q * 4.0 + 80.0, 3) * 0.7 + 23.0, 5));
    } else if (kind < 1.5) {
      float h = t.y;
      albedo = uSurface * mix(0.7, 1.16, h);
      // Two grounds, an older and a newer, in broad provinces.
      float province = smoothstep(0.42, 0.58, fbm(q * 0.8 + 60.0, 4));
      albedo = mix(albedo * mix(vec3(0.62), uAccent, 0.2), albedo * vec3(1.06, 1.0, 0.92), province);
      albedo *= 0.92 + 0.16 * fbm(q * 7.0 + 5.0, 3);
      albedo *= 1.0 - t.z * 0.3;
      albedo = mix(albedo, vec3(0.86, 0.88, 0.9), smoothstep(0.91, 0.97, lat));
      people = smoothstep(0.62, 0.3, h) * (1.0 - t.z);
      // Dust in the air, the colour of the ground it came off.
      cloud = smoothstep(0.6, 0.86, fbm(q * 1.8 + 70.0, 4)) * 0.4;
      cloudCol = uSurface * 1.3;
    } else if (kind < 2.5) {
      float h = t.y;
      vec3 ice = mix(uSurface, vec3(0.88, 0.93, 0.98), 0.55) * mix(0.82, 1.08, h);
      vec3 vein = mix(uAccent * 0.85, uSurface * 0.62, 0.5);
      albedo = mix(ice, vein, t.z * 0.55);
      albedo *= mix(0.72, 1.0, smoothstep(0.3, 0.6, fbm(q * 0.9 + 12.0, 3)));
      spec = 0.3 * (1.0 - t.z);
      gloss = 22.0;
      people = (1.0 - t.z) * 0.6;
    } else if (kind < 3.5) {
      float wave = sin((s.y + (t.y - 0.5) * 0.16) * aux + t.z * 0.9);
      // Squared off a little, so a band has an edge and the edge has eddies.
      float bands = smoothstep(-0.55, 0.55, wave + (t.z - 0.5) * 0.7);
      float fine = sin((s.y + (t.z - 0.5) * 0.08) * aux * 3.1) * 0.5 + 0.5;
      vec3 a = uSurface * 0.62;
      vec3 b = mix(uSurface, uAccent, 0.5) * 1.16;
      albedo = mix(a, b, bands);
      albedo = mix(albedo, uSurface * 1.28, fine * 0.2);
      albedo *= 0.9 + 0.2 * t.y;
      // One storm, where the seed puts it, longer than it is tall.
      vec3 at = normalize(hash33(floor(uSeed)) * 2.0 - 1.0);
      at.y = clamp(at.y, -0.45, 0.45);
      float storm = smoothstep(0.24, 0.08, length((s - normalize(at)) * vec3(1.0, 2.2, 1.0)));
      albedo = mix(albedo, mix(uAccent, vec3(1.0), 0.15), storm * 0.55);
    } else {
      float maria = smoothstep(0.42, 0.6, fbm(q * 0.9 + 20.0, 4));
      albedo = uSurface * mix(0.58, 1.0, maria) * (0.86 + 0.28 * t.y);
      albedo *= 1.0 + t.z * 0.5;
      people = 0.75;
    }

    // Who lives here, lit: clustered into towns, then broken into points.
    float town = fbm(q * 6.0 + 55.0, 4);
    float lights = people
      * smoothstep(0.66 - 0.2 * uShape.y, 0.8 - 0.1 * uShape.y, town)
      * smoothstep(0.3, 0.85, vnoise(q * 95.0))
      * step(0.001, uShape.y);

    float ndl0 = dot(n, L);
    float ndl = dot(nb, L);
    float day = smoothstep(-0.08, 0.2, ndl0);
    float shade = clamp(ndl * 1.05 + 0.02, 0.0, 1.0);

    vec3 lit = albedo * uSun * shade * day;
    vec3 cloudLit = cloudCol * uSun * clamp(ndl0 * 1.1 + 0.05, 0.0, 1.0) * day;
    lit = mix(lit, cloudLit, cloud * 0.9);
    vec3 halfway = normalize(L + vec3(0.0, 0.0, 1.0));
    lit += uSun * pow(max(dot(nb, halfway), 0.0), gloss) * spec * day * (1.0 - cloud);

    col = lit + albedo * vec3(0.012, 0.016, 0.026) * (1.0 - day);

    // Air at the limb, where the view runs longest through it.
    float fres = pow(1.0 - z, 3.0);
    col += atmo * uSun * fres * atmoK * (0.08 + 0.92 * day) * 0.55;
    // And the long light at the terminator.
    float dusk = smoothstep(0.0, 0.5, day) * (1.0 - smoothstep(0.5, 1.0, day));
    col += albedo * vec3(0.9, 0.42, 0.16) * dusk * 0.1 * atmoK;

    col += vec3(1.0, 0.78, 0.48) * lights * (1.0 - day) * (1.0 - cloud * 0.7) * 1.3;

    cover = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, r);
  }

  // Past the limb: the air, brightest toward the star.
  vec2 dir = p / max(r, 1e-5);
  float lf = clamp(dot(dir, L.xy) * 0.85 + 0.3 + L.z * 0.35, 0.0, 1.0);
  float haloA = exp(-max(r - 1.0, 0.0) / atmoH) * atmoK * lf * 0.85;
  vec3 haloCol = atmo * uSun * lf * 1.1;

  vec3 rgb = col * cover + haloCol * haloA * (1.0 - cover);
  float alpha = cover + haloA * (1.0 - cover);

  // The ring: an orbital habitat seen at a slant, so its near side crosses
  // the body and its far side passes behind.
  if (uShape.z > 0.5) {
    float ca = cos(uRingTurn);
    float sa = sin(uRingTurn);
    vec2 qv = vec2(ca * p.x + sa * p.y, -sa * p.x + ca * p.y);
    const float SLANT = 0.3;
    const float RADIUS = 1.44;
    const float HALF = 0.03;
    float er = length(vec2(qv.x, qv.y / SLANT));
    // Distance from the band's centre line, roughly in body radii.
    float off = abs(er - RADIUS) * mix(SLANT, 1.0, abs(qv.x) / max(er, 1e-4));
    float band = 1.0 - smoothstep(HALF - aa, HALF + aa, off);
    bool near = qv.y > 0.0;
    float seen = band * (near ? 1.0 : 1.0 - cover);
    if (seen > 0.0) {
      // In the body's shadow, the part of the ring that lies behind it from
      // the star.
      float along = dot(p, normalize(L.xy));
      float across = abs(p.x * L.y - p.y * L.x) / max(length(L.xy), 1e-4);
      float shadow = along < 0.0 ? smoothstep(0.92, 1.04, across) : 1.0;
      float facing = clamp(0.6 + 0.4 * dot(dir, L.xy), 0.15, 1.0);
      float edge = abs(off / HALF);
      float rail = smoothstep(0.6, 0.85, edge);
      // Segments: the ring was built in sections, and the joints show.
      float angle = atan(qv.y / SLANT, qv.x);
      float joint = smoothstep(0.92, 1.0, sin(angle * 24.0) * 0.5 + 0.5);
      vec3 metal = mix(vec3(0.5, 0.53, 0.58), vec3(0.78, 0.8, 0.84), rail) * (1.0 - joint * 0.35);
      metal *= uSun * facing * mix(0.05, 1.0, shadow);
      // Floors lit from inside: a strip down the middle of the band, which
      // only shows where the star does not.
      float strip = (1.0 - smoothstep(0.1, 0.32, edge)) * (0.55 + 0.45 * sin(angle * 150.0));
      float dark = 1.0 - shadow * facing;
      vec3 ringCol = metal + vec3(1.0, 0.8, 0.5) * strip * dark * dark * step(0.001, uShape.y);
      rgb = rgb * (1.0 - seen) + ringCol * seen;
      alpha = alpha * (1.0 - seen) + seen;
    }
  }

  finalColor = vec4(rgb, alpha) * uColor;
}
`;
