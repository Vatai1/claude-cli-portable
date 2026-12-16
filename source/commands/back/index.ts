import type { Command } from '../../commands.js'

const back: Command = {
  type: 'local-jsx',
  name: 'back',
  description: 'Return to the session you dove from (after /resume, a task jump or the Chats tab)',
  immediate: true,
  load: () => import('./back.js'),
}

export default back
