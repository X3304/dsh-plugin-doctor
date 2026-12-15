/**
 * Host half of the reference plugin.
 *
 * A DSH bundle plugin exports a cordis plugin shape: `name`, the services it
 * needs in `inject`, and an `apply(ctx, config)` that registers behaviour.
 */
export const name = 'doctor-example'

export const inject = ['slots']

export function apply(ctx, config = {}) {
  const greeting = typeof config.greeting === 'string' ? config.greeting : 'hello'
  ctx.logger?.info?.(`[${name}] ${greeting}`)
}

export default { name, inject, apply }
