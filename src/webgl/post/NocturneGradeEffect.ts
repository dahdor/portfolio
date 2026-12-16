import { BlendFunction, Effect } from 'postprocessing';
import * as THREE from 'three';

const NOCTURNE_GRADE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uChromatic;
  uniform float uGrain;

  // Hue-preserving crimson-safe filmic tonemapper:
  // Compresses luminance/peak scalar so vivid HDR reds remain deep molten nitrogen-crimson
  // (#C8102E -> #FF1E3C) instead of cross-channel bleeding into bubblegum pink.
  vec3 nocturneFilmic(vec3 col) {
    col = max(col, vec3(0.0));
    float peak = max(col.r, max(col.g, col.b));
    if (peak <= 0.00001) return vec3(0.0);

    // Smooth filmic shoulder with clean deep-night toe
    float mappedPeak = (peak * (2.25 * peak + 0.08)) / (peak * (2.18 * peak + 0.64) + 0.14);
    vec3 mapped = col * (mappedPeak / peak);

    // Only extreme razor-thin plasma cores (peak > 2.6) compress slightly toward warm ruby-white
    float hotDesat = smoothstep(2.6, 8.5, peak) * 0.34;
    mapped = mix(mapped, vec3(mappedPeak * 1.0, mappedPeak * 0.84, mappedPeak * 0.86), hotDesat);

    // Subtle deep-crimson richness retention in saturated mid-to-high reds
    float redDominance = clamp((mapped.r - max(mapped.g, mapped.b)) * 1.4, 0.0, 1.0);
    mapped.gb *= mix(1.0, 0.88, redDominance * (1.0 - hotDesat));

    return clamp(mapped, 0.0, 1.0);
  }

  float interleavedGradientNoise(vec2 pixelCoord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(pixelCoord, magic.xy)));
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 col = inputColor.rgb;

    if (uChromatic > 0.00001) {
      vec2 centered = uv - 0.5;
      float radial = length(centered);
      vec2 dir = radial > 0.0001 ? centered / radial : vec2(0.0);
      vec2 shift = dir * uChromatic * (0.45 + 0.95 * radial);

      float r = texture2D(inputBuffer, clamp(uv + shift, 0.001, 0.999)).r;
      float b = texture2D(inputBuffer, clamp(uv - shift, 0.001, 0.999)).b;
      col = vec3(r, col.g, b);
    }

    col = nocturneFilmic(col);

    // Anamorphic elliptical vignette preserving nocturnal edge depth
    vec2 vigUv = (uv - 0.5) * vec2(1.12, 1.0);
    float vigDist = length(vigUv);
    float vig = 1.0 - smoothstep(0.36, 0.96, vigDist) * 0.38;
    col *= vig;

    // Fine 35mm monochrome grain eliminating dark-sky 8-bit banding
    vec2 px = gl_FragCoord.xy + vec2(fract(uTime * 17.31) * 113.0, fract(uTime * 29.17) * 97.0);
    float grain = (interleavedGradientNoise(px) - 0.5) * 2.0;
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float grainAmp = uGrain * mix(0.05, 0.22, smoothstep(0.0, 0.14, lum));
    col = max(col + vec3(grain * grainAmp), vec3(0.0008, 0.0011, 0.0017));

    outputColor = vec4(col, inputColor.a);
  }
`;

export class NocturneGradeEffect extends Effect {
  private readonly uTime: THREE.Uniform<number>;
  private readonly uChromatic: THREE.Uniform<number>;
  private readonly uGrain: THREE.Uniform<number>;

  constructor() {
    const uTime = new THREE.Uniform(0);
    const uChromatic = new THREE.Uniform(0);
    const uGrain = new THREE.Uniform(0.028);

    super('NocturneGradeEffect', NOCTURNE_GRADE_FRAG, {
      blendFunction: BlendFunction.NORMAL,
      uniforms: new Map<string, THREE.Uniform<number>>([
        ['uTime', uTime],
        ['uChromatic', uChromatic],
        ['uGrain', uGrain],
      ]),
    });

    this.uTime = uTime;
    this.uChromatic = uChromatic;
    this.uGrain = uGrain;
  }

  updateGrade(time: number, discharge: number, reducedMotion: boolean): void {
    this.uTime.value = time;

    if (reducedMotion || discharge <= 0.3) {
      this.uChromatic.value = 0;
    } else {
      const normalized = (discharge - 0.3) / 0.7;
      this.uChromatic.value = normalized * normalized * 0.0032;
    }

    this.uGrain.value = reducedMotion ? 0.02 : 0.028;
  }
}
