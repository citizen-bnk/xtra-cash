import type { Metadata } from 'next';
import { PolicyPage } from '@/components/PolicyPage';

export const metadata: Metadata = { title: 'Privacy Policy', description: 'How XTRA-CASH handles personal information.' };

export default function PrivacyPage() {
  return <PolicyPage title="Privacy Policy" updated="11 December 2026" intro="This notice describes the personal information XTRA-CASH may handle when you use its apps, websites, lending and payment services. The exact information depends on the service you choose." sections={[
    { title: '1. Who is responsible', body: [
      'XTRA-CASH is responsible for personal information processed through the platform, together with a lender, merchant, employer or service provider where that party decides how information is used for its own service. In those cases, the relevant party may also have its own privacy notice.',
      'For a privacy request or complaint, use Help & Support in the XTRA-CASH app and select Privacy. Include enough detail for us to locate your account; do not send passwords, PINs or full card security codes.',
    ] },
    { title: '2. Information we may collect', body: [
      'Account and profile details such as your name, contact details, identity information, address, employment information and preferences.',
      'Loan and financial information you provide or authorize us to obtain, including applications, lender offers, repayment records, wallet entries, payroll details, bank or income documents and verification outcomes.',
      'Documents, images, signatures, messages, bill scans and receipts you choose to submit. If you use voice or assistant features, the audio or transcript you choose to provide may also be processed to respond or prepare records.',
      'Technical and usage details such as device, security, session, notification and audit information. Precise location is used only for a feature that requests it and where you grant the relevant device permission.',
    ] },
    { title: '3. How information is used', body: [
      'We use information to create and secure accounts, maintain your profile and document vault, process requests, assess and route loan applications, present offers, administer agreements, track repayments, reconcile payments, provide customer support, send service notices and prevent fraud.',
      'Automated tools, including AI, may help extract information from documents, identify missing or inconsistent details, summarize messages and prepare records. A lender or authorized staff member may review information and take actions under the applicable workflow. The use of an automated tool does not itself mean a loan has been approved.',
      'We also use information to maintain records, audit activity, improve platform reliability and meet legal, regulatory, accounting and security obligations.',
    ] },
    { title: '4. When information is shared', body: [
      'For a loan request, relevant information may be shared with the lender or lenders selected or routed to that request under the platform’s current lender-matching policy. We do not make every application visible to every lender by default unless the active routing policy and the notice shown for that application provide for it.',
      'Information may also be shared with service providers that support hosting, identity verification, document processing, email, notifications, payment reconciliation, payroll or customer support. They are expected to handle it for the contracted service and protect it appropriately.',
      'We may disclose information when required by law, to respond to lawful requests, protect users or enforce agreements, or as part of a business reorganization subject to applicable safeguards. We do not sell your personal information as a customer list.',
    ] },
    { title: '5. Document and AI processing', body: [
      'Documents and messages are processed to provide the service you requested. OCR or AI extraction can be incomplete or wrong; check important details and correct discrepancies before relying on them. Documents may be reviewed by authorized people involved in your account, application, verification or support.',
      'We use contracted technology providers where needed to operate these features. Information may be processed in a location outside South Africa where a provider’s infrastructure is located, subject to applicable legal requirements and safeguards.',
    ] },
    { title: '6. Security and retention', body: [
      'We use access controls and security measures intended to protect personal information. No internet service can guarantee absolute security. Tell us promptly through Help & Support if you suspect your account or information has been accessed improperly.',
      'We keep information for as long as needed to operate the service, resolve disputes, maintain transaction and audit records, and meet legal or regulatory retention duties. Retention periods vary by record type and applicable obligations; information is deleted or de-identified when it is no longer required, where permitted.',
    ] },
    { title: '7. Your choices and rights', body: [
      'You can review and update many profile details in the app, manage available notification and privacy settings, and choose whether to use optional features that request permissions such as location, camera or microphone.',
      'Subject to applicable law, you may ask for access to, correction or deletion of personal information, object to or request restriction of certain processing, withdraw consent where processing relies on consent, or raise a complaint with the Information Regulator. We may need to verify your identity and retain some records where the law requires it.',
    ] },
    { title: '8. Changes to this notice', body: [
      'We will update this notice when our services or practices change and display the current version date here. For material changes, we will provide notice through an appropriate channel where required.',
    ] },
  ]} />;
}
