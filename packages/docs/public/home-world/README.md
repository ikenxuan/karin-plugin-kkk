# 首页场景资源

首页使用用户提供的 Poly Haven `rogland_clear_night_8k.hdr` 和 `rocks_ground_06` 8K 材质包。原始文件保持不变；网页加载 AVIF、原始粗糙度 JPEG、KTX2 分块和 WebP，不直接下载 HDR、EXR、Blender 文件或 8K 位移 PNG。旧材质已移出 public，避免继续随站点部署。

场景二进制资源由 Git LFS 管理。克隆仓库前请安装 Git LFS 并运行一次 `git lfs install`；正常 `git clone` 会自动下载资源。若克隆时跳过了 LFS 下载，可在仓库根目录运行 `git lfs pull`。仓库的 pre-push hook 会在推送 Git 提交前自动上传新增的 LFS 对象。

## Rogland 银河夜空

原 HDR 为 **8192 × 4096、114,842,136 字节**。保留上方 3/8、8192 × 1536 的原生天空像素，去除照片中的山体、房屋与地面。底部边缘延拓到 8192 × 2048，使 GPU 压缩和完整 mip 链使用二次幂尺寸；没有将天空缩成低分辨率背景。

| 网页文件                           | 尺寸        |      字节 | 用途                      |
| ---------------------------------- | ----------- | --------: | ------------------------- |
| `rogland-clear-night-8k.ktx2`      | 8192 × 2048 | 8,045,555 | 锐利银河、星点，14 层 mip |
| `rogland-clear-night-8k-haze.webp` | 1024 × 192  |   130,278 | 独立漫射雾气采样          |

天空 KTX2 使用 Basis UASTC level 2、RDO 0.5、Zstandard level 9。像素为线性辐射值的对数编码，按 `NoColorSpace` 上传；不是已经 tone mapping 的 sRGB 照片：

```text
encoded = clamp((log2(radiance) + 12) / 25, 0, 1)
radiance = exp2(encoded * 25 - 12)
```

25 档范围覆盖 2⁻¹² 到 2¹³，可容纳原始天空约 3019.80 的最高辐射值。Shader 恢复线性 HDR，交给已有的 HDR Bloom 管线输出。可见天空采样锐利 KTX2；雾气采样独立的低频 WebP，避免锐利星点投在岩石上。环境照明使用原图天空的立体角加权平均，保持地面漫反射。

`lib/home-sky.ts` 统一记录尺寸、裁切、对数范围、曝光和全景方向。银河以主体约 2/3 从地平线上露出为构图目标，天空方向调整不改变相机、Logo 或粒子轨迹。新天空 KTX2 相对此前 110,537,638 字节的 24K 文件减少约 **92.72%**。

## 8K 岩石地面

原始材质位于用户的 `rocks_ground_06_8k.blend/textures` 目录。颜色、粗糙度、OpenGL 法线保留真实 **8192 × 8192**，运行时均有到 1 × 1 的完整 14 层 mip。精确文件名、SHA-256、编码说明和分块次序统一记录在 `lib/home-ground-assets.json`。

| 材质        | 网页编码                              | 网页尺寸    |       字节 |   旧版字节 |
| ----------- | ------------------------------------- | ----------- | ---------: | ---------: |
| 颜色        | AVIF q95，4:4:4                       | 8192 × 8192 | 29,648,817 | 78,305,927 |
| OpenGL 法线 | UASTC RGB XYZ / Zstd19，10 个无损分块 | 8192 × 8192 | 80,380,145 | 84,779,032 |
| 粗糙度      | 用户原始 JPEG，逐字节复制             | 8192 × 8192 | 18,217,055 | 43,994,126 |
| 高度        | 无损 WebP                             | 2048 × 2048 |    766,458 |    766,458 |

颜色使用高质量 AVIF，不做色度降采样。对全部 67,108,864 个像素与原颜色比较，PSNR 48.10 dB、最大通道误差 9；旧 UASTC 为 45.53 dB、最大误差 26。上传为 sRGB，GPU 生成完整 mip。粗糙度解码、单通道提取和线性数值 mip 在独立 worker 中完成，Float32 中间值避免逐级舍入累积；上传为 R8，保留原始 JPEG 的全部数值，不做 gamma 转换。

法线的 RGB XYZ UASTC 块、14 层离线 mip、颜色空间和行顺序均不变，仅用 Zstandard 19 无损重打包。每级解压后的块已与旧文件逐字节比对。原始 EXR 仍按 Float32 解码、归一化，mip 平均有符号向量后再次归一化；不翻绿色通道、不重建 Z、不改 shader。旧编码相对原始 EXR 的角度误差也保持不变。

Chromium 在本机未缓存单个约 80 MB 的法线文件，因此交付为最多 8 MiB 的 10 个独立分块，最多四个请求并发。运行时按 manifest 顺序组合 Blob，再交给同一个 KTX2 解码器。组合后 SHA-256 与完整文件一致；失败会取消其余请求。带内容哈希的颜色、粗糙度与法线分块设置一年 immutable 缓存；复访探针确认全部法线分块 `transferSize=0`。

位移使用原始 8K 16 位 PNG 的 4 × 4 数值平均生成 2K 高度，不做 gamma、自动对比度或归一化拉伸。CPU 高度采样与 GPU 地形烘焙读取同一张 2K 无损 WebP，保持已有山谷、UV 平铺、位移幅度、碰撞与相机路径。原始位移副本、1K 备选与 16 位 PNG 中间产物只放在 `.agents/tmp/ground-8k`，不部署到 public。

保留 `ground-rocky-light.webp`（417,564 字节）和 `blue-noise.webp`（64,870 字节）。地面连同光照、噪声从 **208,327,977** 减到 **129,494,909 字节**，减少 **37.84%**。天空与解码器不变，场景资源总计从 **217,088,672** 减到 **138,255,604 字节**。这些数值不包含应用代码与可选模板资源。

## GPU、加载与释放

`lib/home-world-textures.ts` 共享一个最多两 worker 的 KTX2Loader，按 GPU 支持转成 ASTC、BC7、ETC 或 S3TC。只有硬件无法接收 8K 时才选择兼容 mip，颜色 bitmap 按同一个硬件上限缩放；正常设备始终保留 8K。各向异性过滤最多 16，不限帧、不改粒子数量、Bloom、地形或镜头。

本机 RTX 4050 / ANGLE D3D11 验收确认四张主纹理保留原生尺寸、完整 mip，GL error 为 0，释放后 GPU 纹理计数归零。地面颜色 RGBA8 含 mip 约 341.33 MiB，法线 BC7 与粗糙度 R8 各约 85.33 MiB，合计约 **512 MiB**，比旧三张 BC7 的约 256 MiB 高。此方案减少传输与转码等待，但增加颜色显存；不能将下载变小理解为显存也变小。天空另约 21.33 MiB，以上不含帧缓冲、CPU 像素和驱动开销。低显存硬件尚未实测。

在本地服务器的真实下载、解码、GPU 上传探针中，旧版约 3.32 秒，最终分块版约 2.73 秒。完整场景准备探针约 4.86 → 4.02 秒；这些是本机结果，不代表互联网或手机加载时间。新旧完整场景的帧间隔中位数均约 72 ms，未见本轮纹理方案导致的回退，也不能据此声称达到了 60 FPS。

解码器 `basis/basis_transcoder.js` 与 `.wasm` 本地部署，并附带 `LICENSE`。全部运行时资源在 `lib/home-loading.ts` 的 `HOME_WORLD_ASSETS` 登记：真实下载进度、解码完成、场景准备与预渲染完成后，加载页才展开 Logo 遮罩。离页会取消请求，迟到的解码结果会释放，纹理和解码器 worker 也随场景释放。

粗糙度 worker、bitmap、纹理、KTX2 worker 与未完成请求均随离页取消或释放。加载遮罩仍等待所有解码与稳定场景帧，不会在只有下载完成时提前消失。

## 离线重生成与验证

在仓库根目录运行，工具路径按本机安装位置传入。天空使用 Basis Universal；地面使用 KTX-Software 4.4.2 的 `toktx`（同目录需有 `ktx` 验证工具）：

```powershell
pnpm --filter docs exec tsx scripts/prepare-home-sky.ts `
  'C:\Users\xuanxuan\Desktop\贴图\rogland_clear_night_8k.hdr' `
  'C:\path\to\basisu.exe'

node --max-old-space-size=8192 --import tsx packages/docs/scripts/prepare-home-ground.ts `
  'C:\Users\xuanxuan\Desktop\贴图\rocks_ground_06_8k.blend\textures' `
  'C:\path\to\toktx.exe'

pnpm exec tsx packages/docs/scripts/optimize-home-ground.ts `
  'C:\Users\xuanxuan\Desktop\贴图\rocks_ground_06_8k.blend\textures'
```

第一步保留用于重新编码的完整 UASTC 中间件，第二步生成运行时文件与 manifest。上线前将 prepare 产生的旧三张 KTX2 和旧 manifest 移到 public 以外；当前离线存档在 `.agents/tmp/ground-8k/delivery`。优化脚本也可以复用此处的 `normal-before.ktx2`。不要修改桌面的原始素材。

浏览器 GPU 回归模块在 `scripts/home-world-gpu-regression.ts`，保持在首页 bundle 以外。临时打包必须使用 ESM，且将 `home-roughness.worker.ts` 独立编译到对应的 worker URL；普通单文件 esbuild 不会自动处理 `new Worker(new URL(...))`。完成验收后删除临时 public bundle。

验证真实尺寸、压缩格式、GL 错误、纹理释放、HDR 恢复和法线受光后，整页刷新检查实际场景。仅热更新不足以证明旧 WebGL 资源已被替换。
