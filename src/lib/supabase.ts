import { createClient, type SupabaseClient, type User as SupabaseAuthUser } from '@supabase/supabase-js';
import type { KycStatus, Role, User } from '../types/index.ts';
import { generateOwnReferralCode } from './fintechData.ts';
import { generateCustomerId } from './firebaseAuthProfile.ts';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL || '').trim();
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();

const hasValidUrl = /^https?:\/\/.+/i.test(rawUrl);

export const isSupabaseConfigured = Boolean(hasValidUrl && rawAnonKey.length > 0);

export const SUPABASE_SETUP_MESSAGE =
  'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to your environment variables and redeploy.';

export const supabase: SupabaseClient | null = isSupabaseConfigured
  ? createClient(rawUrl, rawAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    })
  : null;

export function requireSupabase(): SupabaseClient {
  if (!supabase) {
    throw new Error(SUPABASE_SETUP_MESSAGE);
  }
  return supabase;
}

export interface SupabaseProfileRow {
  id: string;
  full_name: string;
  email: string;
  phone: string;
  balance: number | string;
  country?: string | null;
  role?: string | null;
  kyc_status?: string | null;
  status?: string | null;
  customer_id?: string | null;
  created_at?: string | null;
}

export function mapSupabaseProfileToUser(
  profile: Partial<SupabaseProfileRow> | null | undefined,
  authUser: SupabaseAuthUser
): User {
  const metadata = (authUser.user_metadata || {}) as Record<string, unknown>;
  const customerId =
    (profile?.customer_id && String(profile.customer_id)) || generateCustomerId(authUser.id);
  const fullName =
    (profile?.full_name && String(profile.full_name).trim()) ||
    (typeof metadata.full_name === 'string' && metadata.full_name.trim()) ||
    (authUser.email ? authUser.email.split('@')[0] : 'Client');
  const email = (profile?.email || authUser.email || '').trim().toLowerCase();
  const phone =
    (profile?.phone && String(profile.phone).trim()) ||
    (typeof metadata.phone === 'string' ? metadata.phone.trim() : '');
  const country =
    (profile?.country && String(profile.country).trim()) ||
    (typeof metadata.country === 'string' && metadata.country.trim()) ||
    'Global';
  const rawRole = String(profile?.role || 'CLIENT').toUpperCase();
  const role: Role = rawRole === 'ADMIN' ? 'ADMIN' : 'CLIENT';
  const rawKyc = String(profile?.kyc_status || 'UNVERIFIED').toUpperCase();
  const kycStatus: KycStatus =
    rawKyc === 'VERIFIED' || rawKyc === 'SUBMITTED' || rawKyc === 'REJECTED'
      ? (rawKyc as KycStatus)
      : 'UNVERIFIED';
  const status = String(profile?.status || 'ACTIVE').toUpperCase() === 'SUSPENDED'
    ? 'SUSPENDED'
    : 'ACTIVE';
  const numericBalance = Number(profile?.balance ?? 0);

  return {
    id: authUser.id,
    customerId,
    fullName,
    email,
    phone,
    phoneE164: phone || undefined,
    country,
    role,
    kycStatus,
    isVerified: kycStatus === 'VERIFIED',
    status,
    twoFactorEnabled: false,
    ownReferralCode: generateOwnReferralCode(customerId, authUser.id),
    referralEarningsUSD: 0,
    balance: Number.isFinite(numericBalance) ? Math.round(numericBalance * 100) / 100 : 0,
    createdAt: profile?.created_at || authUser.created_at || new Date().toISOString(),
  };
}

export async function loadOrProvisionSupabaseProfile(
  authUser: SupabaseAuthUser
): Promise<User> {
  const client = requireSupabase();
  const { data: existing, error } = await client
    .from('profiles')
    .select('id, full_name, email, phone, balance, country, role, kyc_status, status, customer_id, created_at')
    .eq('id', authUser.id)
    .maybeSingle<SupabaseProfileRow>();

  if (error) {
    throw new Error(error.message || 'Unable to load account profile from database.');
  }

  if (existing) {
    return mapSupabaseProfileToUser(existing, authUser);
  }

  const metadata = (authUser.user_metadata || {}) as Record<string, unknown>;
  const fallbackName =
    (typeof metadata.full_name === 'string' && metadata.full_name.trim()) ||
    (authUser.email ? authUser.email.split('@')[0] : 'Client');
  const fallbackEmail = (authUser.email || '').trim().toLowerCase();
  const fallbackPhone =
    typeof metadata.phone === 'string' ? metadata.phone.trim() : '';

  if (fallbackEmail && fallbackPhone) {
    const { data: inserted, error: insertErr } = await client
      .from('profiles')
      .upsert(
        {
          id: authUser.id,
          full_name: fallbackName,
          email: fallbackEmail,
          phone: fallbackPhone,
          balance: 0,
        },
        { onConflict: 'id' }
      )
      .select('id, full_name, email, phone, balance, country, role, kyc_status, status, customer_id, created_at')
      .maybeSingle<SupabaseProfileRow>();

    if (!insertErr && inserted) {
      return mapSupabaseProfileToUser(inserted, authUser);
    }
  }

  return mapSupabaseProfileToUser(null, authUser);
}
