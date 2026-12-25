import { describe, expect, it, vi } from 'vitest'

vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: async () => ({}) },
  PoseLandmarker: { createFromOptions: async () => { throw new Event('error') } },
}))

import { createCaptureRuntime } from './capture-runtime'
import { imageReadiness, warmUpLandmarker } from './detect'
import { POSE_FAILED_MESSAGE, readinessMessage } from './pose-readiness'

describe('pose failure copy (QA-031)', () => {
  it('publishes plain copy and logs the raw cause', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    await warmUpLandmarker()
    expect(imageReadiness()).toMatchObject({ phase: 'failed', message: POSE_FAILED_MESSAGE })
    expect(log.mock.calls.flat().join(' ')).toContain('[object Event]')
    log.mockRestore()
  })

  it('publishes plain copy when a backend returns a raw failure', async () => {
    const backend = {
      readiness: () => readinessMessage('failed', 'live'),
      subscribeReadiness: () => () => {},
      start: async () => ({ ok: false as const, code: 'gpu_and_cpu_failed' as const, message: 'GPU: [object Event]' }),
      warm: async () => ({ ok: false as const, code: 'gpu_and_cpu_failed' as const, message: 'GPU: [object Event]' }),
      close: async () => {},
      detect: vi.fn(),
      resetDelegatePreference: async () => {},
    }
    const runtime = createCaptureRuntime({ live: backend, image: backend })
    await runtime.enterLive()
    expect(runtime.readiness().message).toBe(POSE_FAILED_MESSAGE)
    await expect(runtime.detect('blob:x', 'front', 'upload')).rejects.toThrow()
    expect(runtime.readiness().message).toBe(POSE_FAILED_MESSAGE)
  })
})
