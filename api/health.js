export default async function handler(_req, res) {
  res.setHeader('Content-Type', 'application/json');
  return res.status(200).json({
    ok: true,
    status: 'healthy',
    storageMode: 'express-storage',
    timestamp: new Date().toISOString(),
  });
}
