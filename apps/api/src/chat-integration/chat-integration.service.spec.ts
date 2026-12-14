import { createHmac } from 'crypto';
import { extractMoyaInbound, isValidMoyaSignature } from './chat-integration.service';

describe('Moya inbound payload normalization', () => {
  it('accepts Moya message.user sender field and nested text body', () => {
    expect(extractMoyaInbound({ message: { id: 'msg-42', user: '2712345678', type: 'text', nick: 'Alice', text: { body: 'Hello, world!' } } }))
      .toEqual({ sender: '2712345678', body: 'Hello, world!', type: 'TEXT', eventId: 'msg-42' });
  });
});

describe('Moya webhook signature verification', () => {
  const secret = 'test-only-webhook-secret';
  const rawBody = Buffer.from('{"message":{"id":"event-1","from":"27700000200"}}');
  const now = 1_797_300_000_000;
  const timestamp = String(Math.floor(now / 1000));
  const digest = createHmac('sha256', secret).update(Buffer.concat([Buffer.from(`${timestamp}.`), rawBody])).digest('hex');

  it('verifies Moya HMAC-SHA256 over timestamp and exact raw body', () => {
    expect(isValidMoyaSignature(secret, `t=${timestamp},v1=${digest}`, rawBody, now)).toBe(true);
  });

  it('accepts a matching rotated signature and rejects bad bodies', () => {
    expect(isValidMoyaSignature(secret, `t=${timestamp},v1=${'0'.repeat(64)},v1=${digest}`, rawBody, now)).toBe(true);
    expect(isValidMoyaSignature(secret, `t=${timestamp},v1=${digest}`, Buffer.from('changed'), now)).toBe(false);
  });

  it('rejects malformed and stale signatures', () => {
    expect(isValidMoyaSignature(secret, `v1=${digest}`, rawBody, now)).toBe(false);
    expect(isValidMoyaSignature(secret, `t=${timestamp},v1=${digest}`, rawBody, now + 301_000)).toBe(false);
  });
});
