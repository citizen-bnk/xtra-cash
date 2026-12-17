import { parse, type DefaultTreeAdapterTypes as Tree } from 'parse5';
import { convert } from 'html-to-text';

type Node = Tree.Node;
const skipped = new Set(['script','style','head','template','noscript','svg']);
const imageUrl = /\.(?:png|jpe?g|gif|webp|svg|bmp|ico)(?:$|[?#])/i;

function label(node: Node): string {
  if (node.nodeName === '#text' && 'value' in node) return node.value;
  if ('tagName' in node && (skipped.has(node.tagName) || node.tagName === 'img')) return '';
  return 'childNodes' in node ? node.childNodes.map(label).join(' ') : '';
}

export function formatPartnerEmail(text: string | null | undefined, html: string | null | undefined, hosts: Set<string>) {
  const markup = (html ?? '').slice(0, 200000);
  const links: string[] = [], linkLabels: string[] = [];
  const add = (raw: string, caption: string) => {
    try {
      const url = new URL(raw.replace(/&amp;/gi, '&'));
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !hosts.has(url.hostname.toLowerCase()) ||
          (url.hostname.toLowerCase()==='internalapi.veriflowportal.co.za' &&
            (url.pathname!=='/auth/remoteauth/authorize' || !url.searchParams.get('token'))) || imageUrl.test(url.pathname) || links.includes(url.toString())) return;
      links.push(url.toString()); linkLabels.push(caption.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Open provider form');
    } catch { /* Ignore invalid or untrusted links. */ }
  };
  if (markup) {
    const walk = (node: Node) => {
      if ('tagName' in node && skipped.has(node.tagName)) return;
      if ('tagName' in node && node.tagName === 'a') {
        const href = node.attrs.find(a => a.name === 'href')?.value;
        const caption = label(node).trim();
        // Some providers render their action as an image or an empty anchor.
        // The destination must still pass the same HTTPS and host checks.
        if (href && (caption || !imageUrl.test(href))) add(href, caption || 'Complete onboarding form');
      }
      if ('childNodes' in node) node.childNodes.forEach(walk);
    };
    walk(parse(markup));
  }
  // Resend may supply a useful text alternative even when HTML is present.
  // Prefer labelled HTML links, then recover missing Markdown and plain links.
  const plain=(text ?? '').slice(0, 30000);
  for (const match of plain.matchAll(/\[([^\]\n]+)\]\((https:\/\/[^\s<>]+?)\)/gi))
    add(match[2]!,match[1]!);
  for (const match of plain.matchAll(/https:\/\/[^\s<>"'\]\[]+/gi))
    add(match[0].replace(/[),.;]+$/, ''), 'Open provider form');
  const raw = markup ? convert(markup, {
    wordwrap: false,
    selectors: [
      { selector:'a', options:{ ignoreHref:true } },
      { selector:'img', format:'skip' },
      { selector:'script', format:'skip' },
      { selector:'style', format:'skip' },
    ],
  }) : (text ?? '');
  const unwrapped = markup ? raw : raw.replace(/([^\n]{60,})\n(?=[a-z])/g, '$1 ');
  const body = unwrapped.slice(0, 30000)
    .replace(/\[([^\]\n]+)\]\(https?:\/\/[^)\n]+\)/gi, '$1')
    .replace(/\r\n?/g, '\n')
    .replace(/\[+\s*link\s*\]+/gi, '')
    .replace(/https?:\/\/[^\s<>"'\]\[]+/gi, '[link]')
    .replace(/\\([.\\-])/g, '$1')
    .replace(/&#x20;|&nbsp;/gi, ' ')
    .replace(/^\s*[-_]{8,}\s*$/gm, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim();
  return { body: body || 'This message has no plain-text content.', links, linkLabels };
}
