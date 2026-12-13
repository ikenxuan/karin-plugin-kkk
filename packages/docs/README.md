# next-docs

This is a Next.js application generated with
[Create Fumadocs](https://github.com/fuma-nama/fumadocs).

Run development server:

```bash
npm run dev
# or
pnpm dev
# or
yarn dev
```

Open http://localhost:3000 with your browser to see the result.

## 首页 3D 资源部署与缓存

`public/home-world` 的贴图、法线分块和 WASM 由 Git LFS 管理。Vercel 项目需要在 **Settings → Git → Git Large File Storage (LFS)** 启用支持，再重新部署；否则静态站可能以 HTTP 200 返回约 130 字节的指针文本，导致纹理解码失败、首页降级成渐变。启用方式见 [Vercel Git settings](https://vercel.com/docs/project-configuration/git-settings#git-large-file-storage-lfs)。

`pnpm --filter docs run build` 会先检查场景二进制；发现 LFS 指针就停止构建，避免将损坏资源发布。自建环境先运行 `git lfs install` 和 `git lfs pull`。不要把 LFS 指针当作部署产物。

首页资源使用两层浏览器磁盘缓存：

- HTTP 缓存：带内容哈希的地面材质与法线分块保留一年并标记 `immutable`；固定文件名资源保留一天，可在一周内后台重新验证。`next.config.ts` 和 Netlify 使用的 `public/_headers` 同时配置。
- Cache Storage：完整资源下载成功后缓存 30 天，包括较大的 AVIF/JPEG、KTX2、法线分块与 WASM。复访直接读取本地字节；缓存不可用或容量不足时仍可正常下载。固定路径通过 `lib/home-asset-versions.json` 中的内容哈希附加版本参数；替换资源时需要更新该文件，构建会校验版本。

运行时识别 LFS 指针，删除无效的应用缓存并绕过旧 HTTP 缓存重试一次。即使先前部署把错误指针标记为一年 `immutable`，重新部署真实文件后也可以自动恢复。

Cache Storage 由浏览器管理，磁盘紧张、隐私模式或清除站点数据时可能被回收。不同镜像域名各自缓存；首次访问仍需下载完整场景约 138 MB，CDN 命中也会产生到访客的传输。磁盘缓存主要减少同一浏览器在同一域名的重复访问流量。

## Explore

In the project, you can see:

- `lib/source.ts`: Code for content source adapter, [`loader()`](https://fumadocs.dev/docs/headless/source-api) provides the interface to access your content.
- `lib/layout.shared.tsx`: Shared options for layouts, optional but preferred to keep.

| Route                     | Description                                            |
| ------------------------- | ------------------------------------------------------ |
| `app/(home)`              | The route group for your landing page and other pages. |
| `app/docs`                | The documentation layout and pages.                    |
| `app/api/search/route.ts` | The Route Handler for search.                          |

### Fumadocs MDX

A `source.config.ts` config file has been included, you can customise different options like frontmatter schema.

Read the [Introduction](https://fumadocs.dev/docs/mdx) for further details.

## Learn More

To learn more about Next.js and Fumadocs, take a look at the following
resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js
  features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.
- [Fumadocs](https://fumadocs.dev) - learn about Fumadocs
