const GIT_LFS_POINTER_HEADER = 'version https://git-lfs.github.com/spec/v1'

/** Identify pointer files that a static host can serve successfully as tiny, misleading binary responses. */
export function isGitLfsPointer(content: string | Uint8Array) {
  const text = typeof content === 'string' ? content : new TextDecoder().decode(content.subarray(0, 128))
  return text.startsWith(GIT_LFS_POINTER_HEADER)
}
