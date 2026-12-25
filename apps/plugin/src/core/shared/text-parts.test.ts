// Cutting text into message-sized parts.
import { assert, test } from 'orca/testing'
import { splitText } from './text-parts.ts'

const bytes = (text: string): number => new TextEncoder().encode(text).length

test('text that fits is one part, even when it is empty', () => {
  assert.deepEqual(splitText('', 8), [''])
  assert.deepEqual(splitText('12345678', 8), ['12345678'])
})

test('the size counts bytes, and no character is cut in two', () => {
  const text = 'Gộp nhánh 🌿 rồi đẩy lên\r\n'.repeat(40)
  for (const max of [4, 5, 7, 64]) {
    const parts = splitText(text, max)
    assert.equal(parts.join(''), text)
    assert.ok(parts.every((part) => bytes(part) <= max))
    // A cut character would be encoded as the replacement mark.
    assert.ok(
      parts.every((part) => new TextDecoder().decode(new TextEncoder().encode(part)) === part),
    )
  }
})
