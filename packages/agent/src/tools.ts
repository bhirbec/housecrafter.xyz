import type { ActionRegistry, ObjectSchema } from '@housecrafter/domain';

/** One domain action as an OpenAI Chat Completions function tool. */
export interface FunctionTool {
  type: 'function';
  function: { name: string; description: string; parameters: ObjectSchema };
}

/** The tools the API offers the model: every action of the registry, under its own name and input schema. */
export function functionTools(actions: ActionRegistry): FunctionTool[] {
  return Object.values(actions).map((a) => ({
    type: 'function',
    function: { name: a.name, description: a.description, parameters: a.input_schema },
  }));
}
