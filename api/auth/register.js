import crypto from 'crypto';
import { getRedisClient } from '../_lib/redis.js';
import {
  normalizeEmail,
  isValidEmail,
  normalizePhone,
  hashPassword,
  signSessionToken,
  generateCustomerId,
  generateOwnReferralCode,
  sanitizeUser,
  setSessionCookie,
  readJsonBody,
} from '../_lib/auth.js';

export async function handleRegister(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const body = await readJsonBody(req);
    const fullName = String(body?.fullName || '').trim().slice(0, 120);
    const email = normalizeEmail(body?.email);
    const password = String(body?.password || '');
    const confirmPassword = body?.confirmPassword;
    const country = String(body?.country || 'United Kingdom').trim().slice(0, 80) || 'United Kingdom';
    const rawReferralCode = typeof body?.referralCode === 'string' ? body.referralCode.trim().toUpperCase().slice(0, 40) : '';

    if (!fullName || fullName.length < 2 || !email || !password || !String(body?.phone || '').trim()) {
      return res.status(400).json({ error: 'All mandatory registration fields must be completed.' });
    }
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }
    if (confirmPassword !== undefined && password !== String(confirmPassword)) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }
    if (password.length < 8) {
      return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
    }
    if (body?.termsAccepted === false || body?.privacyAccepted === false) {
      return res.status(400).json({
        error: 'You must accept both the Terms & Conditions and Privacy Policy to open an account.',
      });
    }

    const phoneNorm = normalizePhone(body?.phone, body?.phoneDialCode);
    if (!phoneNorm.valid) {
      return res.status(400).json({ error: phoneNorm.error });
    }
    const phone = phoneNorm.e164;

    const redis = getRedisClient();
    const [existingByEmail, existingByPhone] = await Promise.all([
      redis.get(`user:email:${email}`),
      redis.get(`user:phone:${phone}`),
    ]);

    if (existingByEmail || existingByPhone) {
      return res.status(409).json({
        error: 'This email or phone number is already registered.',
      });
    }

    const id = `usr-${crypto.randomUUID()}`;
    const customerId = generateCustomerId(id);
    const ownReferralCode = generateOwnReferralCode(customerId, id);
    const passwordHash = hashPassword(password);
    const now = new Date().toISOString();

    const userRecord = {
      id,
      customerId,
      fullName,
      email,
      phone,
      phoneE164: phone,
      country,
      role: 'CLIENT',
      kycStatus: 'UNVERIFIED',
      isVerified: false,
      status: 'ACTIVE',
      twoFactorEnabled: false,
      referralCode: rawReferralCode || undefined,
      ownReferralCode,
      referralEarningsUSD: 0,
      passwordHash,
      balance: 0,
      transactions: [],
      investments: [],
      deposits: [],
      withdrawals: [],
      transfers: [],
      loans: [],
      loanRepayments: [],
      miningLogs: [],
      withdrawalMethods: [],
      notifications: [
        {
          id: `notif-${Date.now().toString(36)}`,
          customerId,
          title: 'Identity Verification Required',
          message: `Welcome to HSBC Capital (${customerId}). Complete your Identity Verification to unlock live trading, deposits, and withdrawals.`,
          type: 'SECURITY',
          read: false,
          timestamp: now,
        },
      ],
      fintechState: {
        sampleBalanceUSDT: 0,
        investedBalanceUSDT: 0,
        aethelBalance: 0,
        referralsCount: 0,
      },
      createdAt: now,
      updatedAt: now,
    };

    await Promise.all([
      redis.set(`user:email:${email}`, userRecord),
      redis.set(`user:phone:${phone}`, email),
    ]);

    const safeUser = sanitizeUser(userRecord);
    const token = await signSessionToken(safeUser, redis);
    setSessionCookie(res, token);

    return res.status(201).json({
      user: safeUser,
      token,
      message: 'Account successfully registered.',
    });
  } catch (err) {
    console.error('Register error:', err);
    return res.status(500).json({ error: 'Unable to create account. Please try again.' });
  }
}

export default handleRegister;
