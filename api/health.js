import fs from 'fs';
import path from 'path';

export default async function handler(_req, res) {
  res.setHeader('Content-Type', 'application/json');
  let firebaseProjectId = process.env.VITE_FIREBASE_PROJECT_ID || null;
  let firestoreDatabaseId = process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID || null;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(cfgPath)) {
      const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
      firebaseProjectId = cfg.projectId || firebaseProjectId;
      firestoreDatabaseId = cfg.firestoreDatabaseId || firestoreDatabaseId;
    }
  } catch {
    // ignore
  }
  return res.status(200).json({
    ok: true,
    status: 'healthy',
    storageMode: 'firebase-firestore',
    firebaseConfigured: Boolean(firebaseProjectId),
    firebaseProjectId,
    firestoreDatabaseId,
    timestamp: new Date().toISOString(),
  });
}
