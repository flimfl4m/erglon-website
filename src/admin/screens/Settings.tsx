// Settings (owners): enquiry retention, the DeepL key (10.5). Where enquiries are emailed is read-only.
import { useEffect, useState, type FormEvent } from 'react';
import { get, post } from '../api';
import { errorText, fieldErrors } from '../messages';
import { Check, ErrorNotice, Loading, Notice, PageHead, TextField, toast, useLoad } from '../ui';

interface SettingsData {
  enquiry_retention_months: number;
  deepl_key_set: boolean;
  deepl_key_last4: string | null;
  translator: string;
  curl: boolean;
  enquiries_to: string;
  mail_from: string;
}

export function Settings() {
  const { data, error, loading, setData } = useLoad(() => get<{ settings: SettingsData }>('settings'), []);
  const [months, setMonths] = useState('24');
  const [key, setKey] = useState('');
  const [removeKey, setRemoveKey] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<string | null>(null);
  const s = data?.settings;

  useEffect(() => {
    if (s) setMonths(String(s.enquiry_retention_months));
  }, [s]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await post<{ settings: SettingsData }>('settings', { action: 'save', enquiry_retention_months: months, deepl_key: key, remove_deepl_key: removeKey });
      setData(r);
      setKey('');
      setRemoveKey(false);
      toast('Settings saved.');
    } catch (err) {
      setErrors(fieldErrors(err));
      toast(errorText(err), 'error');
    } finally {
      setBusy(false);
    }
  }

  async function testKey() {
    setTest(null);
    try {
      const r = await post<{ usage: { character_count: number; character_limit: number } }>('settings', { action: 'test_key', deepl_key: key });
      setTest(`The key works. This period: ${r.usage.character_count.toLocaleString('en-GB')} of ${r.usage.character_limit.toLocaleString('en-GB')} characters used.`);
    } catch (err) {
      setTest(errorText(err));
    }
  }

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNotice error={error} />;
  if (!s) return null;

  return (
    <>
      <PageHead title="Settings" />
      <form className="stack" onSubmit={submit} noValidate>
        <section className="panel stack" aria-labelledby="set-enq">
          <h2 id="set-enq">Enquiries</h2>
          <dl className="kv">
            <dt>Enquiries are emailed to</dt>
            <dd>{s.enquiries_to || '—'} (set when the site is deployed; ask the agency to change it)</dd>
            <dt>Sent from</dt>
            <dd>{s.mail_from || '—'}</dd>
          </dl>
          <TextField
            label="Keep enquiries for (months)"
            value={months}
            onChange={setMonths}
            inputMode="numeric"
            error={errors.enquiry_retention_months}
            hint="Older enquiries are deleted automatically, for data protection. Between 1 and 120."
          />
        </section>
        <section className="panel stack" aria-labelledby="set-deepl">
          <h2 id="set-deepl">Machine translation (DeepL)</h2>
          <p className="muted">
            With a DeepL API key, each product’s, category’s and news post’s Translations tab can fill missing and outdated fields automatically. Machine
            translations are marked until someone checks them. Without a key, everything else works as normal.
          </p>
          {!s.curl ? <Notice kind="warn">This server’s PHP has no cURL extension, so it can’t reach DeepL.</Notice> : null}
          <p>{s.deepl_key_set ? <>A key is saved (ending in <code>{s.deepl_key_last4}</code>).</> : 'No key is saved.'}</p>
          <TextField
            label={s.deepl_key_set ? 'Replace the key' : 'DeepL API key'}
            value={key}
            onChange={setKey}
            type="password"
            autoComplete="off"
            error={errors.deepl_key}
            hint="From your DeepL account (API Free or API Pro). It is never shown again after saving."
          />
          {s.deepl_key_set ? <Check label="Remove the saved key" checked={removeKey} onChange={setRemoveKey} /> : null}
          <div className="row">
            <button type="button" className="btn" onClick={testKey} disabled={!key && !s.deepl_key_set}>
              Test key
            </button>
          </div>
          {test ? <Notice kind={test.startsWith('The key works') ? 'ok' : 'error'}>{test}</Notice> : null}
        </section>
        <div className="row">
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save settings'}
          </button>
        </div>
      </form>
    </>
  );
}
