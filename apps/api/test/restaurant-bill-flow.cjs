// Isolated database test: two diners claim distinct items, pay once from wallets, and receive receipts.
require('reflect-metadata');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { randomUUID } = require('node:crypto');
const { PGlite } = require('@electric-sql/pglite');
const { splitCharge } = require('@xtra/shared');
const { MerchantClaimService } = require('../dist/restaurant/merchant-claim');
const { secretHash } = require('../dist/auth/identity-crypto');
const { RestaurantService } = require('../dist/restaurant/restaurant.service');
const { RestaurantPayoutService } = require('../dist/restaurant/restaurant-payout.service');

async function main() {
  process.env.RESTAURANT_WALLET_PAYMENTS_ENABLED = 'true';
  const pg = new PGlite();
  try {
    await pg.exec("CREATE TYPE role AS ENUM ('CONSUMER'); CREATE TABLE users(id text PRIMARY KEY,email text,first_name text,last_name text,roles role[],referral_code text,status text NOT NULL DEFAULT 'ACTIVE',wallet_balance_cents integer NOT NULL DEFAULT 0); CREATE TABLE stored_files(key text PRIMARY KEY,original_name text,size_bytes integer,content bytea); CREATE TABLE ledger_journals(id text PRIMARY KEY,type text,ref_type text,ref_id text,memo text); CREATE TABLE ledger_entries(id text PRIMARY KEY,journal_id text REFERENCES ledger_journals(id),account text,amount_cents integer);");
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0021_restaurant_bills.sql'), 'utf8'));
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0022_restaurant_payouts.sql'), 'utf8'));
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0023_restaurant_staff_tips.sql'), 'utf8'));
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0034_restaurant_split_charges.sql'), 'utf8'));
    assert.deepEqual(splitCharge([1000, 1000, 1000], 2), [1, 1, 0]);
    for (const [id, name] of [['diner-a', 'Amina'], ['diner-b', 'Busi'], ['waiter', 'Lebo']])
      await pg.query("INSERT INTO users(id,email,first_name,last_name,roles,referral_code) VALUES($1,$2,$3,'Diner',ARRAY['CONSUMER']::role[],$4)", [id, `${id}@example.test`, name, id]);
    const merchantId = randomUUID(), code = 'A1'.repeat(18), printed = 'TBL123';
    await pg.query("INSERT INTO restaurant_merchants(id,qr_code,display_code,trading_name,status,settlement_reference,bank_account_mask,bank_recipient_token,portal_user_id) VALUES($1,$2,$3,'Table Cafe','ACTIVE','pilot-settlement-1','Bank ····1234','recipient-1','diner-a')", [merchantId, code, printed]);
    const pool = { query: (...args) => pg.query(...args), connect: async () => ({ query: (...args) => pg.query(...args), release() {} }) };
    const storage = { put: async (buffer, originalname) => { const key = `${randomUUID()}.jpg`; await pg.query('INSERT INTO stored_files(key,original_name,size_bytes,content) VALUES($1,$2,$3,$4)', [key, originalname, buffer.length, buffer]); return key; }, get: async (key) => Buffer.from((await pg.query('SELECT content FROM stored_files WHERE key=$1', [key])).rows[0].content) };
    const collected=[];
    const service = new RestaurantService(pool, storage, { collectWalletArrearsOnCredit: async id => { collected.push(id); } });
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0026_waterfall_test_restaurants.sql'), 'utf8'));
    for (const code of ['123ABC', '234BCD', '345CDE', '456DEF']) {
      assert.match((await service.resolveMerchant(code)).tradingName, /Mall of Africa · TEST$/);
    }
    const training = await service.create('diner-a', {
      merchant: 'Training receipt', merchantCode: '123ABC', reference: 'TRAINING-1',
      totalCents: 10000, items: [{ label: 'Training item', cents: 10000 }],
    });
    assert.equal(training.canPayFromWallet, false);
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0043_restaurant_onboarding_contact.sql'), 'utf8'));
    const payouts = new RestaurantPayoutService(pool);
    await assert.rejects(
      payouts.configureMerchant('8466a511-32ab-4f49-8d22-001900001001', { status: 'ACTIVE' }),
      /Training restaurants/,
    );
    const pending = await payouts.createMerchant({ tradingName: 'Pending owner', portalEmail: 'unregistered@example.test' });
    assert.equal(pending.needsRegistration, true);
    await assert.rejects(payouts.configureMerchant(pending.id, { status: 'ACTIVE', qrChecked: true }), /Verify the restaurant contact/);
    const draft = await payouts.createMerchant({ tradingName: 'Onboarding example', portalEmail: 'diner-a@example.test' });
    assert.equal((await service.resolveMerchant(draft.displayCode)).previewOnly, true);
    await assert.rejects(service.create('diner-a', {
      merchant: 'Onboarding example', merchantCode: draft.displayCode, reference: 'DRAFT-1',
      totalCents: 10000, items: [{ label: 'Training item', cents: 10000 }],
    }), /not active/);
    const settings = { status: 'ACTIVE', settlementReference: 'launch-check', bankAccountMask: 'Bank 1234', bankRecipientToken: 'recipient-test' };
    await assert.rejects(payouts.configureMerchant(draft.id, settings), /Scan the printed QR/);
    await payouts.configureMerchant(draft.id, { ...settings, qrChecked: true });
    assert.equal((await service.resolveMerchant(draft.displayCode)).previewOnly, false);
    await payouts.linkStaff('diner-a', merchantId, 'waiter@example.test');
    await payouts.setTips('diner-a', merchantId, true);
    const shift = await payouts.startShift('waiter');
    await assert.rejects(service.create('diner-a', { merchant: 'Unknown Cafe', reference: 'T-9', totalCents: 10000, items: [{ label: 'Tea', cents: 10000 }] }), /restaurant code/);
    assert.equal((await service.resolveMerchant(printed)).tradingName, 'Table Cafe');
    const created = await service.create('diner-a', { merchant: 'Ignored OCR name', merchantCode: printed, employeeCode: shift.employee_code, reference: 'T-8', totalCents: 30000, taxCents: 2500, taxIncluded: true, billTipCents: 3000, items: [{ label: 'Soup', cents: 9000 }, { label: 'Pizza', cents: 18000 }] });
    assert.equal(created.canPayFromWallet, true);
    await assert.rejects(service.create('diner-b', { merchant: 'Table Cafe', merchantCode: code, reference: 'T-8', totalCents: 30000, items: [{ label: 'Soup', cents: 10000 }, { label: 'Pizza', cents: 20000 }] }), /already has a shared table/);
    const soup = created.items.find(item => item.label === 'Soup'), pizza = created.items.find(item => item.label === 'Pizza');
    assert.deepEqual([soup.amount_cents, soup.tax_cents, soup.bill_tip_cents], [10000, 833, 1000]);
    assert.deepEqual([pizza.amount_cents, pizza.tax_cents, pizza.bill_tip_cents], [20000, 1667, 2000]);
    const exclusive = await service.create('diner-a', {
      merchant: 'Table Cafe', merchantCode: code, reference: 'T-VAT', totalCents: 12100,
      taxCents: 1100, billTipCents: 1000, items: [{ label: 'A', cents: 4000 }, { label: 'B', cents: 6000 }],
    });
    assert.deepEqual(exclusive.items.map(item => item.amount_cents), [4840, 7260]);
    await service.claim(created.shareToken, 'diner-a', [soup.id]);
    await assert.rejects(service.claim(created.shareToken, 'diner-b', [soup.id]), /claimed/);
    await service.claim(created.shareToken, 'diner-b', [pizza.id]);
    await assert.rejects(service.payFromWallet(created.shareToken, 'diner-a', 'pay-diner-a-1'), /Not enough money/);
    await pg.query('UPDATE users SET wallet_balance_cents=$1 WHERE id=$2', [11000, 'diner-a']);
    await pg.query('UPDATE users SET wallet_balance_cents=$1 WHERE id=$2', [20000, 'diner-b']);
    await pg.query("UPDATE users SET status='SUSPENDED' WHERE id='diner-a'");
    assert.equal((await service.view(created.shareToken)).canPayFromWallet, false);
    await assert.rejects(service.payFromWallet(created.shareToken, 'diner-b', 'pay-diner-b-1'), /restaurant is not ready/);
    await pg.query("UPDATE users SET status='ACTIVE' WHERE id='diner-a'");
    await pg.query("UPDATE users SET status='SUSPENDED' WHERE id='diner-b'");
    await assert.rejects(service.payFromWallet(created.shareToken, 'diner-b', 'pay-diner-b-1'), /wallet is unavailable/);
    await pg.query("UPDATE users SET status='ACTIVE' WHERE id='diner-b'");
    await service.attachOriginal(created.shareToken, 'diner-a', { buffer: Buffer.from('image'), originalname: 'bill.jpg', mimetype: 'image/jpeg', size: 5 });
    const first = await service.payFromWallet(created.shareToken, 'diner-a', 'pay-diner-a-1', 1000);
    assert.deepEqual(collected,['waiter']);
    assert.equal(first.items.filter(i => i.status === 'PAID').length, 1);
    await service.payFromWallet(created.shareToken, 'diner-a', 'pay-diner-a-1');
    assert.equal((await pg.query('SELECT wallet_balance_cents FROM users WHERE id=$1', ['waiter'])).rows[0].wallet_balance_cents, 1000);
    assert.equal((await pg.query('SELECT count(*)::int AS n FROM restaurant_tips')).rows[0].n, 1);
    const second = await service.payFromWallet(created.shareToken, 'diner-b', 'pay-diner-b-1');
    assert.equal(second.status, 'FUNDED');
    assert.equal(second.items.filter(i => i.status === 'PAID').length, 2);
    const balances = await pg.query('SELECT id,wallet_balance_cents FROM users WHERE id IN ($1,$2)', ['diner-a', 'diner-b']);
    assert.ok(balances.rows.every(row => row.wallet_balance_cents === 0));
    const journals = await pg.query("SELECT journal_id,sum(amount_cents)::int AS sum FROM ledger_entries GROUP BY journal_id");
    assert.equal(journals.rows.length, 2);
    assert.ok(journals.rows.every(row => row.sum === 0));
    const [receipt] = await service.receipts('diner-a');
    assert.equal(receipt.total_cents, 11000);
    assert.equal(receipt.digitized_json.taxCents, 833);
    assert.equal(receipt.digitized_json.billTipCents, 1000);
    assert.equal(receipt.digitized_json.tipCents, 1000);
    assert.equal((await service.receipts('diner-b')).length, 1);
    assert.equal((await service.notifications('diner-a')).length, 1);
    assert.equal((await service.notifications('diner-b')).length, 1);
    const before = await payouts.dashboard('diner-a', ['CONSUMER']);
    assert.equal(Number(before.totals.available_cents), 30000);
    await assert.rejects(payouts.setPayoutMode('diner-b', merchantId, 'DAILY'), /Only the active restaurant account/);
    assert.equal((await payouts.setPayoutMode('diner-a', merchantId, 'DAILY')).payoutMode, 'DAILY');
    await assert.rejects(payouts.requestPayout('diner-b', ['CONSUMER'], merchantId), /Forbidden/);
    const payout = await payouts.requestPayout('diner-a', ['CONSUMER'], merchantId);
    assert.equal(payout.amountCents, 30000);
    await assert.rejects(payouts.requestPayout('diner-a', ['CONSUMER'], merchantId), /No paid transactions/);
    assert.equal(Number((await payouts.dashboard('diner-a', ['CONSUMER'])).totals.available_cents), 0);
    await payouts.recordBankOutcome(payout.id, true, 'BANKREF123');
    assert.deepEqual(await payouts.recordBankOutcome(payout.id, true, 'bankref123'), { status: 'PAID' });
    assert.equal((await service.view(created.shareToken)).status, 'SETTLED');
    assert.equal((await service.notifications('diner-a')).length, 2);
    const payoutLedger = await pg.query("SELECT sum(amount_cents)::int AS total FROM ledger_entries WHERE account=$1", [`merchant_payable:${merchantId}`]);
    assert.equal(payoutLedger.rows[0].total, 0);
    process.env.IDENTITY_ENCRYPTION_KEY = 'isolated-merchant-claim-test-key-123';
    await pg.exec(fs.readFileSync(path.join(__dirname, '../drizzle/0044_merchant_wallet_claims.sql'), 'utf8'));
    await pg.exec("CREATE TABLE login_identities(user_id text, provider text, subject text)");
    const claims = new MerchantClaimService(pool,{collectWalletArrearsOnCredit:async id=>{collected.push(id);}});
    await pg.query("UPDATE users SET wallet_balance_cents=8000 WHERE id='diner-a'");
    const request = { channel: 'mobile', recipient: '0820000021', amountCents: 3500, requestId: randomUUID() };
    for (const key of ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE', 'WHATSAPP_API_VERSION']) delete process.env[key];
    await assert.rejects(claims.hold('diner-a', request), /Mobile verification is unavailable/);
    for (const key of ['WHATSAPP_ACCESS_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_OTP_TEMPLATE', 'WHATSAPP_API_VERSION']) process.env[key] = 'test';
    const held = await claims.hold('diner-a', request);
    const [, token] = new URL(held.claimUrl).hash.slice(1).split('.');
    assert.equal((await claims.hold('diner-a', request)).id, held.id);
    await assert.rejects(claims.resolve('diner-b', held.id, '0'.repeat(64)), /Payment not found/);
    await assert.rejects(claims.resolve('diner-b', held.id, token), /verify the recipient/);
    await pg.exec("INSERT INTO login_identities VALUES('diner-b','whatsapp','+27820000021')");
    assert.equal((await claims.resolve('diner-b', held.id, token)).status, 'CLAIMED');
    assert.equal((await claims.resolve('diner-b', held.id, token)).status, 'CLAIMED');
    await assert.rejects(claims.resolve('diner-a', held.id), /already closed/);
    const cancelled = await claims.hold('diner-a', { ...request, requestId: randomUUID() });
    assert.equal((await claims.resolve('diner-a', cancelled.id)).status, 'CANCELLED');
    assert.equal((await claims.resolve('diner-a', cancelled.id)).status, 'CANCELLED');
    process.env.RESEND_API_KEY = 'test';
    process.env.NOTIFICATION_FROM_EMAIL = 'sender@example.test';
    const originalFetch = global.fetch;
    global.fetch = async (url, init) => {
      assert.equal(url, 'https://api.resend.com/emails');
      assert.deepEqual(JSON.parse(init.body).to, ['new-merchant@example.test']);
      return { ok: true };
    };
    let email;
    try {
      email = await claims.hold('diner-a', { ...request, channel: 'email', recipient: 'new-merchant@example.test', amountCents: 1000, requestId: randomUUID() });
    } finally { global.fetch = originalFetch; }
    assert.equal(email.emailSent, true);
    const emailToken = secretHash('merchant-claim:' + email.id);
    await assert.rejects(claims.resolve('diner-b', email.id, emailToken), /recipient email/);
    await pg.exec("INSERT INTO users(id,email) VALUES('new-merchant','new-merchant@example.test')");
    assert.equal((await claims.resolve('new-merchant', email.id, emailToken)).status, 'CLAIMED');
    assert.deepEqual((await pg.query("SELECT wallet_balance_cents FROM users WHERE id IN ('diner-a','diner-b','new-merchant') ORDER BY id")).rows.map(r => r.wallet_balance_cents), [3500,3500,1000]);
    assert.equal((await pg.query("SELECT count(*)::int AS n FROM (SELECT journal_id FROM ledger_entries GROUP BY journal_id HAVING sum(amount_cents) <> 0) unbalanced")).rows[0].n, 0);
    console.log('Restaurant bill wallet flow passed.');
  } finally { await pg.close(); }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
