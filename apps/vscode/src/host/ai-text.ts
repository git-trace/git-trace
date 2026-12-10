// Stands in for the plugin's core/worker/ai-text.ts in the VS Code build (see build.mjs). With
// `auto`, Copilot answers through VS Code's language model API when the person has it, so no CLI is
// needed; otherwise the agent CLI writes the text, as in Orca.
import * as vscode from 'vscode'
import { type AiChoice, type AiText, writeWithAgentCli } from '@plugin/core/worker/agent-cli.ts'

const TIMEOUT_MS = 90_000
/** Small models write a commit message fastest; any Copilot model does otherwise. */
const QUICK = /mini|flash|haiku|nano/i
const WHY = 'Git Trace writes a commit message from the changes you are about to commit.'

const pickModel = async (): Promise<vscode.LanguageModelChat | undefined> => {
  const models = await vscode.lm.selectChatModels({ vendor: 'copilot' })
  return models.find((m) => QUICK.test(m.family) || QUICK.test(m.name)) ?? models[0]
}

const askModel = async (model: vscode.LanguageModelChat, prompt: string): Promise<string> => {
  const cancel = new vscode.CancellationTokenSource()
  const timer = setTimeout(() => cancel.cancel(), TIMEOUT_MS)
  try {
    const message = vscode.LanguageModelChatMessage.User(prompt)
    const reply = await model.sendRequest([message], { justification: WHY }, cancel.token)
    let text = ''
    for await (const part of reply.text) text += part
    return text
  } catch (err) {
    if (cancel.token.isCancellationRequested)
      throw new Error(`Copilot took longer than ${TIMEOUT_MS / 1000}s`, { cause: err })
    throw new Error(`Copilot: ${(err as Error)?.message ?? String(err)}`, { cause: err })
  } finally {
    clearTimeout(timer)
    cancel.dispose()
  }
}

export const writeWithAi = async (prompt: string, choice: AiChoice): Promise<AiText> => {
  const model = choice === 'auto' ? await pickModel() : undefined
  if (!model) return writeWithAgentCli(prompt, choice)
  return { text: await askModel(model, prompt), source: `Copilot (${model.name})` }
}
