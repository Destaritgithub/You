import { describe, it, expect } from 'vitest'
import {
  parseYouTubeId,
  isValidYouTubeId,
  parseYouTubePlaylistId,
  isValidPlaylistId,
  youtubeThumbnail,
  youtubeWatchUrl,
  youtubePlaylistUrl
} from '../shared/youtube'

const ID = 'dQw4w9WgXcQ' // a real, well-formed 11-char id

describe('parseYouTubeId', () => {
  it('parses standard watch URLs', () => {
    expect(parseYouTubeId(`https://www.youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(parseYouTubeId(`http://youtube.com/watch?v=${ID}`)).toBe(ID)
  })

  it('parses watch URLs with extra params in any order', () => {
    expect(parseYouTubeId(`https://www.youtube.com/watch?v=${ID}&t=42s&list=abc`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube.com/watch?list=abc&v=${ID}&feature=share`)).toBe(ID)
  })

  it('parses youtu.be short links', () => {
    expect(parseYouTubeId(`https://youtu.be/${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://youtu.be/${ID}?t=10`)).toBe(ID)
  })

  it('parses shorts, embed, live, v and e paths', () => {
    expect(parseYouTubeId(`https://www.youtube.com/shorts/${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube.com/embed/${ID}?rel=0`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube.com/live/${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube.com/v/${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube.com/e/${ID}`)).toBe(ID)
  })

  it('handles m., music. and -nocookie hosts and missing scheme', () => {
    expect(parseYouTubeId(`https://m.youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://music.youtube.com/watch?v=${ID}`)).toBe(ID)
    expect(parseYouTubeId(`https://www.youtube-nocookie.com/embed/${ID}`)).toBe(ID)
    expect(parseYouTubeId(`youtube.com/watch?v=${ID}`)).toBe(ID)
  })

  it('accepts a bare 11-character id', () => {
    expect(parseYouTubeId(ID)).toBe(ID)
    expect(parseYouTubeId(`  ${ID}  `)).toBe(ID)
  })

  it('rejects junk, wrong length and non-YouTube hosts', () => {
    expect(parseYouTubeId('')).toBeNull()
    expect(parseYouTubeId(null)).toBeNull()
    expect(parseYouTubeId('not a url')).toBeNull()
    expect(parseYouTubeId('https://vimeo.com/watch?v=' + ID)).toBeNull()
    expect(parseYouTubeId('https://www.youtube.com/watch?v=short')).toBeNull()
    expect(parseYouTubeId('https://www.youtube.com/watch?v=toooolongggggg')).toBeNull()
    expect(parseYouTubeId('https://www.youtube.com/feed/subscriptions')).toBeNull()
  })
})

describe('isValidYouTubeId', () => {
  it('validates id shape', () => {
    expect(isValidYouTubeId(ID)).toBe(true)
    expect(isValidYouTubeId('abc')).toBe(false)
    expect(isValidYouTubeId('')).toBe(false)
    expect(isValidYouTubeId(null)).toBe(false)
    expect(isValidYouTubeId('bad*char!!!!')).toBe(false)
  })
})

describe('url builders', () => {
  it('builds thumbnail and watch URLs', () => {
    expect(youtubeThumbnail(ID)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`)
    expect(youtubeThumbnail(ID, 'mqdefault')).toBe(`https://i.ytimg.com/vi/${ID}/mqdefault.jpg`)
    expect(youtubeWatchUrl(ID)).toBe(`https://www.youtube.com/watch?v=${ID}`)
  })
})

const PL = 'PL9pIXTa65ulawhHOnBkpflwRCTQmKFpJ_' // a real-shaped playlist id

describe('parseYouTubePlaylistId', () => {
  it('parses a /playlist?list= URL (with extra params)', () => {
    expect(parseYouTubePlaylistId(`https://youtube.com/playlist?list=${PL}&si=abc`)).toBe(PL)
    expect(parseYouTubePlaylistId(`https://www.youtube.com/playlist?list=${PL}`)).toBe(PL)
  })

  it('parses the list param on a watch URL', () => {
    expect(parseYouTubePlaylistId(`https://www.youtube.com/watch?v=${ID}&list=${PL}`)).toBe(PL)
  })

  it('accepts a bare playlist id but not a video id', () => {
    expect(parseYouTubePlaylistId(PL)).toBe(PL)
    expect(parseYouTubePlaylistId(ID)).toBeNull() // 11-char video id is not a playlist
  })

  it('returns null when there is no playlist', () => {
    expect(parseYouTubePlaylistId(`https://www.youtube.com/watch?v=${ID}`)).toBeNull()
    expect(parseYouTubePlaylistId('')).toBeNull()
    expect(parseYouTubePlaylistId('https://vimeo.com/playlist?list=' + PL)).toBeNull()
  })

  it('validates playlist id shape and builds a playlist URL', () => {
    expect(isValidPlaylistId(PL)).toBe(true)
    expect(isValidPlaylistId('short')).toBe(false)
    expect(youtubePlaylistUrl(PL)).toBe(`https://www.youtube.com/playlist?list=${PL}`)
  })
})
