const { createHmac } = require('node:crypto');

function createMoneySandbox() {
  const movements = new Map();
  const calls = [];
  const sandbox = {
    calls,
    unavailable: false,
    ownershipMatch: true,
    async call(route, body) {
      calls.push({ route, body });
      if (sandbox.unavailable) throw new Error('Unknown bank outcome');
      if (route === '/v1/banks') return [{ code: 'SANDBOX', name: 'Sandbox Bank' }];
      if (route === '/v1/beneficiaries/verify') {
        return { status: 'VERIFIED', reference: 'bank-' + body.id, ownershipMatch: sandbox.ownershipMatch };
      }
      if (route !== '/v1/movements/submit-or-status') throw new Error('Unsupported bridge route: ' + route);
      if (!body.id || !Number.isSafeInteger(body.amountCents) || body.amountCents <= 0 || body.currency !== 'ZAR') {
        throw new Error('Invalid sandbox movement');
      }
      const existing = movements.get(body.id);
      if (existing) {
        if (existing.kind !== body.kind || existing.event.amountCents !== body.amountCents) throw new Error('Movement terms changed');
        return { ...existing.event };
      }
      const event = {
        eventId: 'sandbox-' + body.id + '-PENDING', movementId: body.id,
        providerReference: 'provider-' + body.id, amountCents: body.amountCents,
        currency: 'ZAR', status: 'PENDING',
      };
      movements.set(body.id, { kind: body.kind, event });
      return { ...event };
    },
    settle(id, status) {
      const movement = movements.get(id);
      if (!movement) throw new Error('Unknown sandbox movement');
      const previous = movement.event.status;
      const allowed = (previous === 'PENDING' && ['SUCCEEDED', 'FAILED'].includes(status))
        || (previous === 'SUCCEEDED' && movement.kind === 'WITHDRAWAL' && status === 'RETURNED');
      if (!allowed && status !== previous) throw new Error('Invalid sandbox transition');
      movement.event = { ...movement.event, status, eventId: 'sandbox-' + id + '-' + status };
      return { ...movement.event };
    },
  };
  return sandbox;
}

function signSandboxEvent(event, secret) {
  const body = JSON.stringify(event);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  return { body, timestamp, signature };
}

module.exports = { createMoneySandbox, signSandboxEvent };

if (require.main === module) {
  const assert = require('node:assert/strict');
  async function demo() {
    const sandbox = createMoneySandbox();
    const instruction = { id: 'demo-funding', kind: 'FUNDING', amountCents: 100000, currency: 'ZAR' };
    const route = '/v1/movements/submit-or-status';
    const pending = await sandbox.call(route, instruction);
    assert.equal(pending.status, 'PENDING');
    assert.deepEqual(await sandbox.call(route, instruction), pending);
    await assert.rejects(sandbox.call(route, { ...instruction, amountCents: 1 }));
    const funded = sandbox.settle(instruction.id, 'SUCCEEDED');
    assert.deepEqual(await sandbox.call(route, instruction), funded);
    assert.deepEqual(sandbox.settle(instruction.id, 'SUCCEEDED'), funded);
    assert.notEqual(signSandboxEvent(funded, 'local-demo-key').signature, '');
    const withdrawal = { ...instruction, id: 'demo-payout', kind: 'WITHDRAWAL' };
    await sandbox.call(route, withdrawal);
    sandbox.settle(withdrawal.id, 'SUCCEEDED');
    assert.equal(sandbox.settle(withdrawal.id, 'RETURNED').status, 'RETURNED');
    sandbox.ownershipMatch = false;
    assert.equal((await sandbox.call('/v1/beneficiaries/verify', { id: 'demo-bank' })).ownershipMatch, false);
    console.log('Sandbox passed: pending funding, idempotent replay, signed event, payout return and ownership mismatch.');
  }
  demo().catch(error => { console.error(error); process.exitCode = 1; });
}
