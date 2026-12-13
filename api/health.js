import { isRedisConfigured } from './_lib/redis.js';

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json');
  return res.status(200).json({
    ok: true,
    status: 'healthy',
    redisConfigured: isRedisConfigured(),
    timestamp: new Date().toISOString(),
  });
}
