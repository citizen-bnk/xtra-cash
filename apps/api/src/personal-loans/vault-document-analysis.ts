import sharp from 'sharp';
import { PDFDocument } from 'pdf-lib';
import type { VaultDocumentType } from './vault.schema';

type VisionFace = { boundingPoly?: { vertices?: { x?: number; y?: number }[] } };
type VisionPage = { fullTextAnnotation?: { text?: string }; textAnnotations?: { description?: string }[]; faceAnnotations?: VisionFace[]; error?: { message?: string } };
type VisionResponse = { responses?: (VisionPage & { responses?: VisionPage[] })[] };
export type VaultExtraction = { summary: string; fields: Record<string, string | number | null | string[]>; confidenceBps: number; reviewRequired: true; portrait?: { detected: boolean; saved: boolean; verification: 'UNVERIFIED' } };

const DATE = /\b(?:20\d{2}[-/.]\d{1,2}[-/.]\d{1,2}|\d{1,2}[-/.]\d{1,2}[-/.](?:\d{2}|20\d{2})|\d{1,2}\s+(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\s+20\d{2})\b/gi;
function date(value: string) {
  const iso = value.match(/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/);
  if (iso) return iso[1] + '-' + iso[2].padStart(2, '0') + '-' + iso[3].padStart(2, '0');
  const dmy = value.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2}|20\d{2})$/);
  if (dmy) return (dmy[3].length === 2 ? '20' + dmy[3] : dmy[3]) + '-' + dmy[2].padStart(2, '0') + '-' + dmy[1].padStart(2, '0');
  const time = Date.parse(value);
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}
function dates(value: string) { return [...value.matchAll(DATE)].map(m => date(m[0])).filter((d): d is string => !!d); }
function label(text: string, names: string[]) {
  return text.match(new RegExp('(?:' + names.join('|') + ')\\s*[:#-]?\\s*([^\\n|]{2,100})', 'i'))?.[1]?.trim().replace(/\s{2,}/g, ' ') ?? null;
}
function cents(value: string) {
  let cleaned = value.replace(/[R\s]/gi, '').replace(/[^\d,.-]/g, '');
  if (cleaned.includes(',') && /,\d{2}$/.test(cleaned)) cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  else cleaned = cleaned.replace(/,/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) && n >= 0 && n <= 1_000_000_000 ? Math.round(n * 100) : null;
}
function labelledCents(text: string, names: string[]) {
  const match = text.match(new RegExp('(?:' + names.join('|') + ')[^\\nR]{0,24}R?\\s*([\\d][\\d ,.]*(?:[,.]\\d{2})?)', 'i'));
  return match ? cents(match[1]) : null;
}
function identityNumber(text: string) {
  return text.match(/\b\d{13}\b/)?.[0] ?? label(text, ['passport number', 'passport no', 'document number'])?.match(/[A-Z0-9]{6,20}/i)?.[0] ?? null;
}
function totals(text: string) {
  let income = 0, expense = 0, incomeCount = 0, expenseCount = 0; const salaryDates: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    const credit = /\b(?:CR|CREDIT)\b/i.test(line) || /\+\s*R?\s*\d/.test(line);
    const debit = /\b(?:DR|DEBIT)\b/i.test(line) || /-\s*R?\s*\d/.test(line) || /\(\s*R?\s*\d[\d ,.]*\)/.test(line);
    // Ignore opening/closing balances and headings. Only count transaction-like rows with an explicit direction.
    if (!credit && !debit) continue;
    const values = [...line.matchAll(/R?\s*\d[\d ,]*(?:[,.]\d{2})/gi)].map(m => cents(m[0])).filter((n): n is number => n !== null);
    if (!values.length) continue;
    if (credit && !debit) {
      income += values[0]; incomeCount++;
      if (/salary|payroll|wage/i.test(line)) salaryDates.push(...dates(line));
    } else if (debit && !credit) { expense += values[0]; expenseCount++; }
  }
  return { incomeCents: incomeCount ? income : null, expenseCents: expenseCount ? expense : null, incomeCount, expenseCount, salaryDates: [...new Set(salaryDates)].sort() };
}
function extract(type: VaultDocumentType, text: string): Record<string, string | number | null | string[]> {
  const allDates = [...new Set(dates(text))].sort();
  if (type === 'CIPC_REGISTRATION' || type === 'CIPC_DIRECTOR_RECORD') return {
    legalName: label(text, ['enterprise name', 'company name', 'registered name', 'name of company']),
    registrationNumber: text.match(/\b(?:19|20)\d{2}\/\d{6}\/\d{2}\b/)?.[0] ?? label(text, ['registration number', 'enterprise number', 'company registration no']),
    registeredAddress: label(text, ['registered address', 'physical address', 'business address']),
    directors: [...new Set(text.split(/\r?\n/).filter(line => /director|member|shareholder/i.test(line)).map(line => line.trim()).filter(Boolean))].slice(0, 20),
    registrationDate: allDates[0] ?? null,
  };
  if (type === 'NCR_CERTIFICATE') return { registeredName: label(text, ['registered name', 'credit provider name', 'company name']), ncrNumber: label(text, ['ncr registration number', 'registration number', 'ncrcp']), issueDate: allDates[0] ?? null, expiryDate: label(text, ['expiry date', 'valid until']) ? dates(label(text, ['expiry date', 'valid until'])!)[0] ?? null : null };
  if (type === 'TAX_CLEARANCE') return { companyName: label(text, ['taxpayer name', 'company name', 'registered name']), taxReference: label(text, ['tax reference number', 'income tax number', 'tax number']), clearancePin: label(text, ['pin', 'verification pin']), expiryDate: label(text, ['expiry date', 'valid until']) ? dates(label(text, ['expiry date', 'valid until'])!)[0] ?? null : null };
  if (type === 'BANK_CONFIRMATION') return { accountHolder: label(text, ['account holder', 'account name', 'business name']), bankName: label(text, ['bank name', 'financial institution']), accountNumber: label(text, ['account number', 'account no']), branchCode: label(text, ['branch code']), accountType: label(text, ['account type']), confirmationDate: allDates[0] ?? null };
  if (type === 'ID_DOCUMENT' || type === 'DIRECTOR_ID') {
    const id = identityNumber(text);
    const dateField = (keys: string[]) => { const value = label(text, keys); return value ? dates(value)[0] ?? null : null; };
    return { idNumber: id, fullNames: label(text, ['full names', 'given names', 'names', 'name']), surname: label(text, ['surname', 'last name']), dateOfBirth: dateField(['date of birth', 'birth date']), dateIssued: dateField(['date issued', 'date of issue', 'issued on']), expiryDate: dateField(['expiry date', 'expiration date', 'valid until']) };
  }
  if (type === 'FICA_PROOF_OF_ADDRESS') {
    const dateValue = label(text, ['statement date', 'issue date', 'date issued']);
    return { accountHolder: label(text, ['account holder', 'customer name', 'name']), address: label(text, ['service address', 'physical address', 'property address', 'premises']), provider: label(text, ['municipality', 'utility provider', 'supplier', 'provider']), statementDate: dateValue ? dates(dateValue)[0] ?? null : allDates[0] ?? null, accountReference: label(text, ['account number', 'account reference', 'customer number']) };
  }
  if (type === 'BANK_STATEMENT') {
    const period = text.split(/\r?\n/).find(line => /statement period|period covered|from\s+\d.*to/i.test(line)) ?? '';
    const range = [...new Set(dates(period))].sort(), sums = totals(text);
    const account = label(text, ['account number', 'account no', 'account #', 'account']);
    return { statementFrom: range[0] ?? allDates[0] ?? null, statementTo: range[1] ?? allDates[allDates.length - 1] ?? null, accountHolder: label(text, ['account holder', 'account name', 'customer name', 'client name', 'name of account holder']), accountNumber: account?.trim() ?? null, closingBalanceCents: labelledCents(text, ['closing balance', 'balance at end', 'end balance']), salaryDates: sums.salaryDates, totalIncomeCents: sums.incomeCents, totalExpensesCents: sums.expenseCents, incomeTransactionCount: sums.incomeCount, expenseTransactionCount: sums.expenseCount };
  }
  if (type === 'PROOF_OF_INCOME') {
    const dateField = (keys: string[]) => { const value = label(text, keys); return value ? dates(value)[0] ?? null : null; };
    return { employeeName: label(text, ['employee name', 'employee', 'name']), employer: label(text, ['employer', 'company name', 'company']), payPeriod: label(text, ['pay period', 'period ending']), salaryDate: dateField(['pay date', 'payment date', 'salary date']), grossIncomeCents: labelledCents(text, ['gross pay', 'gross income', 'total earnings']), netIncomeCents: labelledCents(text, ['net pay', 'net salary', 'take home pay', 'net income']), deductionsCents: labelledCents(text, ['total deductions', 'deductions']) };
  }
  const dateValue = label(text, ['statement date', 'issue date', 'date issued']);
  return { accountHolder: label(text, ['account holder', 'customer name', 'name']), address: label(text, ['service address', 'physical address', 'property address', 'premises']), provider: label(text, ['municipality', 'utility provider', 'supplier', 'provider']), statementDate: dateValue ? dates(dateValue)[0] ?? null : allDates[0] ?? null, accountReference: label(text, ['account number', 'account reference', 'customer number']) };
}
function summary(type: VaultDocumentType, fields: Record<string, string | number | null | string[]>) {
  const money = (v: unknown) => typeof v === 'number' ? 'R' + (v / 100).toFixed(2) : 'not identified';
  const value = (key: string, fallback: string) => typeof fields[key] === 'string' && fields[key] ? String(fields[key]) : fallback;
  if (type === 'CIPC_REGISTRATION' || type === 'CIPC_DIRECTOR_RECORD') return `${value('legalName', 'Company name not identified')} · registration ${value('registrationNumber', 'number not identified')} · address ${value('registeredAddress', 'not identified')}. ${Array.isArray(fields.directors) && fields.directors.length ? fields.directors.length + ' director/member lines detected' : 'Directors not identified'}. Confirm names and registration details against the original.`;
  if (type === 'NCR_CERTIFICATE') return `${value('registeredName', 'Provider name not identified')} · NCR number ${value('ncrNumber', 'not identified')} · issued ${value('issueDate', 'date not identified')} · expires ${value('expiryDate', 'not identified')}. Confirm against the original certificate.`;
  if (type === 'TAX_CLEARANCE') return `${value('companyName', 'Company not identified')} · tax reference ${value('taxReference', 'not identified')} · expires ${value('expiryDate', 'not identified')}. Sensitive PIN is available only in the extracted fields; confirm before use.`;
  if (type === 'BANK_CONFIRMATION') { const account = value('accountNumber', 'not identified'); return `${value('accountHolder', 'Account holder not identified')} · ${value('bankName', 'bank not identified')} · account ending ${account === 'not identified' ? account : account.replace(/\D/g, '').slice(-4)} · branch ${value('branchCode', 'not identified')}. Confirm account ownership before use.`; }
  if (type === 'BANK_STATEMENT') {
    const range = fields.statementFrom && fields.statementTo ? fields.statementFrom + ' to ' + fields.statementTo : 'dates need review';
    const holder = typeof fields.accountHolder === 'string' ? fields.accountHolder : 'account holder not identified';
    const account = typeof fields.accountNumber === 'string' && fields.accountNumber ? 'account ending ' + fields.accountNumber.replace(/\D/g, '').slice(-4) : 'account number not identified';
    const salary = Array.isArray(fields.salaryDates) && fields.salaryDates.length ? fields.salaryDates.join(', ') : 'not identified';
    const pages = typeof fields.pagesAnalyzed === 'number' ? ' ' + fields.pagesAnalyzed + ' pages scanned.' : '';
    return 'Statement ' + range + ' for ' + holder + ' (' + account + '). Closing balance ' + money(fields.closingBalanceCents) + '. Identified income ' + money(fields.totalIncomeCents) + ' across ' + (fields.incomeTransactionCount ?? 0) + ' credits and expenses ' + money(fields.totalExpensesCents) + ' across ' + (fields.expenseTransactionCount ?? 0) + ' debits. Salary dates: ' + salary + '.' + pages + ' Automatically extracted; confirm before use.';
  }
  if (type === 'ID_DOCUMENT' || type === 'DIRECTOR_ID') {
    const id = value('idNumber', 'number not identified');
    const maskedId = id === 'number not identified' ? id : '••••••••' + id.slice(-4);
    return `${value('fullNames', 'Name not identified')} ${value('surname', '')}. ID/passport ${maskedId}; date of birth ${value('dateOfBirth', 'not identified')}; issued ${value('dateIssued', 'date not identified')}; expires ${value('expiryDate', 'not stated')}. Automatically extracted; any ID portrait remains unverified.`;
  }
  if (type === 'PROOF_OF_INCOME') return `${value('employeeName', 'Employee not identified')} at ${value('employer', 'employer not identified')}; pay period ${value('payPeriod', 'not identified')}; salary date ${value('salaryDate', 'not identified')}. Gross ${money(fields.grossIncomeCents)}, net ${money(fields.netIncomeCents)}, deductions ${money(fields.deductionsCents)}. Automatically extracted; compare with bank deposits.`;
  const reference = value('accountReference', 'not identified');
  const maskedReference = reference === 'not identified' ? reference : '••••' + reference.slice(-4);
  return `${value('accountHolder', 'Account holder not identified')} · ${value('provider', 'provider not identified')} · address ${value('address', 'not identified')}; document date ${value('statementDate', 'not identified')}; reference ${maskedReference}. Automatically extracted; confirm it matches your profile.`;
}
type VisionCredential = { kind: 'apiKey' | 'bearer'; value: string };
async function vision(credential: VisionCredential, endpoint: 'images:annotate' | 'files:annotate', input: Record<string, unknown>) {
  const url = 'https://vision.googleapis.com/v1/' + endpoint + (credential.kind === 'apiKey' ? '?key=' + encodeURIComponent(credential.value) : '');
  const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...(credential.kind === 'bearer' ? { authorization: 'Bearer ' + credential.value } : {}) }, body: JSON.stringify({ requests: [input] }), signal: AbortSignal.timeout(25000) });
  if (!response.ok) throw new Error('VISION_HTTP_' + response.status);
  return response.json() as Promise<VisionResponse>;
}
async function pdfChunks(buffer: Buffer) {
  let source: PDFDocument;
  try { source = await PDFDocument.load(buffer); }
  catch { throw new Error('PDF_INVALID'); }
  const total = source.getPageCount();
  if (!total || total > 15) throw new Error('PDF_PAGE_LIMIT');
  const chunks: Buffer[] = [], pageCounts: number[] = [];
  for (let start = 0; start < total; start += 5) {
    const part = await PDFDocument.create();
    const count = Math.min(5, total - start);
    const pages = await part.copyPages(source, Array.from({ length: count }, (_, index) => start + index));
    pages.forEach(page => part.addPage(page));
    chunks.push(Buffer.from(await part.save()));
    pageCounts.push(count);
  }
  return { chunks, pageCounts, totalPages: total };
}
export function documentAnalysisFailureNote(error: unknown) {
  const code = error instanceof Error ? error.message : '';
  if (code === 'PDF_PAGE_LIMIT') return 'This PDF is longer than 15 pages. Split it into shorter files and upload the parts.';
  if (code === 'PDF_INVALID') return 'This PDF is damaged or password-protected. Export an unlocked copy and upload it again.';
  if (code === 'IMAGE_INVALID') return 'This photo could not be opened. Upload a clear JPG or PNG image.';
  if (code === 'DOCUMENT_TEXT_NOT_FOUND') return 'No readable text was found. Upload a sharper scan with all text visible.';
  if (code === 'VISION_HTTP_400') return 'This file format could not be processed. Save it as a standard PDF, JPG or PNG and upload it again.';
  if (code === 'VISION_HTTP_403') return 'Document processing is temporarily unavailable. Your file is stored safely and will be retried.';
  if (code === 'VISION_HTTP_429' || /^VISION_HTTP_5\d\d$/.test(code) || code === 'ANALYSIS_TIMEOUT') return 'Document processing is busy. Your file is stored safely and will be retried automatically.';
  return 'We could not finish reading this file. It is stored safely; upload a clear, unlocked PDF or photo if it still needs review.';
}
export async function analyzeVaultDocument(credential: VisionCredential, type: VaultDocumentType, mime: string, buffer: Buffer) {
  const features = [{ type: 'DOCUMENT_TEXT_DETECTION', maxResults: 1 }, ...(['ID_DOCUMENT','DIRECTOR_ID'].includes(type) && mime.startsWith('image/') ? [{ type: 'FACE_DETECTION', maxResults: 5 }] : [])];
  const inputChunks = mime === 'application/pdf' ? await pdfChunks(buffer) : { chunks: [buffer], pageCounts: [1], totalPages: 1 };
  let imageForOcr = buffer;
  if (mime.startsWith('image/')) {
    try { imageForOcr = await sharp(buffer, { failOn: 'none' }).rotate().resize({ width: 3000, height: 4000, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 90, mozjpeg: true }).toBuffer(); }
    catch { throw new Error('IMAGE_INVALID'); }
    inputChunks.chunks[0] = imageForOcr;
  }
  const pages: VisionPage[] = [];
  // Vision's synchronous PDF endpoint reads up to five pages per request. Split larger
  // statements into bounded pieces so totals cover the whole file, not just its first pages.
  for (let offset = 0; offset < inputChunks.chunks.length; offset += 3) {
    const responses = await Promise.all(inputChunks.chunks.slice(offset, offset + 3).map((content, index) => vision(credential,
      mime === 'application/pdf' ? 'files:annotate' : 'images:annotate', mime === 'application/pdf'
        ? { inputConfig: { mimeType: mime, content: content.toString('base64') }, features, pages: Array.from({ length: inputChunks.pageCounts[offset + index] ?? 1 }, (_, i) => i + 1) }
        : { image: { content: content.toString('base64') }, features })));
    for (const response of responses) {
      const result = response.responses?.[0];
      if (!result || result.error?.message) throw new Error('VISION_EMPTY_RESULT');
      pages.push(...(result.responses ?? [result]));
    }
  }
  const text = pages.map(page => page.fullTextAnnotation?.text ?? page.textAnnotations?.[0]?.description ?? '').join('\n').slice(0, 100_000);
  if (!text.trim()) throw new Error('DOCUMENT_TEXT_NOT_FOUND');
  const fields = extract(type, text);
  if (mime === 'application/pdf') { fields.documentPages = inputChunks.totalPages; fields.pagesAnalyzed = inputChunks.totalPages; }
  const present = Object.values(fields).filter(value => value !== null && value !== '' && !(Array.isArray(value) && !value.length)).length;
  const confidenceBps = Math.min(9000, Math.round(present / Math.max(1, Object.keys(fields).length) * 9000));
  let portrait: VaultExtraction['portrait']; let portraitJpeg: Buffer | null = null;
  if ((type === 'ID_DOCUMENT' || type === 'DIRECTOR_ID') && mime.startsWith('image/')) {
    const faces = pages.flatMap(page => page.faceAnnotations ?? []);
    portrait = { detected: faces.length > 0, saved: false, verification: 'UNVERIFIED' };
    if (faces.length === 1 && faces[0].boundingPoly?.vertices?.length) try {
      const image = sharp(imageForOcr, { failOn: 'none' }), meta = await image.metadata();
      if (meta.width && meta.height) {
        const vertices = faces[0].boundingPoly!.vertices!;
        const xs = vertices.map(v => Math.max(0, Math.min(meta.width!, v.x ?? 0))), ys = vertices.map(v => Math.max(0, Math.min(meta.height!, v.y ?? 0)));
        const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
        const side = Math.max(1, Math.min(meta.width, meta.height, Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 2.4));
        const left = Math.max(0, Math.min(meta.width - side, Math.round(cx - side / 2))), top = Math.max(0, Math.min(meta.height - side, Math.round(cy - side / 2)));
        portraitJpeg = await image.extract({ left, top, width: Math.round(side), height: Math.round(side) }).resize(512, 512, { fit: 'cover' }).jpeg({ quality: 82, mozjpeg: true }).toBuffer();
        portrait.saved = true;
      }
    } catch { /* Unsupported image details do not invalidate OCR fields. */ }
  }
  return { extraction: { summary: summary(type, fields), fields, confidenceBps, reviewRequired: true as const, ...(portrait ? { portrait } : {}) }, portraitJpeg };
}
