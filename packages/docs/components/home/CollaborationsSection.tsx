'use client'

import gsap from 'gsap'
import { CustomEase } from 'gsap/CustomEase'
import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { CAPABILITY_STATS, KTR_TEMPLATE_ROUTES, PLATFORM_TICKER } from '@/lib/home-data'

const POINTER_QUERY = '(hover: hover) and (pointer: fine)'
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'
const subscribePreferences = (onChange: () => void) => {
  const queries = [window.matchMedia(POINTER_QUERY), window.matchMedia(REDUCED_MOTION_QUERY)]
  for (const query of queries) query.addEventListener('change', onChange)
  return () => {
    for (const query of queries) query.removeEventListener('change', onChange)
  }
}
const getPreferences = () =>
  Number(window.matchMedia(POINTER_QUERY).matches) | (Number(window.matchMedia(REDUCED_MOTION_QUERY).matches) << 1)
const getServerPreferences = () => 0
const subscribeMounted = () => () => {}
const getMounted = () => true
const getServerMounted = () => false

// 原站 845-05bac3fe33fe6d34.js 的 HoverPanels(498)/TickerPanel(1845)，以及 index bundle 的 CursorTickerFollower。
const REFERENCE = {
  width: 192,
  height: 60,
  pointerOffset: 50,
  followDuration: 0.3,
  tiltLimit: 5,
  tiltGain: 10,
  settleDelay: 100,
  settleDuration: 0.5,
  rise: 30,
  entranceTilt: -4,
  entranceDuration: 0.9,
  entrancePeriod: 0.75,
  fadeIn: 0.25,
  fadeOut: 0.12,
  itemStagger: 0.06,
  speed: 60,
  burstSpeed: 450,
  speedInDuration: 1.2,
  speedOutDuration: 0.35
} as const

// 原站 _app bundle 中 jorisSpecialOut / jorisSpecialIn 的完整 CustomEase 路径。
const TICKER_OUT_PATH =
  'M0,0 C0,0 0.07149,0.2195 0.1225,0.36041 0.15604,0.45308 0.17507,0.50463 0.21472,0.59314 0.24643,0.66392 0.26689,0.7067 0.30646,0.77106 0.33557,0.81841 0.35864,0.85087 0.396,0.888 0.42157,0.91342 0.44669,0.92894 0.48008,0.94364 0.52344,0.96274 0.55723,0.97125 0.60578,0.9804 0.66503,0.99157 0.70278,0.99421 0.76472,0.99728 0.8559,1.00182 1,1 1,1'
const TICKER_IN_PATH = 'M0,0 C0.3,0 0.405,0 0.618,0.118 0.8,0.22 0.95,0.624 1,1'
const GLASS_STYLE = {
  background: 'rgba(28,28,28,0.6)',
  backdropFilter: 'blur(8px)',
  WebkitBackdropFilter: 'blur(8px)',
  boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.14)'
}
const PANEL_NAMES = ['platforms', 'stats'] as const

type PanelName = (typeof PANEL_NAMES)[number]
type PanelType = PanelName | null
type PanelInteraction = 'hover' | 'disclosure'
type PointerPosition = { x: number; y: number }

interface FollowerController {
  measure: () => void
  show: (name: PanelName) => void
  hide: (immediate?: boolean) => void
  destroy: () => void
}

interface TickerRuntime {
  name: PanelName
  panel: HTMLElement
  mask: HTMLElement
  strip: HTMLElement
  items: { node: HTMLElement; left: number; width: number }[]
  cycle: number
  maskWidth: number
  offset: number
  speed: { value: number }
  visible: boolean
}

/** 每份内容含相同尾部间距，第二份只用于无缝循环；静态查看始终展示一份完整数据。 */
function TickerItems({ variant, copy = false, staticList = false }: { variant: PanelName; copy?: boolean; staticList?: boolean }) {
  return (
    <ul
      aria-hidden={copy || undefined}
      className={`relative m-0 flex w-max shrink-0 list-none items-center p-0 ${staticList ? 'gap-[44px] pr-[44px] pl-[22px]' : 'gap-[30px] pr-[30px]'}`}
    >
      {variant === 'platforms'
        ? PLATFORM_TICKER.map((platform) => (
            <li key={platform.en} className="flex shrink-0 items-center gap-[10px] whitespace-nowrap text-[13px] font-medium text-white">
              <span className="size-2 shrink-0 rounded-full" style={{ background: platform.accent }} aria-hidden="true" />
              <span className={staticList ? 'grid gap-1' : undefined}>
                <span>{platform.name}</span>
                {staticList && <span className="text-[12px] leading-none tracking-normal text-white/70">{platform.capabilities}</span>}
              </span>
            </li>
          ))
        : CAPABILITY_STATS.map((stat) => (
            <li key={stat.label} className="flex shrink-0 items-center gap-[5px] whitespace-nowrap text-white">
              <span className="text-[26px] font-normal leading-[0.78] tracking-normal">{stat.value}</span>
              <span className="text-[12px] font-medium leading-none tracking-normal text-white/70">{stat.label}</span>
            </li>
          ))}
    </ul>
  )
}

/** 所有尺寸在进入或 ResizeObserver 中缓存；pointermove 只更新 GSAP 数值，不读布局也不触发 React 更新。 */
function createFollowerController(follower: HTMLDivElement, pointer: PointerPosition, onDismiss: () => void): FollowerController {
  gsap.registerPlugin(CustomEase)
  const speedOutEase = CustomEase.create('home-collaborations-ticker-out', TICKER_OUT_PATH)
  const speedInEase = CustomEase.create('home-collaborations-ticker-in', TICKER_IN_PATH)
  const panels: TickerRuntime[] = PANEL_NAMES.map((name) => {
    const panel = follower.querySelector<HTMLElement>(`[data-home-hover-panel="${name}"]`)!
    return {
      name,
      panel,
      mask: panel.firstElementChild as HTMLElement,
      strip: panel.firstElementChild!.firstElementChild as HTMLElement,
      items: [],
      cycle: 0,
      maskWidth: 0,
      offset: 0,
      speed: { value: REFERENCE.speed },
      visible: false
    }
  })
  const motion = { x: 0, y: 0, rotation: 0, rotationX: 0, rotationY: 0 }
  let halfWidth = REFERENCE.width / 2
  let halfHeight = REFERENCE.height / 2
  let previous = { x: 0, y: 0, time: 0 }
  let active: PanelType = null
  let ticking = false
  let disposed = false
  let settleTimer: ReturnType<typeof setTimeout> | undefined
  let moveX: ReturnType<typeof gsap.quickTo> | null = null
  let moveY: ReturnType<typeof gsap.quickTo> | null = null
  let rotate: ReturnType<typeof gsap.quickTo> | null = null
  let rotateX: ReturnType<typeof gsap.quickTo> | null = null
  let rotateY: ReturnType<typeof gsap.quickTo> | null = null

  const writePosition = () => {
    // Z 轴保留原站速度映射；X/Y 轴使用同一 ±5° 上限补齐轻微三维扭转。
    follower.style.transform = `translate3d(${motion.x.toFixed(2)}px, ${motion.y.toFixed(2)}px, 0) perspective(1000px) rotateX(${motion.rotationX.toFixed(2)}deg) rotateY(${motion.rotationY.toFixed(2)}deg) rotateZ(${motion.rotation.toFixed(2)}deg)`
  }
  const measure = () => {
    if (disposed) return
    halfWidth = follower.offsetWidth / 2
    halfHeight = follower.offsetHeight / 2
    for (const runtime of panels) {
      // 两组的 gap 与末尾 padding 完全一致，单份周期严格取整条内容宽度的一半。
      runtime.cycle = runtime.strip.scrollWidth / 2
      runtime.maskWidth = runtime.mask.offsetWidth
      runtime.items = [...runtime.strip.children].flatMap((group, index) =>
        [...group.children].map((item) => ({
          node: item as HTMLElement,
          left: index * runtime.cycle + (item as HTMLElement).offsetLeft,
          width: (item as HTMLElement).offsetWidth
        }))
      )
      if (runtime.cycle > 0) runtime.offset = ((runtime.offset % runtime.cycle) + runtime.cycle) % runtime.cycle
    }
  }
  const stopMotion = () => {
    clearTimeout(settleTimer)
    for (const update of [moveX, moveY, rotate, rotateX, rotateY]) update?.tween.kill()
    moveX = moveY = rotate = rotateX = rotateY = null
    follower.style.willChange = ''
  }
  const tick = () => {
    if (document.hidden) return
    const seconds = Math.min(1 / 30, gsap.ticker.deltaRatio() / 60)
    for (const runtime of panels) {
      if (!runtime.visible || runtime.cycle <= 0) continue
      runtime.offset = (((runtime.offset + runtime.speed.value * seconds) % runtime.cycle) + runtime.cycle) % runtime.cycle
      runtime.strip.style.transform = `translate3d(${-runtime.offset}px, 0, 0)`
    }
    writePosition()
  }
  const stopIfHidden = () => {
    if (panels.some((runtime) => runtime.visible)) return
    gsap.ticker.remove(tick)
    ticking = false
    stopMotion()
  }
  const finishClose = (runtime: TickerRuntime) => {
    runtime.visible = false
    gsap.killTweensOf([runtime.panel, runtime.speed, ...runtime.items.map((item) => item.node)])
    gsap.set(runtime.panel, { autoAlpha: 0 })
    runtime.panel.style.willChange = ''
    runtime.strip.style.willChange = ''
    stopIfHidden()
  }
  const closePanel = (runtime: TickerRuntime, immediate = false) => {
    if (!runtime.visible) return
    gsap.killTweensOf(runtime.panel, 'opacity,visibility')
    gsap.killTweensOf(runtime.speed)
    if (immediate) {
      finishClose(runtime)
      return
    }
    gsap.to(runtime.speed, { value: REFERENCE.burstSpeed, duration: REFERENCE.speedOutDuration, ease: speedInEase })
    gsap.to(runtime.panel, {
      autoAlpha: 0,
      duration: REFERENCE.fadeOut,
      ease: 'power2.out',
      onComplete: () => finishClose(runtime)
    })
  }
  const hide = (immediate = false) => {
    active = null
    for (const runtime of panels) closePanel(runtime, immediate)
    if (immediate) stopIfHidden()
  }
  const show = (name: PanelName) => {
    if (disposed || document.hidden || active === name) return
    const runtime = panels.find((panel) => panel.name === name)!
    const wasVisible = runtime.visible
    if (!panels.some((panel) => panel.visible)) {
      Object.assign(motion, {
        x: pointer.x - halfWidth,
        y: pointer.y - halfHeight - REFERENCE.pointerOffset,
        rotation: 0,
        rotationX: 0,
        rotationY: 0
      })
      previous = { x: pointer.x, y: pointer.y, time: performance.now() }
      writePosition()
    }
    active = name
    for (const other of panels) if (other !== runtime) closePanel(other)
    runtime.visible = true
    runtime.panel.style.willChange = 'transform, opacity'
    runtime.strip.style.willChange = 'transform'
    follower.style.willChange = 'transform'
    gsap.killTweensOf(runtime.panel, 'opacity,visibility')
    gsap.killTweensOf(runtime.speed)
    gsap.to(runtime.panel, { autoAlpha: 1, duration: REFERENCE.fadeIn, ease: 'power2.out' })
    if (!wasVisible) {
      gsap.fromTo(
        runtime.panel,
        { y: REFERENCE.rise, rotation: REFERENCE.entranceTilt },
        { y: 0, rotation: 0, duration: REFERENCE.entranceDuration, ease: `elastic.out(1, ${REFERENCE.entrancePeriod})`, overwrite: 'auto' }
      )
      const nodes = runtime.items.map((item) => item.node)
      const visibleItems = runtime.items.filter(
        (item) => item.left + item.width > runtime.offset && item.left < runtime.offset + runtime.maskWidth
      )
      gsap.set(nodes, { opacity: 1, overwrite: true })
      gsap.fromTo(
        visibleItems.map((item) => item.node),
        { opacity: 0 },
        { opacity: 1, duration: REFERENCE.fadeIn, stagger: REFERENCE.itemStagger, ease: 'power2.out', overwrite: true }
      )
    }
    runtime.speed.value = REFERENCE.burstSpeed
    gsap.to(runtime.speed, { value: REFERENCE.speed, duration: REFERENCE.speedInDuration, ease: speedOutEase })
    if (!moveX) {
      const options = { duration: REFERENCE.followDuration, ease: 'power3.out' }
      moveX = gsap.quickTo(motion, 'x', options)
      moveY = gsap.quickTo(motion, 'y', options)
      rotate = gsap.quickTo(motion, 'rotation', options)
      rotateX = gsap.quickTo(motion, 'rotationX', options)
      rotateY = gsap.quickTo(motion, 'rotationY', options)
    }
    moveX(pointer.x - halfWidth)
    moveY?.(pointer.y - halfHeight - REFERENCE.pointerOffset)
    if (!ticking) {
      gsap.ticker.add(tick)
      ticking = true
    }
  }
  const onMove = (event: PointerEvent) => {
    if (event.pointerType !== 'mouse' || active === null || document.hidden) return
    const now = performance.now()
    const elapsed = now - previous.time || 16
    const tilt = Math.max(
      -REFERENCE.tiltLimit,
      Math.min(REFERENCE.tiltLimit, ((event.clientX - previous.x) / elapsed) * REFERENCE.tiltGain)
    )
    const verticalTilt = Math.max(
      -REFERENCE.tiltLimit,
      Math.min(REFERENCE.tiltLimit, ((event.clientY - previous.y) / elapsed) * REFERENCE.tiltGain)
    )
    pointer.x = event.clientX
    pointer.y = event.clientY
    previous.x = event.clientX
    previous.y = event.clientY
    previous.time = now
    moveX?.(event.clientX - halfWidth)
    moveY?.(event.clientY - halfHeight - REFERENCE.pointerOffset)
    rotate?.tween.duration(REFERENCE.followDuration)
    rotateX?.tween.duration(REFERENCE.followDuration)
    rotateY?.tween.duration(REFERENCE.followDuration)
    rotate?.(tilt)
    rotateX?.(-verticalTilt)
    rotateY?.(tilt)
    clearTimeout(settleTimer)
    settleTimer = setTimeout(() => {
      for (const update of [rotate, rotateX, rotateY]) {
        update?.tween.duration(REFERENCE.settleDuration)
        update?.(0)
      }
    }, REFERENCE.settleDelay)
  }
  const onPointerGone = () => {
    if (active === null && !panels.some((runtime) => runtime.visible)) return
    hide(true)
    onDismiss()
  }
  const onVisibilityChange = () => {
    if (document.hidden) onPointerGone()
  }
  const observer = new ResizeObserver(measure)
  observer.observe(follower)
  for (const runtime of panels) observer.observe(runtime.strip)
  window.addEventListener('resize', measure)
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('blur', onPointerGone)
  document.documentElement.addEventListener('mouseleave', onPointerGone)
  document.addEventListener('visibilitychange', onVisibilityChange)

  return {
    measure,
    show,
    hide,
    destroy: () => {
      disposed = true
      hide(true)
      observer.disconnect()
      gsap.ticker.remove(tick)
      stopMotion()
      window.removeEventListener('resize', measure)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('blur', onPointerGone)
      document.documentElement.removeEventListener('mouseleave', onPointerGone)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }
}

/** 原站右栏声明与鼠标跟随胶囊；标题和逐行显现交给首页统一入场控制。 */
export function CollaborationsSection() {
  const [activePanel, setActivePanel] = useState<PanelType>(null)
  const [interaction, setInteraction] = useState<PanelInteraction>('hover')
  const sectionRef = useRef<HTMLElement>(null)
  const followerRef = useRef<HTMLDivElement>(null)
  const controllerRef = useRef<FollowerController | null>(null)
  const pointerRef = useRef<PointerPosition>({ x: 0, y: 0 })
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const suppressFocusRef = useRef(false)
  const panelId = useId()
  const preferences = useSyncExternalStore(subscribePreferences, getPreferences, getServerPreferences)
  const mounted = useSyncExternalStore(subscribeMounted, getMounted, getServerMounted)
  const isCoarse = !(preferences & 1)
  const reducedMotion = Boolean(preferences & 2)
  const staticPanel = activePanel !== null && (interaction === 'disclosure' || isCoarse || reducedMotion)

  useEffect(() => {
    const follower = followerRef.current
    if (!mounted || !follower) return
    const controller = createFollowerController(follower, pointerRef.current, () => setActivePanel(null))
    controllerRef.current = controller
    return () => {
      controller.destroy()
      controllerRef.current = null
    }
  }, [mounted])

  useEffect(() => {
    if (isCoarse || !activePanel) return
    if (reducedMotion || interaction === 'disclosure') return
    const controller = controllerRef.current
    if (!controller) return
    controller.show(activePanel)
    return () => {
      controller.hide(!window.matchMedia(POINTER_QUERY).matches || window.matchMedia(REDUCED_MOTION_QUERY).matches)
    }
  }, [activePanel, interaction, isCoarse, mounted, reducedMotion])

  useEffect(() => {
    if (!activePanel) return
    const onOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !sectionRef.current?.contains(event.target)) setActivePanel(null)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setActivePanel(null)
      suppressFocusRef.current = true
      triggerRef.current?.focus({ preventScroll: true })
      suppressFocusRef.current = false
    }
    document.addEventListener('pointerdown', onOutside)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('pointerdown', onOutside)
      document.removeEventListener('keydown', onEscape)
    }
  }, [activePanel])

  const enterPanel = (name: PanelName, event: React.PointerEvent<HTMLButtonElement>) => {
    if (isCoarse || event.pointerType !== 'mouse' || (interaction === 'disclosure' && activePanel)) return
    pointerRef.current.x = event.clientX
    pointerRef.current.y = event.clientY
    triggerRef.current = event.currentTarget
    controllerRef.current?.measure()
    setInteraction(reducedMotion ? 'disclosure' : 'hover')
    setActivePanel(name)
  }
  const focusPanel = (name: PanelName, event: React.FocusEvent<HTMLButtonElement>) => {
    if (suppressFocusRef.current || !event.currentTarget.matches(':focus-visible')) return
    triggerRef.current = event.currentTarget
    setInteraction('disclosure')
    setActivePanel(name)
  }
  const togglePanel = (name: PanelName, event: React.MouseEvent<HTMLButtonElement>) => {
    triggerRef.current = event.currentTarget
    setActivePanel((current) => (current === name && interaction === 'disclosure' ? null : name))
    setInteraction('disclosure')
  }
  const closePanel = () => {
    setActivePanel(null)
    suppressFocusRef.current = true
    triggerRef.current?.focus({ preventScroll: true })
    suppressFocusRef.current = false
  }
  const triggerClass =
    'inline-block touch-manipulation border-b border-white bg-transparent p-0 pb-px text-left text-inherit focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#ffe3d6]'

  return (
    <section
      ref={sectionRef}
      data-home-collaborations
      aria-labelledby={`${panelId}-heading`}
      className="relative z-10 flex flex-col bg-transparent px-[4vw] pt-[3vh] pb-[14vh]"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActivePanel(null)
      }}
    >
      <div className="relative w-full self-end md:mr-[3vw] md:w-[42%]">
        <h2
          id={`${panelId}-heading`}
          data-home-reveal
          className="mb-4 text-[13px] font-medium uppercase leading-[1.15] tracking-[0.08em] text-white"
        >
          核心生态覆盖
        </h2>
        <p
          data-home-reveal="lines"
          className="m-0 text-[clamp(19px,2.45vw,32px)] font-medium leading-[1.48] tracking-[-0.035em] text-white text-pretty"
        >
          连接
          <button
            id={`${panelId}-platforms`}
            type="button"
            className={triggerClass}
            data-cursor-hover
            aria-controls={`${panelId}-panel`}
            aria-expanded={staticPanel && activePanel === 'platforms'}
            onPointerEnter={(event) => enterPanel('platforms', event)}
            onPointerLeave={() => interaction === 'hover' && setActivePanel(null)}
            onFocus={(event) => focusPanel('platforms', event)}
            onClick={(event) => togglePanel('platforms', event)}
          >
            {PLATFORM_TICKER.length === 4 ? '四大平台' : `${PLATFORM_TICKER.length} 大平台`}
          </button>
          ，以
          <button
            id={`${panelId}-stats`}
            type="button"
            className={triggerClass}
            data-cursor-hover
            aria-controls={`${panelId}-panel`}
            aria-expanded={staticPanel && activePanel === 'stats'}
            onPointerEnter={(event) => enterPanel('stats', event)}
            onPointerLeave={() => interaction === 'hover' && setActivePanel(null)}
            onFocus={(event) => focusPanel('stats', event)}
            onClick={(event) => togglePanel('stats', event)}
          >
            {KTR_TEMPLATE_ROUTES.length} 个原始模板
          </button>
          呈现视频、图文与热评。打开群聊即可阅读。
        </p>

        {/* 点击、触屏和键盘固定查看；减弱动态始终走此完整静态列表。 */}
        <div
          id={`${panelId}-panel`}
          role="region"
          aria-labelledby={`${panelId}-${activePanel ?? 'platforms'}`}
          className="absolute inset-x-0 bottom-full mb-4 h-[72px] items-stretch overflow-hidden rounded-full"
          style={{ ...GLASS_STYLE, display: staticPanel ? 'flex' : 'none' }}
        >
          <div
            key={activePanel}
            tabIndex={staticPanel ? 0 : -1}
            data-lenis-prevent
            aria-label={activePanel === 'stats' ? '全部生态指标，可横向滚动' : '全部平台与能力，可横向滚动'}
            className="flex min-w-0 flex-1 touch-auto items-center overflow-x-auto overscroll-x-contain pl-2 [scrollbar-width:none] [mask-image:linear-gradient(90deg,transparent,#000_30px,#000_calc(100%-22px),transparent)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white/70 [&::-webkit-scrollbar]:hidden"
          >
            <TickerItems variant={activePanel ?? 'platforms'} staticList />
          </div>
          <span className="my-4 w-px shrink-0 bg-white/20" aria-hidden="true" />
          <button
            type="button"
            onClick={closePanel}
            className="flex w-[56px] shrink-0 touch-manipulation items-center justify-center border-0 bg-transparent p-0 text-white focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-white"
            aria-label="关闭生态信息"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true">
              <path d="M2 2 10 10M10 2 2 10" stroke="currentColor" strokeWidth="1.2" />
            </svg>
          </button>
        </div>
        <p className="sr-only">
          平台：{PLATFORM_TICKER.map((platform) => platform.name).join('、')}。生态指标：
          {CAPABILITY_STATS.map((stat) => `${stat.value} ${stat.label}`).join('、')}。
        </p>
      </div>

      {mounted &&
        createPortal(
          <div
            ref={followerRef}
            data-home-collaboration-follower
            className="pointer-events-none fixed top-0 left-0 z-40 h-[60px] w-[192px]"
            style={{ transform: 'translate3d(-300px, -300px, 0)', transformStyle: 'preserve-3d' }}
            aria-hidden="true"
          >
            {PANEL_NAMES.map((name) => (
              <div
                key={name}
                data-home-hover-panel={name}
                className="absolute inset-0 flex items-stretch overflow-hidden rounded-full"
                style={{ ...GLASS_STYLE, opacity: 0, visibility: 'hidden' }}
              >
                <div className="flex min-w-0 flex-1 items-center overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_22px,#000_calc(100%-22px),transparent)]">
                  <div className="relative flex w-max shrink-0 items-center">
                    <TickerItems variant={name} />
                    <TickerItems variant={name} copy />
                  </div>
                </div>
              </div>
            ))}
          </div>,
          document.body
        )}
    </section>
  )
}
