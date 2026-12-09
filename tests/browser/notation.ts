import { createApp, h, ref } from 'vue'
import NotationPdfHarness from './NotationPdfHarness.vue'
import ExternalScore from '../../src/vue/chart/ExternalScore.vue'
import ImportScoreDialog from '../../src/vue/edit/ImportScoreDialog.vue'
import { writeScoreReference } from '../../src/core'
import '../../src/vue/titan-chordpro.css'
import gpUrl from '../../fixtures/notation/notes.gp?url'
import gp5Url from '../../fixtures/notation/notes.gp5?url'
import xmlUrl from '../../fixtures/notation/bends.musicxml?url'
import bendsUrl from '../../fixtures/notation/bends.gp?url'
import pianoUrl from '../../fixtures/notation/piano.musicxml?url'
import chordsUrl from '../../fixtures/notation/chords.gp?url'
import fullSongUrl from '../../fixtures/notation/full-song.gp?url'
import syncpointsUrl from '../../fixtures/notation/syncpoints.gp?url'
const params = new URLSearchParams(location.search)
const dark = ref(params.has('dark'))
const noteNameFormat = ref<'letter' | 'solfege'>(params.get('format') === 'solfege' ? 'solfege' : 'letter')
const file = new URLSearchParams(location.search).get('file') || 'notes.gp'
const blockName = params.get('name')
const sourceUrl = ({ 'chords.gp': chordsUrl, 'piano.musicxml': pianoUrl, 'bends.gp': bendsUrl, 'notes.gp': gpUrl, 'notes.gp5': gp5Url, 'bends.musicxml': xmlUrl, 'full-song.gp': fullSongUrl, 'syncpoints.gp': syncpointsUrl }[file] || gpUrl)
const text = writeScoreReference({ src: sourceUrl, track: Number(params.get('track')) || 1, start: Number(params.get('start')) || 1, ...(params.has('end') ? { end: Number(params.get('end')) } : {}), ...(file === 'piano.musicxml' ? { end: 2 } : {}), ...(blockName ? { name: blockName } : {}) })
const stored = new Map<string, string>()
const uploadScore = async (file: File) => {
  stored.set('stored/solo.gp', URL.createObjectURL(file))
  return { ref: 'stored/solo.gp' }
}
const hasPlayerHarness = params.has('player')
const playerStatus = ref({ available: '', ready: 'false', tickCache: 'false', state: 'paused', ms: '0', tick: '0', beats: '0', rangeStart: '0', rangeEnd: '0', mutated: 'false', playbackStart: 'null', playbackEnd: 'null', speed: '', loop: '' })
let activePlayer: {
  play(): boolean
  pause(): void
  stop(): void
  setSpeed(ratio: number): void
  setLoop(on: boolean): void
  setCountIn(on: boolean): void
  readonly playbackRange: { startTick: number; endTick: number } | null
  readonly playbackSpeed: number
  readonly isLooping: boolean
  destroy(): void
} | null = null
async function startPlayerHarness() {
  if (activePlayer) {
    activePlayer.play()
    return
  }
  const [{ scorePlayerAvailable, createScorePlayer }, { loadNotation }, alpha] = await Promise.all([
    import('../../src/vue/chart/score-player'),
    import('../../src/vue/chart/notation-loader'),
    import('@coderline/alphatab'),
  ])
  const available = await scorePlayerAvailable()
  playerStatus.value.available = String(available)
  if (!available) return
  const response = await fetch(sourceUrl)
  const score = await loadNotation(new Uint8Array(await response.arrayBuffer()))
  const before = alpha.model.JsonConverter.scoreToJson(score)
  const player = createScorePlayer({
    score,
    track: Number(params.get('track')) || 1,
    start: Number(params.get('start')) || 1,
    ...(params.has('end') ? { end: Number(params.get('end')) } : {}),
    ...(params.has('transpose') ? { transpose: Number(params.get('transpose')) } : {}),
  })
  activePlayer = player
  player.onState((state) => { playerStatus.value.state = state })
  player.onPosition(({ ms, tick }) => {
    playerStatus.value.ms = String(ms)
    playerStatus.value.tick = String(tick)
  })
  player.onBeat(() => { playerStatus.value.beats = String(Number(playerStatus.value.beats) + 1) })
  await player.ready
  playerStatus.value.mutated = String(alpha.model.JsonConverter.scoreToJson(score) !== before)
  playerStatus.value.ready = 'true'
  playerStatus.value.tickCache = String(Boolean(player.tickCache))
  if (params.has('speed')) player.setSpeed(Number(params.get('speed')))
  if (params.has('loop')) player.setLoop(true)
  if (params.has('countIn')) player.setCountIn(true)
  const startBar = Number(params.get('start')) || 1
  const endBar = params.has('end') ? Number(params.get('end')) : undefined
  if (player.tickCache) {
    const first = player.tickCache.masterBars.find((b) => b.masterBar.index === startBar - 1)
    if (first) playerStatus.value.rangeStart = String(first.start)
    if (endBar !== undefined) {
      const next = player.tickCache.masterBars.find((b) => b.masterBar.index === endBar && b.start > (first?.start ?? -1))
      playerStatus.value.rangeEnd = String(next ? next.start : player.tickCache.masterBars[player.tickCache.masterBars.length - 1]!.end)
    }
  }
  player.play()
  const applied = player.playbackRange
  playerStatus.value.playbackStart = String(applied?.startTick ?? 'null')
  playerStatus.value.playbackEnd = String(applied?.endTick ?? 'null')
  playerStatus.value.speed = String(player.playbackSpeed)
  playerStatus.value.loop = String(player.isLooping)
}
createApp({ render: () => new URLSearchParams(location.search).has('pdf') ? h(NotationPdfHarness) : new URLSearchParams(location.search).has('edit')
  ? h('div', { class: 'titan-chordpro-root', 'data-theme': dark.value ? 'dark' : 'light', style: { height: '100dvh' } }, [h(ImportScoreDialog, { text: params.has('new') ? undefined : text, theme: dark.value ? 'dark' : 'light', uploadScore, resolveScore: (src: string) => stored.get(src) ?? src, onSave: (value: string) => { document.body.dataset.saved = value } })])
  : h('div', { style: {
    '--text': dark.value ? '#EAECF2' : '#13161d', '--muted': dark.value ? '#9ca5b8' : '#737b88',
    '--chord': dark.value ? '#84DFA6' : '#17713c', '--canvas': dark.value ? '#171b24' : '#ffffff',
    background: dark.value ? '#171b24' : '#ffffff', color: dark.value ? '#EAECF2' : '#13161d', minHeight: '100vh',
  } }, [h('button', { id: 'toggle-theme', onClick: () => { dark.value = !dark.value } }, 'Tema'),
    h('button', { id: 'toggle-format', onClick: () => { noteNameFormat.value = noteNameFormat.value === 'letter' ? 'solfege' : 'letter' } }, 'Formato'),
    ...(hasPlayerHarness ? [
      h('div', { id: 'player-harness' }, [
        h('button', { id: 'player-start', type: 'button', onClick: () => { void startPlayerHarness() } }, 'Ouvir'),
        h('button', { id: 'player-pause', type: 'button', onClick: () => { activePlayer?.pause() } }, 'Pausar'),
        h('button', { id: 'player-stop', type: 'button', onClick: () => { activePlayer?.stop() } }, 'Parar'),
        h('button', { id: 'player-destroy', type: 'button', onClick: () => { activePlayer?.destroy(); activePlayer = null } }, 'Fechar'),
        h('span', {
          id: 'player-status',
          'data-available': playerStatus.value.available,
          'data-ready': playerStatus.value.ready,
          'data-tick-cache': playerStatus.value.tickCache,
          'data-state': playerStatus.value.state,
          'data-ms': playerStatus.value.ms,
          'data-tick': playerStatus.value.tick,
          'data-beats': playerStatus.value.beats,
          'data-range-start': playerStatus.value.rangeStart,
          'data-range-end': playerStatus.value.rangeEnd,
          'data-mutated': playerStatus.value.mutated,
          'data-playback-start': playerStatus.value.playbackStart,
          'data-playback-end': playerStatus.value.playbackEnd,
          'data-speed': playerStatus.value.speed,
          'data-loop': playerStatus.value.loop,
        }, playerStatus.value.state),
      ]),
    ] : []),
    h(ExternalScore, { text, blockGap: '16px', theme: dark.value ? 'dark' : 'light', noteNameFormat: noteNameFormat.value, canListen: params.has('listen') })]) }).mount('#app')
