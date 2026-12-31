import { cognito } from './auth.mjs';
import { awsServices } from './aws.mjs';
import { workspace } from './core.mjs';

const env = process.env;
const auth = cognito({ origin: env.APP_ORIGIN, hosted: env.COGNITO_HOST, pool: env.USER_POOL, client: env.USER_CLIENT });
export const handler = workspace({ origin: env.APP_ORIGIN, auth, ...awsServices(env) });
