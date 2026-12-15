import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import { formatBytes } from '../fs-utils.js'

/** Icon contract: relative path, svg/png/jpg/jpeg/webp, at most 256 KiB, realpath inside the package. */
export const ICON_EXTENSIONS = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp'])
export const ICON_MAX_BYTES = 256 * 1024
export const PACKAGE_SIZE_WARN_BYTES = 20 * 1024 * 1024

const extensionOf = (path) => {
  const index = path.lastIndexOf('.')
  return index === -1 ? '' : path.slice(index).toLowerCase()
}

export const assetRules = [
  {
    id: 'icon/path',
    title: 'Icon resolves inside the package',
    severity: 'warn',
    description: 'The plugin manager reads `icon` relative to package.json, inlines it as a data URL and shows it on the plugin card. A path outside the package, or one that only exists in a symlink target, cannot be read after install.',
    check(ctx) {
      if (ctx.manifest === null) return []
      const icon = ctx.manifest.icon
      if (icon === undefined || icon === null) return []
      if (typeof icon !== 'string' || icon.trim() === '') {
        return [{ message: '`icon` must be a relative file path', file: 'package.json' }]
      }
      const located = ctx.locate(icon)
      if (!located.inside) {
        return [{ message: `icon "${icon}" escapes the package directory`, file: 'package.json', hint: 'Place the image inside the package and use a `./`-relative path.' }]
      }
      if (!ctx.exists(icon)) {
        return [{ message: `icon "${icon}" does not exist`, file: 'package.json' }]
      }
      try {
        const real = realpathSync(join(ctx.dir, icon))
        const realRelative = real.slice(ctx.dir.length).replace(/\\/g, '/')
        if (!real.startsWith(ctx.dir) || realRelative.startsWith('/..')) {
          return [{ message: `icon "${icon}" resolves outside the package through a symlink`, file: 'package.json' }]
        }
      } catch {
        // the file exists per the walk; a realpath failure is not worth a second message
      }
      return []
    },
  },
  {
    id: 'icon/format',
    title: 'Icon format is supported',
    severity: 'warn',
    description: 'Only svg, png, jpg, jpeg and webp are inlined. Any other format is silently dropped from the plugin card.',
    check(ctx) {
      if (ctx.manifest === null || typeof ctx.manifest.icon !== 'string') return []
      const extension = extensionOf(ctx.manifest.icon)
      if (extension === '' || ICON_EXTENSIONS.has(extension)) return []
      return [{ message: `icon extension "${extension}" is not supported`, file: 'package.json', hint: 'Use svg, png, jpg, jpeg or webp.' }]
    },
  },
  {
    id: 'icon/size',
    title: 'Icon fits the data-URL budget',
    severity: 'warn',
    description: 'The icon is inlined as a base64 data URL, so it must stay at or below 256 KiB.',
    check(ctx) {
      if (ctx.manifest === null || typeof ctx.manifest.icon !== 'string') return []
      const size = ctx.size(ctx.manifest.icon)
      if (size === null || size <= ICON_MAX_BYTES) return []
      return [{ message: `icon is ${formatBytes(size)}, above the 256 KiB limit`, file: ctx.manifest.icon, hint: 'Compress it or switch to svg.' }]
    },
  },
  {
    id: 'package/size',
    title: 'Package is a reasonable size',
    severity: 'info',
    description: 'Every install downloads and unpacks the whole package. Files outside `files` still count while developing but not for consumers, so this is informational.',
    check(ctx) {
      const total = ctx.packageSize()
      if (total <= PACKAGE_SIZE_WARN_BYTES) return []
      return [{ message: `working tree is ${formatBytes(total)}; the packed subset is what users download`, file: 'package.json', hint: 'Large media belongs on a CDN or in release assets, not in the tarball.' }]
    },
  },
]
