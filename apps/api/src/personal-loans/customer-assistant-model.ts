export function customerAssistantModel() {
  return process.env.CUSTOMER_ASSISTANT_MODEL?.trim() || 'openai/gpt-4.1-mini';
}
