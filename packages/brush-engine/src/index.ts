export {
  BLEND_MODES,
  type BlendMode,
  type LayerInput,
  type Region,
  applyCoverage,
  compositeLayers,
} from './composite.js';
export { type Dab, type ShapeKind, shapePoints, smoothPoints, walkPath } from './path.js';
export { Coverage, type Raster, cloneRaster, createRaster, hashRaster } from './raster.js';
export { StrokeRandom } from './random.js';
export { type RenderContext, renderStroke, renderStrokes } from './render.js';
export { BUILTIN_STENCILS, type StencilMask, maskFromAlpha, sampleMask } from './stencils.js';
export { DRIP_DWELL_MS } from './tools.js';
