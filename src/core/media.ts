/**
 * Token images that are videos: a token texture can be a `.webm` (DAS · Animations puts an animated JB2A asset on
 * summons; a GM can set one too). An `<img>` tag doesn't play a video: it shows broken. Pure: the extension list
 * comes from core (`CONST.VIDEO_FILE_EXTENSIONS`, common/constants.mjs:1654), passed in by the adapter.
 */

/**
 * Does the path name a video? Same rule as core (`VideoHelper.hasVideoExtension`,
 * client/helpers/media/video-helper.mjs:100): the extension, with or without a `?…` query, case-insensitive.
 * @param {string} src
 * @param {string[]} extensions   e.g. ["m4v", "mp4", "ogv", "webm"]
 */
export function isVideoSrc(src, extensions) {
  if ( !src || (typeof src !== "string") || !extensions?.length ) return false;
  const path = src.split(/[?#]/)[0].toLowerCase();
  return extensions.some(ext => path.endsWith(`.${String(ext).toLowerCase()}`));
}

/**
 * What an `<img>` tag should show for `src`: the image itself; for a video, its thumbnail (first frame, already
 * computed) if there is one, else the fallback image (the actor's portrait), else nothing.
 * @param {object} args
 * @param {string} args.src
 * @param {string[]} args.extensions
 * @param {string|null} [args.thumb]      thumbnail already computed for this video
 * @param {string|null} [args.fallback]   still fallback image
 * @returns {{ src: string|null, video: boolean }}  `video`: the thumbnail must be computed (if `thumb` was missing)
 */
export function stillFor({ src, extensions, thumb = null, fallback = null }: { src: string, extensions: unknown, thumb?: string | null, fallback?: string | null }) {
  if ( !isVideoSrc(src, extensions) ) return { src: src || fallback || null, video: false };
  if ( thumb ) return { src: thumb, video: false };
  const still = isVideoSrc(fallback, extensions) ? null : (fallback || null);
  return { src: still, video: true };
}
