// Markup of an author's avatar: the picture when there is one, else initials on the author's colour.
import { esc, initials, nameColor } from '../../../core/ui/format.utils.ts'
import { classes, tag } from '../../log/ui/markup.ts'
import { avatarOf } from './avatars.store.ts'

/** 'card' is the 30 px circle of the commit details, 'row' the 16 px one before a log author. */
export type AvatarSize = 'card' | 'row'

export const avatarHtml = (name: string, email: string, size: AvatarSize): string => {
  const picture = avatarOf(email)
  const attrs = {
    class: classes('c-avatar', size === 'row' && 'is-small', picture !== null && 'is-photo'),
    style: `--av:${nameColor(name)}`,
    'aria-hidden': 'true',
  }
  return tag('span', attrs, picture ? tag('img', { src: picture, alt: '' }) : esc(initials(name)))
}
