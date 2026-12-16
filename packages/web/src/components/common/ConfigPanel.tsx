/**
 * 通用配置管理面板。
 * 配置项直接在前端硬编码，不依赖 Karin schema 数据。
 */

import { Button, Form, Spinner, Tabs, Tooltip, toast, useOverlayState } from '@heroui/react'
import { useMemoizedFn, useRequest, useSetState, useUpdateEffect } from 'ahooks'
import equal from 'fast-deep-equal'
import gsap from 'gsap'
import { GitCompare, RotateCcw, Save } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, type FormEvent, type Key, type PointerEvent as ReactPointerEvent } from 'react'
import { useSearchParams } from 'react-router-dom'

import { getConfig, saveConfig } from '../../api/config'
import type { ConfigType } from '../../types/config'
import { fadeInFrom, fadeInTo, getAnimationDuration, getStaggerDelay } from '../../utils/animations'
import { ConfigDiffOverlay } from './config-panel/ConfigDiffOverlay'
import { createConfigFieldRenderers } from './config-panel/fieldRenderers'
import { getLayoutClasses } from './config-panel/layout'
import { configFiles } from './config-panel/options'
import ActiveConfigPage from './config-panel/pages/ActiveConfigPage'
import type { ConfigFileKey, ConfigPath, DeviceLayout } from './config-panel/types'
import { getValue, normalizeConfigArrays, setValue } from './config-panel/utils'
import { validateConfig } from './config-panel/validation'

interface ConfigPanelProps {
  device?: DeviceLayout
}

interface PageSwipeState {
  pointerId: number
  activeIndex: number
  startX: number
  startY: number
  startTime: number
  startTranslate: number
  width: number
  isDragging: boolean
}

const ConfigPanel = ({ device = 'desktop' }: ConfigPanelProps) => {
  const panelRef = useRef<HTMLDivElement>(null)
  const pageViewportRef = useRef<HTMLDivElement>(null)
  const pageTrackRef = useRef<HTMLDivElement>(null)
  const pageSwipeRef = useRef<PageSwipeState | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const diffState = useOverlayState()

  // 从 URL 查询参数获取当前配置文件，默认为 'amagi'
  const fileParam = searchParams.get('file')
  const isValidFile = fileParam && configFiles.some((f) => f.key === fileParam)
  const initialActiveFile = (isValidFile ? fileParam : 'amagi') as ConfigFileKey

  const [state, setPanelState] = useSetState({
    config: null as ConfigType | null,
    savedConfig: null as ConfigType | null,
    activeFile: initialActiveFile as ConfigFileKey
  })
  const { activeFile, config, savedConfig } = state
  const activeIndex = configFiles.findIndex((file) => file.key === activeFile)
  const activeIndexRef = useRef(activeIndex)
  const classes = useMemo(() => getLayoutClasses(device), [device])
  const controlSize = device === 'mobile' ? 'sm' : 'md'

  const { loading, run: fetchConfig } = useRequest(getConfig, {
    onSuccess: (data) => {
      setPanelState({
        config: structuredClone(data),
        savedConfig: structuredClone(data)
      })
    },
    onError: (error) => {
      toast.danger('加载配置失败', { description: error.message })
    }
  })

  const { loading: saving, runAsync: submitConfig } = useRequest(saveConfig, {
    manual: true
  })

  const hasChanges = useMemo(() => {
    if (!config || !savedConfig) return false
    // 标准化数组字段顺序后再比较，避免因顺序不同误判为配置变更
    const normalizedConfig = normalizeConfigArrays(config)
    const normalizedSavedConfig = normalizeConfigArrays(savedConfig)
    return !equal(normalizedConfig, normalizedSavedConfig)
  }, [config, savedConfig])

  const validationErrors = useMemo(() => {
    return validateConfig(config)
  }, [config])

  const savedValidationErrors = useMemo(() => {
    return validateConfig(savedConfig)
  }, [savedConfig])

  /**
   * 只拦截本次编辑引入的校验错误。
   * 已保存配置里本来就存在的错误（旧版本遗留值、用户暂未处理的字段）不应锁死保存按钮，
   * 否则任意页签的修改都会被一个不在当前页的报错挡住。
   */
  const hasBlockingValidationError = useMemo(() => {
    if (!config || !savedConfig) return false

    return Object.entries(validationErrors).some(([path, message]) => {
      if (!message) return false
      if (!savedValidationErrors[path]) return true

      const keys = path.split('.')
      return !equal(getValue<unknown>(config, keys, undefined), getValue<unknown>(savedConfig, keys, undefined))
    })
  }, [config, savedConfig, validationErrors, savedValidationErrors])

  const saveActionActive = useMemo(() => {
    return hasChanges && !hasBlockingValidationError && !loading
  }, [hasChanges, hasBlockingValidationError, loading])

  const updateConfigValue = useMemoizedFn((path: ConfigPath, value: unknown) => {
    setPanelState((current) => {
      if (!current.config) return null
      return { config: setValue(current.config, path, value) }
    })
  })

  const handleSave = useMemoizedFn(() => {
    if (!config || hasBlockingValidationError) return

    const nextConfig = config
    const savePromise = submitConfig(nextConfig).then(() => {
      setPanelState({ savedConfig: nextConfig })
    })

    toast.promise(savePromise, {
      loading: '正在保存配置...',
      success: '配置已保存',
      error: (error) => (error instanceof Error ? error.message : '保存配置失败')
    })
  })

  const handleReset = useMemoizedFn(() => {
    fetchConfig()
  })

  const setActiveFile = useMemoizedFn((file: ConfigFileKey) => {
    if (file === activeFile) return

    activeIndexRef.current = configFiles.findIndex((item) => item.key === file)
    setPanelState({ activeFile: file })
    setSearchParams({ file })
  })

  const handleTabChange = useMemoizedFn((key: Key) => {
    setActiveFile(key as ConfigFileKey)
  })

  const handlePagePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (device !== 'mobile' || event.pointerType !== 'touch' || !event.isPrimary || event.button !== 0) return
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, textarea, select, [role="slider"], [data-config-swipe-ignore]')
    ) {
      return
    }

    const track = pageTrackRef.current
    const viewportBounds = event.currentTarget.getBoundingClientRect()
    if (!track || viewportBounds.width === 0) return

    pageSwipeRef.current = {
      pointerId: event.pointerId,
      activeIndex: activeIndexRef.current,
      startX: event.clientX,
      startY: event.clientY,
      startTime: event.timeStamp,
      startTranslate: track.getBoundingClientRect().left - viewportBounds.left,
      width: viewportBounds.width,
      isDragging: false
    }
  }

  const handlePagePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const swipe = pageSwipeRef.current
    const track = pageTrackRef.current
    if (!swipe || swipe.pointerId !== event.pointerId || !track) return

    const deltaX = event.clientX - swipe.startX
    const deltaY = event.clientY - swipe.startY
    if (!swipe.isDragging) {
      if (Math.abs(deltaY) > 8 && Math.abs(deltaY) > Math.abs(deltaX)) {
        pageSwipeRef.current = null
        return
      }

      if (Math.abs(deltaX) <= 8 || Math.abs(deltaX) <= Math.abs(deltaY)) return

      swipe.isDragging = true
      track.style.transition = 'none'
    }

    let translateX = swipe.startTranslate + deltaX
    const minTranslate = -(configFiles.length - 1) * swipe.width
    if (translateX > 0) translateX *= 0.2
    if (translateX < minTranslate) translateX = minTranslate + (translateX - minTranslate) * 0.2

    track.style.transform = `translate3d(${translateX}px, 0, 0)`
    if (event.cancelable) event.preventDefault()
  }

  const finishPageSwipe = (event: ReactPointerEvent<HTMLDivElement>, allowNavigation: boolean) => {
    const swipe = pageSwipeRef.current
    const track = pageTrackRef.current
    if (!swipe || swipe.pointerId !== event.pointerId) return

    pageSwipeRef.current = null
    if (!swipe.isDragging || !track) return

    const deltaX = event.clientX - swipe.startX
    const elapsed = Math.max(event.timeStamp - swipe.startTime, 1)
    const velocity = deltaX / elapsed
    const shouldChangePage = Math.abs(deltaX) >= swipe.width * 0.2 || (Math.abs(velocity) >= 0.5 && Math.abs(deltaX) >= 16)
    let targetIndex = swipe.activeIndex

    if (allowNavigation && shouldChangePage) {
      targetIndex += deltaX < 0 ? 1 : -1
      targetIndex = Math.max(0, Math.min(configFiles.length - 1, targetIndex))
    } else {
      targetIndex = activeIndexRef.current
    }

    track.style.transition = ''
    void track.offsetWidth
    track.style.transform = `translate3d(${-targetIndex * swipe.width}px, 0, 0)`

    const targetFile = configFiles[targetIndex]
    if (targetFile.key !== activeFile) setActiveFile(targetFile.key)
  }

  const handleFormSubmit = useMemoizedFn((event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    handleSave()
  })

  useEffect(() => {
    // 监听 URL 查询参数变化，同步到状态
    const fileParam = searchParams.get('file')
    const isValidFile = fileParam && configFiles.some((f) => f.key === fileParam)
    if (isValidFile && fileParam !== activeFile) {
      activeIndexRef.current = configFiles.findIndex((file) => file.key === fileParam)
      setPanelState({ activeFile: fileParam as ConfigFileKey })
    }
  }, [searchParams, activeFile, setPanelState])

  useLayoutEffect(() => {
    const viewport = pageViewportRef.current
    const activeSlide = Array.from(pageTrackRef.current?.children ?? []).find(
      (slide) => slide.getAttribute('data-config-slide') === activeFile
    )
    if (!viewport || !activeSlide) return

    const updateViewportHeight = () => {
      viewport.style.height = `${activeSlide.getBoundingClientRect().height}px`
    }

    updateViewportHeight()
    const resizeObserver = new ResizeObserver(updateViewportHeight)
    resizeObserver.observe(activeSlide)

    return () => resizeObserver.disconnect()
  }, [activeFile, device])

  useEffect(() => {
    const container = panelRef.current?.querySelector<HTMLElement>('[data-config-tabs-scroll="true"]')
    if (!container) return

    const handleTabsWheel = (event: WheelEvent) => {
      const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY

      if (!delta) return

      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()

      if (container.scrollWidth <= container.clientWidth) return

      container.scrollLeft += delta
    }

    container.addEventListener('wheel', handleTabsWheel, { passive: false })

    return () => {
      container.removeEventListener('wheel', handleTabsWheel)
    }
  }, [config])

  const animateCurrentPanel = useMemoizedFn(() => {
    const activeSlide = Array.from(pageTrackRef.current?.children ?? []).find(
      (slide) => slide.getAttribute('data-config-slide') === activeFile
    )
    if (!activeSlide) return

    gsap.fromTo(activeSlide.querySelectorAll('[data-config-section]'), fadeInFrom, {
      ...fadeInTo,
      duration: getAnimationDuration(0.35),
      stagger: getStaggerDelay(0.03)
    })
  })

  useEffect(() => {
    if (!config || panelRef.current?.dataset.animated === 'true') return
    if (panelRef.current) panelRef.current.dataset.animated = 'true'
    animateCurrentPanel()
  }, [config, animateCurrentPanel])

  useUpdateEffect(() => {
    animateCurrentPanel()
  }, [activeFile])

  const renderers = useMemo(
    () =>
      config
        ? createConfigFieldRenderers({
            config,
            device,
            classes,
            validationErrors,
            updateConfigValue
          })
        : ({} as ReturnType<typeof createConfigFieldRenderers>),
    [config, device, classes, validationErrors, updateConfigValue]
  )

  if (loading || !config) {
    return (
      <div className={`${classes.root} ${classes.loading}`}>
        <Spinner size="sm" aria-label="正在读取配置" />
        <span>正在读取配置</span>
      </div>
    )
  }

  const actionControls = (
    <div className={classes.floatingActions}>
      <div className={classes.actionControls}>
        <Tooltip delay={0}>
          <Tooltip.Trigger aria-label="重新读取配置">
            <Button isIconOnly size={controlSize} variant="secondary" isDisabled={loading || saving} onPress={handleReset}>
              <RotateCcw size={16} aria-hidden="true" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content showArrow placement="bottom">
            <Tooltip.Arrow />
            重新读取
          </Tooltip.Content>
        </Tooltip>
        <Tooltip delay={0}>
          <Tooltip.Trigger aria-label="查看配置变更">
            <Button isIconOnly size={controlSize} variant="secondary" isDisabled={!hasChanges} onPress={diffState.open}>
              <GitCompare size={16} aria-hidden="true" />
            </Button>
          </Tooltip.Trigger>
          <Tooltip.Content showArrow placement="bottom">
            <Tooltip.Arrow />
            查看变更
          </Tooltip.Content>
        </Tooltip>
        <Button size={controlSize} isDisabled={!saveActionActive} isPending={saving} onPress={handleSave} variant="primary">
          <Save size={16} aria-hidden="true" />
          <span>保存</span>
        </Button>
      </div>
    </div>
  )

  return (
    <div ref={panelRef} className={classes.root}>
      <ConfigDiffOverlay
        device={device}
        original={savedConfig}
        current={config}
        isOpen={diffState.isOpen}
        onOpenChange={diffState.setOpen}
      />
      {/* <div className={classes.header}>
        <div className={classes.headerCopy}>
          <h2 className="text-2xl font-bold">配置管理</h2>
          <Description>用户偏好设置</Description>
        </div>
      </div> */}
      <Form className={classes.form} onSubmit={handleFormSubmit}>
        <Tabs className="w-full min-w-0 max-w-full" selectedKey={activeFile} onSelectionChange={handleTabChange}>
          <Tabs.ListContainer className={classes.tabsListContainer} data-config-tabs-scroll="true" data-scrollbar="none">
            <Tabs.List aria-label="配置文件选择" className={classes.tabsList}>
              {configFiles.map((item, index) => (
                <Tabs.Tab key={item.key} id={item.key}>
                  {index > 0 ? <Tabs.Separator /> : null}
                  <span className="whitespace-nowrap">{item.label}</span>
                  <Tabs.Indicator />
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs.ListContainer>
        </Tabs>

        <div className="relative min-w-0 max-w-full">
          {actionControls}
          <div
            ref={pageViewportRef}
            className={classes.pageViewport}
            onPointerDown={handlePagePointerDown}
            onPointerMove={handlePagePointerMove}
            onPointerUp={(event) => finishPageSwipe(event, true)}
            onPointerCancel={(event) => finishPageSwipe(event, false)}
          >
            <div
              ref={pageTrackRef}
              className={classes.pageTrack}
              style={{
                width: `${configFiles.length * 100}%`,
                transform: `translate3d(-${activeIndex * (100 / configFiles.length)}%, 0, 0)`
              }}
            >
              {configFiles.map((file) => {
                const isActive = file.key === activeFile

                return (
                  <div
                    key={file.key}
                    className={classes.pageSlide}
                    style={{ width: `${100 / configFiles.length}%` }}
                    data-config-slide={file.key}
                    aria-hidden={!isActive}
                    inert={!isActive}
                  >
                    <ActiveConfigPage
                      activeFile={file.key}
                      classes={classes}
                      config={config}
                      device={device}
                      renderers={renderers}
                      updateConfigValue={updateConfigValue}
                    />
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </Form>
    </div>
  )
}

export default ConfigPanel
