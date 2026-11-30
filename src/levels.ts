import type {LevelConfig, WorldTheme} from './types.ts';

export const WORLD_THEMES: WorldTheme[] = [
  {
    worldIndex: 1,
    name: 'Meadow',
    skyTop: [199, 82, 64],
    skyBottom: [195, 88, 86],
    pipeMain: [122, 54, 42],
    pipeAccent: [118, 66, 58],
    groundTop: [96, 58, 46],
    groundBody: [36, 44, 62],
    accentDetail: '#fef9c3',
    motif: 'meadow',
  },
  {
    worldIndex: 2,
    name: 'Forest',
    skyTop: [176, 48, 48],
    skyBottom: [158, 46, 74],
    pipeMain: [148, 52, 30],
    pipeAccent: [142, 58, 44],
    groundTop: [132, 46, 30],
    groundBody: [28, 38, 34],
    accentDetail: '#bbf7d0',
    motif: 'forest',
  },
  {
    worldIndex: 3,
    name: 'Desert',
    skyTop: [28, 85, 62],
    skyBottom: [42, 92, 80],
    pipeMain: [34, 62, 46],
    pipeAccent: [40, 74, 62],
    groundTop: [36, 72, 56],
    groundBody: [30, 56, 44],
    accentDetail: '#fde68a',
    motif: 'desert',
  },
  {
    worldIndex: 4,
    name: 'Beach',
    skyTop: [192, 88, 56],
    skyBottom: [182, 82, 82],
    pipeMain: [174, 64, 40],
    pipeAccent: [172, 72, 56],
    groundTop: [45, 78, 66],
    groundBody: [40, 62, 54],
    accentDetail: '#fffbeb',
    motif: 'beach',
  },
  {
    worldIndex: 5,
    name: 'Snowfields',
    skyTop: [212, 54, 66],
    skyBottom: [204, 62, 88],
    pipeMain: [198, 56, 48],
    pipeAccent: [195, 72, 68],
    groundTop: [200, 35, 92],
    groundBody: [210, 32, 74],
    accentDetail: '#ffffff',
    motif: 'snow',
  },
  {
    worldIndex: 6,
    name: 'Sunset City',
    skyTop: [262, 46, 36],
    skyBottom: [18, 88, 64],
    pipeMain: [338, 56, 42],
    pipeAccent: [346, 68, 56],
    groundTop: [264, 28, 30],
    groundBody: [258, 26, 20],
    accentDetail: '#fed7aa',
    motif: 'sunset_city',
  },
  {
    worldIndex: 7,
    name: 'Night City',
    skyTop: [232, 52, 14],
    skyBottom: [226, 44, 28],
    pipeMain: [202, 68, 40],
    pipeAccent: [196, 82, 56],
    groundTop: [228, 32, 24],
    groundBody: [228, 34, 14],
    accentDetail: '#fde047',
    motif: 'night_city',
  },
  {
    worldIndex: 8,
    name: 'Volcano',
    skyTop: [8, 58, 18],
    skyBottom: [18, 78, 36],
    pipeMain: [12, 34, 28],
    pipeAccent: [16, 88, 50],
    groundTop: [14, 72, 32],
    groundBody: [8, 36, 16],
    accentDetail: '#fb923c',
    motif: 'volcano',
  },
  {
    worldIndex: 9,
    name: 'Deep Ocean',
    skyTop: [214, 76, 16],
    skyBottom: [196, 72, 32],
    pipeMain: [184, 62, 34],
    pipeAccent: [176, 76, 52],
    groundTop: [196, 48, 26],
    groundBody: [208, 48, 16],
    accentDetail: '#67e8f9',
    motif: 'ocean',
  },
  {
    worldIndex: 10,
    name: 'Space',
    skyTop: [248, 52, 8],
    skyBottom: [262, 48, 18],
    pipeMain: [258, 52, 42],
    pipeAccent: [268, 76, 62],
    groundTop: [254, 34, 28],
    groundBody: [250, 38, 14],
    accentDetail: '#e9d5ff',
    motif: 'space',
  },
];

function hsl(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(4, Math.min(98, Math.round(s)));
  const lum = Math.max(4, Math.min(96, Math.round(l)));
  return `hsl(${Math.round(hue)}, ${sat}%, ${lum}%)`;
}

function shiftColor(
  base: [number, number, number],
  dh: number,
  ds: number,
  dl: number
): string {
  return hsl(base[0] + dh, base[1] + ds, base[2] + dl);
}

export function getLevelConfig(rawLevel: number): LevelConfig {
  const level = Math.max(1, Math.min(100, Math.floor(rawLevel)));
  const worldIdx = Math.floor((level - 1) / 10);
  const subLevel = ((level - 1) % 10) + 1; // 1..10
  const world = WORLD_THEMES[worldIdx];

  // Shift hues/luminance across sub-levels 1..10 so every single level 1..100 has unique sky, pipe, and ground colours.
  const subProgress = (subLevel - 1) / 9; // 0..1
  const skyHueShift = (subLevel - 5) * 2.6;
  const skyLumShift = (0.5 - subProgress) * 9;
  const pipeHueShift = (subLevel - 5) * 3.2;
  const pipeLumShift = (subProgress - 0.5) * 8;
  const groundHueShift = (subLevel - 5) * 2.2;
  const groundLumShift = (0.5 - subProgress) * 7;

  const skyTopColor = shiftColor(world.skyTop, skyHueShift, subProgress * 4, skyLumShift);
  const skyBottomColor = shiftColor(
    world.skyBottom,
    skyHueShift * 0.8,
    -subProgress * 3,
    skyLumShift * 0.8
  );

  const pipeBodyColor = shiftColor(world.pipeMain, pipeHueShift, 0, pipeLumShift);
  const pipeHighlightColor = shiftColor(world.pipeAccent, pipeHueShift, 6, pipeLumShift + 10);
  const pipeShadowColor = shiftColor(world.pipeMain, pipeHueShift, -4, pipeLumShift - 14);
  const pipeRimColor = shiftColor(world.pipeAccent, pipeHueShift, 4, pipeLumShift + 4);

  const groundTopColor = shiftColor(world.groundTop, groundHueShift, 0, groundLumShift);
  const groundBodyColor = shiftColor(world.groundBody, groundHueShift, 0, groundLumShift);
  const groundStripeColor = shiftColor(world.groundTop, groundHueShift + 4, 4, groundLumShift - 10);

  // Determine legible HUD text contrast depending on sky top luminance
  const avgSkyTopLum = world.skyTop[2] + skyLumShift;
  const hudTextColor = avgSkyTopLum > 54 ? '#0f172a' : '#f8fafc';

  // Smooth difficulty curve from Level 1 (very easy) to Level 100 (genuinely hard)
  const t = (level - 1) / 99;
  const gap = Math.round(174 - 82 * Math.pow(t, 0.85)); // 174px -> 92px
  const speed = Number((1.65 + 2.2 * Math.pow(t, 0.9)).toFixed(3)); // 1.65 -> 3.85 px/frame
  const spacing = Math.round(226 - 54 * t); // 226px -> 172px

  let moveAmp = 0;
  let moveFreq = 0;
  if (level >= 16) {
    const mt = (level - 16) / 84;
    moveAmp = Math.round(14 + 34 * Math.pow(mt, 0.85)); // 14px -> 48px
    moveFreq = Number((1.3 + 1.3 * mt).toFixed(3)); // 1.3 -> 2.6 rad/s
  }

  return {
    level,
    worldNumber: world.worldIndex,
    worldName: world.name,
    subLevel,
    motif: world.motif,
    skyTopColor,
    skyBottomColor,
    pipeBodyColor,
    pipeHighlightColor,
    pipeShadowColor,
    pipeRimColor,
    groundTopColor,
    groundBodyColor,
    groundStripeColor,
    hudTextColor,
    gap,
    speed,
    spacing,
    moveAmp,
    moveFreq,
  };
}
