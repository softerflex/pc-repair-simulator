import * as THREE from 'three';

const MAX_PC_TEXTURE_CACHE_ENTRIES = 120;

const textureCache = new Map<string, THREE.CanvasTexture>();

/**
 * Persistent LRU cache for procedural PC hardware CanvasTextures.
 * Eliminates redundant 2D canvas repaints and GPU texture re-uploads across
 * zone switches, cable toggles, and topology rebuilds.
 *
 * IMPORTANT: Callers MUST NOT dispose textures returned by this cache inside
 * scene disposal — only cache eviction or `clearPcTextureCache()` disposes them.
 */
export function getOrCreateCachedTexture(
  key: string,
  width: number,
  height: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const existing = textureCache.get(key);
  if (existing) {
    // Refresh LRU recency
    textureCache.delete(key);
    textureCache.set(key, existing);
    return existing;
  }

  let canvas: HTMLCanvasElement | undefined;
  if (typeof document !== 'undefined') {
    canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      draw(ctx, width, height);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.userData = { ...tex.userData, cached: true, cacheKey: key };
  tex.needsUpdate = true;

  textureCache.set(key, tex);

  if (textureCache.size > MAX_PC_TEXTURE_CACHE_ENTRIES) {
    const oldestKey = textureCache.keys().next().value;
    if (oldestKey !== undefined) {
      const oldestTex = textureCache.get(oldestKey);
      textureCache.delete(oldestKey);
      oldestTex?.dispose();
    }
  }

  return tex;
}

export function getPcTextureCacheSize(): number {
  return textureCache.size;
}

export function clearPcTextureCache(): void {
  for (const tex of textureCache.values()) {
    tex.dispose();
  }
  textureCache.clear();
}
