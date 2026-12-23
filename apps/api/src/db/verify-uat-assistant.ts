import { loadAiSdk } from '../common/esm';
import { customerAssistantModel } from '../personal-loans/customer-assistant-model';
import { z } from 'zod';

async function main() {
  if (process.env.VERCEL_ENV !== 'production' || process.env.VERCEL_PROJECT_NAME !== 'xtra-cash-uat-api' ||
      process.env.XTRA_ENVIRONMENT !== 'uat' || process.env.VERIFY_UAT_ASSISTANT !== 'true') return;

  try {
    const { generateText, gateway, isStepCount, tool } = await loadAiSdk();
    const result = await generateText({
      model: gateway(customerAssistantModel()),
      prompt: 'Call checkReadiness once, then repeat its result exactly.',
      tools: {
        checkReadiness: tool({
          description: 'Return the synthetic UAT readiness marker.',
          inputSchema: z.object({}),
          execute: async () => 'UAT assistant ready',
        }),
      },
      stopWhen: isStepCount(3),
      maxOutputTokens: 80,
      maxRetries: 0,
      abortSignal: AbortSignal.timeout(12000),
    });
    const toolRan = result.steps.some(step => step.toolResults.some(output => output.toolName === 'checkReadiness'));
    console.log('UAT assistant gateway check:', toolRan && result.text.includes('UAT assistant ready') ? 'passed' : 'unexpected response');
  } catch (cause) {
    const status = cause && typeof cause === 'object' && 'statusCode' in cause && typeof cause.statusCode === 'number' ? cause.statusCode : null;
    console.log('UAT assistant gateway check:', JSON.stringify({ result: 'failed', name: cause instanceof Error ? cause.name : 'Unknown', status }));
  }
}
void main();
