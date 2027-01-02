-- Personal-loan offers use their own allocation and settlement path.
-- Keep fee-commitment and accreditation checks, but do not require a lender
-- to launch a separate BNPL product before activating personal-loan offers.
DROP TRIGGER IF EXISTS lender_welcome_activation_gate ON loan_offers;
DROP FUNCTION IF EXISTS require_welcome_offer();
