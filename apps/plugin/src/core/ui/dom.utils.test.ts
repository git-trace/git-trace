// Icon markup. (The DOM helpers of this file need a document and are exercised in the panel.)
import { assert, test } from 'orca/testing'
import { icon } from './dom.utils.ts'
import { ICONS, type IconName } from './icons.constants.ts'

test('an icon is an svg on a 16x16 grid that takes the text colour', () => {
  const html = icon('check', 'is-big')
  assert.ok(html.startsWith('<svg class="c-icon is-big" '))
  assert.ok(html.includes('viewBox="0 0 16 16"'))
  assert.ok(html.includes('stroke="currentColor"'))
  assert.ok(html.includes('fill="none"'))
  assert.ok(html.includes('aria-hidden="true"'))
  assert.ok(html.endsWith(`${ICONS.check}</svg>`))
})

test('every icon is drawn with shapes and stays inside the grid', () => {
  for (const name of Object.keys(ICONS) as IconName[]) {
    const art = ICONS[name]
    assert.ok(/<(path|circle|rect)\b/.test(art), `${name} has no shape`)
    assert.ok(!/<script|on\w+=/i.test(art), `${name} carries script`)
    for (const [, v] of art.matchAll(/\b(?:cx|cy|x|y)="(-?[\d.]+)"/g)) {
      assert.ok(Number(v) >= 0 && Number(v) <= 16, `${name}: ${v} is off the grid`)
    }
  }
})

test('the icons the views ask for by name exist', () => {
  for (const name of ['search', 'fetch', 'pull', 'push', 'refresh', 'branch', 'close', 'warn']) {
    assert.ok(name in ICONS, name)
  }
})
