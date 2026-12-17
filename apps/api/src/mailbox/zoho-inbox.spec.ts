import { headers, plainBody } from './zoho-inbox';

describe('Zoho message display',()=>{
  it('decodes folded and encoded subjects',()=>{
    expect(headers('Subject: =?UTF-8?B?SGVsbG8=?=\r\nFrom: Test\r\n <test@example.com>').subject).toBe('Hello');
    expect(headers('From: Test\r\n <test@example.com>').from).toBe('Test <test@example.com>');
  });
  it('reads text and excludes attachments',()=>{
    const raw='Content-Type: multipart/mixed; boundary="abc"\r\n\r\n--abc\r\nContent-Type: text/plain\r\n\r\nHello\r\n--abc\r\nContent-Type: text/plain\r\nContent-Disposition: attachment\r\n\r\nSecret\r\n--abc--';
    expect(plainBody(Buffer.from(raw))).toContain('Hello');
    expect(plainBody(Buffer.from(raw))).not.toContain('Secret');
  });
  it('renders html as text',()=>{
    expect(plainBody(Buffer.from('Content-Type: text/html\r\n\r\n<p>Welcome</p>'))).toContain('Welcome');
  });
});
