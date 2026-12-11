// Schema.org data for search engines: Git Trace as a free developer application, in JSON-LD.
import { ORCA_PLUGIN_URL, PLUGIN_VERSION, REPO_URL } from '@/constants/links.constants'
import { getDict, type Locale } from '@/i18n/utils'

/** The home page's SoftwareApplication, as the text of an application/ld+json script. */
export const softwareApplicationJsonLd = (locale: Locale, pageUrl: string, imageUrl: string) =>
  JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: 'Git Trace',
    description: getDict(locale).meta.homeDesc,
    url: pageUrl,
    image: imageUrl,
    screenshot: imageUrl,
    inLanguage: locale,
    applicationCategory: 'DeveloperApplication',
    applicationSubCategory: 'Git client',
    operatingSystem: 'Windows, macOS, Linux',
    softwareVersion: PLUGIN_VERSION,
    license: 'https://opensource.org/licenses/MIT',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    downloadUrl: `${REPO_URL}/releases/latest`,
    sameAs: [REPO_URL, ORCA_PLUGIN_URL],
    author: { '@type': 'Organization', name: 'Git Trace', url: 'https://github.com/git-trace' },
  })
