// The HTML builders: attribute escaping and optional attributes.
import { assert, test } from 'orca/testing'
import { classes, emptyNotice, tag } from './markup.ts'

test('tag escapes attribute values and writes bare attributes for true', () => {
  assert.equal(
    tag(
      'a',
      { title: 'x "y" <z>', 'data-go': 'ab', hidden: true, gone: false, none: undefined },
      'in',
    ),
    '<a title="x &quot;y&quot; &lt;z&gt;" data-go="ab" hidden>in</a>',
  )
})

test('tag writes numbers as text and defaults to no attributes and no content', () => {
  assert.equal(tag('i'), '<i></i>')
  assert.equal(tag('b', { 'data-i': 7 }), '<b data-i="7"></b>')
})

test('classes drops empty entries', () => {
  assert.equal(classes('c-a', false, undefined, 'is-b'), 'c-a is-b')
  assert.equal(classes(), '')
})

test('emptyNotice wraps title and hint, or returns them bare', () => {
  assert.equal(emptyNotice('T', ' hint'), '<div class="c-empty"><strong>T</strong> hint</div>')
  assert.equal(emptyNotice('T', 'h', false), '<strong>T</strong>h')
})
