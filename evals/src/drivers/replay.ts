// Answers the agent loop's rounds from a recorded conversation: the assistant messages of an earlier
// run, in order. No model: the same tool calls meet today's house, so a change in the domain or the
// loop shows without a new generation.
import type { AgentMessage, AgentReply } from '@housecrafter/agent';
import type { Driver } from './types.ts';

export function replayDriver(recorded: AgentMessage[], label = 'replay'): Driver {
  const replies = recorded.filter((m): m is AgentReply['message'] => m.role === 'assistant');
  let next = 0;
  return {
    label,
    rounds: [],
    async send() {
      const message = replies[next++];
      if (!message) throw new Error('recording exhausted');
      return { message };
    },
  };
}
