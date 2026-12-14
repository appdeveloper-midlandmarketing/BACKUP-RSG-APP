import { feature } from 'topojson-client';
import countriesAtlas from 'world-atlas/countries-110m.json';

interface LandPolygon {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  rings: number[][][];
}

const CELL_DEG = 5;
const GRID_COLS = 72;
const GRID_ROWS = 36;

let cachedLandGrid: LandPolygon[][] | null = null;

function getLandSpatialGrid(): LandPolygon[][] {
  if (cachedLandGrid) return cachedLandGrid;

  const atlas = countriesAtlas as any;
  const landTarget = atlas?.objects?.land ?? atlas?.objects?.countries;
  if (!landTarget) {
    cachedLandGrid = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);
    return cachedLandGrid;
  }

  const landGeo = feature(atlas, landTarget) as any;
  const featuresList = landGeo.type === 'FeatureCollection' ? landGeo.features : [landGeo];

  const polys: LandPolygon[] = [];
  for (const feat of featuresList) {
    const geom = feat?.geometry;
    if (!geom) continue;
    const rawPolys: number[][][][] =
      geom.type === 'Polygon'
        ? [geom.coordinates]
        : geom.type === 'MultiPolygon'
        ? geom.coordinates
        : [];
    for (const rings of rawPolys) {
      const outer = rings[0];
      if (!outer || outer.length < 3) continue;
      let minX = 180;
      let maxX = -180;
      let minY = 90;
      let maxY = -90;
      for (const pt of outer) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
      }
      polys.push({ minX, maxX, minY, maxY, rings });
    }
  }

  const grid: LandPolygon[][] = Array.from({ length: GRID_COLS * GRID_ROWS }, () => []);
  for (const poly of polys) {
    const c0 = Math.max(0, Math.floor((poly.minX + 180) / CELL_DEG));
    const c1 = Math.min(GRID_COLS - 1, Math.floor((poly.maxX + 180) / CELL_DEG));
    const r0 = Math.max(0, Math.floor((poly.minY + 90) / CELL_DEG));
    const r1 = Math.min(GRID_ROWS - 1, Math.floor((poly.maxY + 90) / CELL_DEG));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        grid[r * GRID_COLS + c].push(poly);
      }
    }
  }

  cachedLandGrid = grid;
  return grid;
}

function pointInRing(lng: number, lat: number, ring: number[][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0];
    const yi = ring[i][1];
    const xj = ring[j][0];
    const yj = ring[j][1];
    if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

export function isLandCoordinate(lng: number, lat: number): boolean {
  const grid = getLandSpatialGrid();
  const col = Math.max(0, Math.min(GRID_COLS - 1, Math.floor((lng + 180) / CELL_DEG)));
  const row = Math.max(0, Math.min(GRID_ROWS - 1, Math.floor((lat + 90) / CELL_DEG)));
  const candidates = grid[row * GRID_COLS + col];
  for (let i = 0; i < candidates.length; i++) {
    const poly = candidates[i];
    if (lng < poly.minX || lng > poly.maxX || lat < poly.minY || lat > poly.maxY) continue;
    if (pointInRing(lng, lat, poly.rings[0])) {
      let inHole = false;
      for (let h = 1; h < poly.rings.length; h++) {
        if (pointInRing(lng, lat, poly.rings[h])) {
          inHole = true;
          break;
        }
      }
      if (!inHole) return true;
    }
  }
  return false;
}

export function latLngToCartesian(
  lat: number,
  lng: number,
  radius: number
): [number, number, number] {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((lng + 180) * Math.PI) / 180;
  const x = -radius * Math.sin(phi) * Math.cos(theta);
  const y = radius * Math.cos(phi);
  const z = radius * Math.sin(phi) * Math.sin(theta);
  return [x, y, z];
}

export interface LandDotGeometryData {
  dotPositions: Float32Array;
  networkSegments: Float32Array;
}

const cachedDotData = new Map<string, LandDotGeometryData>();

/**
 * Generates dense Fibonacci-sphere land dots + a single static nearest-neighbor
 * LineSegments buffer (<= 3000 segments, distributed uniformly across all continents)
 * from the locally bundled world-atlas 110m country dataset.
 */
export function buildLandGeometryData(
  radius: number,
  sampleCount: number,
  includeNetwork: boolean
): LandDotGeometryData {
  const cacheKey = `${radius}:${sampleCount}:${includeNetwork ? 1 : 0}`;
  const existing = cachedDotData.get(cacheKey);
  if (existing) return existing;

  const coords: number[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));

  for (let i = 0; i < sampleCount; i++) {
    const yNorm = 1 - (i / (sampleCount - 1)) * 2;
    const r = Math.sqrt(Math.max(0, 1 - yNorm * yNorm));
    const theta = golden * i;
    const lat = (Math.asin(yNorm) * 180) / Math.PI;
    const lng = (Math.atan2(Math.sin(theta) * r, Math.cos(theta) * r) * 180) / Math.PI;
    if (!isLandCoordinate(lng, lat)) continue;
    const [x, y, z] = latLngToCartesian(lat, lng, radius);
    coords.push(x, y, z);
  }

  const dotPositions = new Float32Array(coords);
  if (!includeNetwork || coords.length === 0) {
    const res = { dotPositions, networkSegments: new Float32Array(0) };
    cachedDotData.set(cacheKey, res);
    return res;
  }

  // Build nearest-neighbor network lines evenly across all latitudes (<= 3000 segments)
  const count = coords.length / 3;
  const cellSize = 0.085;
  const spatial = new Map<string, number[]>();

  for (let i = 0; i < count; i++) {
    const x = coords[i * 3];
    const y = coords[i * 3 + 1];
    const z = coords[i * 3 + 2];
    const key = `${Math.floor(x / cellSize)},${Math.floor(y / cellSize)},${Math.floor(z / cellSize)}`;
    const bucket = spatial.get(key);
    if (bucket) bucket.push(i);
    else spatial.set(key, [i]);
  }

  const maxSegments = 3000;
  const segCoords: number[] = [];
  const maxDistSq = 0.072 * 0.072;
  // Distribute sampling uniformly so Southern Hemisphere continents get equal network lines
  const skipModulo = count > maxSegments ? Math.ceil(count / (count - maxSegments)) : 0;

  for (let i = 0; i < count && segCoords.length < maxSegments * 6; i++) {
    if (skipModulo > 0 && i % skipModulo === 0) continue;

    const x = coords[i * 3];
    const y = coords[i * 3 + 1];
    const z = coords[i * 3 + 2];
    const kx = Math.floor(x / cellSize);
    const ky = Math.floor(y / cellSize);
    const kz = Math.floor(z / cellSize);

    let bestJ = -1;
    let bestD2 = maxDistSq;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = spatial.get(`${kx + dx},${ky + dy},${kz + dz}`);
          if (!bucket) continue;
          for (let b = 0; b < bucket.length; b++) {
            const j = bucket[b];
            if (j <= i) continue;
            const d2 =
              (x - coords[j * 3]) ** 2 +
              (y - coords[j * 3 + 1]) ** 2 +
              (z - coords[j * 3 + 2]) ** 2;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestJ = j;
            }
          }
        }
      }
    }

    if (bestJ >= 0) {
      segCoords.push(
        x,
        y,
        z,
        coords[bestJ * 3],
        coords[bestJ * 3 + 1],
        coords[bestJ * 3 + 2]
      );
    }
  }

  const res = {
    dotPositions,
    networkSegments: new Float32Array(segCoords),
  };
  cachedDotData.set(cacheKey, res);
  return res;
}

let cachedFlatDots: Array<{ lng: number; lat: number }> | null = null;

/**
 * Lightweight 2D land dot samples from world-atlas 110m for the no-WebGL flat map fallback.
 */
export function getFlatWorldMapDots(): Array<{ lng: number; lat: number }> {
  if (cachedFlatDots) return cachedFlatDots;
  const dots: Array<{ lng: number; lat: number }> = [];
  for (let lat = -58; lat <= 78; lat += 4) {
    for (let lng = -176; lng <= 176; lng += 4) {
      if (isLandCoordinate(lng, lat)) {
        dots.push({ lng, lat });
      }
    }
  }
  cachedFlatDots = dots;
  return dots;
}
