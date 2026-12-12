/** The reference's introduction overlaps the camera's turn rather than starting on a new opaque page. */
export function AboutSection() {
  return (
    <section
      id="content"
      data-home-about
      tabIndex={-1}
      aria-labelledby="home-about-title"
      className="pointer-events-none relative z-10 -mt-[110svh] flex min-h-[100svh] w-full items-start px-[4vw] pt-[40svh]"
    >
      <h1 id="home-about-title" className="sr-only">
        karin-plugin-kkk · 多平台内容解析与动态推送
      </h1>
      <div className="relative w-full">
        <p
          data-home-reveal="lines"
          className="pointer-events-auto m-0 max-w-full text-[clamp(24px,4vw,40px)] font-medium leading-[1.48] tracking-[-0.035em] text-white text-balance md:max-w-[70%]"
        >
          从短视频、图文到动态推送，四大平台分享内容都能在 Karin 群聊直接阅读。
        </p>
      </div>
    </section>
  )
}
