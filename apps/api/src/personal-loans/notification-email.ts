const escapeHtml = (value: string) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;');

export function notificationEmail({ title, body, cta, url }: {
  title: string;
  body: string;
  cta: string;
  url: string;
}) {
  const website = 'https://xtra-cash.com';
  return {
    subject: 'XTRA-CASH · ' + title,
    text: [body, cta + ': ' + url, 'Sign in to securely view your account.', 'The XTRA-CASH team\nPut out the fire.\n' + website].join('\n\n'),
    html: `<!doctype html><html lang="en"><body style="margin:0;background:#f5effa;color:#27123b;font-family:Arial,sans-serif">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 12px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border:1px solid #e8d9f3;border-radius:16px">
          <tr><td style="padding:22px 24px;background-color:#301044;color:#fff;border-radius:15px 15px 0 0">
            <img src="${website}/brand/mark.png" width="38" height="38" alt="" style="vertical-align:middle;margin-right:10px">
            <strong style="font-size:22px;vertical-align:middle">XTRA-<span style="color:#ffbd42">CASH</span></strong>
          </td></tr>
          <tr><td style="padding:24px">
            <h1 style="font-size:23px;line-height:1.3;margin:0 0 14px">${escapeHtml(title)}</h1>
            <p style="font-size:16px;line-height:1.55;margin:0 0 20px">${escapeHtml(body).replace(/\r?\n/g, '<br>')}</p>
            <a href="${escapeHtml(url)}" style="display:inline-block;border:1px solid #7100ad;background:#7100ad;color:#fff;border-radius:8px;padding:13px 18px;text-decoration:none;font-weight:bold">${escapeHtml(cta)}</a>
            <p style="font-size:13px;line-height:1.5;color:#5b4769;margin:16px 0 0">Sign in to securely view your account.</p>
          </td></tr>
          <tr><td style="padding:18px 24px;border-top:1px solid #e8d9f3;font-size:14px;line-height:1.55">
            <strong>The XTRA-CASH team</strong><br>Put out the fire.<br><a href="${website}" style="color:#620095">xtra-cash.com</a>
          </td></tr>
        </table>
      </td></tr></table>
    </body></html>`,
  };
}
