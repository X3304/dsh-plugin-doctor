/**
 * Web half of the reference plugin.
 *
 * The host serves this file at /plugins/<name>/client.js; it registers into the
 * slots it declared in `dsh.client.inject`. Kept dependency-free so the fixture
 * never needs a build step.
 */
export function apply(client) {
  const slots = client?.slots
  if (slots?.register === undefined) return
  slots.register('settings.section', () => ({
    id: 'doctor-example',
    title: 'Example',
  }))
}

export default { apply }
