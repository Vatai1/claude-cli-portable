import type { Command } from '../../commands.js'

const triggers: Command = {
  type: 'local-jsx',
  name: 'triggers',
  description:
    'Manage scheduled trigger agents: status, persistent toggle, task list, deletion',
  argumentHint: undefined,
  immediate: true,
  load: () => import('./triggers.js'),
}

export default triggers
