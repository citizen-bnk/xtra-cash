import { BadRequestException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { z } from 'zod';

export const MAX_TRANSCRIPT_CHARS = 20000;
export const meetingImport = z.object({
  provider: z.enum(['fireflies','otter']),
  transcriptId: z.string().trim().regex(/^[\w-]{5,160}$/),
  apiKey: z.string().trim().min(12).max(512).regex(/^[!-~]+$/),
  consent: z.literal(true),
}).strict();

export async function fetchMeeting(input: z.infer<typeof meetingImport>) {
  const { provider, transcriptId, apiKey } = input;
  const fireflies = provider === 'fireflies';
  const endpoint = fireflies ? 'https://api.fireflies.ai/graphql' : `https://api.otter.ai/v1/conversations/${transcriptId}?include=transcript`;
  const options = {
    method: fireflies ? 'POST' : 'GET',
    redirect: 'error' as const,
    headers: { authorization: 'Bearer ' + apiKey, 'content-type': 'application/json' },
    body: fireflies ? JSON.stringify({
      query: 'query Meeting($id: String!) { transcript(id: $id) { id title sentences { speaker_name text } } }',
      variables: { id: transcriptId },
    }) : undefined,
    signal: AbortSignal.timeout(15000),
  };
  const response = await fetch(endpoint, options).catch(() => null);
  if (!response || response.status >= 429) throw new ServiceUnavailableException('The meeting provider is temporarily unavailable.');
  if (response.status === 401 || response.status === 403) throw new BadRequestException('The provider key cannot read this meeting. Check your workspace access.');
  if (response.status === 404) throw new NotFoundException('The meeting was not found in that workspace.');
  if (!response.ok) throw new ServiceUnavailableException('The meeting provider could not complete the request.');
  const body = await response.json() as {
    data?: {
      transcript?: { title?: string; sentences?: Array<{ text?: string; speaker_name?: string }> };
      title?: string;
      relationships?: { transcript?: { content?: string } };
    };
    errors?: unknown[];
  };
  if (body.errors?.length) throw new BadRequestException('Fireflies could not read this meeting. Check the ID, API key and workspace access.');
  const text = fireflies
    ? body.data?.transcript?.sentences?.filter(line => typeof line.text === 'string')
      .map(line => line.speaker_name ? `${line.speaker_name}: ${line.text}` : line.text).join('\n')
    : body.data?.relationships?.transcript?.content;
  if (!text?.trim()) throw new NotFoundException('A completed transcript is not available for this meeting.');
  return { transcript: text.trim().slice(0, MAX_TRANSCRIPT_CHARS), truncated: text.trim().length > MAX_TRANSCRIPT_CHARS };
}
