import React, { useEffect, useRef, useState } from 'react';
import { Building2, ExternalLink, KeyRound, Mail, MapPin, Phone, RefreshCw } from 'lucide-react';
import { credentialFetch, useCredentialStatus, useSelectedThread, ui } from '@mailspring/view';

// The Attio record for a person in the open thread, read and written with the user's API key.
// The key never reaches this View: credentialFetch asks Mailspring to send each request with it
// attached.

const API = 'https://api.attio.com';

class AttioError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function attio(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await credentialFetch('attio', `${API}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new AttioError(
      0,
      err.code === 'limit' ? 'Too many Attio requests. Try again in a minute.' : err.message
    );
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new AttioError(res.status, json.message || `Attio returned ${res.status}.`);
  return json.data;
}

const lc = (s) => String(s ?? '').toLowerCase();
// Each section loads on its own, so one the key can't read shows its error without hiding the rest.
const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  );

// Attio keeps every value an attribute has had; the current ones have no active_until.
const values = (record, slug) =>
  (record?.values?.[slug] || []).filter((v) => v.active_until == null);
const first = (record, slug) => values(record, slug)[0];

/** What doesn't depend on the person: workspace member names. */
async function loadAccount() {
  const members = await attio('/v2/workspace_members');
  return {
    members: Object.fromEntries(
      members.map((m) => [
        m.id.workspace_member_id,
        [m.first_name, m.last_name].filter(Boolean).join(' ') || m.email_address,
      ])
    ),
  };
}

async function loadPerson(email) {
  const [person] = await attio('/v2/objects/people/records/query', {
    method: 'POST',
    body: { filter: { email_addresses: email }, limit: 1 },
  });
  if (!person) return { person: null };
  const companyId = first(person, 'company')?.target_record_id;
  const company = await settle(
    companyId ? attio(`/v2/objects/companies/records/${companyId}`) : Promise.resolve(null)
  );
  return { person, company };
}

// ── Formatting ───────────────────────────────────────────────────────────────

function shortDate(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(
    [],
    sameYear
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' }
  );
}

function place(location) {
  if (!location) return null;
  return [location.locality, location.region, location.country_code].filter(Boolean).join(', ');
}

function initials(name) {
  return String(name || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

// ── Pieces ───────────────────────────────────────────────────────────────────

function Card({ icon: Icon, title, aside, children }) {
  return (
    <section className="ms-card">
      {title && (
        <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ms-heading">
          <Icon size={13} className="text-ms-muted" />
          <span className="flex-1">{title}</span>
          {aside && (
            <span className="font-normal normal-case tracking-normal text-ms-muted">{aside}</span>
          )}
        </div>
      )}
      {children}
    </section>
  );
}

function SectionError({ error }) {
  return <div className="text-xs text-ms-danger">{error.message}</div>;
}

function OpenLink({ href, title = 'Open in Attio' }) {
  return (
    <button
      onClick={() => ui.openExternal(href)}
      title={title}
      className="shrink-0 text-ms-muted hover:text-ms-accent"
    >
      <ExternalLink size={13} />
    </button>
  );
}

function Avatar({ name }) {
  return (
    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-ms-accent text-[14px] font-semibold text-white">
      {initials(name)}
    </div>
  );
}

function Fact({ label, children }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] text-ms-muted">{label}</div>
      <div className="truncate">{children}</div>
    </div>
  );
}

function PersonCard({ account, data, email }) {
  const p = data.person;
  const name = first(p, 'name')?.full_name || email;
  const companyName = first(data.company?.value, 'name')?.value;
  const subtitle = [first(p, 'job_title')?.value, companyName]
    .filter((part) => part && part !== name)
    .join(' at ');
  const phone = first(p, 'phone_numbers');
  const location = place(first(p, 'primary_location'));
  // Interactions and connection strength are enriched, which not every Attio plan includes.
  const facts = [
    ['Last email', shortDate(first(p, 'last_email_interaction')?.interacted_at)],
    ['Next meeting', shortDate(first(p, 'next_calendar_interaction')?.interacted_at)],
    [
      'Strongest connection',
      account.members[first(p, 'strongest_connection_user')?.referenced_actor_id],
    ],
    ['Added', shortDate(p.created_at)],
  ].filter(([, value]) => value);
  return (
    <Card>
      <div className="flex items-start gap-3">
        <Avatar name={name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-ms-heading">{name}</span>
            <OpenLink href={p.web_url} />
          </div>
          {subtitle && <div className="truncate text-xs">{subtitle}</div>}
        </div>
      </div>
      <div className="mt-3 space-y-1 text-xs text-ms-muted">
        <div className="flex items-center gap-2">
          <Mail size={12} className="shrink-0" /> <span className="truncate">{email}</span>
        </div>
        {phone && (
          <div className="flex items-center gap-2">
            <Phone size={12} className="shrink-0" />{' '}
            <span className="truncate">{phone.original_phone_number || phone.phone_number}</span>
          </div>
        )}
        {location && (
          <div className="flex items-center gap-2">
            <MapPin size={12} className="shrink-0" /> <span className="truncate">{location}</span>
          </div>
        )}
      </div>
      <div className="-mx-[var(--ms-card-padding-top,15px)] my-3 border-t border-ms-border" />
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
        {facts.map(([label, value]) => (
          <Fact key={label} label={label}>
            {value}
          </Fact>
        ))}
      </div>
    </Card>
  );
}

function CompanyCard({ section }) {
  if (!section.error && !section.value) return null;
  const c = section.value;
  const domain = first(c, 'domains')?.domain;
  const name = first(c, 'name')?.value || domain;
  const detail = [
    ...values(c, 'categories')
      .slice(0, 2)
      .map((v) => v.option.title),
    first(c, 'employee_range')?.option.title,
    place(first(c, 'primary_location')),
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card icon={Building2} title="Company">
      {section.error ? (
        <SectionError error={section.error} />
      ) : (
        <div>
          <div className="flex items-center gap-1.5">
            <span className="truncate font-medium">{name}</span>
            <OpenLink href={c.web_url} title="Open company in Attio" />
          </div>
          {domain && domain !== name && (
            <div className="truncate text-xs text-ms-muted">{domain}</div>
          )}
          {detail && <div className="truncate text-xs text-ms-muted">{detail}</div>}
        </div>
      )}
    </Card>
  );
}

function NotInAttioCard({ email, who }) {
  return (
    <Card>
      <div className="flex items-center gap-3">
        <Avatar name={who?.name || email} />
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold text-ms-heading">
            {who?.name || email}
          </div>
          <div className="truncate text-xs text-ms-muted">{email}</div>
        </div>
      </div>
      <div className="mt-3 rounded-md bg-ms-panel px-3 py-2 text-xs text-ms-muted">
        This person isn't in Attio yet.
      </div>
    </Card>
  );
}

function ConnectCard({ onConnect }) {
  return (
    <Card>
      <div className="flex flex-col items-center px-1 py-3 text-center">
        <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-ms-panel text-ms-accent">
          <KeyRound size={20} />
        </div>
        <div className="text-[15px] font-semibold text-ms-heading">Connect Attio</div>
        <p className="mt-1.5 text-xs text-ms-muted">
          See the Attio record for the people you email: their lists, deals, tasks and notes. Add
          notes and tasks, or save an email as a note, without leaving your inbox.
        </p>
        <button className="ms-button-primary mt-4" onClick={onConnect}>
          Connect Attio
        </button>
        <p className="mt-3 text-[11px] text-ms-muted">
          Mailspring keeps your API key in the system keychain. This View never sees it.
        </p>
      </div>
    </Card>
  );
}

function LoadingCard() {
  return (
    <Card>
      <div className="flex animate-pulse items-center gap-3">
        <div className="h-10 w-10 rounded-full bg-ms-panel" />
        <div className="flex-1 space-y-2">
          <div className="h-3 w-2/3 rounded bg-ms-panel" />
          <div className="h-2.5 w-1/2 rounded bg-ms-panel" />
        </div>
      </div>
      <div className="mt-4 grid animate-pulse grid-cols-2 gap-3">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="h-7 rounded bg-ms-panel" />
        ))}
      </div>
    </Card>
  );
}

function ParticipantPicker({ others, email, onPick }) {
  if (others.length < 2) return null;
  return (
    <div className="flex flex-wrap gap-1">
      {others.slice(0, 6).map((p) => (
        <button
          key={p.email}
          onClick={() => onPick(lc(p.email))}
          title={p.email}
          className={`max-w-[9rem] truncate rounded-full border px-2 py-0.5 text-[11px] ${lc(p.email) === email ? 'border-ms-accent bg-ms-bg text-ms-accent' : 'border-ms-border text-ms-muted hover:text-ms-text'}`}
        >
          {(p.name || p.email).split(' ')[0]}
        </button>
      ))}
    </div>
  );
}

// ── Panel ────────────────────────────────────────────────────────────────────

export default function AttioPanel() {
  const attioKey = useCredentialStatus('attio');
  const selected = useSelectedThread();
  const [picked, setPicked] = useState(null);
  const [account, setAccount] = useState(null);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);
  const cache = useRef(new Map());
  // Bumped by Refresh, so a load that started before it can't refill the cache with old data.
  const generation = useRef(0);

  const others = (selected?.thread.participants || []).filter((p) => !p.isMe);
  const lastInbound = selected && [...selected.messages].reverse().find((m) => !m.isSent && m.from);
  const defaultEmail = lc(lastInbound?.from?.email || others[0]?.email);
  const email = others.some((p) => lc(p.email) === picked) ? picked : defaultEmail;
  const who = others.find((p) => lc(p.email) === email) || lastInbound?.from;

  useEffect(() => {
    if (!attioKey.connected || account) return;
    loadAccount().then(setAccount, setError);
  }, [attioKey.connected, account, nonce]);

  useEffect(() => {
    if (!account || !email) return;
    let live = true;
    setError(null);
    setData(cache.current.get(email) || null);
    if (!cache.current.has(email)) {
      const started = generation.current;
      loadPerson(email).then(
        (result) => {
          if (started === generation.current) cache.current.set(email, result);
          if (live) setData(result);
        },
        (err) => live && setError(err)
      );
    }
    return () => {
      live = false;
    };
  }, [account, email, nonce]);

  const reload = () => {
    generation.current += 1;
    cache.current.clear();
    setAccount(null);
    setData(null);
    setError(null);
    setNonce((n) => n + 1);
  };

  let body;
  if (attioKey.loading) {
    body = null;
  } else if (!attioKey.connected) {
    body = <ConnectCard onConnect={attioKey.connect} />;
  } else if (!selected || !email) {
    body = null;
  } else if (error && !data) {
    body = (
      <Card>
        <div className="text-xs text-ms-danger">{error.message}</div>
        <div className="mt-3 flex gap-2">
          <button className="ms-button" onClick={reload}>
            Try again
          </button>
          {(error.status === 401 || error.status === 403) && (
            <button className="ms-button" onClick={attioKey.connect}>
              Replace key
            </button>
          )}
        </div>
      </Card>
    );
  } else if (!data || !account) {
    body = <LoadingCard />;
  } else if (!data.person) {
    body = <NotInAttioCard email={email} who={who} />;
  } else {
    body = (
      <>
        <PersonCard account={account} data={data} email={email} />
        <CompanyCard section={data.company} />
      </>
    );
  }

  return (
    <div className="space-y-2.5 pb-4 text-[13px] text-ms-text">
      <ParticipantPicker others={others} email={email} onPick={setPicked} />
      {body}
      {attioKey.connected && selected && (
        <button
          onClick={reload}
          className="flex items-center gap-1 px-1 text-xs text-ms-muted hover:text-ms-text"
        >
          <RefreshCw size={11} /> Refresh from Attio
        </button>
      )}
    </div>
  );
}
