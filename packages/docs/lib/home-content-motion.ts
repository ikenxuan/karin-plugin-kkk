import gsap from 'gsap'
import { CustomEase } from 'gsap/CustomEase'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'

import { createHomeCopyRevealObserver, crossedHomeCopyRevealRange } from './home-copy-reveal'
import {
  crossedHomeGalleryStickyTextRevealRange,
  getHomeCopyCharacterScreenPosition,
  getHomeGalleryStickyTextTop
} from './home-gallery-presentation'
import { createHomeScrollActivityTracker } from './home-scroll-activity'
import { createScrollReader, type createScrollSource } from './scroll-source'

gsap.registerPlugin(CustomEase, ScrollTrigger, SplitText)

const copyReveal = CustomEase.create('homeCopyReveal', 'M0,0 C0.11,0.494 0.073,0.674 0.282,0.813 0.468,0.936 0.679,1 1,1')
const spacingEase = CustomEase.create('homeWordSpacing', 'M0,0 C0.3,0 0.405,0 0.618,0.118 0.8,0.22 0.95,0.624 1,1')
const caseReveal = CustomEase.create('homeCaseReveal', '0.14,0.61,0.2,1')
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value))
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'word' })

interface LineSpacing {
  node: HTMLElement
  centre: number
  offsetY: number
  words: HTMLElement[]
  offsets: number[]
  steps: number[]
  max: number
}

interface CopyBlock {
  element: HTMLElement
  targets: HTMLElement[]
  split?: SplitText
  originalChildren?: Node[]
  chars: { node: HTMLElement; line?: LineSpacing; wordIndex: number; x: number; y: number; hovered: boolean }[]
  lines: LineSpacing[]
  top: number
  height: number
  stickyPosition?: {
    frameTop: number
    scrollTravel: number
    textOffset: number
    textHeight: number
  }
  spacing: boolean
  revealed: boolean
  timeline: gsap.core.Timeline
}

/** The reference uses time-based line reveals, independent scroll spacing and a local character hover. */
export function createHomeContentMotion(
  root: HTMLElement,
  scrollSource: ReturnType<typeof createScrollSource> | null,
  canAnimate = () => true
) {
  const blocks: CopyBlock[] = []
  let sweepRevealsFromOrigin = true
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
  const header = root.querySelector<HTMLElement>('[data-home-gallery-header]')
  let headerTop = 0
  let headerHeight = 0
  let viewportHeight = window.innerHeight
  let lastScroll = Number.NaN
  let pointerX = -1000
  let pointerY = -1000
  let pointerDirty = false
  let resizeTimer: ReturnType<typeof setTimeout> | undefined
  let width = window.innerWidth
  let destroyed = false
  let revealObserver: ReturnType<typeof createHomeCopyRevealObserver> | undefined
  const revealBlocks = new Map<HTMLElement, CopyBlock>()
  const scrollActivity = createHomeScrollActivityTracker()

  const scroll = createScrollReader(scrollSource)
  const layoutTop = (node: HTMLElement) => {
    let top = 0
    let parent: HTMLElement | null = node
    while (parent) {
      top += parent.offsetTop
      parent = parent.offsetParent as HTMLElement | null
    }
    return top
  }

  function clear() {
    revealObserver?.disconnect()
    revealObserver = undefined
    revealBlocks.clear()
    for (const block of blocks) {
      block.timeline.kill()
      block.split?.revert()
      // SplitText restores innerHTML; restore original interactive nodes so React handlers and refs survive resize.
      if (block.originalChildren) block.element.replaceChildren(...block.originalChildren)
      if (!block.split) gsap.set(block.targets, { clearProps: 'transform,opacity,willChange' })
    }
    blocks.length = 0
    if (header) gsap.set(header, { clearProps: 'transform' })
  }

  function measure() {
    viewportHeight = window.innerHeight
    if (header) {
      headerTop = layoutTop(header)
      headerHeight = header.offsetHeight
    }
    for (const block of blocks) {
      block.top = layoutTop(block.element)
      block.height = block.element.offsetHeight
      const track = block.element.hasAttribute('data-home-gallery-scroll-copy')
        ? block.element.closest<HTMLElement>('[data-home-case-card]')
        : null
      const sticky = track ? block.element.closest<HTMLElement>('[data-home-gallery-sticky]') : null
      const parentBounds = block.element.getBoundingClientRect()
      if (track && sticky) {
        const frameTop = layoutTop(track)
        const textOffset = parentBounds.top - sticky.getBoundingClientRect().top
        block.stickyPosition = {
          frameTop,
          scrollTravel: Math.max(0, track.offsetHeight - sticky.offsetHeight),
          textOffset,
          textHeight: block.height
        }
        block.top = frameTop + textOffset
      } else {
        block.stickyPosition = undefined
      }
      for (const line of block.lines) {
        for (const word of line.words) word.style.transform = ''
        line.offsets.fill(0)
        line.offsetY = Number(gsap.getProperty(line.node, 'y'))
        const lineBounds = line.node.getBoundingClientRect()
        const lastWord = line.words.at(-1)
        const lastStep = line.steps.at(-1) ?? 0
        line.centre = lineBounds.top + lineBounds.height / 2 - parentBounds.top - line.offsetY
        line.max = Math.min(
          26,
          lastStep > 0 && lastWord ? Math.max(0, lineBounds.right - lastWord.getBoundingClientRect().right) / lastStep : 0
        )
      }
      for (const char of block.chars) {
        const bounds = char.node.getBoundingClientRect()
        char.x = bounds.left + bounds.width / 2 - parentBounds.left
        char.y = bounds.top + bounds.height / 2 - parentBounds.top - (char.line?.offsetY ?? 0)
      }
      block.element.dataset.homeCopyLeft = String(parentBounds.left)
    }
    // A new split/rebuild needs one range sweep from the origin so copy above a restored
    // scroll position is not left hidden. Ordinary layout refreshes retain the last sample.
    if (sweepRevealsFromOrigin) lastScroll = 0
    pointerDirty = true
  }

  function build() {
    clear()
    sweepRevealsFromOrigin = true
    if (destroyed || reduced.matches) return
    if (typeof IntersectionObserver !== 'undefined') {
      revealObserver = createHomeCopyRevealObserver((element) => {
        const block = revealBlocks.get(element)
        if (!canAnimate() || !block || block.revealed) return
        block.revealed = true
        block.timeline.play()
      })
    }
    const elements = root.querySelectorAll<HTMLElement>('[data-home-reveal]')
    for (const element of elements) {
      const kind = element.dataset.homeReveal
      const inHeader = !!element.closest('[data-home-gallery-header]')
      const interactive = [...element.querySelectorAll<HTMLElement>('a,button,[data-hover-panel]')]
      const originalChildren =
        kind === 'lines' || kind === 'title'
          ? [...element.childNodes].map((node) => (node.nodeType === Node.TEXT_NODE ? node.cloneNode(true) : node))
          : undefined
      const split =
        kind === 'lines' || kind === 'title'
          ? new SplitText(element, {
              type: 'lines,words,chars',
              linesClass: 'home-copy-line',
              wordsClass: 'home-copy-word',
              charsClass: 'home-copy-char',
              deepSlice: false,
              ignore: interactive,
              // Segment Chinese without inserting visible spaces or breaking Latin words.
              prepareText: (text) => [...segmenter.segment(text)].map((part) => part.segment).join('\u200b'),
              wordDelimiter: { delimiter: '\u200b', replaceWith: '' },
              aria: interactive.length ? 'none' : 'auto'
            })
          : undefined
      const targets = (split?.lines ?? [element]) as HTMLElement[]
      for (const target of targets) {
        if (split) {
          target.dataset.homeLine = ''
          target.style.whiteSpace = 'nowrap'
        }
      }
      const spacing = kind === 'lines' && !inHeader
      const lines: LineSpacing[] = split
        ? targets.map((node) => {
            const words = [...node.querySelectorAll<HTMLElement>('.home-copy-word')]
            return { node, words, offsets: words.map(() => 0), steps: words.map((_, index) => index), centre: 0, offsetY: 0, max: 0 }
          })
        : []
      const chars = ((split?.chars as HTMLElement[] | undefined) ?? [])
        .filter((char) => !char.closest('a,button,[data-hover-panel]'))
        .map((node) => {
          node.style.transition = 'opacity .5s ease-in'
          const line = lines.find((entry) => entry.node === node.closest('[data-home-line]'))
          const word = node.closest<HTMLElement>('.home-copy-word')
          return { node, line, wordIndex: word ? (line?.words.indexOf(word) ?? -1) : -1, x: 0, y: 0, hovered: false }
        })
      const timeline = gsap.timeline({ paused: true })
      const title = kind === 'title'
      timeline.fromTo(
        targets,
        { y: inHeader && title ? 120 : 60, opacity: 0 },
        {
          y: 0,
          opacity: 1,
          duration: inHeader ? (title ? 0.6733 : split ? 0.8377 : 0.7255) : 1.1,
          stagger: inHeader ? (title ? 0.05 : split ? 0.0305 : 0.0264) : 0.04,
          ease: inHeader ? caseReveal : copyReveal,
          onStart: () => {
            gsap.set(targets, { willChange: 'transform,opacity' })
          },
          onUpdate: () => {
            // A stationary pointer must still follow characters moving through a reveal.
            pointerDirty = true
          },
          onComplete: () => {
            gsap.set(targets, { clearProps: 'willChange' })
          }
        },
        inHeader ? (title ? 0.0422 : split ? 0.17 : 0) : 0
      )
      const block: CopyBlock = {
        element,
        targets,
        split,
        originalChildren,
        chars,
        lines,
        spacing,
        revealed: false,
        top: 0,
        height: 0,
        timeline
      }
      blocks.push(block)
      revealBlocks.set(element, block)
      // Sticky side copy is driven by its actual screen position below. The generic
      // observer's preload margin would otherwise finish its reveal offscreen.
      if (!element.hasAttribute('data-home-gallery-scroll-copy')) {
        if (revealObserver) revealObserver.observe(element)
        else if (canAnimate()) timeline.play()
      }
    }
    measure()
    ScrollTrigger.refresh()
  }

  function clearHoveredCharacters() {
    for (const block of blocks) {
      for (const char of block.chars) {
        if (!char.hovered) continue
        char.hovered = false
        char.node.style.transition = 'none'
        char.node.style.opacity = ''
      }
    }
  }

  function tick() {
    if (destroyed || reduced.matches || document.hidden || !canAnimate()) return
    const currentScroll = scroll()
    const scrolled = currentScroll !== lastScroll
    const activity = scrollActivity.update(scrolled, performance.now())
    if (activity.started) clearHoveredCharacters()
    if (activity.settled) pointerDirty = true
    if (!scrolled && !pointerDirty) return
    if (header && finePointer.matches && scrolled) {
      const centre = headerTop + headerHeight / 2 - viewportHeight / 2
      gsap.set(header, { y: 0.22 * clamp(currentScroll - centre, -(viewportHeight + headerHeight), viewportHeight + headerHeight) })
    }
    const selected = !window.getSelection()?.isCollapsed
    for (const block of blocks) {
      const screenTop = block.stickyPosition
        ? getHomeGalleryStickyTextTop({ ...block.stickyPosition, scrollY: currentScroll, viewportHeight })
        : block.top - currentScroll
      const visible = screenTop + block.height >= -200 && screenTop <= viewportHeight + 200
      if (
        !block.revealed &&
        (block.stickyPosition
          ? crossedHomeGalleryStickyTextRevealRange({
              position: block.stickyPosition,
              previousScroll: lastScroll,
              currentScroll,
              viewportHeight
            })
          : crossedHomeCopyRevealRange({
              elementTop: block.top,
              elementHeight: block.height,
              previousScroll: lastScroll,
              currentScroll,
              viewportHeight
            }))
      ) {
        block.revealed = true
        revealObserver?.unobserve(block.element)
        block.timeline.play()
      }
      if (block.spacing && visible && scrolled) {
        for (const line of block.lines) {
          const q = clamp(((screenTop + line.centre) / viewportHeight - 0.8) / 0.25, 0, 1)
          const step = spacingEase(q) * line.max
          for (let i = 1; i < line.words.length; i++) {
            const offset = step < 0.01 ? 0 : Number(((line.steps[i] ?? i) * step).toFixed(1))
            line.offsets[i] = offset
            line.words[i]!.style.transform = offset === 0 ? '' : `translateX(${offset}px)`
          }
        }
      }
      if (!finePointer.matches || activity.active) continue
      // GSAP caches these transforms; no layout measurement is needed in the scroll/pointer path.
      if (visible) {
        for (const line of block.lines) line.offsetY = Number(gsap.getProperty(line.node, 'y'))
      }
      const left = Number(block.element.dataset.homeCopyLeft)
      for (const char of block.chars) {
        let near = false
        if (visible && !selected) {
          const position = getHomeCopyCharacterScreenPosition({
            blockLeft: left,
            blockTop: screenTop,
            characterX: char.x,
            characterY: char.y,
            lineOffsetY: char.line?.offsetY,
            wordOffsetX: char.line?.offsets[char.wordIndex]
          })
          near = Math.hypot(position.x - pointerX, position.y - pointerY) < 100
        }
        if (near === char.hovered) continue
        char.hovered = near
        char.node.style.transition = near ? 'opacity .3s cubic-bezier(.4,0,.2,1)' : 'opacity .5s ease-in'
        char.node.style.opacity = near ? '0.3' : ''
      }
    }
    lastScroll = currentScroll
    sweepRevealsFromOrigin = false
    pointerDirty = false
  }

  const pointer = (event: PointerEvent) => {
    pointerX = event.clientX
    pointerY = event.clientY
    pointerDirty = true
  }
  const leave = () => {
    pointerX = pointerY = -1000
    pointerDirty = true
  }
  const resize = () => {
    clearTimeout(resizeTimer)
    resizeTimer = setTimeout(() => {
      if (window.innerWidth !== width) {
        width = window.innerWidth
        build()
      } else {
        measure()
        ScrollTrigger.refresh()
      }
    }, 200)
  }
  build()
  gsap.ticker.add(tick)
  ScrollTrigger.addEventListener('refresh', measure)
  window.addEventListener('home-gallery-layout-change', measure)
  root.addEventListener('pointermove', pointer, { passive: true })
  root.addEventListener('pointerleave', leave)
  window.addEventListener('resize', resize)
  reduced.addEventListener('change', build)

  return () => {
    destroyed = true
    clearTimeout(resizeTimer)
    gsap.ticker.remove(tick)
    ScrollTrigger.removeEventListener('refresh', measure)
    window.removeEventListener('home-gallery-layout-change', measure)
    root.removeEventListener('pointermove', pointer)
    root.removeEventListener('pointerleave', leave)
    window.removeEventListener('resize', resize)
    reduced.removeEventListener('change', build)
    clear()
  }
}
