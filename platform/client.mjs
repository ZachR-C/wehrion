import { createHash, createHmac } from 'node:crypto';
import { SignatureV4 } from '@smithy/signature-v4';
import { defaultProvider } from '@aws-sdk/credential-provider-node';

class Sha256 {
  constructor(key) {
    this.hash = key === undefined ? createHash('sha256') : createHmac('sha256', key);
  }
  update(bytes) { this.hash.update(bytes); }
  async digest() { return this.hash.digest(); }
}

export function platformClient({ app = process.env.WEHRION_APP_ID, root = process.env.WEHRION_ROOT,
  region = process.env.AWS_REGION, credentials = defaultProvider() } = {}) {
  if (!/^[a-z][a-z0-9-]*$/.test(app || '')) throw new Error('A valid app ID is required.');
  const url = new URL('/api/platform/service/' + app, root);
  if (url.protocol !== 'https:') throw new Error('A secure Root URL is required.');
  const signer = new SignatureV4({ service: 'execute-api', region, credentials, sha256: Sha256 });

  async function send(action, user, details) {
    const request = await signer.sign({
      method: 'POST', protocol: url.protocol, hostname: url.hostname, path: url.pathname,
      headers: { host: url.host, 'content-type': 'application/json' },
      body: JSON.stringify({ action, user, ...details }),
    });
    const response = await fetch(url, {
      method: request.method, headers: request.headers, body: request.body, signal: AbortSignal.timeout(12000),
    });
    const result = await response.json();
    if (!response.ok) throw Object.assign(new Error(result.error || 'Wehrion service unavailable.'), { status: response.status });
    return result;
  }

  return {
    call: (user, target, operation, version, input) => send('call', user, { target, operation, version, input }),
    notify: (user, event) => send('notify', user, { event }),
    status: (user) => send('status', user),
  };
}
