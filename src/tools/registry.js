import { z } from 'zod';
import { invalidRequest, notFound } from '../errors.js';

const registry = new Map();

export function defineTool(tool) {
  if (registry.has(tool.name)) {
    throw new Error(`duplicate tool: ${tool.name}`);
  }
  // The arguments are an exact contract: an unknown key is a mistake to reject,
  // never something to quietly drop. Enforced once, for every tool, here.
  registry.set(tool.name, { ...tool, argsSchema: tool.argsSchema.strict() });
  return tool;
}

export function listTools() {
  return [...registry.values()].map(({ name, description, argsSchema }) => {
    const schema = { ...z.toJSONSchema(argsSchema, { io: 'input' }), additionalProperties: false };
    // One schema, published under both names: the brief does not fix which one a
    // reader expects, and unknown arguments are refused (additionalProperties: false).
    return { name, description, input_schema: schema, parameters: schema };
  });
}

const describeIssues = (issues) =>
  issues
    .map((issue) => {
      const field = issue.path.join('.');
      return field === '' ? issue.message : `${field}: ${issue.message}`;
    })
    .join('; ');

function readArgs(tool, args) {
  const result = tool.argsSchema.safeParse(args);
  if (!result.success) {
    throw invalidRequest(`Invalid arguments for ${tool.name}: ${describeIssues(result.error.issues)}`);
  }
  return result.data;
}

export async function runTool(name, { callerId, role, args }) {
  const tool = registry.get(name);
  if (tool === undefined) {
    throw notFound(`There is no tool called "${name}". Use GET /tools to see the available tools.`);
  }
  return tool.handler({ callerId, role, args: readArgs(tool, args) });
}
