import { BlendFunction, Effect } from 'postprocessing';
import * as THREE from 'three';

const NOCTURNE_GRADE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uChromatic;
  uniform float uGrain;

  // Hue-preserving crimson-safe filmic curve (AgX-inspired inset + soft rolloff)
  vec3 nocturneFilmic(vec3 col) {
    col = max(col, vec3(0.0));

    // Gentle inset keeps vivid crimson from rotating toward yellow-orange in HDR peaks
    const mat3 inset = mat3(
      0.88, 0.04, 0.04,
      0.06, 0.90, 0.04,
      0.06, 0.06, 0.92
    );
    const mat3 outset = mat3(
      1.155, -0.052, -0.048,
      -0.078, 1.128, -0.046,
      -0.072, -0.072, 1.102
    );

    vec3 c = inset * col;
    // Soft filmic shoulder preserving dark toe
    vec3 mapped = (c * (2.48 * c + 0.035)) / (c * (2.42 * c + 0.54) + 0.095);
    mapped = outset * mapped;

    // Gentle contrast curve anchored near #030406 linear obsidian floor
    mapped = max(mapped, vec3(0.0));
    return clamp(mapped, 0.0, 1.0);
  }

  // Interleaved gradient noise for clean 35mm monochrome grain (zero banding)
  float interleavedGradientNoise(vec2 pixelCoord) {
    vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
    return fract(magic.z * fract(dot(pixelCoord, magic.xy)));
  }

  void mainImage(const in vec4 inputColor, const in vec2 uv, out vec4 outputColor) {
    vec3 col = inputColor.rgb;

    // Strictly discharge-gated radial chromatic aberration (0.0 at rest)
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

    // Anamorphic elliptical vignette (darkness: 0.40, offset: 0.32)
    vec2 vigUv = (uv - 0.5) * vec2(1.12, 1.0);
    float vigDist = length(vigUv);
    float vig = 1.0 - smoothstep(0.32, 0.92, vigDist) * 0.40;
    col *= vig;

    // Animated monochrome 35mm film grain eliminating dark-sky 8-bit banding
    vec2 px = gl_FragCoord.xy + vec2(fract(uTime * 17.31) * 113.0, fract(uTime * 29.17) * 97.0);
    float grain = (interleavedGradientNoise(px) - 0.5) * 2.0;
    // Scale gently in linear space so perceived sRGB grain matches ~0.032 without washing black floor
    float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
    float grainAmp = uGrain * mix(0.055, 0.24, smoothstep(0.0, 0.14, lum));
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
    const uGrain = new THREE.Uniform(0.032);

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
      this.uChromatic.value = normalized * normalized * 0.0036;
    }

    this.uGrain.value = reducedMotion ? 0.022 : 0.032;
  }
}
