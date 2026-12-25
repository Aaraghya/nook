const BINS = 24;

/**
 * The OKLCH hue that stands out in RGBA pixels, or null when the picture is
 * close to grey. Colorful pixels count for more than large dull areas.
 */
export function dominantHue(pixels: ArrayLike<number>): number | null {
  const bins = Array.from({ length: BINS }, () => ({ a: 0, b: 0, weight: 0 }));
  const linear = (value: number) => {
    const c = value / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [linear(pixels[i]), linear(pixels[i + 1]), linear(pixels[i + 2])];
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
    const bb = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
    const chroma = Math.hypot(a, bb);
    if (chroma < 0.04) continue;
    const turn = (Math.atan2(bb, a) / (2 * Math.PI) + 1) % 1;
    const bin = bins[Math.floor(turn * BINS) % BINS];
    bin.a += a * chroma;
    bin.b += bb * chroma;
    bin.weight += chroma;
  }
  const best = bins.reduce((top, bin) => (bin.weight > top.weight ? bin : top));
  if (best.weight < (pixels.length / 4) * 0.005) return null;
  return (((Math.atan2(best.b, best.a) * 180) / Math.PI) + 360) % 360;
}

const VARIABLES = ["--color-glow", "--color-lamp", "--color-ember"] as const;
let request = 0;

/** Retint the app's accent to match a cover, or restore amber with null. */
export async function tintFromCover(cover: string | null): Promise<void> {
  const current = ++request;
  const style = document.documentElement.style;
  let hue: number | null = null;
  if (cover) {
    try {
      const image = new Image();
      image.src = cover;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 48;
      const context = canvas.getContext("2d", { willReadFrequently: true })!;
      context.drawImage(image, 0, 0, 48, 48);
      hue = dominantHue(context.getImageData(0, 0, 48, 48).data);
    } catch {
      hue = null;
    }
  }
  if (current !== request) return;
  // Fixed lightness, so dark text on the accent stays readable at any hue.
  const shades = ["0.92 0.05", "0.83 0.11", "0.72 0.13"];
  VARIABLES.forEach((name, index) => {
    if (hue === null) style.removeProperty(name);
    else style.setProperty(name, `oklch(${shades[index]} ${hue.toFixed(1)})`);
  });
}
