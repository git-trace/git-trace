// Limits that the panel and the worker both honour for an avatar request.

/** Picture edge in pixels: twice the 32 px the biggest avatar is drawn at, for sharp high-DPI screens. */
export const AVATAR_PX = 64

/** Addresses one request may carry; the panel sends batches of at most this many. */
export const MAX_EMAILS_PER_REQUEST = 40

/** Longest address (RFC 5321) worth asking about; anything longer is not an address. */
export const MAX_EMAIL_LENGTH = 254
