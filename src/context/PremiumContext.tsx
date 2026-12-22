// DeenQuest Premium (Android only): unlocks reading full Feed stories. Everything
// else in the app is free, and on iOS everything is free (ALL_FREE). Purchases go
// through Google Play (see premium-config.ts); RevenueCat checks them and
// keeps the subscription status, tied to the Firebase account so Premium
// follows the reader to a new phone.

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import Purchases, { PACKAGE_TYPE, type CustomerInfo, type PurchasesPackage } from 'react-native-purchases';
import { PREMIUM_ENTITLEMENT, REVENUECAT_ANDROID_KEY } from '../lib/premium-config';
import { useAuth } from './AuthContext';

export type PurchaseResult = 'purchased' | 'cancelled' | 'failed' | 'unavailable';

export interface OwnedPlan {
  plan: 'weekly' | 'monthly' | 'lifetime';
  /** Next renewal (or end) date; null for Lifetime. */
  expiresAt: Date | null;
  willRenew: boolean;
  inTrial: boolean;
}

function ownedFrom(info: CustomerInfo | null): OwnedPlan | null {
  const e = info?.entitlements.active[PREMIUM_ENTITLEMENT];
  if (!e) return null;
  const id = e.productIdentifier;
  const plan = id.includes('lifetime') ? 'lifetime' : id.includes('weekly') ? 'weekly' : 'monthly';
  return {
    plan,
    expiresAt: e.expirationDate ? new Date(e.expirationDate) : null,
    willRenew: e.willRenew,
    inTrial: e.periodType === 'TRIAL',
  };
}

interface PremiumValue {
  /** True when the reader owns Premium (weekly, monthly or lifetime). */
  isPremium: boolean;
  /** False until the store and RevenueCat have answered. */
  ready: boolean;
  /** Purchases are switched on (a RevenueCat key is set and this is Android). */
  available: boolean;
  weekly: PurchasesPackage | null;
  monthly: PurchasesPackage | null;
  lifetime: PurchasesPackage | null;
  /** What the reader owns, for the Profile subscription card. */
  owned: OwnedPlan | null;
  purchase: (pkg: PurchasesPackage) => Promise<PurchaseResult>;
  restore: () => Promise<boolean>;
}

const PremiumContext = createContext<PremiumValue>({
  isPremium: false,
  ready: false,
  available: false,
  weekly: null,
  monthly: null,
  lifetime: null,
  owned: null,
  purchase: async () => 'unavailable',
  restore: async () => false,
});

/** The iOS version is completely free: every story opens, and no paywall,
 *  upgrade banner, launch offer or subscription card is ever shown. */
export const ALL_FREE = Platform.OS === 'ios';

const API_KEY =
  ALL_FREE ? ''
    : Platform.OS === 'android' ? REVENUECAT_ANDROID_KEY
      : '';
const AVAILABLE = API_KEY.length > 0;
const hasPremium = (info: CustomerInfo | null) => !!info?.entitlements.active[PREMIUM_ENTITLEMENT];

let configured = false;

export function PremiumProvider({ children }: { children: React.ReactNode }) {
  const { uid } = useAuth();
  const [info, setInfo] = useState<CustomerInfo | null>(null);
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [ready, setReady] = useState(!AVAILABLE);

  // Configure once, then follow sign-in: Premium belongs to the account.
  useEffect(() => {
    if (!AVAILABLE) return;
    let alive = true;
    (async () => {
      try {
        if (!configured) {
          Purchases.configure({ apiKey: API_KEY, appUserID: uid ?? null });
          configured = true;
        } else if (uid) {
          await Purchases.logIn(uid);
        } else {
          await Purchases.logOut().catch(() => null);
        }
        const [ci, offerings] = await Promise.all([Purchases.getCustomerInfo(), Purchases.getOfferings()]);
        if (!alive) return;
        setInfo(ci);
        setPackages(offerings.current?.availablePackages ?? []);
      } catch {
        // No network or store: keep the last known state; the paywall says so.
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [uid]);

  // Renewals, refunds and purchases on another device arrive here.
  useEffect(() => {
    if (!AVAILABLE) return;
    const listener = (ci: CustomerInfo) => setInfo(ci);
    Purchases.addCustomerInfoUpdateListener(listener);
    return () => {
      Purchases.removeCustomerInfoUpdateListener(listener);
    };
  }, []);

  const purchase = useCallback(async (pkg: PurchasesPackage): Promise<PurchaseResult> => {
    if (!AVAILABLE) return 'unavailable';
    try {
      const { customerInfo } = await Purchases.purchasePackage(pkg);
      setInfo(customerInfo);
      return hasPremium(customerInfo) ? 'purchased' : 'failed';
    } catch (e) {
      return (e as { userCancelled?: boolean | null })?.userCancelled ? 'cancelled' : 'failed';
    }
  }, []);

  const restore = useCallback(async () => {
    if (!AVAILABLE) return false;
    try {
      const ci = await Purchases.restorePurchases();
      setInfo(ci);
      return hasPremium(ci);
    } catch {
      return false;
    }
  }, []);

  const value = useMemo<PremiumValue>(
    () => ({
      isPremium: ALL_FREE || hasPremium(info),
      ready,
      available: AVAILABLE,
      weekly: packages.find((p) => p.packageType === PACKAGE_TYPE.WEEKLY) ?? null,
      monthly: packages.find((p) => p.packageType === PACKAGE_TYPE.MONTHLY) ?? null,
      lifetime: packages.find((p) => p.packageType === PACKAGE_TYPE.LIFETIME) ?? null,
      owned: ownedFrom(info),
      purchase,
      restore,
    }),
    [info, ready, packages, purchase, restore],
  );

  return <PremiumContext.Provider value={value}>{children}</PremiumContext.Provider>;
}

export const usePremium = () => useContext(PremiumContext);
