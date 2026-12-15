import type { ScoreDisplay } from '../../use/useScoreDisplay'

export type ScoreTrack = { index: number; name: string }

export type ScoreHost = {
  view: 'tab' | 'score'
  tabAvailable: boolean
  zoom: number
  zoomLabel: string
  downloading: boolean
  download: () => void
  fileBytes: Uint8Array | null
  fileType: string
  rhythm: string
  setRhythm: (value: string | number) => void
  noteNamesOn: boolean
  setNoteNames: (value: boolean) => void
  display: ScoreDisplay
  setDisplay: (patch: Partial<ScoreDisplay>) => void
  /** Every track of the file, in file order, for Mais faixas. */
  tracks: ScoreTrack[]
  /** 1-based reference track. It stays first in the list and cannot be unchecked. */
  referenceTrack: number
  /** Extra 1-based track indexes drawn with the reference track. */
  extraTracks: number[]
  toggleExtraTrack: (index: number) => void
  singleLine: boolean
  setSingleLine: (value: boolean) => void
  fileBreak: boolean
  setFileBreak: (value: boolean) => void
  /** Ouvir: this excerpt may sound (view mode, host player on, device able). */
  canListen: boolean
  /** Open the Ouvir bar under the card title. */
  openListen: () => void
  /** Offline audio render in progress. */
  audioBusy?: boolean
  /** Offline audio render failure (one line in the menu, nothing downloaded). */
  audioError?: string
  /** Render the excerpt to WAV with the Ouvir sound at a speed ratio. */
  downloadExcerptAudio?: (speed: number) => void
}
