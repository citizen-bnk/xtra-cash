# Agreement signing and placement design

## Document setup

An agreement version contains immutable content, its digest, parties and a signing plan. The plan contains a list of signatories, ordered signing groups and placement fields. An authorised preparer selects existing account holders or invites a new signatory to verify their identity. A name or email alone does not grant authority to sign for a company.

## Signatory record

- Full legal names, title (Mr, Ms, Dr or preferred title), job position, organisation and signing capacity.
- Verified email and linked user ID, authority reference, signing order and required/optional status.
- Signature image, initials text or separately drawn initials, and the exact document version authorised.
- Whether to initial each page, selected pages or neither.
- Notification preferences for the signing invitation, reminders, other signers' completion and the final document. Security-critical requests remain visible in the platform.
- Owner choice to sign manually using a drawn, uploaded or saved signature, or authorise application to a specific reviewed version on request. Never apply a standing signature to unseen or changed terms.

## Placement fields

The preparer adds signature, initials, name, position and date fields in a page preview. Store each field with signatory ID, type, page number or all-pages selector, normalised x/y coordinates, width and height, required flag and placement version. Validate bounds and collisions before sending. Provide keyboard positioning and a list alternative to dragging. Lock placements with the content digest when issued. Initials on each page refer to the final rendered page count.

## Lifecycle

1. Draft and preview the document and signatory placement map.
2. Check authority, signatory identity, ordering, required fields and document version.
3. Issue a secure authenticated review link to the next signer. Links are invitations and do not themselves grant signing authority.
4. The signer reviews the exact document, confirms capacity and consent, then draws, uploads or selects a saved signature and initials.
5. Record the signer, consent version, timestamp, authentication evidence, digest and applied fields. Notify the next signer and opted-in parties.
6. On completion, generate a shareable PDF with recorded marks in the designated positions. Retain the original and the signing evidence. Record every download and share.
7. Withdraw a platform version with a reason and preserve the audit trail. Any revised terms or placement map require a new version and fresh consent. Withdrawal does not itself terminate a legal contract.

## Back-office controls

Use one row per agreement with an action menu for details, request or resend signature, download, view activity and withdraw. Show each signer's state and outstanding fields on demand. Limit actions by role. Show a reason when a request is blocked by expired authority, a changed version, an unverified email or an earlier signing group.

## Implementation boundaries

The current agency workflow supports two named representatives, version-bound signing, saved/drawn/uploaded images and time-limited pre-authorisation. Personal loan agreements use separate lender and borrower signatures for newly issued offers. A general drag-and-drop placement editor, arbitrary additional signatories and per-page initials are proposed extensions. They require a versioned signing-plan store, immutable per-signer evidence, PDF page rendering and placement validation, and tests for parallel and sequential signing before activation.
