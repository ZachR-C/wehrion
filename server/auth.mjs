import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { CognitoJwtVerifier } from 'aws-jwt-verify';

const SESSION = '__Host-meridian';
const FLOW = '__Host-meridian-flow';
const cookie = (name, value, age) =>
  `${name}=${value}; Path=/; Max-Age=${age}; Secure; HttpOnly; SameSite=Lax`;

export function cognito({ origin, hosted, pool, client }) {
  const verifier = CognitoJwtVerifier.create({
    userPoolId: pool, clientId: client, tokenUse: 'access', groups: 'Administrators',
  });
  const callback = origin + '/auth/callback';
  const redirect = (location, cookies) => ({ statusCode: 303, headers: { location }, cookies });
  const login = '/?signin=required';
  const resetFlow = cookie(FLOW, '', 0);

  return {
    formOrigin: new URL(hosted).origin,
    async user(cookies) {
      if (!cookies[SESSION]) return null;
      try {
        const claims = await verifier.verify(cookies[SESSION]);
        return { id: claims.sub, name: claims.username };
      } catch {
        return null;
      }
    },
    start() {
      const state = randomBytes(24).toString('base64url');
      const codeVerifier = randomBytes(48).toString('base64url');
      const query = new URLSearchParams({
        client_id: client, redirect_uri: callback, response_type: 'code', scope: 'openid',
        state, code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(codeVerifier).digest('base64url'),
      });
      return redirect(hosted + '/oauth2/authorize?' + query, [cookie(FLOW, state + '.' + codeVerifier, 600)]);
    },
    async finish(query, cookies) {
      const [savedState, codeVerifier] = (cookies[FLOW] || '').split('.');
      const state = query.state || '';
      if (!query.code || !savedState || !codeVerifier || state.length !== savedState.length ||
          Buffer.byteLength(state) !== Buffer.byteLength(savedState) ||
          !timingSafeEqual(Buffer.from(savedState), Buffer.from(state))) {
        return redirect(login, [resetFlow]);
      }
      const response = await fetch(hosted + '/oauth2/token', {
        method: 'POST', body: new URLSearchParams({
          grant_type: 'authorization_code', client_id: client, redirect_uri: callback,
          code: query.code, code_verifier: codeVerifier,
        }), signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (!response?.ok) return redirect(login, [resetFlow]);
      const tokens = await response.json();
      try {
        const claims = await verifier.verify(tokens.access_token);
        return redirect('/', [resetFlow, cookie(SESSION, tokens.access_token, Math.max(0, claims.exp - Math.floor(Date.now() / 1000)))]);
      } catch {
        return redirect('/?signin=denied', [resetFlow, cookie(SESSION, '', 0)]);
      }
    },
    logout() {
      const query = new URLSearchParams({ client_id: client, logout_uri: origin + '/' });
      return redirect(hosted + '/logout?' + query, [cookie(SESSION, '', 0), resetFlow]);
    },
  };
}
