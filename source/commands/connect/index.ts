import type { Command } from '../../commands.js'

const connect: Command = {
  type: 'local-jsx',
  name: 'connect',
  description:
    'Manage model providers: Z.ai (GLM) key, Codex gateway (GPT) status, and model catalog',
  argumentHint: undefined,
  immediate: true,
  load: () => import('./connect.js'),
}

export default connect
