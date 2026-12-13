// Minimal typings for the YouTube IFrame Player API used by ClassRoom.
interface YTPlayer {
  playVideo(): void
  pauseVideo(): void
  seekTo(seconds: number, allowSeekAhead: boolean): void
  mute(): void
  unMute(): void
  setVolume(v: number): void
  getCurrentTime(): number
  getDuration(): number
  loadVideoById(id: string): void
  cueVideoById(id: string): void
  getPlayerState(): number
  destroy(): void
}

interface YTNamespace {
  Player: new (
    el: HTMLElement | string,
    opts: {
      width?: string | number
      height?: string | number
      videoId?: string
      playerVars?: Record<string, unknown>
      events?: {
        onReady?: () => void
        onStateChange?: (e: { data: number }) => void
        onError?: (e: { data: number }) => void
      }
    }
  ) => YTPlayer
  PlayerState: { ENDED: 0; PLAYING: 1; PAUSED: 2; BUFFERING: 3; CUED: 5; UNSTARTED: -1 }
}

interface WakeLockSentinelLike {
  release(): Promise<void>
}
interface Navigator {
  wakeLock?: { request(type: 'screen'): Promise<WakeLockSentinelLike> }
}

interface Window {
  YT?: YTNamespace
  onYouTubeIframeAPIReady?: () => void
}
