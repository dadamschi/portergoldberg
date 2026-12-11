/**
 * Documents whose _id contains a dot (a "sub-path" id) are only returned to authenticated
 * requests, so they stay out of the public dataset API.
 */
export const CLIENT_PAGE_ID_PREFIX = "clientPage."

export function newClientPageId() {
  return `${CLIENT_PAGE_ID_PREFIX}${crypto.randomUUID()}`
}
