(function () {
  let configPromise = null;
  let sbClient = null;
  let recoveryMode = false;

  async function getConfig() {
    if (!configPromise) {
      configPromise = fetch('/api/config', { credentials: 'same-origin' })
        .then((r) => r.json())
        .catch(() => ({ authMode: 'local', googleAuthEnabled: false }));
    }
    return configPromise;
  }

  async function getSupabase() {
    const cfg = await getConfig();
    if (cfg.authMode !== 'supabase' || !cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
    if (!sbClient && window.supabase && typeof window.supabase.createClient === 'function') {
      sbClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true
        }
      });
      sbClient.auth.onAuthStateChange((event) => {
        if (event === 'PASSWORD_RECOVERY') {
          recoveryMode = true;
        }
      });
    }
    return sbClient;
  }

  async function getAccessToken() {
    const sb = await getSupabase();
    if (!sb) return null;
    const { data } = await sb.auth.getSession();
    return data?.session?.access_token || null;
  }

  async function api(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const token = await getAccessToken();
    if (token && !headers.Authorization) {
      headers.Authorization = `Bearer ${token}`;
    }
    const res = await fetch(path, {
      credentials: 'same-origin',
      ...opts,
      headers
    });
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json().catch(() => null) : await res.text();
    if (!res.ok) {
      const msg = (data && (data.message || data.error)) || `Request failed (${res.status})`;
      const err = new Error(msg);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  }

  async function downloadExport() {
    const headers = {};
    const token = await getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch('/api/export', { credentials: 'same-origin', headers });
    if (!res.ok) throw new Error('Export failed');
    return res.blob();
  }

  async function signInWithEmail(email, password) {
    const sb = await getSupabase();
    if (sb) {
      const { data, error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw new Error(error.message);
      const me = await api('/api/me');
      return { user: me.user, session: data.session };
    }
    return api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  }

  async function signUpWithEmail({ displayName, email, password, consent }) {
    const sb = await getSupabase();
    if (sb) {
      if (!consent) throw new Error('Please accept the privacy consent to create your account.');
      const { data, error } = await sb.auth.signUp({
        email,
        password,
        options: {
          data: { display_name: displayName, consent_accepted: true },
          emailRedirectTo: `${location.origin}/dashboard`
        }
      });
      if (error) throw new Error(error.message);
      if (!data.session) {
        return { needsEmailConfirmation: true, user: null };
      }
      const me = await api('/api/me');
      return { needsEmailConfirmation: false, user: me.user };
    }
    const res = await api('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ displayName, email, password, consent })
    });
    return { needsEmailConfirmation: false, user: res.user };
  }

  async function signInWithGoogle() {
    const sb = await getSupabase();
    if (!sb) throw new Error('Google sign-in requires Supabase Auth configuration.');
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${location.origin}/dashboard` }
    });
    if (error) throw new Error(error.message);
  }

  async function sendPasswordReset(email) {
    const sb = await getSupabase();
    if (!sb) throw new Error('Password reset emails require Supabase Auth configuration.');
    const { error } = await sb.auth.resetPasswordForEmail(email, {
      redirectTo: `${location.origin}/dashboard#settings`
    });
    if (error) throw new Error(error.message);
  }

  async function updatePassword({ currentPassword, newPassword }) {
    const sb = await getSupabase();
    if (sb) {
      const { error } = await sb.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
      return { ok: true };
    }
    return api('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  }

  async function signOut(allDevices = false) {
    const sb = await getSupabase();
    if (sb) {
      await sb.auth.signOut({ scope: allDevices ? 'global' : 'local' }).catch(() => {});
    }
    await fetch(allDevices ? '/api/auth/logout-all' : '/api/auth/logout', {
      method: 'POST',
      credentials: 'same-origin'
    }).catch(() => {});
  }

  window.LeylaAuth = {
    getConfig,
    getSupabase,
    getAccessToken,
    api,
    downloadExport,
    signInWithEmail,
    signUpWithEmail,
    signInWithGoogle,
    sendPasswordReset,
    updatePassword,
    signOut,
    isRecoveryMode: () => recoveryMode
  };
})();
