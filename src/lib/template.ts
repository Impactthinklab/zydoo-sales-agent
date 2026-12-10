import type { Prospect, Settings } from './types';
import { unsubscribeUrl } from './crypto';

/**
 * Email bodies are stored as plain text written by Claude (and editable in Approvals).
 * [LINK] marks where the "View the cards" button goes. Signature, footer and
 * unsubscribe link are added here at send time, in both plain-text and HTML form.
 */

export const BUTTON_LABEL = 'View the Zydoo cards';

export function trackedLink(s: Settings, step: string) {
  const u = new URL(s.website_url);
  u.searchParams.set('utm_source', 'zydoo-agent');
  u.searchParams.set('utm_medium', 'email');
  u.searchParams.set('utm_campaign', 'outreach');
  u.searchParams.set('utm_content', step);
  return u.toString();
}

const displayUrl = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/$/, '');

// ---------- Plain text (fallback part, also what spam filters read) ----------

export function composeText(p: Prospect, s: Settings, body: string, step: string) {
  const link = trackedLink(s, step);
  let text = body.trim();
  text = text.includes('[LINK]') ? text.replaceAll('[LINK]', `${BUTTON_LABEL}: ${link}`) : `${text}\n\n${BUTTON_LABEL}: ${link}`;
  return [
    text,
    '',
    s.persona_name,
    `${s.sender_title}, Zydoo`,
    displayUrl(s.website_url),
    '',
    '--',
    s.physical_address,
    `Unsubscribe: ${unsubscribeUrl(p.id)}`,
  ].join('\n');
}

// ---------- HTML ----------

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FONT = "font-family:Arial,Helvetica,sans-serif;";
const TEXT = `${FONT}font-size:16px;line-height:1.6;color:#1f2228;`;

function autolink(htmlEscaped: string) {
  return htmlEscaped.replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, (u) => `<a href="${u}" style="color:#2f5bea;text-decoration:underline;">${displayUrl(u).split('?')[0]}</a>`);
}

function button(href: string) {
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:8px 0 22px;"><tr><td style="border-radius:8px;background:#2f5bea;">
<a href="${href}" style="display:inline-block;padding:13px 24px;${FONT}font-size:16px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:8px;">${BUTTON_LABEL} &rarr;</a>
</td></tr></table>`;
}

function bodyHtml(body: string, link: string) {
  let usedButton = false;
  const blocks = body
    .trim()
    .replace(/\r/g, '')
    .split(/\n\s*\n/)
    .map((block) => {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length) return '';
      // A paragraph containing [LINK]: keep the words, put the button underneath.
      if (block.includes('[LINK]')) {
        usedButton = true;
        const words = lines.map((l) => l.replaceAll('[LINK]', '').trim()).filter(Boolean).join(' ').replace(/[:\s]+$/, '');
        return `${words ? `<p style="margin:0 0 10px;${TEXT}">${autolink(esc(words))}${/[.!?]$/.test(words) ? '' : ':'}</p>` : ''}${button(link)}`;
      }
      if (lines.every((l) => /^[-•*]\s+/.test(l))) {
        const items = lines.map((l) => `<li style="margin:0 0 6px;${TEXT}">${autolink(esc(l.replace(/^[-•*]\s+/, '')))}</li>`).join('');
        return `<ul style="margin:0 0 16px;padding-left:22px;">${items}</ul>`;
      }
      // Lead-in line followed by bullets ("For you, that means:" + "- ...")
      const firstBullet = lines.findIndex((l) => /^[-•*]\s+/.test(l));
      if (firstBullet > 0 && lines.slice(firstBullet).every((l) => /^[-•*]\s+/.test(l))) {
        const lead = lines.slice(0, firstBullet).map((l) => autolink(esc(l))).join('<br>');
        const items = lines.slice(firstBullet).map((l) => `<li style="margin:0 0 6px;${TEXT}">${autolink(esc(l.replace(/^[-•*]\s+/, '')))}</li>`).join('');
        return `<p style="margin:0 0 8px;${TEXT}">${lead}</p><ul style="margin:0 0 16px;padding-left:22px;">${items}</ul>`;
      }
      return `<p style="margin:0 0 16px;${TEXT}">${lines.map((l) => autolink(esc(l))).join('<br>')}</p>`;
    })
    .join('\n');
  return usedButton ? blocks : `${blocks}\n${button(link)}`;
}

export function composeHtml(p: Prospect, s: Settings, body: string, step: string) {
  const link = trackedLink(s, step);
  const site = esc(s.website_url);
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Zydoo</title></head>
<body style="margin:0;padding:0;background:#f3f2ee;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f3f2ee;">
<tr><td align="center" style="padding:28px 12px;">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#ffffff;border-radius:12px;border:1px solid #e6e3dc;">
    <tr><td style="padding:26px 36px 4px;${FONT}font-size:20px;font-weight:bold;letter-spacing:-0.3px;color:#1f2228;">Zydoo</td></tr>
    <tr><td style="padding:14px 36px 6px;">
${bodyHtml(body, link)}
    </td></tr>
    <tr><td style="padding:0 36px 28px;">
      <p style="margin:0;${TEXT}"><strong>${esc(s.persona_name)}</strong><br><span style="color:#5d626c;">${esc(s.sender_title)}, Zydoo</span><br><a href="${site}" style="color:#2f5bea;text-decoration:none;">${esc(displayUrl(s.website_url))}</a></p>
    </td></tr>
  </table>
  <table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;">
    <tr><td style="padding:16px 36px;${FONT}font-size:12px;line-height:1.5;color:#8a8e96;text-align:center;">
      ${esc(s.physical_address)}<br>
      Don't want to hear from us? <a href="${unsubscribeUrl(p.id)}" style="color:#8a8e96;text-decoration:underline;">Unsubscribe</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body></html>`;
}
