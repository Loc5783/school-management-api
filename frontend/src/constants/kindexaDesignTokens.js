/**
 * Bộ Design Tokens & Đường dẫn Asset chuẩn của thương hiệu Kindexa – Hệ thống Quản lý Mầm non.
 */

export const KINDEXA_DESIGN_TOKENS = Object.freeze({
  brand: {
    primary: '#80D629',
    primaryDark: '#237B3D',
    primaryHover: '#1B632F',
    lime: '#C8F28A',
    limeSoft: '#ECFAD4',
    cream: '#FFFEF6',
    creamWarm: '#FFFBF0',
    sun: '#FFCE42',
    sunSoft: '#FFF5CC',
    navy: '#21365A',
    pink: '#FFB0A7',
  },
  light: {
    background: '#FFFBF0',
    surface: '#FFFFFF',
    sidebarBg: '#FFFDF7',
    text: '#21365A',
    textSecondary: '#52616E',
    primaryButton: '#237B3D',
    onPrimary: '#FFFFFF',
    border: '#D4DDD2',
    borderSoft: '#E2ECD9',
  },
  radius: {
    input: '16px',
    card: '20px',
    button: '16px',
    pill: '999px',
  },
  typography: {
    heading: "'Quicksand', 'Nunito', 'Be Vietnam Pro', sans-serif",
    body: "'Nunito', 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, sans-serif",
  },
});

export const KINDEXA_ASSETS = Object.freeze({
  logos: {
    appIconRounded: '/brand/logo/app_icon_rounded.svg',
    appIconPng512: '/brand/logo/app_icon_rounded_512.png',
    appIconSvg: '/brand/logo/app_icon_rounded.svg',
    mascotGlass: '/brand/logo/mascot_glass_512.png',
    horizontalLightSvg: '/brand/logo/logo_horizontal_light.svg',
    horizontalLightPng: '/brand/logo/logo_horizontal_light.png',
    verticalLightSvg: '/brand/logo/logo_vertical_light.svg',
  },
  illustrations3D: {
    appIconTransparent: '/brand/illustrations/glass_app_icon_transparent_512.webp',
    fullBody: '/brand/illustrations/glass_full_body_512.webp',
    horizontalLockup: '/brand/illustrations/glass_horizontal_512.webp',
    verticalLockup: '/brand/illustrations/glass_vertical_512.webp',
    badge: '/brand/illustrations/glass_badge_512.webp',
  },
  mascot2D: {
    wave: '/brand/mascot-2d/wave.svg',
    reading: '/brand/mascot-2d/reading.svg',
    celebrate: '/brand/mascot-2d/celebrate.svg',
    holdingHeart: '/brand/mascot-2d/holding_heart.svg',
    searching: '/brand/mascot-2d/searching.svg',
    face: '/brand/mascot-2d/face.svg',
    empty: '/brand/mascot-2d/state_empty.svg',
    noResults: '/brand/mascot-2d/state_no_results.svg',
    offline: '/brand/mascot-2d/state_offline.svg',
    success: '/brand/mascot-2d/state_success.svg',
    error: '/brand/mascot-2d/state_error.svg',
    loading: '/brand/mascot-2d/state_loading.svg',
  },
  backgrounds: {
    meadowSoftPortrait: '/brand/backgrounds/light_soft_1080x1920.webp',
    meadowMinimalWide: '/brand/backgrounds/light_minimal_1920x1080.svg',
    meadowMinimalBanner: '/brand/backgrounds/light_minimal_1024x500.svg',
  },
  patterns: {
    sproutTile: '/brand/patterns/sprout_tile.svg',
    flowerTile: '/brand/patterns/flower_tile.svg',
    cloudTile: '/brand/patterns/cloud_tile.svg',
  },
  graphics: {
    sun: '/brand/graphics/sun.svg',
    hills: '/brand/graphics/hills.svg',
    flower: '/brand/graphics/flower.svg',
    leafPair: '/brand/graphics/leaf_pair.svg',
    cloud: '/brand/graphics/cloud.svg',
    heart: '/brand/graphics/heart.svg',
    star: '/brand/graphics/star.svg',
  },
});

export const HOA_NANG_DESIGN_TOKENS = KINDEXA_DESIGN_TOKENS;
export const HOA_NANG_ASSETS = KINDEXA_ASSETS;

