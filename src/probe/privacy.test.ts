import { afterEach, describe, expect, it, vi } from 'vitest'
import { createBehaviorRecorder } from './behavior'
import { probeWebRtc } from './webrtc'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('optional network check', () => {
  it('does not even access the WebRTC API for a scripted click', () => {
    const read = vi.fn()
    vi.stubGlobal('window', { get RTCPeerConnection() { return read() } })
    expect(probeWebRtc({ isTrusted: false })).toBeNull()
    expect(read).not.toHaveBeenCalled()
  })

  it('contacts only the disclosed servers on activation and returns only public addresses', async () => {
    const configure = vi.fn()
    const close = vi.fn()
    class Peer {
      constructor(config: RTCConfiguration) { configure(config) }
      onicecandidate?: (e: { candidate: { type: string; address: string; candidate: string } | null }) => void
      close = close
      createDataChannel() {}
      async createOffer() { return {} }
      async setLocalDescription() {
        for (const [type, address] of [
          ['host', '192.168.1.123'],
          ['srflx', '192.168.1.123'],
          ['srflx', 'fd00::37'],
          ['srflx', '203.0.113.9'],
          ['srflx', '203.0.113.9'],
        ]) this.onicecandidate?.({ candidate: { type, address, candidate: 'test candidate' } })
        this.onicecandidate?.({ candidate: null })
      }
    }
    vi.stubGlobal('window', { RTCPeerConnection: Peer })
    expect(configure).not.toHaveBeenCalled()
    const result = await probeWebRtc({ isTrusted: true })
    expect(configure).toHaveBeenCalledTimes(1)
    expect(configure).toHaveBeenCalledWith({ iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] })
    expect(result).toMatchObject({ supported: true, ended: 'complete', srflx: ['203.0.113.9'], candidates: { host: 1, srflx: 4 } })
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('returns a missing address when WebRTC is unavailable', async () => {
    vi.stubGlobal('window', {})
    expect(await probeWebRtc({ isTrusted: true })).toMatchObject({ supported: false, ended: 'unsupported', srflx: [] })
  })

  it('closes a blocked connection after three seconds without a retry', async () => {
    vi.useFakeTimers()
    const close = vi.fn()
    class Peer {
      close = close
      createDataChannel() {}
      async createOffer() { return {} }
      async setLocalDescription() {}
    }
    vi.stubGlobal('window', { RTCPeerConnection: Peer })
    const reading = probeWebRtc({ isTrusted: true })
    await vi.advanceTimersByTimeAsync(3000)
    expect(await reading).toMatchObject({ ended: 'timeout', srflx: [] })
    expect(close).toHaveBeenCalledTimes(1)
  })
})

describe('measurements around privacy controls', () => {
  it('ignores pointer and keyboard events on privacy controls while still recording the task', () => {
    const handlers = new Map<string, (event: Record<string, unknown>) => void>()
    class Target {
      constructor(public privacy: boolean) {}
      tagName = 'BUTTON'
      id = 'target'
      closest(selector: string) {
        return selector === '[data-privacy-control]' && !this.privacy ? null : this
      }
      getBoundingClientRect() { return { left: 10, top: 20, width: 50, height: 20 } }
    }
    vi.stubGlobal('Element', Target)
    vi.stubGlobal('window', {
      scrollY: 0,
      addEventListener: (name: string, cb: (event: Record<string, unknown>) => void) => handlers.set(name, cb),
      removeEventListener: (name: string) => handlers.delete(name),
    })
    vi.stubGlobal('document', {
      body: { children: [] }, documentElement: { children: [], scrollHeight: 1200 },
      querySelectorAll: () => [], addEventListener() {}, removeEventListener() {},
    })
    const recorder = createBehaviorRecorder({ footer: null, taskInput: null })
    function activate(target: Target, isTrusted: boolean) {
      for (const type of ['mousemove', 'pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown', 'keyup']) {
        handlers.get(type)!({ target, type, key: ' ', isTrusted, pointerType: 'mouse', pointerId: 1, clientX: 25, clientY: 30, timeStamp: 10 })
      }
    }
    try {
      activate(new Target(true), true)
      activate(new Target(true), false)
      expect(recorder.isDirty()).toBe(false)
      expect(recorder.snapshot()).toMatchObject({
        clicks: [], presses: [], keys: [], keyHolds: [], mouse: { moves: 0 }, untrusted: {}, pointerTypes: {}, firstInteractionAt: null,
      })
      // Moving from the optional control to the phrase may scroll on a short screen.
      handlers.get('keydown')!({ target: new Target(true), type: 'keydown', key: 'Tab', isTrusted: true })
      handlers.get('scroll')!({})
      expect(recorder.snapshot()).toMatchObject({ keys: [], scroll: { events: 1, keyScrolls: 1 } })
      activate(new Target(false), true)
      const data = recorder.snapshot()
      expect(data.clicks).toHaveLength(1)
      expect(data.presses).toHaveLength(1)
      expect(data.keys).toHaveLength(2)
      expect(data.pointerTypes).toEqual({ mouse: 1 })
      expect(data.firstInteractionAt).not.toBeNull()
    } finally {
      recorder.dispose()
    }
    expect(handlers.size).toBe(0)
  })
})
