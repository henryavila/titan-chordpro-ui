import { describe, expect, it } from 'vitest'
import { defineComponent, h, nextTick, ref, watch, type Ref } from 'vue'
import { mount } from '@vue/test-utils'
import { useScoreRail } from '../../src/vue/use/useScoreRail'
import type { ScoreTiming } from '../../src/vue/chart/score-timing'

const timing: ScoreTiming = {
  text: '',
  barCount: 1,
  seconds: [2],
  beats: [4],
  beatSeconds: [0.5],
  beatMarks: [[
    { at: 0, beat: 0 },
    { at: 0.5, beat: 1 },
    { at: 1, beat: 2 },
    { at: 1.5, beat: 3 },
  ]],
  plays: [1],
  moments: [],
  start: 1,
}

function railOf(clock: Ref<number>) {
  const rail = useScoreRail({
    scoreReading: ref(true),
    clock,
    scrolling: ref(true),
    moments: ref([]),
    fallbackBeat: ref(0),
    fallbackBeats: ref(4),
  })
  rail.adopt(timing)
  return rail
}

/**
 * Same props the page hands ExternalScore: whole bar/beat numbers, never the
 * frame clock. The probe counts the renders those props trigger.
 */
function railRoot() {
  const counts = { renders: 0, changes: 0 }
  const Probe = defineComponent({
    name: 'ExternalScoreProbe',
    props: { bar: { type: Number, default: -1 }, beat: { type: Number, default: -1 } },
    setup(props) {
      return () => {
        counts.renders += 1
        return h('div', `${props.bar}:${props.beat}`)
      }
    },
  })
  const clock = ref(0)
  const Root = defineComponent({
    setup() {
      const rail = railOf(clock)
      watch([rail.barIndex, rail.beatOrdinal], () => { counts.changes += 1 })
      return () => h(Probe, { bar: rail.barIndex.value, beat: rail.beatOrdinal.value })
    },
  })
  return { clock, counts, Root }
}

describe('score rail props', () => {
  it('changes the band props once per beat, not once per animation frame', async () => {
    const { clock, counts, Root } = railRoot()
    const wrapper = mount(Root)
    expect(wrapper.text()).toBe('-1:-1')
    try {
      // Two seconds of a 4/4 bar at 120 BPM: 120 frames, four beats.
      for (let frame = 1; frame <= 120; frame++) {
        clock.value = frame / 120
        await nextTick()
      }
      expect(wrapper.text()).toBe('0:3')
      expect(counts.changes).toBeLessThanOrEqual(4)
      expect(counts.renders).toBeLessThanOrEqual(5)
      expect(counts.renders).toBeLessThan(20)
    } finally {
      wrapper.unmount()
    }
  })

  it('would re-render every frame if the raw seconds were passed down', async () => {
    // The contrast that gives the count above meaning: the same 120 frames
    // with the raw playhead in the props do re-render the child every frame.
    const counts = { renders: 0 }
    const Probe = defineComponent({
      props: { playhead: { type: Number, default: 0 } },
      setup() {
        return () => {
          counts.renders += 1
          return h('div')
        }
      },
    })
    const clock = ref(0)
    const Root = defineComponent({
      setup() {
        const rail = railOf(clock)
        return () => h(Probe, { playhead: rail.playhead.value })
      },
    })
    const wrapper = mount(Root)
    try {
      for (let frame = 1; frame <= 120; frame++) {
        clock.value = frame / 120
        await nextTick()
      }
      expect(counts.renders).toBeGreaterThan(100)
    } finally {
      wrapper.unmount()
    }
  })
})
