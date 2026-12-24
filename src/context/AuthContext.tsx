import { onIdTokenChanged, User } from 'firebase/auth';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { auth } from '../lib/firebase';

interface AuthContextValue {
  user: User | null;
  uid: string | null;
  loading: boolean;
  /**
   * Signed in anonymously ("Continue without an account"). The guest has a
   * real uid, so progress, streak and bookmarks work the same way; creating an
   * account later links to this uid and keeps all of it.
   */
  isGuest: boolean;
}

const AuthContext = createContext<AuthContextValue>({ user: null, uid: null, loading: true, isGuest: false });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isGuest, setIsGuest] = useState(false);
  const [loading, setLoading] = useState(true);
  // Linking a guest to an account keeps the same User object, so React would
  // not re-render on `setUser` alone. The counter makes every change visible.
  const [, setVersion] = useState(0);

  useEffect(() => {
    // onIdTokenChanged, not onAuthStateChanged: the latter only fires when the
    // uid changes, and linking a guest keeps the uid.
    const unsub = onIdTokenChanged(auth, (u) => {
      setUser(u);
      setIsGuest(!!u?.isAnonymous);
      setVersion((v) => v + 1);
      setLoading(false);
    });
    return unsub;
  }, []);

  return (
    <AuthContext.Provider value={{ user, uid: user?.uid ?? null, loading, isGuest }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
