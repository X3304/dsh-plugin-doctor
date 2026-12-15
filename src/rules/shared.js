/** Shape helpers shared by the rule modules. */

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** The strings inside a list, dropping anything else. */
export function stringList(value) {
  if (!Array.isArray(value)) return []
  return value.filter((item) => typeof item === 'string')
}
