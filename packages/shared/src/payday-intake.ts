export const PAYDAY_QUESTIONS = {
  legalName: { label: 'Legal business name', prompt: 'What is the registered legal name of your business?', limit: 200 },
  registrationNumber: { label: 'Company registration', prompt: 'What is your company registration number?', limit: 40 },
  contactName: { label: 'Contact name and role', prompt: 'Who should we work with at your company, and what is their role?', limit: 100 },
  contactChannel: { label: 'Work email or phone', prompt: 'What work email address or phone number should we use for follow-up?', limit: 120 },
  address: { label: 'Business address', prompt: 'What is the business address for this discussion?', limit: 200 },
  headcount: { label: 'Total headcount', prompt: 'How many staff does your business have in total? Enter a whole number.', limit: 7 },
  payrollSetup: { label: 'Payroll setup', prompt: 'How do you currently run payroll? Share only the system and process.', limit: 500 },
  decisionProcess: { label: 'Decision process', prompt: 'Who needs to review a proposal and what is the next decision?', limit: 500 },
  followUpAt: { label: 'Follow-up date', prompt: 'What date would suit your next conversation with XTRA-CASH?', limit: 10 },
} as const;

export type PaydayQuestion = keyof typeof PAYDAY_QUESTIONS;
export type PaydayAnswers = Partial<Record<PaydayQuestion, string>>;
export type PaydayIntake = {
  id: string;
  business_label: string;
  employer_id: string | null;
  questions: PaydayQuestion[];
  answers: PaydayAnswers | null;
  created_at: string;
  expires_at: string;
  submitted_at: string | null;
  revoked_at: string | null;
};
