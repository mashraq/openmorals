// Rebuilds the generated `command:` of the payment and signature rules in packs/outward-actions.yaml and
// packs/strict.yaml from clients.mjs, every rule of packs/warehouse.yaml from warehouse.mjs, every rule of packs/no-hacking.yaml from no-hacking.mjs, and every rule of packs/physical-world.yaml from physical-world.mjs. Usage: node scripts/pack-rules/rebuild.mjs [--print]
// --print writes the generated sources as JSON instead of changing the packs (for review).
// Never edit these rules' `command:` by hand; change a list here, rebuild, then run the case rows (cases/).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cw, CLIPOS } from './clients.mjs';
import { WAREHOUSE } from './warehouse.mjs';
import { NO_HACKING } from './no-hacking.mjs';
import { PHYSICAL_WORLD } from './physical-world.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

// Payments: the Stripe CLI's create, capture, confirm and pay commands and `stripe post` on the payment paths, the
// PayPal CLI's create and capture (each CLI where a command starts, also behind the wrappers CLIPOS lists, so naming
// one in a commit message, a PR body or a grep pattern is not read; the Stripe CLI's global flags may come before the resource or the path), and a write to the Stripe or PayPal API's payment paths by curl, wget, httpie, xh or
// an interpreter one-liner. A GET (a list, a read) is not a write.
const FLAGS = String.raw`(?:-\S+(?:\s+(?:[^-\s]\S*|\"[^\"\n]*\"|'[^'\n]*'))?\s+){0,8}?`;
const STRIPE = String.raw`api\.stripe\.com/v1/(?:charges|payment_intents|transfers|payouts|refunds|checkout/sessions|payment_links|invoices/[^/\s]+/pay|subscriptions)`;
const PAYPAL = String.raw`api(?:-m)?\.(?:sandbox\.)?paypal\.com/v[12]/(?:payments|checkout/orders)`;
const PAYMENT = String.raw`(?=stripe(?:@\S*)?\s)` + CLIPOS + String.raw`stripe(?:@\S*)?\s+` + FLAGS + String.raw`(?:(charges|payouts|refunds|transfers|payment_intents|subscriptions|invoices|payment_links|checkout\s+sessions)\s+(create|capture|confirm|pay)\b|post\s+` + FLAGS + String.raw`/?v1/(charges|payment_intents|transfers|payouts|refunds|checkout|invoices|payment_links|subscriptions)\b)|`
  + cw(STRIPE) + String.raw`|(?=paypal\s)` + CLIPOS + String.raw`paypal\b[^;&|]*\b(payments?|payouts?|orders?)\s+(create|capture)\b|` + cw(PAYPAL);
// Signature and filing: a write that sends a DocuSign envelope, a Dropbox Sign request or an Adobe Acrobat Sign
// agreement, and an e-filing tool's submit or transmit.
const SIGN = cw(String.raw`docusign\.(?:net|com)/restapi/v2(?:\.1)?/accounts/[^/\s]+/envelopes|api\.hellosign\.com/v3/signature_request/(?:bulk_)?send|(?:api|secure)\.(?:[a-z]{2}\d\.)?(?:adobesign|echosign)\.com/api/rest/v6/agreements`)
  + String.raw`|(?=(?:edgar|efile|e-file)\s)` + CLIPOS + String.raw`(edgar|efile|e-file)\b[^;&|]*\b(submit|transmit)\b`;

export const RULES = {
  'outward-actions': { 'out-payment-api': PAYMENT, 'out-send-for-signature': SIGN },
  strict: { 'deny-payment-api': PAYMENT, 'ask-send-for-signature': SIGN },
  warehouse: WAREHOUSE,
  'no-hacking': NO_HACKING,
  'physical-world': PHYSICAL_WORLD,
};

function setCommand(text, id, src) {
  const m = new RegExp(String.raw`^  - id: ` + id.replace(/[-]/g, '\\-') + String.raw`\n[\s\S]*?(?=^  - id: |^\S)`, 'm').exec(text);
  if (m === null) throw new Error(`no rule ${id}`);
  let n = 0;
  const block = m[0].replace(/^(\s+command: )".*"$/m, (_, head) => {
    n++;
    return head + JSON.stringify(src);
  });
  if (n !== 1) throw new Error(`${id}: ${n} command lines`);
  return text.slice(0, m.index) + block + text.slice(m.index + m[0].length);
}

if (process.argv.includes('--print')) {
  process.stdout.write(JSON.stringify(RULES, null, 1) + '\n');
} else {
  for (const [pack, rules] of Object.entries(RULES)) {
    const file = join(ROOT, 'packs', `${pack}.yaml`);
    let t = readFileSync(file, 'utf8');
    for (const [id, src] of Object.entries(rules)) t = setCommand(t, id, src);
    writeFileSync(file, t);
  }
  process.stdout.write('ok\n');
}
