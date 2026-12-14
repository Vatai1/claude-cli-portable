import type { Command } from '../../commands.js'

const automations: Command = {
  type: 'local-jsx',
  name: 'automations',
  description:
    'Browse scheduled automation tasks: list, next/last fire times, full prompts',
  argumentHint: undefined,
  immediate: true,
  load: () => import('./automations.js'),
}

export default automations
