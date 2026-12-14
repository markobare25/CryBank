import type { IncomingMessage, ServerResponse } from 'http';
import { apiApp } from './apiApp.ts';

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return apiApp(req as unknown as Parameters<typeof apiApp>[0], res as unknown as Parameters<typeof apiApp>[1]);
}
