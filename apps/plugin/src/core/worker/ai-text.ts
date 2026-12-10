// How this host writes text with AI. Orca gives plugins no model to ask, so the agent CLI the person
// has answers; the VS Code build (apps/vscode/build.mjs) swaps in a copy that tries Copilot first.
import { type AiChoice, type AiText, writeWithAgentCli } from './agent-cli.ts'

export const writeWithAi = (prompt: string, choice: AiChoice): Promise<AiText> =>
  writeWithAgentCli(prompt, choice)
