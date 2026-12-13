import { clearSessionCookie } from '../_lib/auth.js';

export async function handleLogout(req, res) {
  res.setHeader('Content-Type', 'application/json');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }
  clearSessionCookie(res);
  return res.status(200).json({ success: true, message: 'Signed out successfully.' });
}

export default async function handler(req, res) {
  return handleLogout(req, res);
}
