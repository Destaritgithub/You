// Human-friendly messages for YouTube IFrame Player API error codes.
// https://developers.google.com/youtube/iframe_api_reference#onError

export const EMBED_BLOCKED_MESSAGE =
  'This video does not allow embedding — choose another video.'

export function ytErrorMessage(code: number): string {
  switch (code) {
    case 2:
      return 'Invalid video id — check the YouTube link.'
    case 5:
      return 'This video could not be played in the HTML5 player.'
    case 100:
      return 'This video was removed or is private.'
    case 101:
    case 150:
      return EMBED_BLOCKED_MESSAGE
    default:
      return `Playback error (code ${code}).`
  }
}

/** True for errors that mean "pick a different video" (embedding disabled). */
export function isEmbedBlocked(code: number): boolean {
  return code === 101 || code === 150
}
