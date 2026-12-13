import { useEffect, useRef, useState, useCallback } from 'react'
import { io, type Socket } from 'socket.io-client'
import type { StudentSelf } from './api'

interface Props {
  token: string
  student: StudentSelf
  onSignOut: () => void
}

type RemoteState =
  | 'joined' | 'loading' | 'cued' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error'

interface Command {
  type: 'play' | 'pause' | 'restart' | 'seek' | 'setVolume' | 'mute' | 'unmute' | 'loadVideo'
  seconds?: number
  volume?: number
  videoId?: string
  autoplay?: boolean
}

function detectDevice(): 'phone' | 'tablet' | 'desktop' {
  const ua = navigator.userAgent
  if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(ua)) return 'tablet'
  if (/Mobi|Android|iPhone|iPod|Windows Phone/i.test(ua)) return 'phone'
  return 'desktop'
}

function ytMessage(code: number): string {
  if (code === 101 || code === 150) return 'This video does not allow embedding — ask your teacher for another.'
  if (code === 100) return 'This video was removed or is private.'
  if (code === 2) return 'Invalid video.'
  return 'Playback error (' + code + ').'
}

// Load the YouTube IFrame API once.
let ytReady: Promise<void> | null = null
function loadYT(): Promise<void> {
  if (window.YT?.Player) return Promise.resolve()
  if (ytReady) return ytReady
  ytReady = new Promise<void>((resolve) => {
    window.onYouTubeIframeAPIReady = () => resolve()
    const s = document.createElement('script')
    s.src = 'https://www.youtube.com/iframe_api'
    document.head.appendChild(s)
  })
  return ytReady
}

const STATE_LABEL: Record<RemoteState, string> = {
  joined: 'Ready', loading: 'Loading…', cued: 'Ready', playing: 'Playing',
  paused: 'Paused', buffering: 'Buffering…', ended: 'Finished', error: 'Error'
}

export default function ClassRoom({ token, student, onSignOut }: Props): JSX.Element {
  const [connected, setConnected] = useState(false)
  const [joined, setJoined] = useState(false)
  const [state, setState] = useState<RemoteState>('loading')
  const [videoId, setVideoId] = useState<string | null>(student.videoId)
  const [error, setError] = useState('')

  const socketRef = useRef<Socket | null>(null)
  const playerRef = useRef<YTPlayer | null>(null)
  const wakeRef = useRef<WakeLockSentinelLike | null>(null)
  // Refs mirror state for use inside stable callbacks / intervals.
  const stateRef = useRef<RemoteState>('loading')
  const visibleRef = useRef<boolean>(!document.hidden)
  const videoIdRef = useRef<string | null>(student.videoId)
  const joinedRef = useRef(false)

  const setStateBoth = (s: RemoteState): void => {
    stateRef.current = s
    setState(s)
  }

  const report = useCallback((): void => {
    const p = playerRef.current
    socketRef.current?.emit('student:status', {
      state: stateRef.current,
      position: p ? p.getCurrentTime() || 0 : 0,
      duration: p ? p.getDuration() || 0 : 0,
      visible: visibleRef.current,
      videoId: videoIdRef.current
    })
  }, [])

  // --- Wake Lock: keep the screen on while playing & visible ---
  const acquireWake = useCallback(async (): Promise<void> => {
    try {
      if (navigator.wakeLock && !wakeRef.current) {
        wakeRef.current = await navigator.wakeLock.request('screen')
      }
    } catch {
      /* not supported / denied — non-fatal */
    }
  }, [])
  const releaseWake = useCallback((): void => {
    try {
      wakeRef.current?.release()
    } catch {
      /* ignore */
    }
    wakeRef.current = null
  }, [])

  const onPlayerState = useCallback(
    (ytState: number): void => {
      const map: Record<number, RemoteState> = {
        [-1]: 'cued', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued'
      }
      const s = map[ytState] ?? 'cued'
      setStateBoth(s)
      setError('')
      if (s === 'playing' && visibleRef.current) void acquireWake()
      else releaseWake()
      report()
    },
    [acquireWake, releaseWake, report]
  )

  const createPlayer = useCallback(
    (vid: string): void => {
      if (playerRef.current) {
        playerRef.current.cueVideoById(vid)
        return
      }
      playerRef.current = new window.YT!.Player('yt-holder', {
        width: '100%',
        height: '100%',
        videoId: vid,
        playerVars: { autoplay: 0, controls: 1, rel: 0, modestbranding: 1, playsinline: 1, fs: 1 },
        events: {
          onReady: () => {
            try {
              playerRef.current?.setVolume(100)
            } catch {
              /* ignore */
            }
            setStateBoth('cued')
            report()
          },
          onStateChange: (e) => onPlayerState(e.data),
          onError: (e) => {
            setError(ytMessage(e.data))
            setStateBoth('error')
            report()
          }
        }
      })
    },
    [onPlayerState, report]
  )

  const applyCommand = useCallback(
    (cmd: Command): void => {
      const p = playerRef.current
      if (cmd.type === 'loadVideo' && cmd.videoId) {
        videoIdRef.current = cmd.videoId
        setVideoId(cmd.videoId)
        if (!p) {
          if (window.YT?.Player) createPlayer(cmd.videoId)
          return
        }
        if (cmd.autoplay && joinedRef.current) p.loadVideoById(cmd.videoId)
        else p.cueVideoById(cmd.videoId)
        return
      }
      if (!p) return
      try {
        switch (cmd.type) {
          case 'play': p.playVideo(); break
          case 'pause': p.pauseVideo(); break
          case 'restart': p.seekTo(0, true); p.playVideo(); break
          case 'seek': if (typeof cmd.seconds === 'number') p.seekTo(cmd.seconds, true); break
          case 'setVolume': if (typeof cmd.volume === 'number') { p.setVolume(cmd.volume); if (cmd.volume > 0) p.unMute() } break
          case 'mute': p.mute(); break
          case 'unmute': p.unMute(); break
        }
      } catch {
        /* ignore */
      }
      setTimeout(report, 150)
    },
    [createPlayer, report]
  )

  // --- setup: socket + YT, once ---
  useEffect(() => {
    const socket = io({
      auth: { role: 'student', token, deviceType: detectDevice() },
      transports: ['websocket', 'polling'],
      reconnection: true
    })
    socketRef.current = socket
    socket.on('connect', () => {
      setConnected(true)
      report()
    })
    socket.on('disconnect', () => setConnected(false))
    socket.on('connect_error', (e) => setError(e.message))
    socket.on('assigned', (msg: { videoId: string | null }) => {
      videoIdRef.current = msg.videoId
      setVideoId(msg.videoId)
      if (msg.videoId) {
        if (window.YT?.Player) createPlayer(msg.videoId)
        else void loadYT().then(() => createPlayer(msg.videoId as string))
      }
    })
    socket.on('command', (cmd: Command) => applyCommand(cmd))

    void loadYT().then(() => {
      if (videoIdRef.current) createPlayer(videoIdRef.current)
      else setStateBoth('joined')
    })

    const onVis = (): void => {
      visibleRef.current = !document.hidden
      if (document.hidden) releaseWake()
      else if (stateRef.current === 'playing') void acquireWake()
      report()
    }
    document.addEventListener('visibilitychange', onVis)

    // Heartbeat every 10s while playing & visible.
    const hb = setInterval(() => {
      if (stateRef.current === 'playing' && visibleRef.current) report()
    }, 10_000)

    return () => {
      clearInterval(hb)
      document.removeEventListener('visibilitychange', onVis)
      releaseWake()
      socket.close()
      try {
        playerRef.current?.destroy()
      } catch {
        /* ignore */
      }
      playerRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token])

  // "Join class" unlocks audio within the user gesture.
  const join = async (): Promise<void> => {
    joinedRef.current = true
    setJoined(true)
    await acquireWake()
    const p = playerRef.current
    if (p && videoIdRef.current) {
      // Gesture-unlock trick: mute, play briefly, then pause & unmute so the
      // teacher's remote Play can start with sound later.
      try {
        p.mute()
        p.playVideo()
        setTimeout(() => {
          try {
            p.pauseVideo()
            p.unMute()
            p.setVolume(100)
          } catch {
            /* ignore */
          }
        }, 450)
      } catch {
        /* ignore */
      }
    }
    report()
  }

  // Tapping the video re-tries the audio unlock (fallback on some phones).
  const tapVideo = (): void => {
    if (!joined) return
    try {
      playerRef.current?.playVideo()
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="room">
      <header className="roombar">
        <span className={`cdot ${connected ? 'ok' : ''}`} />
        <span className="who">{student.name.split(' ')[0]}</span>
        {student.verified && <span className="vbadge">✓</span>}
        <span className="rstate">{STATE_LABEL[state]}</span>
        <button className="link small" onClick={onSignOut}>Sign out</button>
      </header>

      <div className="stage" onClick={tapVideo}>
        <div id="yt-holder" className="yt" />
        {!videoId && (
          <div className="overlay">
            <div className="logo">🎬</div>
            <p>Waiting for your teacher to start a video…</p>
          </div>
        )}
        {videoId && !joined && (
          <div className="overlay join" onClick={(e) => { e.stopPropagation(); void join() }}>
            <div className="logo">▶️</div>
            <button className="primary" onClick={(e) => { e.stopPropagation(); void join() }}>
              Join class
            </button>
            <p className="note">Tap to allow video & sound. Your teacher controls playback.</p>
          </div>
        )}
      </div>

      {error && <div className="error room-error">{error}</div>}
      {joined && (
        <p className="note foot">
          Keep this tab open and your screen on. {!connected && 'Reconnecting…'}
        </p>
      )}
    </div>
  )
}
