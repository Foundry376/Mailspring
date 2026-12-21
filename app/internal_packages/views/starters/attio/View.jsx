import React, { useEffect, useRef, useState } from 'react';
import {
  Briefcase,
  Building2,
  Check,
  Circle,
  ExternalLink,
  KeyRound,
  ListChecks,
  ListTodo,
  Mail,
  MapPin,
  Phone,
  RefreshCw,
  StickyNote,
  UserPlus,
} from 'lucide-react';
import {
  credentialFetch,
  getContent,
  useCredentialStatus,
  useSelectedThread,
  ui,
} from '@mailspring/view';

// The Attio record for a person in the open thread, read and written with the user's API key.
// The key never reaches this View: credentialFetch asks Mailspring to send each request with it
// attached.

const API = 'https://api.attio.com';

const DUE_OPTIONS = [
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In 1 week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
];

class AttioError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const RETRIES = 6;

// A person takes about ten requests, and Mailspring allows a burst of 20 credentialed requests
// and then about one a second, so a rate-limited request backs off and tries again, jittered so
// a blocked batch doesn't retry at once. It wasn't sent (Mailspring's limit) or wasn't processed
// (Attio's 429), so a write is safe too. A person load that was left (`load.live` false) stops.
async function attio(path, options = {}, attempt = 0) {
  const { method = 'GET', body, load } = options;
  if (load && !load.live) throw new AttioError(0, 'Cancelled.');
  const retry = async () => {
    await wait(Math.min(8000, 1000 * 2 ** attempt) * (0.5 + Math.random()));
    return attio(path, options, attempt + 1);
  };
  let res;
  try {
    res = await credentialFetch('attio', `${API}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err.code === 'limit' && attempt < RETRIES) return retry();
    throw new AttioError(
      0,
      err.code === 'limit' ? 'Too many Attio requests. Try again in a minute.' : err.message
    );
  }
  if (res.status === 429 && attempt < RETRIES) return retry();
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

/** What doesn't depend on the person: workspace member and list names. */
async function loadAccount() {
  const [members, lists] = await Promise.all([
    attio('/v2/workspace_members'),
    // Entries fall back to a list's slug, so a key that can't read list settings still works.
    attio('/v2/lists').catch(() => []),
  ]);
  return {
    members: Object.fromEntries(
      members.map((m) => [
        m.id.workspace_member_id,
        [m.first_name, m.last_name].filter(Boolean).join(' ') || m.email_address,
      ])
    ),
    lists: Object.fromEntries(lists.map((l) => [l.id.list_id, l.name])),
  };
}

// A list's stage is its status attribute, which each list names differently.
function stageOf(entry) {
  const status = Object.values(entry.entry_values || {})
    .flat()
    .find((v) => v.active_until == null && v.status);
  return status ? status.status.title : null;
}

/** The lists `recordId` is on, with its stage in each. */
async function loadEntries(listNames, object, recordId, load) {
  const entries = await attio(`/v2/objects/${object}/records/${recordId}/entries`, { load });
  return Promise.all(
    entries.map(async (e) => {
      const entry = await attio(`/v2/lists/${e.list_id}/entries/${e.entry_id}`, { load });
      return {
        id: e.entry_id,
        list: listNames[e.list_id] || e.list_api_slug,
        stage: stageOf(entry),
      };
    })
  );
}

// Deals are off until a workspace admin turns them on, and then the object isn't found.
async function loadDeals(recordId, load) {
  try {
    return await attio('/v2/objects/deals/records/query', {
      load,
      method: 'POST',
      body: {
        filter: { associated_people: { target_object: 'people', target_record_id: recordId } },
      },
    });
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function loadPerson(account, email, load) {
  const [person] = await attio('/v2/objects/people/records/query', {
    load,
    method: 'POST',
    body: { filter: { email_addresses: email }, limit: 1 },
  });
  if (!person) {
    // Not in Attio yet, but their company may be.
    const companies = await attio('/v2/objects/companies/records/query', {
      load,
      method: 'POST',
      body: { filter: { domains: email.split('@')[1] }, limit: 1 },
    });
    return { person: null, company: { value: companies[0] || null } };
  }
  const companyId = first(person, 'company')?.target_record_id;
  const recordId = person.id.record_id;
  const [company, tasks, notes, deals, ownLists, companyLists] = await Promise.all([
    settle(
      companyId
        ? attio(`/v2/objects/companies/records/${companyId}`, { load })
        : Promise.resolve(null)
    ),
    settle(
      attio(`/v2/tasks?linked_object=people&linked_record_id=${recordId}&is_completed=false`, {
        load,
      })
    ),
    settle(attio(`/v2/notes?parent_object=people&parent_record_id=${recordId}&limit=50`, { load })),
    settle(loadDeals(recordId, load)),
    settle(loadEntries(account.lists, 'people', recordId, load)),
    settle(
      companyId ? loadEntries(account.lists, 'companies', companyId, load) : Promise.resolve([])
    ),
  ]);
  const via = first(company.value, 'name')?.value;
  const listsError = ownLists.error || companyLists.error;
  const lists = listsError
    ? { error: listsError }
    : { value: [...ownLists.value, ...companyLists.value.map((e) => ({ ...e, via }))] };
  return { person, company, tasks, notes, deals, lists };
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

function dueLabel(iso) {
  const days = Math.round(
    (new Date(iso).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 86400000
  );
  if (days === 0) return 'Due today';
  if (days === 1) return 'Due tomorrow';
  if (days < 0) return `Overdue · ${shortDate(iso)}`;
  return `Due ${shortDate(iso)}`;
}

function money(value) {
  if (!value || value.currency_value == null) return null;
  try {
    return new Intl.NumberFormat([], {
      style: 'currency',
      currency: value.currency_code || 'USD',
      maximumFractionDigits: 0,
    }).format(value.currency_value);
  } catch {
    return Number(value.currency_value).toLocaleString();
  }
}

function place(location) {
  if (!location) return null;
  return [location.locality, location.region, location.country_code].filter(Boolean).join(', ');
}

function splitName(name, email) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length || lc(parts[0]) === lc(email)) return { firstName: '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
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

function Empty({ children }) {
  return <div className="text-xs text-ms-muted">{children}</div>;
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
  const companyName = first(data.company.value, 'name')?.value;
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

const ACTIONS = [
  { id: 'note', icon: StickyNote, label: 'Note' },
  { id: 'email', icon: Mail, label: 'Email' },
  { id: 'task', icon: ListTodo, label: 'Task' },
];

// Attio's API can't add an email to a timeline (it syncs mail itself, from Gmail and Outlook
// only), so Email saves the latest message as a note.
function emailNote(message, content) {
  const who = (c) => (c.name && c.name !== c.email ? `${c.name} <${c.email}>` : c.email);
  const header = [
    `From: ${message.from ? who(message.from) : ''}`,
    message.to.length && `To: ${message.to.map(who).join(', ')}`,
    message.cc.length && `Cc: ${message.cc.map(who).join(', ')}`,
    `Date: ${new Date(message.date).toLocaleString()}`,
  ].filter(Boolean);
  return `${header.join('\n')}\n\n${content.text || message.snippet || ''}`.trim();
}

// Note, email and task: what Attio's own inbox extensions let you do from a message.
function QuickActions({ thread, messages, person, onCreated, savedIds }) {
  const [mode, setMode] = useState(null);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [due, setDue] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // The thread's reply drafts are in its messages too, and must not be saved as sent mail.
  const latest = messages.filter((m) => !m.draft).pop();
  const parent = { parent_object: 'people', parent_record_id: person.id.record_id };
  const savedKey = latest && `${person.id.record_id}:${latest.id}`;

  const open = (next) => {
    setError(null);
    setMode(mode === next ? null : next);
    setTitle(thread.subject || '');
    setText(next === 'task' ? `Follow up: ${thread.subject || 'conversation'}` : '');
  };

  const run = async (fn) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setMode(null);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const saveNote = () =>
    run(async () => {
      const note = await attio('/v2/notes', {
        method: 'POST',
        body: {
          data: { ...parent, title: title.trim(), format: 'plaintext', content: text.trim() },
        },
      });
      onCreated('notes', note);
    });

  const saveEmail = () =>
    run(async () => {
      const content = (await getContent([latest.id]))[latest.id];
      const note = await attio('/v2/notes', {
        method: 'POST',
        body: {
          data: {
            ...parent,
            title: latest.subject || thread.subject || 'Email',
            format: 'plaintext',
            content: emailNote(latest, content),
          },
        },
      });
      savedIds.add(savedKey);
      onCreated('notes', note);
    });

  const createTask = () =>
    run(async () => {
      const deadline = new Date();
      deadline.setDate(deadline.getDate() + due);
      deadline.setHours(9, 0, 0, 0);
      const task = await attio('/v2/tasks', {
        method: 'POST',
        body: {
          data: {
            content: text.trim(),
            format: 'plaintext',
            deadline_at: deadline.toISOString(),
            is_completed: false,
            linked_records: [{ target_object: 'people', target_record_id: person.id.record_id }],
            assignees: [],
          },
        },
      });
      onCreated('tasks', task);
    });

  const saved = latest && savedIds.has(savedKey);
  return (
    <div className="space-y-2">
      <div className="flex gap-2">
        {ACTIONS.filter((a) => a.id !== 'email' || latest).map(({ id, icon: Icon, label }) => (
          <button
            key={id}
            onClick={() => open(id)}
            className={`min-w-0 flex-1 px-2 ${mode === id ? 'ms-button-primary' : 'ms-button'}`}
          >
            <Icon size={13} /> {label}
          </button>
        ))}
      </div>
      {mode && (
        <Card>
          {mode === 'note' && (
            <>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Title"
                className="ms-input"
              />
              <textarea
                autoFocus
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Start typing to leave a note…"
                className="ms-input mt-2 resize-none"
              />
              <button
                disabled={busy || !title.trim() || !text.trim()}
                onClick={saveNote}
                className="ms-button-primary mt-2"
              >
                {busy ? 'Saving…' : 'Save note'}
              </button>
            </>
          )}
          {mode === 'task' && (
            <>
              <input
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                className="ms-input"
              />
              <div className="mt-2 flex items-center gap-2">
                <select
                  value={due}
                  onChange={(e) => setDue(Number(e.target.value))}
                  className="ms-input w-auto flex-1 py-1"
                >
                  {DUE_OPTIONS.map((o) => (
                    <option key={o.days} value={o.days}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <button
                  disabled={busy || !text.trim()}
                  onClick={createTask}
                  className="ms-button-primary"
                >
                  {busy ? 'Creating…' : 'Create task'}
                </button>
              </div>
            </>
          )}
          {mode === 'email' && latest && (
            <>
              <div className="text-xs text-ms-muted">Save the latest message as a note:</div>
              <div className="mt-1.5 truncate font-medium">{latest.subject || thread.subject}</div>
              <div className="truncate text-xs text-ms-muted">
                {latest.isSent ? 'You' : latest.from?.name || latest.from?.email} ·{' '}
                {shortDate(latest.date)}
              </div>
              <button
                disabled={busy || saved}
                onClick={saveEmail}
                className="ms-button-primary mt-2"
              >
                {saved ? (
                  <>
                    <Check size={13} /> Saved
                  </>
                ) : busy ? (
                  'Saving…'
                ) : (
                  'Save as note'
                )}
              </button>
            </>
          )}
          {error && <div className="mt-2 text-xs text-ms-danger">{error.message}</div>}
        </Card>
      )}
    </div>
  );
}

// Tasks with no deadline sort after the dated ones.
const byDeadline = (a, b) =>
  (a.deadline_at ? 0 : 1) - (b.deadline_at ? 0 : 1) ||
  String(a.deadline_at).localeCompare(String(b.deadline_at));

function TasksCard({ section, onComplete }) {
  const open = [...(section.value || [])].sort(byDeadline);
  return (
    <Card icon={ListTodo} title="Tasks" aside={open.length > 0 && `${open.length} open`}>
      {section.error ? (
        <SectionError error={section.error} />
      ) : open.length === 0 ? (
        <Empty>No open tasks.</Empty>
      ) : (
        <div className="space-y-2">
          {open.map((t) => {
            const overdue =
              t.deadline_at && new Date(t.deadline_at) < new Date(new Date().setHours(0, 0, 0, 0));
            return (
              <div key={t.id.task_id} className="flex items-start gap-2">
                <button
                  onClick={() => onComplete(t)}
                  title="Mark complete"
                  className="group mt-0.5 shrink-0 text-ms-muted hover:text-ms-success"
                >
                  <Circle size={15} className="group-hover:hidden" />
                  <Check size={15} className="hidden group-hover:block" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate">{t.content_plaintext || 'Untitled task'}</div>
                  <div className={`text-[11px] ${overdue ? 'text-ms-danger' : 'text-ms-muted'}`}>
                    {t.deadline_at ? dueLabel(t.deadline_at) : 'No due date'}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function NotesCard({ section }) {
  const notes = [...(section.value || [])]
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
    .slice(0, 5);
  return (
    <Card icon={StickyNote} title="Notes">
      {section.error ? (
        <SectionError error={section.error} />
      ) : notes.length === 0 ? (
        <Empty>No notes yet.</Empty>
      ) : (
        <div className="space-y-2.5">
          {notes.map((n) => (
            <div key={n.id.note_id} className="min-w-0">
              <div className="flex items-baseline gap-2">
                <span className="flex-1 truncate font-medium">{n.title || 'Untitled note'}</span>
                <span className="shrink-0 text-[11px] text-ms-muted">
                  {shortDate(n.created_at)}
                </span>
              </div>
              {n.content_plaintext && (
                <div className="line-clamp-3 whitespace-pre-line text-xs text-ms-muted">
                  {n.content_plaintext}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function DealsCard({ account, section }) {
  if (!section.error && !section.value) return null;
  const deals = section.value || [];
  return (
    <Card icon={Briefcase} title="Deals" aside={deals.length > 0 && deals.length}>
      {section.error ? (
        <SectionError error={section.error} />
      ) : deals.length === 0 ? (
        <Empty>No deals.</Empty>
      ) : (
        <div className="-my-1 divide-y divide-ms-border">
          {deals.map((deal) => {
            const stage = first(deal, 'stage')?.status;
            const owner = account.members[first(deal, 'owner')?.referenced_actor_id];
            return (
              <div
                key={deal.id.record_id}
                onClick={() => ui.openExternal(deal.web_url)}
                className="cursor-pointer py-2"
              >
                <div className="flex items-baseline gap-2">
                  <span className="flex-1 truncate hover:text-ms-accent">
                    {first(deal, 'name')?.value || 'Untitled deal'}
                  </span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {money(first(deal, 'value'))}
                  </span>
                </div>
                <div className="truncate text-[11px] text-ms-muted">
                  <span className={stage?.celebration_enabled ? 'text-ms-success' : ''}>
                    {stage?.title}
                  </span>
                  {owner && <span> · {owner}</span>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function ListsCard({ section }) {
  const entries = section.value || [];
  if (!section.error && entries.length === 0) return null;
  return (
    <Card icon={ListChecks} title="Lists">
      {section.error ? (
        <SectionError error={section.error} />
      ) : (
        <div className="space-y-1.5">
          {entries.map((e) => (
            <div key={e.id} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate">
                {e.list}
                {e.via && <span className="text-xs text-ms-muted"> · {e.via}</span>}
              </span>
              {e.stage && <span className="shrink-0 text-xs text-ms-muted">{e.stage}</span>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function NewPersonCard({ email, who, company, onCreate }) {
  const [fields, setFields] = useState(() => ({ ...splitName(who?.name, email), jobTitle: '' }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setFields({ ...fields, [key]: e.target.value });
  const companyName = first(company, 'name')?.value || first(company, 'domains')?.domain;

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await onCreate(fields, company);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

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
      <div className="my-3 rounded-md bg-ms-panel px-3 py-2 text-xs text-ms-muted">
        {company
          ? `Not in Attio yet, but ${companyName} is. They'll be added to it.`
          : "This person isn't in Attio yet."}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input
          value={fields.firstName}
          onChange={set('firstName')}
          placeholder="First name"
          className="ms-input"
        />
        <input
          value={fields.lastName}
          onChange={set('lastName')}
          placeholder="Last name"
          className="ms-input"
        />
        <input
          value={fields.jobTitle}
          onChange={set('jobTitle')}
          placeholder="Job title"
          className="ms-input col-span-2"
        />
      </div>
      <button disabled={busy} onClick={create} className="ms-button-primary mt-3 w-full">
        <UserPlus size={13} /> {busy ? 'Adding…' : 'Add to Attio'}
      </button>
      {error && <div className="mt-2 text-xs text-ms-danger">{error.message}</div>}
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
  const savedIds = useRef(new Set());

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
    const load = { live: true };
    setError(null);
    setData(cache.current.get(email) || null);
    if (!cache.current.has(email)) {
      loadPerson(account, email, load).then(
        (result) => {
          // A load that was left may have stopped partway, so it isn't cached.
          if (!load.live) return;
          cache.current.set(email, result);
          setData(result);
        },
        (err) => load.live && setError(err)
      );
    }
    return () => {
      load.live = false;
    };
  }, [account, email, nonce]);

  const reload = (all) => {
    if (all) {
      cache.current.clear();
      setAccount(null);
      setData(null);
    } else {
      cache.current.delete(email);
    }
    setError(null);
    setNonce((n) => n + 1);
  };

  const shownEmail = useRef(email);
  shownEmail.current = email;

  // Writes update the cached person from Attio's response rather than reading it again.
  // `forEmail` is the person the write was for, who may no longer be the one shown, or may have
  // been dropped from the cache by a Refresh that already reads the new data.
  const update = (forEmail, fn) => {
    const prev = cache.current.get(forEmail);
    if (!prev) return;
    const next = fn(prev);
    cache.current.set(forEmail, next);
    if (shownEmail.current === forEmail) setData(next);
  };

  const onCreated = (type, record) =>
    update(email, (d) => ({ ...d, [type]: { value: [record, ...(d[type].value || [])] } }));

  // Attio's personal-name values need all three parts.
  const onCreatePerson = async (fields, company) => {
    const [firstName, lastName, jobTitle] = [
      fields.firstName,
      fields.lastName,
      fields.jobTitle,
    ].map((f) => f.trim());
    const fullName = [firstName, lastName].filter(Boolean).join(' ');
    await attio('/v2/objects/people/records', {
      method: 'POST',
      body: {
        data: {
          values: {
            email_addresses: [email],
            ...(fullName && {
              name: [{ first_name: firstName, last_name: lastName, full_name: fullName }],
            }),
            ...(jobTitle && { job_title: jobTitle }),
            ...(company && {
              company: [{ target_object: 'companies', target_record_id: company.id.record_id }],
            }),
          },
        },
      },
    });
    reload(false);
  };

  const onCompleteTask = async (task) => {
    try {
      await attio(`/v2/tasks/${task.id.task_id}`, {
        method: 'PATCH',
        body: { data: { is_completed: true } },
      });
      update(email, (d) => ({
        ...d,
        tasks: { value: d.tasks.value.filter((t) => t.id.task_id !== task.id.task_id) },
      }));
    } catch (err) {
      setError(err);
    }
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
        <SectionError error={error} />
        <div className="mt-3 flex gap-2">
          <button className="ms-button" onClick={() => reload(true)}>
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
    body = (
      <NewPersonCard
        key={email}
        email={email}
        who={who}
        company={data.company.value}
        onCreate={onCreatePerson}
      />
    );
  } else {
    body = (
      <>
        <PersonCard account={account} data={data} email={email} />
        {error && <div className="px-1 text-xs text-ms-danger">{error.message}</div>}
        <QuickActions
          key={`${selected.thread.id}:${email}`}
          thread={selected.thread}
          messages={selected.messages}
          person={data.person}
          onCreated={onCreated}
          savedIds={savedIds.current}
        />
        <TasksCard section={data.tasks} onComplete={onCompleteTask} />
        <DealsCard account={account} section={data.deals} />
        <ListsCard section={data.lists} />
        <CompanyCard section={data.company} />
        <NotesCard section={data.notes} />
      </>
    );
  }

  return (
    <div className="space-y-2.5 pb-4 text-[13px] text-ms-text">
      <ParticipantPicker others={others} email={email} onPick={setPicked} />
      {body}
      {attioKey.connected && selected && (
        <button
          onClick={() => reload(true)}
          className="flex items-center gap-1 px-1 text-xs text-ms-muted hover:text-ms-text"
        >
          <RefreshCw size={11} /> Refresh from Attio
        </button>
      )}
    </div>
  );
}
