/* Distortion waves for React: <DistortionWave>, plus the WaveController,
   model and renderer for drawing the wave without React. */

export { DistortionWave } from "./DistortionWave";
export type { DistortionWaveHandle, DistortionWaveProps } from "./DistortionWave";

export { WaveController } from "./controller";
export type { PaletteLike, PlayOptions, SourceLike, WaveOptions, WaveStyleInput } from "./controller";

export {
  bezierEase,
  COVER_ZONE,
  defaultStyle,
  duration,
  hexToRgb,
  LUMPS,
  makeParticles,
  newFront,
  PALETTES,
  particleAt,
  rgbToHex,
  rimLumps,
  singlePalette,
  smooth,
  waveFront,
} from "./model";
export type { Front, Palette, PaletteName, Particle, Point, Rect, RGB, Spot, WaveStyle, WaveType } from "./model";

export { WaveRenderer } from "./renderer";
export type { DotBuffer, FrameOptions, RendererOptions, ScreenSlot } from "./renderer";

export { backgroundOf, snapshot } from "./capture";
export type { CaptureFunction, CaptureRequest, Snapshot, SnapshotOptions } from "./capture";
