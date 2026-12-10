// Astro configuration with Tailwind CSS v4 and built-in i18n (en default, vi under /vi).
// Served at the organisation's root Pages URL: the deploy workflow pushes the build to the
// git-trace/git-trace.github.io repository. Links go through withBase(), so a base path still works.
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'astro/config'

export default defineConfig({
  site: 'https://git-trace.github.io',
  i18n: {
    defaultLocale: 'en',
    locales: ['en', 'vi'],
    routing: {
      prefixDefaultLocale: false,
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
})
