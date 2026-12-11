const escapeHtml = (value: string) => value.replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export function notificationEmail({ title, body, cta, url, invoice }: {
  title: string;
  body: string;
  cta: string;
  url: string;
  invoice?: { amount: string; reference: string; bankDetails: string; pending?: { amount: string; reference: string }[] };
}) {
  const website = 'https://xtra-cash.com';
  const items = invoice?.pending ?? [];
  const invoiceText = invoice ? [
    'WALLET DEPOSIT REQUEST · PAYMENT DUE',
    `Amount: ${invoice.amount}`,
    ...(items.length ? items.map(item => `${item.reference}: ${item.amount}`) : [`Payment reference: ${invoice.reference}`]),
    `Deposit account:\n${invoice.bankDetails}`,
    'Status: Pending payment. This amount is not spendable until XTRA-CASH confirms receipt.',
  ].join('\n') : '';
  const itemRows = items.map(item => `<tr><td style="padding:6px 0;font-family:monospace">${escapeHtml(item.reference)}</td><td align="right" style="padding:6px 0;font-weight:bold">${escapeHtml(item.amount)}</td></tr>`).join('');
  const invoiceHtml = invoice ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0;background:#fbf7ff;border:1px solid #e8d9f3;border-radius:12px"><tr><td style="padding:16px 18px"><div style="font-size:11px;font-weight:bold;letter-spacing:.08em;color:#7100ad">WALLET DEPOSIT REQUEST · PAYMENT DUE</div><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:12px;font-size:14px"><tr><td style="padding:6px 0">${items.length ? 'Total pending' : 'Amount to deposit'}</td><td align="right" style="font-weight:bold">${escapeHtml(invoice.amount)}</td></tr>${items.length ? itemRows : `<tr><td style="padding:6px 0">Unique reference</td><td align="right" style="font-family:monospace;font-weight:bold">${escapeHtml(invoice.reference)}</td></tr>`}</table><div style="margin-top:12px;padding-top:12px;border-top:1px solid #e8d9f3;white-space:pre-line;font-size:14px;line-height:1.6">${escapeHtml(invoice.bankDetails)}</div><p style="margin:14px 0 0;color:#8a5100;font-size:12px;line-height:1.5"><strong>Pending payment:</strong> This amount is not spendable until XTRA-CASH confirms receipt. This request is not a payment receipt.</p></td></tr></table>` : '';
  return {
    subject: invoice ? `XTRA-CASH · Wallet deposit invoice ${invoice.reference}` : 'XTRA-CASH · ' + title,
    text: [body, invoiceText, cta + ': ' + url, 'Sign in to securely view your account.', 'The XTRA-CASH team\nPut out the fire.\n' + website].filter(Boolean).join('\n\n'),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f5effa;color:#27123b;font-family:Arial,sans-serif">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e8d9f3;border-radius:16px">
          <tr><td style="padding:22px 24px;background-color:#301044;color:#fff;border-radius:15px 15px 0 0"><img src="${website}/brand/mark.png" width="38" height="38" alt="" style="vertical-align:middle;margin-right:10px"><strong style="font-size:22px;vertical-align:middle">XTRA-<span style="color:#ffbd42">CASH</span></strong></td></tr>
          <tr><td style="padding:24px"><h1 style="font-size:23px;line-height:1.3;margin:0 0 14px">${escapeHtml(title)}</h1><p style="font-size:16px;line-height:1.55;margin:0 0 20px">${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p>${invoiceHtml}<a href="${escapeHtml(url)}" style="display:inline-block;border:1px solid #7100ad;background:#7100ad;color:#fff;border-radius:8px;padding:13px 18px;text-decoration:none;font-weight:bold">${escapeHtml(cta)}</a><p style="font-size:13px;line-height:1.5;color:#5b4769;margin:16px 0 0">Sign in to securely view your account.</p></td></tr>
          <tr><td style="padding:18px 24px;border-top:1px solid #e8d9f3;font-size:14px;line-height:1.55"><strong>The XTRA-CASH team</strong><br>Put out the fire.<br><a href="${website}" style="color:#620095">xtra-cash.com</a></td></tr>
        </table>
      </td></tr></table>
    </body></html>`,
  };
}
