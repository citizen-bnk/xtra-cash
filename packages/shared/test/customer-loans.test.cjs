const { test } = require('node:test');
const assert = require('node:assert/strict');
const { describeFundingDestination, describeLoanRequest, personalLoanIntake, effectiveLaunchStatus, LOAN_REQUEST_TABS, XtraClient } = require('../dist');

test('all customer statuses have consistent presentation, with only disbursed at 100%', () => {
  const statuses = ['SUBMITTED','REFERRED','UNDER_REVIEW','ACTION_REQUIRED','OFFERS_AVAILABLE','OFFERED','ACCEPTED','FUNDING_PENDING','DISBURSED','FUNDING_FAILED','DECLINED','CANCELLED'];
  for (const status of statuses) {
    const { progress, message } = describeLoanRequest(status);
    assert.ok(message);
    assert.ok(progress >= 0 && progress <= 100);
    if (status !== 'DISBURSED') assert.ok(progress < 100);
  }
  assert.equal(describeLoanRequest('DISBURSED').progress, 100);
  assert.match(describeLoanRequest('FUNDING_FAILED').message, /did not go through/);
  assert.equal(describeLoanRequest('UNKNOWN').progress, 0);
});

test('new intake is closed for non-live and unverified states', () => {
  assert.equal(personalLoanIntake('LIVE').available, true);
  for (const mode of ['OFF', 'MAINTENANCE', 'HIDDEN', undefined]) {
    assert.equal(personalLoanIntake(mode).available, false);
    assert.ok(personalLoanIntake(mode).message);
  }
});

test('only super admins preview live features and input is not mutated', () => {
  const status = { personalLoans: 'OFF', accountActivity: 'HIDDEN' };
  assert.equal(effectiveLaunchStatus(status, ['CONSUMER']).personalLoans, 'OFF');
  assert.equal(effectiveLaunchStatus(status, ['ADMIN']).personalLoans, 'OFF');
  assert.equal(effectiveLaunchStatus(status, ['SUPER_ADMIN']).personalLoans, 'LIVE');
  assert.equal(status.personalLoans, 'OFF');
  assert.equal(effectiveLaunchStatus(undefined, ['SUPER_ADMIN']), undefined);
});

test('same client works with both the cookie proxy and direct native API', async () => {
  for (const baseUrl of ['/api', 'https://api.example.invalid']) {
    const paths = [];
    const client = new XtraClient({
      baseUrl, tokens: { get: () => null, set: () => undefined },
      fetchImpl: async (url, options) => {
        paths.push([url, options.method]);
        return new Response(JSON.stringify(url.includes('?') ? { items: [], hasNextPage: false } : {}), { status: 200 });
      }
    });
    await client.launchStatus();
    await client.consumer.personalApplication('loan/123');
    for (const tab of LOAN_REQUEST_TABS) await client.consumer.personalApplicationPage(tab.id, 0);
    assert.deepEqual(paths[0], [baseUrl + '/launch-status', 'GET']);
    assert.deepEqual(paths[1], [baseUrl + '/personal-loans/applications/loan%2F123', 'GET']);
    assert.equal(paths.length, 2 + LOAN_REQUEST_TABS.length);
  }
});

test('a bank or unknown funding route never promises wallet credit', () => {
  assert.equal(describeFundingDestination('WALLET_DEPOSIT').wallet, true);
  for (const route of ['DIRECT_BANK', 'PLATFORM_BANK', undefined]) {
    assert.equal(describeFundingDestination(route).wallet, false);
    assert.doesNotMatch(describeFundingDestination(route).title, /wallet/i);
  }
});
