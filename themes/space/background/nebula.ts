import { clamp, fillSky, lerp, mix, wetness, type SceneCreate } from '@dash/ui/scene-kit';
import { starLayer } from './stars.js';

const NW = 160;
const NH = 100;

/** Smooth value noise on a lattice of random numbers, summed over octaves; about 0..1. */
export function cloudNoise(rand: () => number): (x: number, y: number) => number {
  const SIZE = 64;
  const grid = Float32Array.from({ length: SIZE * SIZE }, rand);
  const at = (x: number, y: number): number => grid[((y % SIZE) + SIZE) % SIZE * SIZE + (((x % SIZE) + SIZE) % SIZE)] ?? 0;
  const ease = (p: number): number => p * p * (3 - 2 * p);
  const value = (x: number, y: number): number => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [fx, fy] = [ease(x - x0), ease(y - y0)];
    return lerp(lerp(at(x0, y0), at(x0 + 1, y0), fx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), fx), fy);
  };
  return (x, y) => {
    let sum = 0;
    let amp = 0.5;
    let k = 1;
    for (let o = 0; o < 5; o++) {
      sum += value(x * k, y * k) * amp;
      amp /= 2;
      k *= 2;
    }
    return sum;
  };
}

/** Clouds painted once per tint; the weather decides how the tints are mixed, the drift moves them slowly. */
export const createNebula: SceneCreate = ({ w, h, rand, layer }) => {
  const noise = cloudNoise(rand);
  const cloud = (rgb: [number, number, number], ox: number, gain: number) =>
    layer(NW, NH, (c) => {
      const img = c.createImageData(NW, NH);
      for (let y = 0; y < NH; y++) {
        for (let x = 0; x < NW; x++) {
          const v = clamp((noise(ox + x / 26, y / 26) - 0.42) * gain);
          const i = (y * NW + x) * 4;
          img.data[i] = rgb[0];
          img.data[i + 1] = rgb[1];
          img.data[i + 2] = rgb[2];
          img.data[i + 3] = Math.round(v * v * 255);
        }
      }
      c.putImageData(img, 0, 0);
    }, 1);
  const violet = cloud([112, 86, 214], 0, 2.6);
  const teal = cloud([38, 176, 196], 9, 2.8);
  const indigo = cloud([58, 84, 205], 17, 2.8);
  const magenta = cloud([214, 66, 168], 25, 3);
  const stars = starLayer(rand, w, h, Math.round(Math.min(220, (w * h) / 6500)), 1.4);

  return (ctx, f) => {
    fillSky(ctx, w, h, [mix('#f4f8fd', '#090c22', f.night), mix('#e4ecf8', '#060817', f.night)]);
    stars(ctx, -f.t, f.t, f.night);
    const rain = wetness(f) * (1 - f.weather.storm);
    const clear = clamp(1 - rain - f.weather.storm - f.weather.cloudy * 0.5 - f.weather.fog * 0.5);
    const strength = lerp(0.42, 0.8, f.night);
    const drift = (speed: number, phase: number): [number, number] => [Math.sin(f.t * speed + phase) * w * 0.05, Math.cos(f.t * speed * 0.8 + phase) * h * 0.05];
    ctx.imageSmoothingEnabled = true;
    for (const [img, alpha, speed, phase] of [[violet, 0.8, 0.012, 0], [teal, clear, 0.017, 2], [indigo, 0.25 + rain * 0.75, 0.014, 4], [magenta, f.weather.storm, 0.023, 1]] as const) {
      if (!img || alpha < 0.02) continue;
      const [dx, dy] = drift(speed, phase);
      ctx.globalAlpha = clamp(alpha) * strength;
      ctx.drawImage(img, -w * 0.1 + dx, -h * 0.1 + dy, w * 1.2, h * 1.2);
    }
    ctx.globalAlpha = 1;
  };
};
