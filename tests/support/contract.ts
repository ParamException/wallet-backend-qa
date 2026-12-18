import { expect, type APIResponse } from '@playwright/test';
import Ajv2020 from 'ajv/dist/2020';
import addFormats from 'ajv-formats';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';

/** The OpenAPI contract: what every documented response must look like. */
export const spec = parse(readFileSync(path.join(__dirname, '..', '..', 'openapi', 'wallet-api.yaml'), 'utf8'));

const ajv = new Ajv2020({ strict: false, allErrors: true });
addFormats(ajv);
ajv.addSchema(spec, 'wallet');

/** JSON Pointer to a spot in the spec: "/api/me" becomes "~1api~1me". */
const pointer = (...parts: string[]) => parts.map((p) => p.replace(/~/g, '~0').replace(/\//g, '~1')).join('/');

/**
 * Checks a response against the contract for `METHOD route`: the status must be one the
 * contract documents, and the body must match the schema documented for that status.
 */
export async function expectMatchesContract(response: APIResponse, method: string, route: string): Promise<void> {
  const label = `${method.toUpperCase()} ${route}`;
  const status = String(response.status());
  const operation = spec.paths?.[route]?.[method];
  expect(operation, `${label} is in the contract`).toBeTruthy();

  const documented = operation.responses?.[status];
  expect(documented, `${label} documents status ${status}`).toBeTruthy();

  const content = (documented.$ref ? resolve(documented.$ref) : documented).content?.['application/json'];
  if (!content) {
    expect((await response.body()).length, `${label} ${status} has no body`).toBe(0);
    return;
  }

  expect(response.headers()['content-type'], `${label} ${status} is JSON`).toContain('application/json');
  const schemaPath = documented.$ref
    ? `${documented.$ref.slice(1)}/content/${pointer('application/json')}/schema`
    : `/${pointer('paths', route, method, 'responses', status, 'content', 'application/json', 'schema')}`;
  const validate = ajv.getSchema(`wallet#${schemaPath}`);
  expect(validate, `schema for ${label} ${status}`).toBeTruthy();

  const body = await response.json();
  const valid = validate!(body);
  expect(valid, `${label} ${status} breaks the contract:\n${ajv.errorsText(validate!.errors, { separator: '\n' })}\n\n${JSON.stringify(body, null, 2)}`).toBe(true);
}

function resolve(ref: string) {
  return ref
    .replace(/^#\//, '')
    .split('/')
    .reduce((node: Record<string, unknown>, key) => node[key.replace(/~1/g, '/').replace(/~0/g, '~')] as Record<string, unknown>, spec);
}
