import dns from 'dns/promises';

export async function checkEmailDomainMx(emailOrDomain: string): Promise<'valid' | 'invalid' | 'unknown'> {
  const raw = (emailOrDomain || '').trim().toLowerCase();
  const domain = raw.includes('@') ? raw.split('@')[1] || '' : raw;
  if (!domain || !domain.includes('.')) return 'invalid';

  try {
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('DNS_TIMEOUT')), 1800)
    );
    const records = await Promise.race([dns.resolveMx(domain), timeoutPromise]);
    if (Array.isArray(records) && records.length > 0) {
      return 'valid';
    }
    return 'invalid';
  } catch (err: any) {
    const code = err?.code || err?.message || '';
    if (code === 'ENOTFOUND' || code === 'ENODATA' || code === 'EREFUSED') {
      return 'invalid';
    }
    return 'unknown';
  }
}
