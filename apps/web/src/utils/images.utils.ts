// The site's screenshots as Astro image metadata (src, width, height), looked up by name: a 2x file
// and a 1x `-sm` file for srcset, each in the dark theme (<name>) and the light one (<name>-light).
import type { ImageMetadata } from 'astro'

const shotFiles = import.meta.glob<ImageMetadata>('/src/assets/images/demo/*.webp', {
  eager: true,
  import: 'default',
})

const pick = (name: string): ImageMetadata => {
  const image = shotFiles['/src/assets/images/demo/' + name + '.webp']
  if (!image) throw new Error('Missing image demo/' + name + '.webp')
  return image
}

/** A whole screen: the 2x file, and a srcset with its 1x file. */
export const shotImage = (name: string) => {
  const full = pick(name)
  const small = pick(name + '-sm')
  return { full, small, srcset: small.src + ' 1x, ' + full.src + ' 2x' }
}

/** A screen in both themes. */
export const themedShot = (name: string) => ({
  light: shotImage(name + '-light'),
  dark: shotImage(name),
})
