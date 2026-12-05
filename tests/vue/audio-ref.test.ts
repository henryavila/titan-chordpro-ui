import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, nextTick, ref, type Ref } from 'vue'
import { setAudioTracks, setAudioUrl, setRehearsalAudio } from '../../src/core/index'
import { TitanChordpro } from '../../src/vue/index'
import TitanChordproAudioRef from '../../src/vue/chrome/TitanChordproAudioRef.vue'
import TitanChordproAudioTracks from '../../src/vue/chrome/TitanChordproAudioTracks.vue'
import { AUDIO_SKIP_SEC, useAudioRef, type AudioRefOpts } from '../../src/vue/use/useAudioRef'
import { useAudioRefBind } from '../../src/vue/use/useAudioRefBind'
import { useAudioPinView } from '../../src/vue/use/useAudioPinView'
import type { AudioPinStore } from '../../src/vue/use/audio-pin'
import type { AudioPinKeepResult } from '../../src/vue/use/audio-pin'
import { audioTrackKey } from '../../src/core/index'
import type { AudioPinRecord } from '../../src/core/index'
import type { AudioTrack } from '../../src/core/index'
import { JESUS_1, loadFixture } from '../helpers/load-fixture'

const observers: ((entries: unknown[]) => void)[] = []
class TestRO {
  constructor(cb: (entries: unknown[]) => void) {
    observers.push(cb)
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const mounted: ReturnType<typeof mount>[] = []
let realRO: typeof ResizeObserver

beforeEach(() => {
  localStorage.clear()
  localStorage.setItem('titan-chordpro:fitSeen', '1')
  observers.length = 0
  realRO = globalThis.ResizeObserver
  globalThis.ResizeObserver = TestRO as unknown as typeof ResizeObserver
  class SilentAudio {
    src = ''
    currentTime = 0
    duration = Number.NaN
    paused = true
    preload = 'metadata'
    play = async () => {}
    pause = () => {}
    load = () => {}
    removeAttribute() {}
    addEventListener() {}
    removeEventListener() {}
  }
  vi.stubGlobal('Audio', SilentAudio)
})
afterEach(() => {
  mounted.splice(0).forEach((w) => w.unmount())
  globalThis.ResizeObserver = realRO
  localStorage.clear()
  Reflect.deleteProperty(navigator, 'mediaSession')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

async function viewerAt(width: number, props: Record<string, unknown> = {}) {
  const w = mount(TitanChordpro, {
    props: {
      source: loadFixture(JESUS_1),
      theme: 'dark',
      autoHide: false,
      songId: 'jesus-1',
      ...props,
    },
    attachTo: document.body,
  })
  mounted.push(w)
  await flushPromises()
  observers.forEach((cb) => cb([{ contentRect: { width, height: 800 } }]))
  await flushPromises()
  return w
}

function hookOf(url: Ref<string | null>, opts: AudioRefOpts) {
  let api!: ReturnType<typeof useAudioRef>
  const Host = defineComponent({
    setup() {
      api = useAudioRef(url, opts)
      return () => null
    },
  })
  const w = mount(Host)
  mounted.push(w)
  return api
}

function fakeAudio() {
  const listeners = new Map<string, Set<() => void>>()
  const attrs: Record<string, string | null> = {}
  const el = {
    currentTime: 0,
    duration: 90,
    paused: true,
    preload: 'metadata',
    get src() {
      return attrs.src ?? ''
    },
    set src(v: string) {
      attrs.src = v
    },
    play: vi.fn(async () => {
      el.paused = false
      listeners.get('play')?.forEach((fn) => fn())
    }),
    pause: vi.fn(() => {
      el.paused = true
      listeners.get('pause')?.forEach((fn) => fn())
    }),
    load: vi.fn(() => {
      if (!attrs.src) {
        queueMicrotask(() => {
          listeners.get('error')?.forEach((fn) => fn())
        })
      }
    }),
    removeAttribute: vi.fn((name: string) => {
      attrs[name] = null
    }),
    getAttribute: (name: string) => attrs[name] ?? null,
    addEventListener: (type: string, fn: () => void) => {
      const set = listeners.get(type) ?? new Set<() => void>()
      set.add(fn)
      listeners.set(type, set)
    },
    removeEventListener: (type: string, fn: () => void) => {
      listeners.get(type)?.delete(fn)
    },
    emit(type: string) {
      listeners.get(type)?.forEach((fn) => fn())
    },
  }
  return el
}

describe('useAudioRef', () => {
  it('plays, skips 10s, and reloads when the URL hash changes', async () => {
    const url = ref<string | null>('https://cdn.sda/a.m4a?h=1')
    const el = fakeAudio()
    const cacheFill = vi.fn(async () => {})
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill,
    })
    await flushPromises()
    expect(el.src).toBe('https://cdn.sda/a.m4a?h=1')
    expect(cacheFill).toHaveBeenCalledWith('https://cdn.sda/a.m4a?h=1')

    await audio.play()
    expect(audio.playing.value).toBe(true)

    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = 'https://cdn.sda/a.m4a?h=2'
    await flushPromises()
    expect(el.pause).toHaveBeenCalled()
    expect(el.src).toBe('https://cdn.sda/a.m4a?h=2')
    expect(audio.playing.value).toBe(true)
    el.emit('loadedmetadata')
    await flushPromises()
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)

    audio.skip(-1)
    expect(el.currentTime).toBe(0)
  })

  it('restarts from 0 when the song changes even if the file URL is the same', async () => {
    const url = ref<string | null>('https://cdn.sda/same.m4a?h=1')
    const identity = ref('s0')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)

    identity.value = 's1'
    await flushPromises()
    expect(el.currentTime).toBe(0)
    expect(audio.current.value).toBe(0)
    expect(el.src).toBe('https://cdn.sda/same.m4a?h=1')
    expect(audio.playing.value).toBe(true)
  })

  it('prefers a cached blob over the network URL', async () => {
    const url = ref<string | null>('https://cdn.sda/a.m4a?h=1')
    const el = fakeAudio()
    const blob = new Blob([new Uint8Array(8)], { type: 'audio/mp4' })
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test')
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => blob,
      cacheFill: async () => {},
    })
    await flushPromises()
    expect(create).toHaveBeenCalled()
    expect(el.src).toBe('blob:test')
    expect(audio.fromCache.value).toBe(true)
    create.mockRestore()
  })

  it('does not treat a paused kind/song reload as a hard failure', async () => {
    const url = ref<string | null>('https://cdn.sda/a.m4a?h=1')
    const el = fakeAudio()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    let waits = 0
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => {
        waits += 1
        if (waits === 1) return null
        await gate
        return null
      },
      cacheFill: async () => {},
    })
    await flushPromises()
    expect(el.src).toBe('https://cdn.sda/a.m4a?h=1')
    expect(audio.error.value).toBe(false)

    url.value = 'https://cdn.sda/b.m4a?h=2'
    await flushPromises()
    expect(audio.error.value).toBe(false)

    release()
    await flushPromises()
    expect(el.src).toBe('https://cdn.sda/b.m4a?h=2')
    expect(audio.error.value).toBe(false)
    expect(el.getAttribute('src')).toBe('https://cdn.sda/b.m4a?h=2')
  })

  it('ignores AbortError from an interrupted play()', async () => {
    const url = ref<string | null>('https://cdn.sda/a.m4a?h=1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    el.play.mockImplementation(async () => {
      throw new DOMException('The play() request was interrupted', 'AbortError')
    })
    await audio.play()
    expect(audio.error.value).toBe(false)
    expect(audio.failed.value.size).toBe(0)
    expect(audio.playing.value).toBe(false)
  })

  it('sets error when the current source cannot play', async () => {
    const url = ref<string | null>('https://cdn.sda/a.m4a?h=1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    el.play.mockImplementation(async () => {
      throw new DOMException('Failed to load', 'NotSupportedError')
    })
    await audio.play()
    expect(audio.error.value).toBe(true)

    url.value = 'https://cdn.sda/b.m4a?h=2'
    await flushPromises()
    expect(audio.error.value).toBe(false)
    el.emit('error')
    expect(audio.error.value).toBe(true)
  })

  it('keeps the position and keeps playing when the track changes', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    expect(audio.playing.value).toBe(true)
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = 'https://cdn.sda/playback.m4a?h=1'
    await flushPromises()
    expect(el.src).toBe('https://cdn.sda/playback.m4a?h=1')
    expect(audio.playing.value).toBe(true)
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)
  })

  it('keeps the position and stays paused when the track changes', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = 'https://cdn.sda/playback.m4a?h=1'
    await flushPromises()
    expect(el.pause).toHaveBeenCalled()
    expect(audio.playing.value).toBe(false)
    expect(el.play).not.toHaveBeenCalled()
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)
  })

  it('keeps the position when switching from a cached blob to the network and back', async () => {
    const sung = 'https://cdn.sda/sung.m4a?h=1'
    const playback = 'https://cdn.sda/playback.m4a?h=1'
    const url = ref<string | null>(sung)
    const identity = ref('song-1')
    const el = fakeAudio()
    const blob = new Blob([new Uint8Array(8)], { type: 'audio/mp4' })
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:sung')
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async (u: string) => (u === sung ? blob : null),
      cacheFill: async () => {},
    })
    await flushPromises()
    expect(audio.fromCache.value).toBe(true)
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = playback
    await flushPromises()
    expect(el.src).toBe(playback)
    expect(audio.fromCache.value).toBe(false)
    el.emit('loadedmetadata')
    await flushPromises()
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)

    url.value = sung
    await flushPromises()
    expect(el.src).toBe('blob:sung')
    expect(audio.fromCache.value).toBe(true)
    el.emit('loadedmetadata')
    await flushPromises()
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)
  })

  it('starts from 0 when the identity and the URL change together', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    identity.value = 'song-2'
    url.value = 'https://cdn.sda/sung.m4a?h=2'
    await flushPromises()
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.currentTime).toBe(0)
    expect(audio.current.value).toBe(0)
  })

  it('resets when the URL becomes null', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    audio.skip(1)

    url.value = null
    await flushPromises()
    expect(el.src).toBe('')
    expect(el.currentTime).toBe(0)
    expect(audio.current.value).toBe(0)
    expect(audio.playing.value).toBe(false)
  })

  it('restores only the latest position when switching again before metadata', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = 'https://cdn.sda/playback.m4a?h=1'
    await flushPromises()
    // No loadedmetadata yet: seeking updates the position that will be restored.
    audio.seek(20)
    url.value = 'https://cdn.sda/piano.m4a?h=1'
    await flushPromises()
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.src).toBe('https://cdn.sda/piano.m4a?h=1')
    expect(el.currentTime).toBe(20)
    expect(audio.current.value).toBe(20)

    // A stale restore from the cancelled loads must not run again.
    el.currentTime = 0
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.currentTime).toBe(0)
  })

  it('keeps the position when a second switch arrives while the first reload is still loading', async () => {
    const sung = 'https://cdn.sda/sung.m4a?h=1'
    const playback = 'https://cdn.sda/playback.m4a?h=1'
    const piano = 'https://cdn.sda/piano.m4a?h=1'
    const url = ref<string | null>(sung)
    const identity = ref('song-1')
    const el = fakeAudio()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    let calls = 0
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => {
        calls += 1
        if (calls > 1) await gate
        return null
      },
      cacheFill: async () => {},
    })
    await flushPromises()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    url.value = playback
    await flushPromises()
    // The first reload is still resolving its cache entry; no new source yet.
    expect(el.src).toBe('')

    url.value = piano
    await flushPromises()
    release()
    await flushPromises()
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.src).toBe(piano)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)
    expect(audio.current.value).toBe(AUDIO_SKIP_SEC)
  })

  it('resumes the last track after two quick switches while playing', async () => {
    const sung = 'https://cdn.sda/sung.m4a?h=1'
    const playback = 'https://cdn.sda/playback.m4a?h=1'
    const piano = 'https://cdn.sda/piano.m4a?h=1'
    const url = ref<string | null>(sung)
    const identity = ref('song-1')
    const el = fakeAudio()
    let release!: () => void
    const gate = new Promise<void>((r) => {
      release = r
    })
    let calls = 0
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => {
        calls += 1
        if (calls === 2) await gate
        return null
      },
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    expect(audio.playing.value).toBe(true)

    url.value = playback
    await flushPromises()
    // The first reload is still resolving its cache entry; nothing new on screen yet.
    expect(el.src).toBe('')

    url.value = piano
    await flushPromises()
    release()
    await flushPromises()
    expect(el.src).toBe(piano)
    expect(audio.playing.value).toBe(true)
  })

  it('does not resume on the next switch after the audio ended', async () => {
    const a = 'https://cdn.sda/a-ended.m4a?h=1'
    const b = 'https://cdn.sda/b-ended.m4a?h=1'
    const c = 'https://cdn.sda/c-ended.m4a?h=1'
    const url = ref<string | null>(a)
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    expect(audio.playing.value).toBe(true)

    url.value = b
    await flushPromises()
    expect(el.src).toBe(b)
    expect(audio.playing.value).toBe(true)

    el.emit('ended')
    expect(audio.playing.value).toBe(false)
    el.play.mockClear()

    url.value = c
    await flushPromises()
    expect(el.src).toBe(c)
    expect(el.play).not.toHaveBeenCalled()
    expect(audio.playing.value).toBe(false)
  })

  it('does not resume on the next switch after the system paused the audio', async () => {
    const a = 'https://cdn.sda/a-sys.m4a?h=1'
    const b = 'https://cdn.sda/b-sys.m4a?h=1'
    const c = 'https://cdn.sda/c-sys.m4a?h=1'
    const url = ref<string | null>(a)
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    await audio.play()
    expect(audio.playing.value).toBe(true)

    url.value = b
    await flushPromises()
    expect(audio.playing.value).toBe(true)

    el.pause()
    expect(audio.playing.value).toBe(false)
    el.play.mockClear()

    url.value = c
    await flushPromises()
    expect(el.src).toBe(c)
    expect(el.play).not.toHaveBeenCalled()
    expect(audio.playing.value).toBe(false)
  })

  it('clamps the kept position to the new track duration', async () => {
    const url = ref<string | null>('https://cdn.sda/sung.m4a?h=1')
    const identity = ref('song-1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      identity,
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    audio.skip(1)
    expect(el.currentTime).toBe(AUDIO_SKIP_SEC)

    el.duration = 4
    url.value = 'https://cdn.sda/short.m4a?h=1'
    await flushPromises()
    el.emit('loadedmetadata')
    await flushPromises()
    expect(el.currentTime).toBe(4)
    expect(audio.current.value).toBe(4)
  })

  it('remembers a URL that failed and forgets it after a successful play', async () => {
    const url = ref<string | null>('https://cdn.sda/broken.m4a?h=1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    el.emit('error')
    expect(audio.failed.value.has('https://cdn.sda/broken.m4a?h=1')).toBe(true)

    el.emit('play')
    expect(audio.failed.value.has('https://cdn.sda/broken.m4a?h=1')).toBe(false)
  })

  it('adds a failed URL when play() rejects with a non-abort error', async () => {
    const url = ref<string | null>('https://cdn.sda/broken.m4a?h=1')
    const el = fakeAudio()
    const audio = hookOf(url, {
      createAudio: () => el as unknown as HTMLAudioElement,
      cacheMatch: async () => null,
      cacheFill: async () => {},
    })
    await flushPromises()
    el.play.mockImplementation(async () => {
      throw new DOMException('Failed to load', 'NotSupportedError')
    })
    await audio.play()
    expect(audio.failed.value.has('https://cdn.sda/broken.m4a?h=1')).toBe(true)
  })
})

describe('TitanChordproAudioRef', () => {
  const sungTrack = { group: '', name: 'Cantado', url: 'https://cdn.sda/cantado.m4a?h=1' }
  const playbackTrack = { group: '', name: 'Playback', url: 'https://cdn.sda/playback.m4a?h=1' }
  const base = {
    playing: false,
    current: 12,
    duration: 90,
    error: false,
    title: 'Nasce em Mim',
    artist: 'Adoradores',
    art: 'https://cdn.sda/a.jpg?h=1',
    tracks: [sungTrack],
    track: sungTrack,
  }

  it('starts closed: a Referência chip, not the full card', () => {
    const w = mount(TitanChordproAudioRef, { props: base })
    expect(w.get('[data-audio-ref]').classes()).toContain('is-closed')
    expect(w.get('[data-audio-open]').text()).toContain('Cantado')
    expect(w.get('[data-audio-open]').text()).toContain('Nasce em Mim')
    expect(w.find('[data-audio-title]').exists()).toBe(false)
    expect(w.find('[data-audio-seek]').exists()).toBe(false)
    expect(w.find('[data-audio-close]').exists()).toBe(false)
    expect(w.get('[data-audio-ref]').classes()).toContain('titan-chordpro-audio-ref')
    w.unmount()
  })

  it('inline closed chip is headphones, not play or album art', async () => {
    const w = mount(TitanChordproAudioRef, { props: { ...base, inline: true } })
    expect(w.get('[data-audio-ref]').classes()).toContain('is-inline')
    expect(w.get('[data-audio-ref]').classes()).toContain('is-closed')
    expect(w.find('[data-audio-play]').exists()).toBe(false)
    expect(w.find('[data-icon=chevronUp]').exists()).toBe(false)
    expect(w.find('[data-icon=headphones]').exists()).toBe(true)
    expect(w.find('[data-audio-art]').exists()).toBe(false)
    await w.get('[data-audio-open]').trigger('click')
    expect(w.find('[data-audio-art]').exists()).toBe(true)
    expect(w.get('[data-audio-title]').text()).toBe('Nasce em Mim')
    w.unmount()
  })

  it('inline headphones pulse while the reference plays', () => {
    const w = mount(TitanChordproAudioRef, { props: { ...base, inline: true, playing: true } })
    expect(w.get('[data-audio-ref]').classes()).toContain('is-playing')
    expect(w.find('[data-icon=headphones]').exists()).toBe(true)
    expect(w.findAll('[data-audio-wave]').length).toBe(2)
    const idle = mount(TitanChordproAudioRef, { props: { ...base, inline: true, playing: false } })
    expect(idle.get('[data-audio-ref]').classes()).not.toContain('is-playing')
    idle.unmount()
    w.unmount()
  })

  it('opens the now-playing card and closes it without stopping', async () => {
    const w = mount(TitanChordproAudioRef, { props: { ...base, playing: true } })
    await w.get('[data-audio-open]').trigger('click')
    expect(w.get('[data-audio-ref]').classes()).not.toContain('is-closed')
    expect(w.get('[data-audio-title]').text()).toBe('Nasce em Mim')
    expect(w.get('[data-audio-artist]').text()).toBe('Adoradores')
    expect(w.find('[data-audio-close]').exists()).toBe(true)
    expect(w.find('[data-icon=pause]').exists()).toBe(true)
    await w.get('[data-audio-close]').trigger('click')
    expect(w.get('[data-audio-ref]').classes()).toContain('is-closed')
    expect(w.find('[data-audio-open]').exists()).toBe(true)
    expect(w.emitted('toggle')).toBeUndefined()
    w.unmount()
  })

  it('shows what is playing even when only one track exists', async () => {
    const one = mount(TitanChordproAudioRef, { props: base })
    await one.get('[data-audio-open]').trigger('click')
    expect(one.get('[data-audio-kind=sung]').text()).toBe('Cantado')
    expect(one.get('[data-audio-kind=sung]').classes()).toContain('is-solo')
    expect(one.find('[data-audio-kind=playback]').exists()).toBe(false)
    one.unmount()

    const pb = mount(TitanChordproAudioRef, {
      props: { ...base, tracks: [playbackTrack], track: playbackTrack },
    })
    await pb.get('[data-audio-open]').trigger('click')
    expect(pb.get('[data-audio-kind=playback]').text()).toBe('Playback')
    expect(pb.find('button[data-audio-kind]').exists()).toBe(false)
    pb.unmount()
  })

  it('switches sung and playback as quiet labels, not tabs', async () => {
    const w = mount(TitanChordproAudioRef, {
      props: { ...base, tracks: [sungTrack, playbackTrack] },
    })
    await w.get('[data-audio-open]').trigger('click')
    expect(w.get('[data-audio-kind]').classes()).toContain('is-switch')
    expect(w.get('[data-audio-kind=sung]').element.tagName).toBe('BUTTON')
    expect(w.get('[data-audio-kind=playback]').element.tagName).toBe('BUTTON')
    expect(w.get('[data-audio-kind=sung]').text()).toBe('Cantado')
    expect(w.get('[data-audio-kind=playback]').text()).toBe('Playback')
    expect(w.get('[data-audio-kind=playback]').attributes('title')).toContain('Playback')
    await w.get('[data-audio-kind=playback]').trigger('click')
    expect(w.emitted('track')?.[0]).toEqual([playbackTrack])
    w.unmount()
  })

  it('is a music transport, not the Rolar chevron', async () => {
    const w = mount(TitanChordproAudioRef, { props: base })
    await w.get('[data-audio-open]').trigger('click')
    expect(w.get('[data-audio-ref]').classes()).toContain('titan-chordpro-hit')
    expect(w.get('[data-audio-title]').text()).toBe('Nasce em Mim')
    expect(w.get('[data-audio-artist]').text()).toBe('Adoradores')
    expect(w.get('[data-audio-art] img').attributes('src')).toBe('https://cdn.sda/a.jpg?h=1')
    expect(w.find('[data-icon=play]').exists()).toBe(true)
    expect(w.find('[data-icon=chevronsDown]').exists()).toBe(false)
    expect(w.get('[data-audio-clock]').text()).toBe('0:12')
    expect(w.get('[data-audio-total]').text()).toBe('1:30')
    await w.get('[data-audio-play]').trigger('click')
    expect(w.emitted('toggle')).toHaveLength(1)
    await w.get('[data-audio-skip="-1"]').trigger('click')
    expect(w.emitted('skip')?.[0]).toEqual([-1])
    await w.get('[data-audio-skip="1"]').trigger('click')
    expect(w.emitted('skip')?.[1]).toEqual([1])
    w.unmount()
  })

  it('shows pause while playing and an error copy on failure', async () => {
    const live = mount(TitanChordproAudioRef, {
      props: { ...base, playing: true, current: 0, duration: 10, title: 'Nasce' },
    })
    expect(live.find('[data-icon=pause]').exists()).toBe(true)
    expect(live.get('[data-audio-play]').attributes('aria-label')).toBe('Pausar referência')
    await live.get('[data-audio-open]').trigger('click')
    expect(live.find('[data-icon=pause]').exists()).toBe(true)
    live.unmount()

    const fail = mount(TitanChordproAudioRef, {
      props: { ...base, current: 0, duration: 0, error: true, title: 'Nasce' },
    })
    await fail.get('[data-audio-open]').trigger('click')
    expect(fail.text()).toContain('Não foi possível tocar')
    fail.unmount()
  })

  it('shows default cover art when the host did not provide one', async () => {
    const w = mount(TitanChordproAudioRef, {
      props: { ...base, current: 0, duration: 0, art: null },
    })
    expect(w.find('[data-audio-art] img').exists()).toBe(true)
    expect(w.find('[data-audio-art] img').attributes('data-audio-art-default')).toBeDefined()
    expect(w.find('[data-audio-art] img').attributes('width')).toBe('512')
    await w.get('[data-audio-open]').trigger('click')
    expect(w.find('[data-audio-art] img').attributes('data-audio-art-default')).toBeDefined()
    w.unmount()
  })
})

describe('TitanChordproAudioRef track list', () => {
  const faixas = [
    { group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/cantado.m4a?h=1' },
    { group: 'Referência', name: 'Playback', url: 'https://cdn.sda/playback.m4a?h=1' },
    { group: 'Com guia', name: 'Piano', url: 'https://cdn.sda/piano-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Violão', url: 'https://cdn.sda/violao-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Contrabaixo', url: 'https://cdn.sda/baixo-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Bateria', url: 'https://cdn.sda/bateria-guia.m4a?h=1' },
    { group: 'Só instrumento', name: 'Piano', url: 'https://cdn.sda/piano-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Violão', url: 'https://cdn.sda/violao-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Contrabaixo', url: 'https://cdn.sda/baixo-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Bateria', url: 'https://cdn.sda/bateria-solo.m4a?h=1' },
  ]
  const listBase = {
    playing: false,
    current: 12,
    duration: 90,
    error: false,
    title: 'Nova Manhã',
    artist: 'Coral Exemplo',
    art: 'https://cdn.sda/a.jpg?h=1',
    tracks: faixas,
    track: faixas[2]!,
  }

  async function openCard(props: Record<string, unknown> = {}) {
    const w = mount(TitanChordproAudioRef, { props: { ...listBase, ...props } })
    await w.get('[data-audio-open]').trigger('click')
    return w
  }

  it('one track shows the label alone, without a selector', async () => {
    const one = faixas[0]!
    const w = await openCard({ tracks: [one], track: one })
    expect(w.find('[data-audio-tracks-open]').exists()).toBe(false)
    expect(w.find('button[data-audio-kind]').exists()).toBe(false)
    expect(w.text()).toContain('Cantado')
    w.unmount()
  })

  it('one group with up to 3 tracks keeps the pills', async () => {
    const trio = [faixas[0]!, faixas[2]!, faixas[3]!].map((t) => ({ ...t, group: 'Guia' }))
    const w = await openCard({ tracks: trio, track: trio[0] })
    expect(w.find('[data-audio-tracks-open]').exists()).toBe(false)
    expect(w.get('[data-audio-kind]').findAll('button').length).toBe(3)
    w.unmount()
  })

  it('more than one group shows one selector with name and group', async () => {
    const w = await openCard()
    const sel = w.get('[data-audio-tracks-open]')
    expect(sel.attributes('aria-haspopup')).toBe('dialog')
    expect(sel.attributes('aria-expanded')).toBe('false')
    expect(sel.attributes('aria-label')).toBe('Faixa: Piano · Com guia. Trocar faixa')
    expect(sel.text()).toContain('Piano')
    expect(sel.text()).toContain('Com guia')
    expect(sel.find('[data-icon=chevronDown]').exists()).toBe(true)
    w.unmount()
  })

  it('the selector shows the name alone when no other group repeats it', async () => {
    const w = await openCard({ track: faixas[0] })
    expect(w.get('[data-audio-tracks-open]').attributes('aria-label')).toBe(
      'Faixa: Cantado. Trocar faixa',
    )
    w.unmount()
  })

  it('the selector opens a grouped list; picking a row emits track and closes', async () => {
    const w = await openCard()
    await w.get('[data-audio-tracks-open]').trigger('click')
    // Desktop: the panel takes the card's place, so the selector is behind it.
    expect(w.find('[data-audio-tracks-open]').exists()).toBe(false)
    const list = w.get('[data-audio-tracks]')
    expect(list.text()).toContain('Faixas')
    expect(list.text()).toContain('Nova Manhã · 10 faixas')
    const groups = list.findAll('[data-audio-tracks-group]').map((n) => n.text())
    expect(groups).toEqual(['Referência', 'Com guia', 'Só instrumento'])
    expect(list.findAll('[data-audio-track-row]').length).toBe(10)
    const picked = list
      .findAll('[data-audio-track-row]')
      .find((n) => n.attributes('data-audio-track') === 'Piano' && n.attributes('data-audio-group') === 'Só instrumento')!
    expect(picked.find('[aria-pressed]').attributes('aria-label')).toBe('Ouvir Piano · Só instrumento')
    await picked.find('button[aria-pressed]').trigger('click')
    expect(w.emitted('track')?.[0]).toEqual([faixas[6]])
    expect(w.find('[data-audio-tracks]').exists()).toBe(false)
    await w.setProps({ track: faixas[6] })
    expect(w.get('[data-audio-tracks-open]').attributes('aria-label')).toBe(
      'Faixa: Piano · Só instrumento. Trocar faixa',
    )
    w.unmount()
  })

  it('on the phone the sheet opens over the card and the selector stays', async () => {
    const w = await openCard({ inline: true })
    await w.get('[data-audio-tracks-open]').trigger('click')
    expect(w.get('[data-audio-tracks-open]').attributes('aria-expanded')).toBe('true')
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    await w.get('.titan-chordpro-audio-tracks-close').trigger('click')
    expect(w.find('[data-audio-tracks]').exists()).toBe(false)
    expect(w.get('[data-audio-tracks-open]').attributes('aria-expanded')).toBe('false')
    w.unmount()
  })

  it('one group with more than 3 tracks opens a list without group headers', async () => {
    const five = ['Piano', 'Violão', 'Contrabaixo', 'Bateria', 'Cordas'].map((name, i) => ({
      group: 'Só instrumento',
      name,
      url: `https://cdn.sda/solo-${i}.m4a?h=1`,
    }))
    const w = await openCard({ tracks: five, track: five[2] })
    expect(w.find('[data-audio-tracks-open]').exists()).toBe(true)
    await w.get('[data-audio-tracks-open]').trigger('click')
    const list = w.get('[data-audio-tracks]')
    expect(list.findAll('[data-audio-tracks-group]').length).toBe(0)
    expect(list.findAll('[data-audio-track-row]').length).toBe(5)
    w.unmount()
  })

  it('a failed track shows Não toca', async () => {
    const w = await openCard({ failed: new Set([faixas[3]!.url]) })
    await w.get('[data-audio-tracks-open]').trigger('click')
    const row = w
      .get('[data-audio-tracks]')
      .findAll('[data-audio-track-row]')
      .find((n) => n.attributes('data-audio-track') === 'Violão')!
    expect(row.text()).toContain('Não toca')
    expect(row.find('[data-icon=alertTri]').exists()).toBe(true)
    w.unmount()
  })

  it('offline rows that cannot play are disabled and show Sem rede', async () => {
    const kept = faixas[2]!.url
    const w = await openCard({ offline: true, playable: (t: { url: string }) => t.url === kept })
    await w.get('[data-audio-tracks-open]').trigger('click')
    const rows = w.get('[data-audio-tracks]').findAll('[data-audio-track-row]')
    const off = rows.filter((n) => n.attributes('data-audio-track') !== 'Piano' || n.attributes('data-audio-group') !== 'Com guia')
    expect(off.length).toBe(9)
    for (const row of off) {
      expect(row.find('button[aria-pressed]').attributes('disabled')).toBeDefined()
      expect(row.text()).toContain('Sem rede')
    }
    expect(off[0]!.find('[data-icon=wifiOff]').exists()).toBe(true)
    const keptRow = rows.find(
      (n) => n.attributes('data-audio-track') === 'Piano' && n.attributes('data-audio-group') === 'Com guia',
    )!
    expect(keptRow.find('button[aria-pressed]').attributes('disabled')).toBeUndefined()
    expect(keptRow.text()).not.toContain('Sem rede')
    w.unmount()
  })

  it('the selector stays usable after an error', async () => {
    const w = await openCard({ error: true })
    expect(w.text()).toContain('Não foi possível tocar esta faixa')
    const sel = w.get('[data-audio-tracks-open]')
    expect(sel.attributes('aria-label')).toContain('Trocar faixa')
    await sel.trigger('click')
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    w.unmount()
  })

  it('Escape no longer closes the list on its own: the viewer owns that key', async () => {
    const w = await openCard()
    await w.get('[data-audio-tracks-open]').trigger('click')
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    await w.vm.$nextTick()
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    w.unmount()
  })

  it('the list opens and closes through v-model:list-open', async () => {
    const w = await openCard()
    await w.get('[data-audio-tracks-open]').trigger('click')
    expect(w.emitted('update:listOpen')?.[0]).toEqual([true])
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    await w.setProps({ listOpen: true })
    await w.get('.titan-chordpro-audio-tracks-close').trigger('click')
    expect(w.emitted('update:listOpen')?.pop()).toEqual([false])
    await w.setProps({ listOpen: false })
    expect(w.find('[data-audio-tracks]').exists()).toBe(false)
    w.unmount()
  })
})

function installMediaSession() {
  const handlers = new Map<string, MediaSessionActionHandler | null>()
  const api = {
    metadata: null as {
      title?: string
      artist?: string
      album?: string
      artwork?: { src: string; sizes: string; type?: string }[]
    } | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setActionHandler: vi.fn((action: string, handler: MediaSessionActionHandler | null) => {
      handlers.set(action, handler)
    }),
    setPositionState: vi.fn(),
    handlers,
  }
  Object.defineProperty(navigator, 'mediaSession', {
    configurable: true,
    value: api,
  })
  vi.stubGlobal(
    'MediaMetadata',
    class {
      constructor(init: object) {
        Object.assign(this, init)
      }
    },
  )
  return api
}

describe('viewer referência chrome', () => {
  it('publishes the song name and 1024 cover on the media session', async () => {
    const session = installMediaSession()
    const source = setRehearsalAudio(loadFixture(JESUS_1), {
      sung: 'https://cdn.sda/jesus.m4a?h=1',
      art: { url: 'https://cdn.sda/jesus.jpg?h=9', width: 1024, height: 1024 },
    })
    const w = await viewerAt(390, { source })
    expect(session.metadata).toMatchObject({
      title: 'Jesus, Tu És a minha vida',
      artist: 'Adoradores 1',
      album: 'Cantado',
      artwork: [
        {
          src: 'https://cdn.sda/jesus.jpg?h=9',
          sizes: '1024x1024',
          type: 'image/jpeg',
        },
      ],
    })
    expect(session.playbackState).toBe('paused')
    w.unmount()
    expect(session.metadata).toBeNull()
  })

  it('uses the packaged cover on the media session when the chart has no art', async () => {
    const session = installMediaSession()
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
    const w = await viewerAt(390, { source })
    expect(session.metadata?.artwork?.[0]?.sizes).toBe('512x512')
    expect(session.metadata?.artwork?.[0]?.src).toBeTruthy()
    w.unmount()
  })

  it('uses the consumer default cover when the chart has no art', async () => {
    const session = installMediaSession()
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
    const w = await viewerAt(390, {
      source,
      defaultAudioArt: { url: 'https://cdn.sda/marca.jpg', width: 1024, height: 1024 },
    })
    expect(session.metadata?.artwork).toEqual([
      { src: 'https://cdn.sda/marca.jpg', sizes: '1024x1024', type: 'image/jpeg' },
    ])
    await w.get('[data-audio-open]').trigger('click')
    expect(w.get('[data-audio-art] img').attributes('src')).toBe('https://cdn.sda/marca.jpg')
    expect(w.find('[data-audio-art] img').attributes('data-audio-art-default')).toBeUndefined()
    w.unmount()
  })

  it('keeps the chart cover over the consumer default', async () => {
    const session = installMediaSession()
    const source = setRehearsalAudio(loadFixture(JESUS_1), {
      sung: 'https://cdn.sda/jesus.m4a?h=1',
      art: { url: 'https://cdn.sda/album.jpg', width: 1024, height: 1024 },
    })
    const w = await viewerAt(390, {
      source,
      defaultAudioArt: { url: 'https://cdn.sda/marca.jpg', width: 1024, height: 1024 },
    })
    expect(session.metadata?.artwork?.[0]?.src).toBe('https://cdn.sda/album.jpg')
    w.unmount()
  })

  it('hides the player when the chart has no sung or playback track', async () => {
    const w = await viewerAt(390)
    expect(w.find('[data-audio-ref]').exists()).toBe(false)
    expect(w.find('[data-scroll] [data-icon=chevronsDown]').exists()).toBe(true)
  })

  it('shows the player from a sung track and keeps Rolar as chevrons', async () => {
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
    const w = await viewerAt(390, { source })
    expect(w.find('[data-audio-ref]').exists()).toBe(true)
    expect(w.find('[data-audio-open]').exists()).toBe(true)
    expect(w.find('[data-audio-title]').exists()).toBe(false)
    await w.get('[data-audio-open]').trigger('click')
    expect(w.get('[data-audio-title]').text().length).toBeGreaterThan(0)
    expect(w.find('[data-audio-ref] [data-icon=play]').exists()).toBe(true)
    expect(w.find('[data-scroll] [data-icon=chevronsDown]').exists()).toBe(true)
    expect(w.find('[data-scroll] [data-icon=play]').exists()).toBe(false)
    expect(w.get('[data-audio-kind=sung]').text()).toBe('Cantado')
    expect(w.find('button[data-audio-kind]').exists()).toBe(false)
  })

  it('shows playback-only and a switcher when both tracks exist', async () => {
    const onlyPb = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/pb.m4a?h=1', 'playback')
    const pb = await viewerAt(390, { source: onlyPb })
    expect(pb.find('[data-audio-open]').exists()).toBe(true)
    expect(pb.get('[data-audio-open]').text()).not.toContain('Playback')
    await pb.get('[data-audio-open]').trigger('click')
    expect(pb.get('[data-audio-kind=playback]').text()).toBe('Playback')
    expect(pb.find('button[data-audio-kind]').exists()).toBe(false)
    pb.unmount()

    const both = setAudioUrl(onlyPb, 'https://cdn.sda/voz.m4a?h=2', 'sung')
    const w = await viewerAt(390, { source: both })
    await w.get('[data-audio-open]').trigger('click')
    expect(w.find('[data-audio-kind=sung]').exists()).toBe(true)
    expect(w.find('[data-audio-kind=playback]').exists()).toBe(true)
    await w.get('[data-audio-kind=playback]').trigger('click')
    expect(w.get('[data-audio-kind=playback]').attributes('aria-pressed')).toBe('true')
  })

  it('does not show the player in edit', async () => {
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1')
    const w = await viewerAt(1024, { source, canEdit: true, modes: 'content' })
    await w.get('[data-edit]').trigger('click')
    await flushPromises()
    await nextTick()
    expect(w.find('[data-audio-ref]').exists()).toBe(false)
  })

  it('on a phone, the closed player shares the Cifra/Letra row', async () => {
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
    const w = await viewerAt(390, { source })
    expect(w.find('[data-phone-lead]').exists()).toBe(true)
    expect(w.find('[data-reading-switch]').exists()).toBe(true)
    expect(w.find('[data-audio-ref]').exists()).toBe(true)
    expect(w.get('[data-audio-ref]').classes()).toContain('is-closed')
    expect(w.get('[data-audio-ref]').classes()).toContain('is-inline')
    expect(w.find('[data-audio-art]').exists()).toBe(false)
    expect(w.find('[data-audio-play]').exists()).toBe(false)
    expect(w.find('[data-icon=headphones]').exists()).toBe(true)
    w.unmount()
  })

  it('on a wide screen the chip stays above the dock, with title', async () => {
    const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
    const w = await viewerAt(1024, { source })
    expect(w.find('[data-phone-lead]').exists()).toBe(false)
    expect(w.get('[data-audio-open]').text()).toContain('Cantado')
    expect(w.get('[data-audio-ref]').classes()).not.toContain('is-inline')
    w.unmount()
  })
})

function installLiveAudio() {
  class LiveAudio {
    src = ''
    currentTime = 0
    duration = 90
    paused = true
    preload = 'metadata'
    private listeners = new Map<string, Set<() => void>>()
    play = async () => {
      this.paused = false
      this.listeners.get('play')?.forEach((fn) => fn())
    }
    pause = () => {
      this.paused = true
      this.listeners.get('pause')?.forEach((fn) => fn())
    }
    load = () => {}
    removeAttribute() {}
    addEventListener(type: string, fn: () => void) {
      const set = this.listeners.get(type) ?? new Set<() => void>()
      set.add(fn)
      this.listeners.set(type, set)
    }
    removeEventListener(type: string, fn: () => void) {
      this.listeners.get(type)?.delete(fn)
    }
  }
  vi.stubGlobal('Audio', LiveAudio)
}

function chromeGone(w: Awaited<ReturnType<typeof viewerAt>>) {
  return w.findAll('.titan-chordpro-chrome').map((c) => c.classes().includes('is-hidden'))
}

async function phoneWithAudio(props: Record<string, unknown> = {}) {
  installLiveAudio()
  const source = setAudioUrl(loadFixture(JESUS_1), 'https://cdn.sda/jesus.m4a?h=1', 'sung')
  const w = await viewerAt(390, { source, ...props })
  const el = w.get('[data-titan-chordpro-scroll]').element as HTMLElement
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 4000 })
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: 500 })
  observers.forEach((cb) => cb([{ contentRect: { width: 390, height: 800 } }]))
  await flushPromises()
  return w
}

describe('chrome while the reference plays', () => {
  it('a tap on the chart hides the chrome without stopping the audio', async () => {
    const w = await phoneWithAudio({ autoHide: false })
    await w.get('[data-audio-open]').trigger('click')
    await flushPromises()
    await w.get('[data-audio-play]').trigger('click')
    await flushPromises()
    expect(w.find('[data-icon=pause]').exists()).toBe(true)
    expect(chromeGone(w).some(Boolean)).toBe(false)

    await w.get('[data-titan-chordpro-scroll]').trigger('click')
    await flushPromises()
    expect(chromeGone(w).every(Boolean), 'playing pinned the chrome').toBe(true)
    expect(w.find('[data-audio-title]').exists()).toBe(false)
    expect(w.find('[data-icon=headphones]').exists()).toBe(true)
    expect(w.get('[data-audio-ref]').classes()).toContain('is-playing')

    await w.get('[data-titan-chordpro-scroll]').trigger('click')
    await flushPromises()
    expect(chromeGone(w).some(Boolean)).toBe(false)
    expect(w.get('[data-audio-ref]').classes()).toContain('is-playing')
    w.unmount()
  })

  it('Rolar still tucks the dock while the reference plays', async () => {
    const w = await phoneWithAudio({ autoHide: true })
    await w.get('[data-audio-open]').trigger('click')
    await flushPromises()
    await w.get('[data-audio-play]').trigger('click')
    await flushPromises()
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    const dock = w.get('[data-scroll]').element.closest('.titan-chordpro-chrome') as HTMLElement
    expect(dock.classList.contains('is-hidden'), 'playing blocked auto-hide').toBe(true)
    expect(w.find('[data-icon=headphones]').exists()).toBe(true)
    w.unmount()
  })

  it('a tap still hides chrome when the player is only paused', async () => {
    const w = await phoneWithAudio({ autoHide: false })
    expect(w.find('[data-audio-ref]').exists()).toBe(true)
    await w.get('[data-titan-chordpro-scroll]').trigger('click')
    await flushPromises()
    expect(chromeGone(w).every(Boolean)).toBe(true)
    w.unmount()
  })
})

describe('viewer track list: Escape and auto-hide', () => {
  const faixas = [
    { group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/cantado.m4a?h=1' },
    { group: 'Referência', name: 'Playback', url: 'https://cdn.sda/playback.m4a?h=1' },
    { group: 'Com guia', name: 'Piano', url: 'https://cdn.sda/piano-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Violão', url: 'https://cdn.sda/violao-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Contrabaixo', url: 'https://cdn.sda/baixo-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Bateria', url: 'https://cdn.sda/bateria-guia.m4a?h=1' },
    { group: 'Só instrumento', name: 'Piano', url: 'https://cdn.sda/piano-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Violão', url: 'https://cdn.sda/violao-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Contrabaixo', url: 'https://cdn.sda/baixo-solo.m4a?h=1' },
    { group: 'Só instrumento', name: 'Bateria', url: 'https://cdn.sda/bateria-solo.m4a?h=1' },
  ]

  async function viewerWithTracks(width: number, props: Record<string, unknown> = {}) {
    const source = setAudioTracks(loadFixture(JESUS_1), faixas)
    return viewerAt(width, { source, ...props })
  }

  async function openList(w: Awaited<ReturnType<typeof viewerAt>>) {
    await w.get('[data-audio-open]').trigger('click')
    await w.get('[data-audio-tracks-open]').trigger('click')
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
  }

  function esc() {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  }

  it('Escape with the list open closes only the list', async () => {
    const w = await viewerWithTracks(1024, { autoHide: false })
    await openList(w)
    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-tap]').exists()).toBe(true)
    esc()
    await flushPromises()
    expect(w.find('[data-audio-tracks]').exists()).toBe(false)
    expect(w.find('[data-audio-tracks-open]').exists()).toBe(true)
    expect(w.find('[data-met-tap]').exists()).toBe(true)
    w.unmount()
  })

  it('Escape with the list closed keeps the viewer behaviour', async () => {
    const w = await viewerWithTracks(1024, { autoHide: false })
    await w.get('[data-audio-open]').trigger('click')
    await w.get('[data-met-btn]').trigger('click')
    await flushPromises()
    expect(w.find('[data-met-tap]').exists()).toBe(true)
    esc()
    await flushPromises()
    expect(w.find('[data-met-tap]').exists()).toBe(false)
    w.unmount()
  })

  it('an open list pins the chrome while Rolar hides it otherwise', async () => {
    installLiveAudio()
    const w = await viewerWithTracks(390, { autoHide: true })
    const el = w.get('[data-titan-chordpro-scroll]').element as HTMLElement
    Object.defineProperty(el, 'scrollHeight', { configurable: true, value: 4000 })
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: 500 })
    observers.forEach((cb) => cb([{ contentRect: { width: 390, height: 800 } }]))
    await flushPromises()
    await openList(w)
    await w.get('[data-scroll]').trigger('click')
    await flushPromises()
    await nextTick()
    expect(w.find('[data-audio-tracks]').exists()).toBe(true)
    const dock = w.get('[data-scroll]').element.closest('.titan-chordpro-chrome') as HTMLElement
    expect(dock.classList.contains('is-hidden'), 'open list pins the chrome').toBe(false)
    await w.get('.titan-chordpro-audio-tracks-close').trigger('click')
    await flushPromises()
    await nextTick()
    expect(w.find('[data-audio-tracks]').exists()).toBe(false)
    expect(dock.classList.contains('is-hidden'), 'closing the list frees auto-hide').toBe(true)
    w.unmount()
  })
})

describe('TitanChordproAudioTracks pin icons', () => {
  const faixas: AudioTrack[] = [
    { group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/cantado.m4a?h=1' },
    { group: 'Referência', name: 'Playback', url: 'https://cdn.sda/playback.m4a?h=1' },
    { group: 'Com guia', name: 'Piano', url: 'https://cdn.sda/piano-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Violão', url: 'https://cdn.sda/violao-guia.m4a?h=1' },
    { group: 'Só instrumento', name: 'Piano', url: 'https://cdn.sda/piano-solo.m4a?h=1' },
  ]
  const trackBase = {
    tracks: faixas,
    track: faixas[2]!,
    title: 'Nova Manhã',
    hasPin: true as boolean,
    pinState: (() => 'none' as const),
    pinProgress: (() => null as number | null),
    pinFoot: 'rule' as 'rule' | 'space' | 'offline',
  }

  function rowFor(w: ReturnType<typeof mount>, name: string, group: string) {
    return w
      .get('[data-audio-tracks]')
      .findAll('[data-audio-track-row]')
      .find((n) => n.attributes('data-audio-track') === name && n.attributes('data-audio-group') === group)!
  }

  it('shows one download icon per row when the song has identity', () => {
    const w = mount(TitanChordproAudioTracks, { props: trackBase })
    const pins = w.findAll('[data-audio-pin]')
    expect(pins.length).toBe(5)
    const piano = rowFor(w, 'Piano', 'Com guia').get('[data-audio-pin]')
    expect(piano.attributes('aria-label')).toBe('Guardar Piano · Com guia no aparelho')
    expect(piano.attributes('aria-pressed')).toBe('false')
    w.unmount()
  })

  it('hides every icon without song identity', () => {
    const w = mount(TitanChordproAudioTracks, { props: { ...trackBase, hasPin: false } })
    expect(w.findAll('[data-audio-pin]').length).toBe(0)
    expect(w.find('[data-audio-tracks-foot]').exists()).toBe(false)
    w.unmount()
  })

  it('renders the five states with their labels and taps', async () => {
    const states = new Map<string, 'none' | 'busy' | 'saved' | 'fail' | 'space'>([
      ['Referência|Cantado', 'none'],
      ['Referência|Playback', 'busy'],
      ['Com guia|Piano', 'saved'],
      ['Com guia|Violão', 'fail'],
      ['Só instrumento|Piano', 'space'],
    ])
    const w = mount(TitanChordproAudioTracks, {
      props: {
        ...trackBase,
        pinState: (t: AudioTrack) => states.get(`${t.group}|${t.name}`) ?? 'none',
        pinProgress: (t: AudioTrack) =>
          t.group === 'Referência' && t.name === 'Playback' ? 0.4 : null,
      },
    })
    const busy = rowFor(w, 'Playback', 'Referência').get('[data-audio-pin]')
    expect(busy.attributes('aria-label')).toBe('Guardando Playback, 40%. Tocar para parar')
    expect(busy.find('[data-audio-pin-ring]').exists()).toBe(true)
    const saved = rowFor(w, 'Piano', 'Com guia').get('[data-audio-pin]')
    expect(saved.attributes('aria-label')).toBe('Piano · Com guia está no aparelho. Tocar para tirar')
    expect(saved.attributes('aria-pressed')).toBe('true')
    expect(saved.find('[data-icon=check]').exists()).toBe(true)
    const fail = rowFor(w, 'Violão', 'Com guia').get('[data-audio-pin]')
    expect(fail.text()).toContain('Tentar de novo')
    expect(fail.attributes('aria-label')).toBe('Violão não baixou. Tentar de novo')
    const space = rowFor(w, 'Piano', 'Só instrumento').get('[data-audio-pin]')
    expect(space.text()).toContain('Sem espaço')
    expect(space.attributes('aria-label')).toBe(
      'Sem espaço no aparelho para Piano · Só instrumento. Tentar de novo',
    )
    await space.trigger('click')
    expect(w.emitted('pin')?.[0]).toEqual([faixas[4]])
    w.unmount()
  })

  it('a failed playback shows Não toca instead of a pin button', () => {
    const w = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, failed: new Set([faixas[3]!.url]) },
    })
    const row = rowFor(w, 'Violão', 'Com guia')
    expect(row.text()).toContain('Não toca')
    expect(row.find('[data-audio-pin]').exists()).toBe(false)
    w.unmount()
  })

  it('offline unplayable rows show Sem rede instead of a pin button', () => {
    const w = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, offline: true, playable: (t: AudioTrack) => t.url === faixas[2]!.url },
    })
    const off = rowFor(w, 'Cantado', 'Referência')
    expect(off.text()).toContain('Sem rede')
    expect(off.find('[data-audio-pin]').exists()).toBe(false)
    const kept = rowFor(w, 'Piano', 'Com guia')
    expect(kept.find('[data-audio-pin]').exists()).toBe(true)
    w.unmount()
  })

  it('the footer reads the rule, the no-space warning, or offline', () => {
    const rule = mount(TitanChordproAudioTracks, { props: trackBase })
    expect(rule.get('[data-audio-tracks-foot]').text()).toContain(
      'Uma faixa por música fica no aparelho e toca sem rede.',
    )
    rule.unmount()

    const space = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, pinFoot: 'space', pinSpaceBytes: 7_000_000 },
    })
    const warn = space.get('[data-audio-tracks-foot]')
    expect(warn.text()).toContain('Sem espaço no aparelho')
    expect(warn.text()).toContain('7 MB')
    space.unmount()

    const plain = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, pinFoot: 'space' },
    })
    expect(plain.get('[data-audio-tracks-foot]').text()).toContain('Sem espaço no aparelho')
    expect(plain.get('[data-audio-tracks-foot]').text()).not.toContain('MB')
    plain.unmount()

    const off = mount(TitanChordproAudioTracks, { props: { ...trackBase, pinFoot: 'offline' } })
    expect(off.get('[data-audio-tracks-foot]').text()).toContain(
      'Sem rede. Só a faixa do aparelho toca.',
    )
    off.unmount()
  })

  it('F09: fundo sem espaço mantém a atual e não pede o toque', () => {
    const kept = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, pinFoot: 'space', pinSpaceBytes: 7_000_000, pinSpaceRetains: true },
    })
    const warn = kept.get('[data-audio-tracks-foot]')
    expect(warn.text()).toContain('Sem espaço no aparelho')
    expect(warn.text()).toContain('7 MB')
    expect(warn.text()).toContain('continua no aparelho')
    expect(warn.text()).not.toContain('toque de novo no ícone')
    kept.unmount()

    const keptPlain = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, pinFoot: 'space', pinSpaceRetains: true },
    })
    expect(keptPlain.get('[data-audio-tracks-foot]').text()).toContain('continua no aparelho')
    expect(keptPlain.get('[data-audio-tracks-foot]').text()).not.toContain('toque de novo no ícone')
    keptPlain.unmount()
  })

  it('F08/F19: a troca mostra a faixa nova e sem rede toca a velha', async () => {
    const rule = mount(TitanChordproAudioTracks, {
      props: { ...trackBase, pinFoot: 'rule' },
    })
    expect(rule.get('[data-audio-tracks-foot]').text()).toContain(
      'Uma faixa por música fica no aparelho e toca sem rede.',
    )
    rule.unmount()

    // F08: a troca de verdade. A guardada, B baixa, A sai, B vira a guardada
    // com primeiro aviso (sem Saiu).
    type Pending = { track: AudioTrack; resolve: (r: AudioPinKeepResult) => void }
    const records = new Map<string, AudioPinRecord>()
    const pending: Pending[] = []
    let auto = true
    const pin: AudioPinStore = {
      record: (id: string) => records.get(id) ?? null,
      match: async (url: string) => {
        for (const rec of records.values()) {
          if (rec.url === url) return new Blob([new Uint8Array(4)])
        }
        return null
      },
      keep: (songId: string, track: AudioTrack, opts = {}) =>
        new Promise<AudioPinKeepResult>((resolve) => {
          const run = () => {
            const previous = records.get(songId) ?? null
            const next: AudioPinRecord = {
              key: audioTrackKey(track),
              group: track.group,
              name: track.name,
              url: track.url,
              bytes: 8,
              at: Date.now(),
            }
            if (auto) {
              records.set(songId, next)
              resolve({ ok: true, record: next, replaced: previous })
            } else {
              pending.push({
                track,
                resolve: (r: AudioPinKeepResult) => {
                  if (r.ok) records.set(songId, r.record)
                  resolve(r)
                },
              })
              opts.onProgress?.(null)
            }
          }
          run()
        }),
      cancel: () => {},
      remove: async (songId: string) => {
        records.delete(songId)
      },
      check: async (id: string) => (records.has(id) ? 'ok' : 'none'),
      choice: () => null,
      setChoice: () => {},
    }
    const tracks = ref<AudioTrack[]>([...faixas])
    const track = ref<AudioTrack | null>(faixas[2]!)
    const songId = ref('s1')
    const online = ref(true)
    let api!: ReturnType<typeof useAudioPinView>
    const Host = defineComponent({
      setup() {
        api = useAudioPinView({ pin, songId, tracks, track, online })
        return () => null
      },
    })
    const w = mount(Host)
    mounted.push(w)
    await flushPromises()
    await api.tap(faixas[2]!)
    expect(api.statusOf(faixas[2]!)).toBe('saved')
    auto = false
    const swap = api.tap(faixas[4]!)
    expect(api.statusOf(faixas[4]!)).toBe('busy')
    await api.tap(faixas[2]!)
    expect(api.statusOf(faixas[2]!)).toBe('none')
    expect(api.statusOf(faixas[4]!)).toBe('busy')
    records.delete('s1')
    pending[0]!.resolve({
      ok: true,
      record: {
        key: audioTrackKey(faixas[4]!),
        group: faixas[4]!.group,
        name: faixas[4]!.name,
        url: faixas[4]!.url,
        bytes: 8,
        at: Date.now(),
      },
      replaced: null,
    })
    const res = await swap
    expect(res?.replaced).toBeNull()
    expect(api.statusOf(faixas[4]!)).toBe('saved')
    expect(api.keptLabel.value).toBe('Piano · Só instrumento')

    // F19: com o arquivo trocado e o novo ainda sem baixar, sem rede o
    // aparelho toca o velho guardado em vez da URL nova inalcançável.
    const OLD_URL = 'https://cdn.sda/piano-guia.m4a?h=velho'
    const NEW_URL = 'https://cdn.sda/piano-guia.m4a?h=novo'
    const oldTrack = { group: 'Com guia', name: 'Piano', url: OLD_URL }
    const newTrack = { group: 'Com guia', name: 'Piano', url: NEW_URL }
    records.set(
      's1',
      {
        key: audioTrackKey(newTrack),
        group: newTrack.group,
        name: newTrack.name,
        url: OLD_URL,
        bytes: 8,
        at: Date.now(),
      },
    )
    tracks.value = [faixas[0]!, newTrack]
    await flushPromises()
    await flushPromises()
    expect(api.coversOffline(newTrack)).toBe(true)
    online.value = false
    await flushPromises()
    expect(api.offlinePlayUrl(newTrack)).toBe(OLD_URL)
    expect(await api.matchFallback(NEW_URL)).not.toBeNull()
  })
})

describe('TitanChordproAudioRef pin card', () => {
  const faixas: AudioTrack[] = [
    { group: 'Referência', name: 'Cantado', url: 'https://cdn.sda/cantado.m4a?h=1' },
    { group: 'Referência', name: 'Playback', url: 'https://cdn.sda/playback.m4a?h=1' },
    { group: 'Com guia', name: 'Piano', url: 'https://cdn.sda/piano-guia.m4a?h=1' },
    { group: 'Com guia', name: 'Violão', url: 'https://cdn.sda/violao-guia.m4a?h=1' },
    { group: 'Só instrumento', name: 'Piano', url: 'https://cdn.sda/piano-solo.m4a?h=1' },
  ]
  const cardBase = {
    playing: false,
    current: 12,
    duration: 90,
    error: false,
    title: 'Nova Manhã',
    artist: 'Coral Exemplo',
    art: 'https://cdn.sda/a.jpg?h=1',
    tracks: faixas,
    track: faixas[2]!,
    hasPin: true as boolean,
    pinStateOf: (() => 'none') as () => 'none' | 'busy' | 'saved' | 'fail' | 'space',
    pinProgressOf: (() => null) as () => number | null,
    keptLabel: null as string | null,
    pinBusy: false as boolean,
    pinBusyProgress: null as number | null,
    pinVisible: true as boolean,
  }

  async function openCard(props: Record<string, unknown> = {}) {
    const w = mount(TitanChordproAudioRef, { props: { ...cardBase, ...props } })
    await w.get('[data-audio-open]').trigger('click')
    return w
  }

  it('the card icon acts on the playing track and emits pin', async () => {
    const w = await openCard()
    const icon = w.get('[data-audio-pin-card]')
    expect(icon.attributes('aria-label')).toBe('Guardar Piano · Com guia no aparelho')
    await icon.trigger('click')
    expect(w.emitted('pin')?.[0]).toEqual([faixas[2]])
    w.unmount()
  })

  it('the card icon renders busy, saved, fail and space', async () => {
    const busy = await openCard({ pinStateOf: () => 'busy' as const, pinProgressOf: () => 0.4 as const })
    expect(busy.get('[data-audio-pin-card]').attributes('aria-label')).toBe(
      'Guardando Piano · Com guia, 40%. Tocar para parar',
    )
    expect(busy.get('[data-audio-pin-card]').find('[data-audio-pin-ring]').exists()).toBe(true)
    busy.unmount()

    const saved = await openCard({ pinStateOf: () => 'saved' as const, keptLabel: 'Piano · Com guia' })
    expect(saved.get('[data-audio-pin-card]').attributes('aria-pressed')).toBe('true')
    expect(saved.get('[data-audio-kept]').text()).toContain('No aparelho: Piano · Com guia')
    saved.unmount()

    const fail = await openCard({ pinStateOf: () => 'fail' as const })
    expect(fail.get('[data-audio-pin-card]').attributes('aria-label')).toBe(
      'Piano · Com guia não baixou. Tentar de novo',
    )
    fail.unmount()

    const space = await openCard({ pinStateOf: () => 'space' as const })
    expect(space.get('[data-audio-pin-card]').attributes('aria-label')).toBe(
      'Sem espaço no aparelho para Piano · Com guia. Tentar de novo',
    )
    space.unmount()
  })

  it('the kept line names the track and shows Sem rede when offline', async () => {
    const w = await openCard({ pinStateOf: () => 'saved' as const, keptLabel: 'Piano · Com guia' })
    expect(w.get('[data-audio-kept]').text()).toContain('No aparelho:')
    expect(w.get('[data-audio-kept]').text()).not.toContain('Sem rede')
    w.unmount()

    const off = await openCard({ pinStateOf: () => 'saved' as const, keptLabel: 'Piano · Com guia', offline: true })
    expect(off.get('[data-audio-kept]').text()).toContain('Sem rede')
    off.unmount()
  })

  it('no icon and no kept line without song identity', async () => {
    const w = await openCard({ hasPin: false, keptLabel: 'Piano · Com guia' })
    expect(w.find('[data-audio-pin-card]').exists()).toBe(false)
    expect(w.find('[data-audio-kept]').exists()).toBe(false)
    w.unmount()
  })

  it('phone headphones show the ring while a keep runs', () => {
    const w = mount(TitanChordproAudioRef, {
      props: { ...cardBase, inline: true, pinBusy: true, pinBusyProgress: 0.4 },
    })
    expect(w.get('[data-audio-open]').classes()).toContain('is-busy')
    expect(w.find('[data-audio-pin-ring]').exists()).toBe(true)
    expect(w.get('[data-audio-open]').attributes('aria-label')).toContain('guardando a faixa')
    w.unmount()
  })
})

describe('useAudioRefBind track list flag', () => {
  it('resets the open list when the song changes', async () => {
    const songId = ref('s1')
    let api!: ReturnType<typeof useAudioRefBind>
    const Host = defineComponent({
      setup() {
        api = useAudioRefBind({
          audio: {
            playing: ref(false),
            current: ref(0),
            duration: ref(0),
            error: ref(false),
            failed: ref(new Set<string>()),
          },
          title: ref('T'),
          artist: ref('A'),
          art: ref(null),
          tracks: ref([]),
          track: ref(null),
          playable: () => true,
          online: ref(true),
          songId,
        })
        return () => null
      },
    })
    const w = mount(Host)
    mounted.push(w)
    api.tracksOpen.value = true
    expect(api.tracksOpen.value).toBe(true)
    songId.value = 's2'
    await nextTick()
    expect(api.tracksOpen.value).toBe(false)
  })
})
