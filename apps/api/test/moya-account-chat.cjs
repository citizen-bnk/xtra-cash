require('reflect-metadata');
const assert = require('node:assert/strict');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { drizzle } = require('drizzle-orm/pglite');
const { sql } = require('drizzle-orm');
const schema = require('../dist/db/schema');
const { ChatIntegrationService } = require('../dist/chat-integration/chat-integration.service');

process.env.XTRA_CHAT_MOYA_AUTOREPLY_ENABLED = 'true';
process.env.XTRA_CHAT_MOYA_API_TOKEN = 'isolated-test-token';
process.env.XTRA_CHAT_MOYA_WEBHOOK_SECRET = 'isolated-webhook-secret';

(async () => {
  const pg = new PGlite();
  const db = drizzle(pg, { schema });
  await require('./helpers/isolated-migrations.cjs').migrateIsolated(pg, path.join(__dirname, '../drizzle'));
  const audit = { log: async () => undefined };
  const service = new ChatIntegrationService(db, audit);
  const sent = [];
  service.sendMoyaMessage = async (_token, _to, body) => { sent.push(body); return `test-${sent.length}`; };
  const [customer] = await db.insert(schema.users).values({ email: 'linked@example.test', firstName: 'Linked', lastName: 'Customer', roles: ['CONSUMER'], referralCode: 'MOYALINKTEST' }).returning();
  const actor = { id: customer.id, email: customer.email, roles: ['CONSUMER'] };
  try {
    const greeting = await service.receive('moya', { from: '27820000001', text: 'Hi', id: 'greeting-1' });
    assert.match(sent.at(-1), /which one are you asking about/i);
    const challenge = await service.createMoyaLinkCode(actor);
    assert.match(challenge.code, /^LINK [A-F0-9]{12}$/);
    await service.receive('moya', { from: '27820000001', text: challenge.code, id: 'link-1' });
    assert.match(sent.at(-1), /account is linked/i);
    assert.equal((await service.moyaLinks(actor)).length, 1);
    const saved = await db.execute(sql`SELECT content FROM chat_messages WHERE provider_event_id='link-1'`);
    assert.equal(saved.rows[0].content, '[account link code removed]');
    await service.receive('moya', { from: '27820000001', text: 'What is my verification status?', id: 'status-1' });
    assert.match(sent.at(-1), /credit-profile review NOT_STARTED/);
    assert.doesNotMatch(sent.at(-1), /Wallet balance/);
    await service.receive('moya', { from: '27820000002', text: 'What is my verification status?', id: 'other-1' });
    assert.match(sent.at(-1), /link this chat/i);
    await service.receive('moya', { from: '27820000002', text: challenge.code, id: 'replay-1' });
    assert.match(sent.at(-1), /invalid or expired/i);
    const staff = { id: 'isolated-staff', roles: ['SUPER_ADMIN'] };
    await assert.rejects(() => service.moyaAgentInsights(staff, greeting.conversationId));
    await service.setMoyaConversationMode(staff, greeting.conversationId, 'HUMAN_ACTIVE');
    const sentBeforeTakeover = sent.length;
    await service.receive('moya', { from: '27820000001', text: 'I am still waiting', id: 'human-1' });
    assert.equal(sent.length, sentBeforeTakeover);
    require('../dist/common/esm').loadAiSdk = async () => ({ gateway: () => ({}), generateText: async () => ({ text: 'Customer need: status update\nVerified facts: linked\nNext question: Which step?\nDraft reply: I can check that with you.' }) });
    const insights = await service.moyaAgentInsights(staff, greeting.conversationId);
    assert.equal(insights.linkedAccount, true);
    assert.match(insights.insights, /Draft reply: I can check that with you/);
    await service.setMoyaConversationMode(staff, greeting.conversationId, 'OPEN');
    await service.revokeMoyaLinks(actor);
    assert.equal((await service.moyaLinks(actor)).length, 0);
    await service.receive('moya', { from: '27820000001', text: 'What is my verification status?', id: 'status-2' });
    assert.match(sent.at(-1), /link this chat/i);
    console.log('PASS: question-led greeting, signed-in one-time account link, private status isolation, code redaction, replay rejection, staff takeover, copilot advice and revocation.');
  } finally { await pg.close(); }
})().catch(error => { console.error(error.stack); process.exitCode = 1; });
