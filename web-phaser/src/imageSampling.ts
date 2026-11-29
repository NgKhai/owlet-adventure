const FIXED_ONE = 2 ** 32;

export function javaImageSample(pixel: number, logical: number, offset: number, zoom: number, sourceSize = 32, otherSize = 32): number {
  const start = offset + logical * zoom;
  if (Math.abs(sourceSize * 2 * zoom - sourceSize) < 0.0001 && Math.abs(otherSize * 2 * zoom - otherSize) < 0.0001)
    return pixel - Math.floor(start + 0.5);
  const first = Math.max(0, Math.floor(start));
  const inverse = 1 / (2 * zoom);
  const translation = -start / (2 * zoom);
  const base = Math.trunc(((first + 0.5) * inverse + translation) * FIXED_ONE);
  const step = Math.trunc(inverse * FIXED_ONE);
  return Math.floor((base + (pixel - first) * step) / FIXED_ONE);
}

export function shouldBiasImageAxis(logical: number, offset: number, screenSize: number, zoom: number, sourceSize = 32, otherSize = 32, includeEnd = false, tolerance = 0.005): boolean {
  if (Math.abs(sourceSize * 2 * zoom - sourceSize) < 0.0001 && Math.abs(otherSize * 2 * zoom - otherSize) < 0.0001) return false;
  const start = offset + logical * zoom;
  const first = Math.max(0, Math.floor(start));
  const last = Math.min(screenSize, Math.ceil(start + sourceSize * 2 * zoom));
  const inverse = 1 / (2 * zoom);
  let needsBias = false;
  for (let pixel = first; pixel < last; pixel++) {
    const exact = (pixel + 0.5 - start) * inverse;
    if (Math.abs(exact) < tolerance) return false;
    if (Math.abs(exact - sourceSize) < tolerance) {
      if (!includeEnd || Math.abs(exact - sourceSize) >= 1e-7 || javaImageSample(pixel, logical, offset, zoom, sourceSize, otherSize) !== sourceSize - 1) return false;
      needsBias = true;
      continue;
    }
    const nearest = Math.round(exact);
    if (nearest <= 0 || nearest >= sourceSize) continue;
    const delta = exact - nearest;
    if (Math.abs(delta) < 1e-7) {
      if (javaImageSample(pixel, logical, offset, zoom, sourceSize, otherSize) !== nearest - 1) return false;
      needsBias = true;
    } else if (delta > 0 && delta < tolerance) return false;
  }
  return needsBias;
}


export function shouldRaiseImageAxis(logical: number, offset: number, screenSize: number, zoom: number, sourceSize: number, otherSize: number, includeStart = false, tolerance = 0.005): boolean {
  if (Math.abs(sourceSize * 2 * zoom - sourceSize) < 0.0001 && Math.abs(otherSize * 2 * zoom - otherSize) < 0.0001) return false;
  const start = offset + logical * zoom;
  const first = Math.max(0, Math.floor(start));
  const last = Math.min(screenSize, Math.ceil(start + sourceSize * 2 * zoom));
  const inverse = 1 / (2 * zoom);
  let needed = false;
  for (let pixel = first; pixel < last; pixel++) {
    const exact = (pixel + 0.5 - start) * inverse;
    if (Math.abs(exact) < tolerance) {
      if (!includeStart || Math.abs(exact) >= 1e-7) return false;
      needed = true;
      continue;
    }
    if (Math.abs(exact - sourceSize) < tolerance) return false;
    const nearest = Math.round(exact);
    if (nearest <= 0 || nearest >= sourceSize) continue;
    const delta = exact - nearest;
    if (Math.abs(delta) < 1e-7) {
      if (javaImageSample(pixel, logical, offset, zoom, sourceSize, otherSize) !== nearest) return false;
      needed = true;
    } else if (delta < 0 && delta > -tolerance) return false;
  }
  return needed;
}


export type ImageAxisSplit = { cut: number; before: -1 | 1; after: -1 | 1 };

export function splitImageAxis(logical: number, offset: number, screenSize: number, zoom: number, sourceSize = 32, otherSize = sourceSize): ImageAxisSplit | undefined {
  const start = offset + logical * zoom;
  const first = Math.max(0, Math.floor(start));
  const last = Math.min(screenSize, Math.ceil(start + sourceSize * 2 * zoom));
  const ties: { index: number; bias: -1 | 1 }[] = [];
  for (let pixel = first; pixel < last; pixel++) {
    const exact = (pixel + 0.5 - start) / (2 * zoom), nearest = Math.round(exact), delta = exact - nearest;
    if (Math.abs(exact) < 0.005 || Math.abs(exact - sourceSize) < 0.005) return undefined;
    if (nearest <= 0 || nearest >= sourceSize) continue;
    if (Math.abs(delta) < 1e-7) {
      const sample = javaImageSample(pixel, logical, offset, zoom, sourceSize, otherSize);
      if (sample !== nearest && sample !== nearest - 1) return undefined;
      ties.push({ index: nearest, bias: sample === nearest ? 1 : -1 });
    } else if (Math.abs(delta) < 0.005) return undefined;
  }
  const change = ties.findIndex(tie => tie.bias !== ties[0].bias);
  if (change <= 0 || ties.some((tie, i) => i >= change && tie.bias !== ties[change].bias)) return undefined;
  const cut = Math.floor((ties[change - 1].index + ties[change].index) / 2);
  if (cut <= 0 || cut >= sourceSize) return undefined;
  const seam = start + cut * 2 * zoom;
  if (Math.abs(seam - Math.floor(seam) - 0.5) < 0.005) return undefined;
  return { cut, before: ties[0].bias, after: ties[change].bias };
}
