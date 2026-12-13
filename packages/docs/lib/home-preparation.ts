/** Yield loading work, not animation frames. The scene still renders at the display's refresh rate. */
export async function yieldHomePreparation() {
  const scheduler = (globalThis as typeof globalThis & { scheduler?: { yield(): Promise<void> } }).scheduler
  if (scheduler?.yield) await scheduler.yield()
  else await new Promise<void>((resolve) => setTimeout(resolve, 0))
}

/** Select a renderable float format; some mobile WebGL2 drivers expose only half-float color buffers. */
export function getHomePositionRenderTargetType(gl: WebGL2RenderingContext) {
  if (gl.getExtension('EXT_color_buffer_float')) return 'float'
  if (gl.getExtension('EXT_color_buffer_half_float')) return 'half-float'
  return null
}

/** Retry one transient raster/upload once the browser has yielded; cancellation is never retried. */
export async function prepareHomeGalleryWithRetry<T>(
  signal: AbortSignal,
  prepare: () => Promise<T>,
  yieldTask = yieldHomePreparation,
  attempts = 3
) {
  let lastError: unknown
  for (let attempt = 0; attempt < attempts; attempt++) {
    signal.throwIfAborted()
    try {
      return await prepare()
    } catch (error) {
      signal.throwIfAborted()
      lastError = error
      if (attempt + 1 < attempts) await yieldTask()
    }
  }
  throw lastError
}

/** GPU submission is not readiness. Poll its fence asynchronously instead of blocking the first visible frame. */
export async function waitForHomeGpu(
  gl: WebGL2RenderingContext,
  signal: AbortSignal,
  yieldTask = () => new Promise<void>((resolve) => setTimeout(resolve, 4))
) {
  signal.throwIfAborted()
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!fence) throw new Error('Could not fence scene preparation')
  try {
    gl.flush()
    while (true) {
      signal.throwIfAborted()
      const state = gl.clientWaitSync(fence, 0, 0)
      if (state === gl.WAIT_FAILED) throw new Error('Scene GPU preparation failed')
      if (state !== gl.TIMEOUT_EXPIRED) return
      await yieldTask()
    }
  } finally {
    gl.deleteSync(fence)
  }
}

/** Keep uploads and shader preparation out of the same promise/animation-frame task. */
export function createHomePreparationQueue(signal: AbortSignal, yieldTask = yieldHomePreparation) {
  let tail = Promise.resolve()
  return {
    enqueue<T>(prepare: () => T | Promise<T>): Promise<T> {
      const task = tail.then(async () => {
        signal.throwIfAborted()
        await yieldTask()
        signal.throwIfAborted()
        return prepare()
      })
      tail = task.then(
        () => {},
        () => {}
      )
      return task
    }
  }
}

interface HomeGalleryPreparationJob<T> {
  key: string
  priority: () => number
  prepare: () => T | Promise<T>
  resolve: (value: T) => void
  reject: (reason: unknown) => void
  promise: Promise<T>
  order: number
}

/** Run one expensive template at a time, choosing the next job from its current scroll distance. */
export function createHomeGalleryPreparationQueue(signal: AbortSignal, yieldTask = yieldHomePreparation) {
  const waiting: HomeGalleryPreparationJob<unknown>[] = []
  const jobs = new Map<string, HomeGalleryPreparationJob<unknown>>()
  let order = 0
  let running = false

  const priorityOf = (job: HomeGalleryPreparationJob<unknown>) => {
    const value = job.priority()
    return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY
  }
  const sortWaiting = () => waiting.sort((left, right) => priorityOf(left) - priorityOf(right) || left.order - right.order)

  const abortWaiting = () => {
    const reason = signal.reason ?? new DOMException('Aborted', 'AbortError')
    for (const job of waiting.splice(0)) {
      jobs.delete(job.key)
      job.reject(reason)
    }
  }

  const pump = async () => {
    if (running) return
    running = true
    try {
      while (waiting.length > 0) {
        signal.throwIfAborted()
        sortWaiting()
        let job = waiting.shift()!
        try {
          await yieldTask()
          signal.throwIfAborted()
          // A fast scroll can change direction while the task yields. Re-check before
          // starting the non-interruptible SVG decode, not only before the yield.
          sortWaiting()
          if (waiting[0] && priorityOf(waiting[0]!) < priorityOf(job)) {
            waiting.push(job)
            sortWaiting()
            job = waiting.shift()!
          }
          const value = await job.prepare()
          signal.throwIfAborted()
          job.resolve(value)
        } catch (reason) {
          job.reject(reason)
        } finally {
          jobs.delete(job.key)
        }
      }
    } catch (reason) {
      abortWaiting()
      if (!signal.aborted) throw reason
    } finally {
      running = false
    }
  }

  signal.addEventListener('abort', abortWaiting, { once: true })

  return {
    enqueue<T>(key: string, priority: () => number, prepare: () => T | Promise<T>): Promise<T> {
      const existing = jobs.get(key)
      if (existing) return existing.promise as Promise<T>

      let resolve!: (value: T) => void
      let reject!: (reason: unknown) => void
      const promise = new Promise<T>((res, rej) => {
        resolve = res
        reject = rej
      })
      const job: HomeGalleryPreparationJob<T> = { key, priority, prepare, resolve, reject, promise, order: order++ }
      jobs.set(key, job as HomeGalleryPreparationJob<unknown>)
      if (signal.aborted) {
        jobs.delete(key)
        reject(signal.reason ?? new DOMException('Aborted', 'AbortError'))
      } else {
        waiting.push(job as HomeGalleryPreparationJob<unknown>)
        void pump()
      }
      return promise
    },
    dispose() {
      signal.removeEventListener('abort', abortWaiting)
      abortWaiting()
    }
  }
}
