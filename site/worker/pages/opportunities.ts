// The home screen. home.ts says what it holds; this keeps the name the router and tests use.

import type { Env } from '../env.ts';
import type { Who } from '../people.ts';
import { renderHome } from './home.ts';

export async function renderOpportunities(env: Env, who: Who, now: number, advance = true, url = new URL('https://house.invalid/'), live = false): Promise<Response> {
  return renderHome(env, who, now, advance, url, live);
}
