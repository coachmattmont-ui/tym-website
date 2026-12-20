function base(env) {
  return String(env.SUPABASE_URL || '').replace(/\/$/, '');
}

function serviceHeaders(env, prefer) {
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
    'content-type': 'application/json'
  };
  if (prefer) headers.prefer = prefer;
  return headers;
}

export function cleanEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : '';
}

export function maskEmail(value) {
  const email = cleanEmail(value);
  if (!email) return '';
  const at = email.indexOf('@');
  return email.slice(0, 1) + '***@' + email.slice(at + 1);
}

export function sessionEmail(session) {
  const details = (session && session.customer_details) || {};
  return cleanEmail(details.email || (session && session.customer_email) || '');
}

export async function getUser(env, request, fetchImpl = fetch) {
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(\S+)$/i);
  if (!match) return null;
  const res = await fetchImpl(base(env) + '/auth/v1/user', {
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: 'Bearer ' + match[1]
    }
  });
  if (!res.ok) return null;
  const user = await res.json();
  if (!user || !user.id) return null;
  return { id: user.id, email: typeof user.email === 'string' ? user.email : '' };
}

async function rest(env, fetchImpl, path, options) {
  const res = await fetchImpl(base(env) + '/rest/v1/' + path, options);
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (e) { data = null; }
  }
  return { ok: res.ok, status: res.status, data };
}

async function adminJson(env, fetchImpl, path, options = {}) {
  const res = await fetchImpl(base(env) + path, {
    ...options,
    headers: { ...serviceHeaders(env), ...(options.headers || {}) }
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (e) { data = null; }
  }
  return { ok: res.ok, status: res.status, data };
}

function usersFromAdmin(data) {
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.users)) return data.users;
  return [];
}

export async function findUserByEmail(env, email, fetchImpl = fetch) {
  const clean = cleanEmail(email);
  if (!clean) return null;
  const listed = await adminJson(
    env,
    fetchImpl,
    '/auth/v1/admin/users?page=1&per_page=50&filter=' + encodeURIComponent(clean)
  );
  if (!listed.ok) return null;
  const hit = usersFromAdmin(listed.data).find(user => cleanEmail(user && user.email) === clean);
  if (!hit || !hit.id) return null;
  return { id: hit.id, email: cleanEmail(hit.email) || clean };
}

export async function createUserByEmail(env, email, fetchImpl = fetch) {
  const clean = cleanEmail(email);
  if (!clean) return { error: 'email' };
  const created = await adminJson(env, fetchImpl, '/auth/v1/admin/users', {
    method: 'POST',
    body: JSON.stringify({ email: clean, email_confirm: true })
  });
  if (created.ok && created.data && created.data.id) {
    return { user: { id: created.data.id, email: clean }, created: true };
  }
  const existing = await findUserByEmail(env, clean, fetchImpl);
  if (existing) return { user: existing, created: false };
  return { error: 'user_create' };
}

export async function findOrCreateUserByEmail(env, email, fetchImpl = fetch) {
  const existing = await findUserByEmail(env, email, fetchImpl);
  if (existing) return { user: existing, created: false };
  return createUserByEmail(env, email, fetchImpl);
}

export async function sendMagicLink(env, { email, redirectTo }, fetchImpl = fetch) {
  const clean = cleanEmail(email);
  if (!clean || !redirectTo) return { ok: false, error: 'email' };
  const url = base(env) + '/auth/v1/otp?redirect_to=' + encodeURIComponent(redirectTo);
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      apikey: env.SUPABASE_ANON_KEY,
      authorization: 'Bearer ' + env.SUPABASE_ANON_KEY,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ email: clean, create_user: false })
  });
  if (res.status === 429) return { ok: false, error: 'rate_limited', status: 429 };
  if (!res.ok) return { ok: false, error: 'signin_send', status: res.status };
  return { ok: true };
}

export function dbFromEnv(env, fetchImpl = fetch) {
  return {
    async getProject(id) {
      const q = 'projects?id=eq.' + encodeURIComponent(id) + '&select=id,owner,name,edit_until,pdf_path';
      const res = await rest(env, fetchImpl, q, { headers: serviceHeaders(env) });
      if (!res.ok || !Array.isArray(res.data) || !res.data.length) return null;
      return res.data[0];
    },
    async insertProject(row) {
      const res = await rest(env, fetchImpl, 'projects', {
        method: 'POST',
        headers: serviceHeaders(env, 'return=representation'),
        body: JSON.stringify(row)
      });
      if (res.status === 409) return { conflict: true };
      if (!res.ok) return { error: 'Could not create the project.' };
      return { row: Array.isArray(res.data) ? res.data[0] : res.data };
    },
    async findEntitlement(sessionId) {
      const q = 'entitlements?stripe_session_id=eq.' + encodeURIComponent(sessionId) + '&select=id,edit_until,project_id,owner';
      const res = await rest(env, fetchImpl, q, { headers: serviceHeaders(env) });
      if (!res.ok || !Array.isArray(res.data) || !res.data.length) return null;
      return res.data[0];
    },
    async insertEntitlement(row) {
      const res = await rest(env, fetchImpl, 'entitlements', {
        method: 'POST',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify(row)
      });
      if (res.status === 409) return false;
      if (!res.ok) throw new Error('entitlement insert failed');
      return true;
    },
    async setEditUntil(projectId, editUntil) {
      const q = 'projects?id=eq.' + encodeURIComponent(projectId);
      const res = await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ edit_until: editUntil })
      });
      if (!res.ok) throw new Error('edit window update failed');
    },
    async findOpenCheckout(owner, projectId) {
      const purpose = projectId ? 'project_id=eq.' + encodeURIComponent(projectId) : 'project_id=is.null';
      const q = 'pending_checkouts?owner=eq.' + encodeURIComponent(owner) + '&status=eq.open&' + purpose + '&select=id,reserved_project_id,stripe_session_id,checkout_url,return_origin,guest_key&limit=1';
      const res = await rest(env, fetchImpl, q, { headers: serviceHeaders(env) });
      if (!res.ok || !Array.isArray(res.data) || !res.data.length) return null;
      return res.data[0];
    },
    async findOpenGuestCheckout(guestKey) {
      const q = 'pending_checkouts?guest_key=eq.' + encodeURIComponent(guestKey) + '&status=eq.open&select=id,reserved_project_id,stripe_session_id,checkout_url,return_origin,guest_key&limit=1';
      const res = await rest(env, fetchImpl, q, { headers: serviceHeaders(env) });
      if (!res.ok || !Array.isArray(res.data) || !res.data.length) return null;
      return res.data[0];
    },
    async findCheckoutBySession(sessionId) {
      const q = 'pending_checkouts?stripe_session_id=eq.' + encodeURIComponent(sessionId) + '&select=id,owner,reserved_project_id,stripe_session_id,status,return_origin,guest_key,signin_sent_at&limit=1';
      const res = await rest(env, fetchImpl, q, { headers: serviceHeaders(env) });
      if (!res.ok || !Array.isArray(res.data) || !res.data.length) return null;
      return res.data[0];
    },
    async insertPending(row) {
      const res = await rest(env, fetchImpl, 'pending_checkouts', {
        method: 'POST',
        headers: serviceHeaders(env, 'return=representation'),
        body: JSON.stringify(row)
      });
      if (res.status === 409) return { conflict: true };
      if (!res.ok) return { error: 'Could not start checkout.' };
      return { row: Array.isArray(res.data) ? res.data[0] : res.data };
    },
    async attachSession(id, stripeSessionId, checkoutUrl) {
      const q = 'pending_checkouts?id=eq.' + encodeURIComponent(id);
      const res = await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ stripe_session_id: stripeSessionId, checkout_url: checkoutUrl })
      });
      if (!res.ok) throw new Error('checkout session save failed');
    },
    async attachCheckoutOwner(sessionId, owner) {
      const q = 'pending_checkouts?stripe_session_id=eq.' + encodeURIComponent(sessionId);
      await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ owner })
      });
    },
    async claimSigninSend(sessionId, sentAt) {
      const q = 'pending_checkouts?stripe_session_id=eq.' + encodeURIComponent(sessionId) + '&signin_sent_at=is.null';
      const res = await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=representation'),
        body: JSON.stringify({ signin_sent_at: sentAt })
      });
      return !!(res.ok && Array.isArray(res.data) && res.data.length);
    },
    async clearSigninSend(sessionId) {
      const q = 'pending_checkouts?stripe_session_id=eq.' + encodeURIComponent(sessionId);
      await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ signin_sent_at: null })
      });
    },
    async markCheckout(id, status) {
      const q = 'pending_checkouts?id=eq.' + encodeURIComponent(id);
      await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ status })
      });
    },
    async completeCheckout(sessionId) {
      const q = 'pending_checkouts?stripe_session_id=eq.' + encodeURIComponent(sessionId);
      await rest(env, fetchImpl, q, {
        method: 'PATCH',
        headers: serviceHeaders(env, 'return=minimal'),
        body: JSON.stringify({ status: 'complete' })
      });
    }
  };
}
