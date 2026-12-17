import { handleRequest } from '../server.mjs';

export default async function handler(req, res) {
  req.url = '/dashboard';
  return handleRequest(req, res);
}
