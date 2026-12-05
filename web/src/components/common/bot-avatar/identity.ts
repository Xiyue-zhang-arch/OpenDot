/** Stable across browsers, routes and refresh; never derive identity from a name. */
export function avatarIdentity(botId: string) {
  let hash = 2166136261;
  for (let i = 0; i < botId.length; i++)
    hash = Math.imul(hash ^ botId.charCodeAt(i), 16777619);
  const seed = hash >>> 0;
  return {
    seed: seed.toString(16).padStart(8, '0'),
    palette: (seed >>> 24) % 3,
    shape: (seed >>> 8) % 3,
    tilt: ((seed >>> 16) % 9) - 4,
    gaze: ((seed >>> 20) % 5) - 2,
    phase: -(seed % 8000) / 1000,
  };
}
/** Only server-uploaded local avatar paths need the application's deployment base. */
export function avatarImageUrl(imageUrl: string, appBase: string) {
  if (!imageUrl.startsWith('/api/auth/avatars/') || appBase === '/')
    return imageUrl;
  return appBase.replace(/\/+$/, '') + imageUrl;
}
export function avatarColor(color?: string | null) {
  if (!color || !/^#(?:[\da-f]{3}|[\da-f]{6})$/i.test(color)) return undefined;
  // The chosen color is a pigment for the translucent body and outline. Eyes
  // follow the actual page theme, not the raw pigment's luminance: white eyes
  // on a dark pigment's pale 20%-opacity body would otherwise disappear.
  return {
    '--avatar-shell': color,
  };
}
