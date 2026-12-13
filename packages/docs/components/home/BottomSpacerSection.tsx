'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

import { CORE_CAPABILITIES_LIST, findTemplateRoute } from '@/lib/home-data'

import { KtrTemplatePreview } from './KtrTemplatePreview'

const INSTALL_CMD = 'pnpm add karin-plugin-kkk@latest -w'
const CURRENT_YEAR = new Date().getFullYear()

type CopyState = 'idle' | 'copying' | 'success' | 'error'

/** 兼容没有 Clipboard API 的页面，并检查浏览器是否实际接受了复制操作。 */
function copyWithTextarea() {
  const previousFocus = document.activeElement
  const textarea = document.createElement('textarea')
  textarea.value = INSTALL_CMD
  textarea.readOnly = true
  textarea.tabIndex = -1
  textarea.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;padding:0;border:0;opacity:0;font-size:16px'

  try {
    document.body.append(textarea)
    textarea.focus({ preventScroll: true })
    textarea.select()
    textarea.setSelectionRange(0, INSTALL_CMD.length)
    return document.execCommand('copy')
  } catch {
    return false
  } finally {
    textarea.remove()
    if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true })
  }
}

/** 左右交错正文、实际 KTR 帮助预览与安装入口；滚动显现由首页统一接入。 */
export function BottomSpacerSection() {
  const [copyState, setCopyState] = useState<CopyState>('idle')
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyingRef = useRef(false)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const handleCopy = async () => {
    if (copyingRef.current) return
    copyingRef.current = true
    if (copyTimerRef.current !== null) {
      clearTimeout(copyTimerRef.current)
      copyTimerRef.current = null
    }
    setCopyState('copying')

    let success = false
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(INSTALL_CMD)
        success = true
      } else {
        success = copyWithTextarea()
      }
    } catch {
      if (mountedRef.current) success = copyWithTextarea()
    }

    copyingRef.current = false
    if (!mountedRef.current) return
    setCopyState(success ? 'success' : 'error')
    if (success) {
      copyTimerRef.current = setTimeout(() => {
        setCopyState('idle')
        copyTimerRef.current = null
      }, 2800)
    }
  }

  const copyLabel =
    copyState === 'copying'
      ? '正在复制'
      : copyState === 'success'
        ? '安装命令已复制'
        : copyState === 'error'
          ? '复制失败，请重试'
          : '复制安装命令'
  const copyFeedback =
    copyState === 'success'
      ? '安装命令已复制到剪贴板'
      : copyState === 'error'
        ? '复制失败，请手动选中并复制安装命令'
        : copyState === 'copying'
          ? '正在复制安装命令'
          : ''

  return (
    <section
      data-home-footer
      className="relative z-10 -mt-[65vh] flex flex-col gap-[18vh] px-[4vw] pb-[calc(25vh+var(--below-viewport,0px))]"
    >
      <div className="w-full self-start md:w-[72%] lg:w-[62%] min-[1440px]:w-[44%]">
        <h2 data-home-reveal className="mb-4 text-[13px] font-medium uppercase leading-[1.15] tracking-[0.08em] text-white">
          让分享回到对话里
        </h2>
        <p
          data-home-reveal="lines"
          className="m-0 text-[clamp(24px,4vw,40px)] font-medium leading-[1.48] tracking-[-0.035em] text-white text-pretty"
        >
          作者、正文与讨论，各自保留熟悉版式，一张卡片读完。
        </p>
      </div>

      <div className="w-full self-end md:mr-[3vw] md:w-[66%] lg:w-[56%] min-[1440px]:w-[42%]">
        <p
          data-home-reveal="lines"
          className="m-0 text-[clamp(24px,4vw,40px)] font-medium leading-[1.48] tracking-[-0.035em] text-white text-pretty"
        >
          订阅更新、自动过滤重复内容，所有开关都在 Karin WebUI。
        </p>
        <div data-home-reveal className="mt-10 flex">
          <button
            type="button"
            onClick={handleCopy}
            disabled={copyState === 'copying'}
            aria-label={copyLabel}
            aria-busy={copyState === 'copying'}
            className="inline-flex min-h-11 touch-manipulation items-center gap-3 rounded-full border border-white/14 bg-[#1c1c1c]/60 px-5 py-2 text-[12px] font-medium uppercase leading-none tracking-[0.08em] text-white backdrop-blur-[8px] transition-colors duration-150 hover:border-white/22 hover:bg-[#303030]/60 active:bg-[#383838]/70 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" className="size-5 shrink-0">
              {copyState === 'success' ? (
                <path d="m5 12 4 4L19 6" strokeLinecap="round" strokeLinejoin="round" />
              ) : (
                <>
                  <rect x="8" y="8" width="12" height="13" rx="2" />
                  <path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3" />
                </>
              )}
            </svg>
            <span className="min-w-[9em] text-center">{copyLabel}</span>
          </button>
        </div>
      </div>

      <div className="mt-[12vh] flex w-full flex-col gap-[12vh] self-start">
        <div
          data-home-case-card="command-help"
          className="relative h-[calc(var(--home-sticky-height,68svh)+var(--home-read-travel,0px))] w-full"
          style={{ '--home-read-travel': '0px' } as CSSProperties}
        >
          <div data-home-gallery-sticky className="sticky top-[10svh] w-full">
            <figure className="relative mx-auto my-0 w-[min(100%,120svh,1120px)]">
              <div id="home-command-help-description" className="sr-only">
                <p>
                  KKK
                  插件命令帮助模板。模板包含内容解析、支持平台、动态订阅和管理与支持分组。内容解析可查看视频、图文、评论和楼中楼；支持抖音、快手、小红书及
                  Bilibili 的视频、动态、评论与番剧；订阅创作者后可查看订阅列表、扫码登录和运行报告。
                </p>
                <p>常用命令：#kkk帮助、#kkk版本、#kkk更新日志、#kkk更新、#kkk解析统计、#kkk全局解析统计、#抖音登录、#B站登录。</p>
                <p>动态订阅命令：#设置抖音推送 抖音号、#设置B站推送 UID、#抖音推送列表、#B站推送列表。</p>
                <p>页面滚动浏览模板；也可聚焦画布后用方向键微调、Home 和 End 浏览首尾，Escape 还原到页面滚动位置。</p>
              </div>
              <div
                id="home-command-help-viewport"
                data-home-gallery-frame
                data-home-gallery-critical
                data-depth="0"
                data-ratio={16 / 9}
                role="region"
                tabIndex={0}
                aria-describedby="home-command-help-description"
                aria-label="命令帮助画布，随页面滚动浏览完整模板；悬停微调，方向键翻阅，Escape 返回页面滚动位置"
                className="relative aspect-video w-full overflow-hidden rounded-[4.17%] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
              >
                <div data-home-gallery-media className="absolute inset-0 block overflow-hidden rounded-[inherit]">
                  <KtrTemplatePreview
                    template={findTemplateRoute('other/help')!}
                    className="h-full w-full"
                    preload
                    aspectRatio={16 / 9}
                    scrollWithPage
                    scrubOnHover
                    label="KKK 命令帮助 · 横向视窗随页面滚动浏览完整模板"
                  />
                </div>
              </div>
            </figure>
          </div>
        </div>

        <div className="mx-auto grid w-[min(100%,1120px)] min-w-0 gap-4 text-white">
          <h3 data-home-reveal className="m-0 mb-0.5 text-[13px] font-medium uppercase leading-[1.15] tracking-[0.08em]">
            核心能力
          </h3>
          <ul className="m-0 grid list-none gap-x-8 gap-y-3 p-0 text-[clamp(18px,1.6vw,22px)] font-medium leading-[1.5] tracking-[-0.025em] md:grid-cols-2 xl:grid-cols-3">
            {CORE_CAPABILITIES_LIST.map((item) => (
              <li key={item} data-home-reveal>
                {item}
              </li>
            ))}
          </ul>
          <p
            data-home-reveal="lines"
            className="m-0 mt-1.5 max-w-[44ch] text-[15px] font-medium leading-[1.55] tracking-[-0.015em] text-white/55"
          >
            基于 Karin 的开源插件，支持 Karin ≥ 1.14.0 与 Node.js ≥ 18。发出 #kkk帮助，查看解析、推送与管理命令。
          </p>
        </div>

        <div className="relative min-w-0">
          <h2 data-home-reveal className="mb-4 text-[13px] font-medium uppercase leading-[1.15] tracking-[0.08em] text-white">
            现在开始
          </h2>
          <div data-home-reveal className="relative w-fit max-w-full">
            <div
              className={`pointer-events-none absolute bottom-[calc(100%+28px)] left-0 z-20 max-w-full rounded-2xl border border-white/14 bg-[#1c1c1c]/80 px-4 py-3 text-[12px] font-medium leading-[1.4] tracking-[0.02em] text-white backdrop-blur-[8px] transition-[transform,opacity] duration-200 motion-reduce:transition-none ${
                copyState === 'success' || copyState === 'error' ? 'translate-y-0 opacity-100' : 'translate-y-2 opacity-0'
              }`}
              aria-hidden="true"
            >
              {copyFeedback}
            </div>

            <button
              type="button"
              onClick={handleCopy}
              disabled={copyState === 'copying'}
              aria-busy={copyState === 'copying'}
              aria-label={`复制安装命令：${INSTALL_CMD}`}
              className="relative block min-h-11 max-w-full cursor-pointer touch-manipulation select-text border-0 bg-transparent p-0 text-left text-[min(8.4vw,128px)] font-medium leading-none tracking-[-0.05em] text-white [overflow-wrap:anywhere] transition-colors duration-150 hover:text-[#ffe3d6] active:text-[#ffc9b2] disabled:cursor-wait disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-white motion-reduce:transition-none"
            >
              {INSTALL_CMD}
            </button>
          </div>

          <div
            data-home-reveal
            className="mt-7 flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] font-medium uppercase tracking-[0.08em] text-white/55"
          >
            <span className="basis-full text-[12px] tracking-[0.04em] text-white/50">点击命令复制，或在 Karin WebUI 插件市场安装</span>
            <Link
              href="/docs/guide/quick-start"
              className="group inline-flex min-h-12 touch-manipulation items-center justify-center gap-3 rounded-full bg-[#f4f2ed] px-6 text-[15px] font-semibold leading-none tracking-[0.02em] text-[#0a0a0a] transition-[translate,scale,background-color,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white [@media(hover:hover)_and_(pointer:fine)]:hover:scale-[1.015] [@media(hover:hover)_and_(pointer:fine)]:hover:drop-shadow-[0_6px_18px_rgba(244,242,237,0.16)] active:translate-y-0.5 active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:translate-y-0 motion-reduce:scale-100 motion-reduce:transition-none md:min-h-14 md:px-7 md:text-base"
            >
              <span>安装文档</span>
              <svg
                className="size-4 transition-[translate] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5 motion-reduce:transition-none"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path d="m3 9 6-6M4 3h5v5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
            <a
              href="https://github.com/ikenxuan/karin-plugin-kkk"
              target="_blank"
              rel="noopener noreferrer"
              className="group inline-flex min-h-12 touch-manipulation items-center justify-center gap-3 rounded-full border border-white/28 bg-white/[0.04] px-6 text-[15px] font-semibold leading-none tracking-[0.02em] text-white transition-[translate,scale,border-color,background-color,filter] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:hover:border-white/50 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-white/[0.1] [@media(hover:hover)_and_(pointer:fine)]:hover:scale-[1.015] [@media(hover:hover)_and_(pointer:fine)]:hover:drop-shadow-[0_6px_20px_rgba(255,255,255,0.12)] active:translate-y-0.5 active:scale-[0.985] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:translate-y-0 motion-reduce:scale-100 motion-reduce:transition-none md:min-h-14 md:px-7 md:text-base"
            >
              <span>GitHub</span>
              <svg
                className="size-4 transition-[translate] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] [@media(hover:hover)_and_(pointer:fine)]:group-hover:translate-x-0.5 [@media(hover:hover)_and_(pointer:fine)]:group-hover:-translate-y-0.5 motion-reduce:transition-none"
                viewBox="0 0 12 12"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.4"
                aria-hidden="true"
              >
                <path d="m3 9 6-6M4 3h5v5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </a>
            <Link
              href="/changelog"
              className="inline-flex min-h-11 items-center gap-1 px-2 text-[12px] leading-none text-white/55 transition-colors duration-200 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
            >
              <span>更新日志</span>
              <svg className="size-3" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <path d="m3 9 6-6M4 3h5v5" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </Link>
          </div>
          <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {copyFeedback}
          </p>
        </div>
      </div>

      <footer className="absolute inset-x-[4vw] bottom-[calc(28px+var(--below-viewport,0px)*0.5)] flex flex-wrap items-center gap-x-[18px] gap-y-[6px] text-[11px] font-medium uppercase tracking-[0.08em] text-white/40 md:bottom-[calc(54px+var(--below-viewport,0px)*0.5)]">
        <span>© 2024–{CURRENT_YEAR} ikenxuan</span>
        <span>GPL-3.0-only</span>
        <span>karin-plugin-kkk</span>
        <Link
          href="/docs/guide/configuration"
          className="inline-flex min-h-11 items-center transition-colors duration-200 hover:text-white/70 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
        >
          配置说明
        </Link>
        <Link
          href="/docs/other/afdian"
          className="inline-flex min-h-11 items-center transition-colors duration-200 hover:text-white/70 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
        >
          支持作者
        </Link>
        <a
          href="https://qm.qq.com/q/DgLbCERYVG"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-11 items-center transition-colors duration-200 hover:text-white/70 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white motion-reduce:transition-none"
        >
          QQ 交流群 795874649
        </a>
      </footer>
    </section>
  )
}
