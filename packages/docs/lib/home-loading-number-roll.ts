export const HOME_LOADING_NUMBER_ROLL_DURATION_MS = 280
export const HOME_LOADING_NUMBER_ROLL_EASING = 'cubic-bezier(0.32, 0.72, 0, 1)'

export function measureHomeLoadingNumberRoll(element: HTMLElement) {
  const style = getComputedStyle(element)
  const suffixStyle = getComputedStyle(element.querySelector('[data-home-loading-suffix]')!)
  const font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  const suffixFont = `${suffixStyle.fontStyle} ${suffixStyle.fontWeight} ${suffixStyle.fontSize} ${suffixStyle.fontFamily}`
  const canvas = document.createElement('canvas')
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Loading percentage measurement context unavailable')
  context.font = font
  context.letterSpacing = '0px'
  const widths = Array.from({ length: 10 }, (_, digit) => context.measureText(String(digit)).width)
  context.font = suffixFont
  context.letterSpacing = suffixStyle.letterSpacing === 'normal' ? '0px' : suffixStyle.letterSpacing
  return {
    widths,
    suffixWidth: context.measureText('%').width,
    gap: parseFloat(style.columnGap) || 0,
    letterSpacing: style.letterSpacing === 'normal' ? 0 : parseFloat(style.letterSpacing) || 0
  }
}

export interface HomeLoadingNumberRollColumn {
  place: number
  position: number
  width: number
  x: number
  opacity: number
}

export interface HomeLoadingNumberRollFrame {
  value: number
  digitCount: number
  digitAdvance: number
  width: number
  suffixX: number
  columns: HomeLoadingNumberRollColumn[]
  settled: boolean
}

export function getHomeLoadingNumberRollColumnPose(frame: HomeLoadingNumberRollFrame, place: number, maxDigitWidth: number) {
  const column = frame.columns[place]!
  const width = Math.max(column.width, Number.isFinite(maxDigitWidth) ? maxDigitWidth : column.width)

  return {
    x: column.x - (width - column.width) / 2,
    position: column.position,
    opacity: column.opacity
  }
}

interface WheelState {
  fromPosition: number
  toPosition: number
  fromWidth: number
  toWidth: number
  startedAt: number
}

function clamp01(value: number) {
  return Math.min(1, Math.max(0, value))
}

/** Match the iOS-style CSS curve used by the DOM and canvas rollers. */
function easeWheel(progress: number) {
  const target = clamp01(progress)
  if (target === 0 || target === 1) return target

  let low = 0
  let high = 1
  let parameter = target
  for (let iteration = 0; iteration < 16; iteration++) {
    const inverse = 1 - parameter
    const x = 3 * inverse * inverse * parameter * 0.32 + parameter ** 3
    if (x < target) low = parameter
    else high = parameter
    parameter = (low + high) / 2
  }

  const inverse = 1 - parameter
  return 3 * inverse * inverse * parameter * 0.72 + 3 * inverse * parameter * parameter + parameter ** 3
}

function digitCount(value: number) {
  return Math.max(1, Math.min(3, String(value).length))
}

function getWheelStep(value: number, place: number) {
  return Math.floor(value / 10 ** place)
}

function getTrackFrame(track: WheelState, elapsed: number, duration: number) {
  const rawProgress = duration <= 0 ? 1 : clamp01((elapsed - track.startedAt) / duration)
  const eased = easeWheel(rawProgress)
  return {
    position: track.fromPosition + (track.toPosition - track.fromPosition) * eased,
    width: track.fromWidth + (track.toWidth - track.fromWidth) * eased,
    settled: rawProgress === 1
  }
}

/** Keep only three small wheel states; sample it from either DOM styles or the offscreen canvas. */
export function createHomeLoadingNumberRoll({
  value,
  widths,
  suffixWidth,
  gap,
  letterSpacing = 0,
  reducedMotion = false
}: {
  value: number
  widths: number[]
  suffixWidth: number
  gap: number
  letterSpacing?: number
  reducedMotion?: boolean
}) {
  const digitWidths = Array.from({ length: 10 }, (_, digit) => {
    const width = widths[digit]
    return Number.isFinite(width) && width > 0 ? width : 1
  })
  const transitionDuration = reducedMotion ? 0 : HOME_LOADING_NUMBER_ROLL_DURATION_MS
  const safeValue = Math.max(0, Math.min(100, Number.isFinite(value) ? Math.floor(value) : 0))
  const tracks: WheelState[] = Array.from({ length: 3 }, (_, place) => {
    const position = getWheelStep(safeValue, place) % 10
    const width = digitWidths[position % 10]!
    return { fromPosition: position, toPosition: position, fromWidth: width, toWidth: width, startedAt: 0 }
  })
  let layoutFrom = digitCount(safeValue)
  let layoutTo = layoutFrom
  let layoutStartedAt = 0
  let targetValue = safeValue

  const sample = (now: number): HomeLoadingNumberRollFrame => {
    const wheelFrames = tracks.map((track) => getTrackFrame(track, now, transitionDuration))
    const layout = getTrackFrame(
      { fromPosition: layoutFrom, toPosition: layoutTo, fromWidth: 0, toWidth: 0, startedAt: layoutStartedAt },
      now,
      transitionDuration
    )
    const columns = wheelFrames.map((wheel, place) => ({
      place,
      position: wheel.position,
      width: wheel.width,
      x: 0,
      opacity: clamp01(layout.position - place)
    }))
    const numberWidth =
      columns.reduce((sum, column) => sum + column.width * column.opacity, 0) + letterSpacing * Math.max(0, layout.position - 1)
    const totalWidth = numberWidth + gap + suffixWidth
    let x = -totalWidth / 2
    for (let place = 2; place >= 0; place--) {
      const column = columns[place]!
      const visibleWidth = column.width * column.opacity
      column.x = x
      x += visibleWidth + (place > 0 ? letterSpacing * column.opacity : 0)
    }

    return {
      value: targetValue,
      digitCount: layout.position,
      digitAdvance: numberWidth,
      width: totalWidth,
      suffixX: totalWidth / 2 - suffixWidth,
      columns,
      settled: wheelFrames.every(({ settled }) => settled) && layout.settled
    }
  }

  return {
    set(value: number, now: number) {
      if (!Number.isFinite(value)) return sample(now)
      const nextValue = Math.max(targetValue, Math.min(100, Math.floor(value)))
      if (nextValue === targetValue) return sample(now)

      const current = sample(now)
      for (let place = 0; place < tracks.length; place++) {
        const track = tracks[place]!
        if (getWheelStep(nextValue, place) === getWheelStep(targetValue, place)) continue
        const nextPosition = track.toPosition + getWheelStep(nextValue, place) - getWheelStep(targetValue, place)
        track.fromPosition = current.columns[place]!.position
        track.toPosition = nextPosition
        track.fromWidth = current.columns[place]!.width
        track.toWidth = digitWidths[nextPosition % 10]!
        track.startedAt = now
      }

      const nextLayout = digitCount(nextValue)
      if (nextLayout !== layoutTo) {
        layoutFrom = current.digitCount
        layoutTo = nextLayout
        layoutStartedAt = now
      }
      targetValue = nextValue
      return sample(now)
    },
    sample
  }
}
