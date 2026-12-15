// Synthetic lender fixtures for tests of downstream workflows. Public signup
// cannot create lenders; invitation onboarding is tested separately.
async function createLenderFixture(db, schema, auth, email, phone, name) {
  const [user] = await db.insert(schema.users).values({ email, phone, firstName: 'Test', lastName: 'Lender',
    roles: ['LENDER'], referralCode: 'TEST' + require('node:crypto').randomUUID().slice(0, 12) }).returning();
  const [org] = await db.insert(schema.lenderOrgs).values({ ownerUserId: user.id, name, contactEmail: email, contactPhone: phone }).returning();
  // Downstream legacy-product tests do not exercise the Welcome BNPL gate.
  await db.execute(require('drizzle-orm').sql`UPDATE lender_orgs SET fee_commitment_required=false WHERE id=${org.id}`);
  return { user, ...(await auth.issueTokens(user)) };
}
module.exports = { createLenderFixture };
