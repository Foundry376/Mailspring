import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Briefcase,
  Building2,
  CalendarDays,
  Check,
  Circle,
  ExternalLink,
  KeyRound,
  ListTodo,
  Mail,
  Phone,
  PhoneCall,
  RefreshCw,
  StickyNote,
  Ticket,
  UserPlus,
} from 'lucide-react';
import {
  credentialFetch,
  getContent,
  useCredentialStatus,
  useSelectedThread,
  ui,
} from '@mailspring/view';

// The HubSpot record for a person in the open thread, read and written with the user's service
// key. The key never reaches this View: credentialFetch asks Mailspring to send each request
// with it attached.

const API = 'https://api.hubapi.com';

const PROPS = {
  contacts: [
    'firstname',
    'lastname',
    'email',
    'jobtitle',
    'company',
    'phone',
    'lifecyclestage',
    'hs_lead_status',
    'hubspot_owner_id',
    'notes_last_contacted',
    'hs_analytics_source',
    'createdate',
  ],
  companies: ['name', 'domain', 'industry', 'numberofemployees', 'city', 'phone'],
  deals: ['dealname', 'amount', 'dealstage', 'closedate', 'deal_currency_code'],
  tickets: ['subject', 'hs_pipeline_stage', 'hs_ticket_priority', 'createdate'],
  tasks: ['hs_task_subject', 'hs_task_status', 'hs_task_priority', 'hs_timestamp'],
  notes: ['hs_note_body', 'hs_timestamp'],
  calls: ['hs_call_title', 'hs_call_body', 'hs_call_direction', 'hs_timestamp'],
  meetings: ['hs_meeting_title', 'hs_meeting_body', 'hs_meeting_start_time', 'hs_timestamp'],
};

// HubSpot's default association types (HUBSPOT_DEFINED), from the record being created to the contact.
const TO_CONTACT = { notes: 202, tasks: 204, emails: 198 };
const CONTACT_TO_COMPANY = 279;

const DUE_OPTIONS = [
  { label: 'Tomorrow', days: 1 },
  { label: 'In 3 days', days: 3 },
  { label: 'In 1 week', days: 7 },
  { label: 'In 2 weeks', days: 14 },
];

class HubSpotError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Answers null for 404, which is how HubSpot says "no contact with that email".
async function hubspot(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await credentialFetch('hubspot', `${API}${path}`, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    throw new HubSpotError(
      0,
      err.code === 'limit' ? 'Too many HubSpot requests. Try again in a minute.' : err.message
    );
  }
  if (res.status === 404) return null;
  const json = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new HubSpotError(res.status, json.message || `HubSpot returned ${res.status}.`);
  return json;
}

const lc = (s) => String(s ?? '').toLowerCase();
const unique = (xs) => [...new Set(xs)];
// HubSpot enum values (IN_PROGRESS, ORGANIC_SEARCH) as words.
const humanize = (value) => {
  const words = lc(value).replace(/_/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const associated = (record, type) =>
  unique((record.associations?.[type]?.results || []).map((r) => r.id));
// Each section loads on its own, so one the key can't read (tickets need their own scope)
// shows its error without hiding the rest.
const settle = (promise) =>
  promise.then(
    (value) => ({ value }),
    (error) => ({ error })
  );
const toContact = (type, contactId) => [
  {
    to: { id: contactId },
    types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: TO_CONTACT[type] }],
  },
];

// Association lists hold every id in no particular order. HubSpot ids increase over time, so
// the 100 highest (a batch read's limit) are the newest.
async function batchRead(type, ids) {
  if (!ids.length) return [];
  const newest = [...ids].sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(-100);
  const inputs = newest.map((id) => ({ id }));
  const res = await hubspot(`/crm/v3/objects/${type}/batch/read`, {
    method: 'POST',
    body: { properties: PROPS[type], inputs },
  });
  return res.results;
}

function searchByContact(type, contactId, sorts, limit = 10) {
  return hubspot(`/crm/v3/objects/${type}/search`, {
    method: 'POST',
    body: {
      filterGroups: [
        { filters: [{ propertyName: 'associations.contact', operator: 'EQ', value: contactId }] },
      ],
      properties: PROPS[type],
      sorts,
      limit,
    },
  }).then((r) => r?.results || []);
}

function stagesOf(pipelines) {
  const stages = {};
  for (const pipeline of pipelines?.results || []) {
    for (const s of pipeline.stages) {
      stages[s.id] = {
        label: s.label,
        closed: s.metadata?.isClosed === 'true',
        probability: Number(s.metadata?.probability ?? 0),
      };
    }
  }
  return stages;
}

const optionsOf = (property) =>
  (property?.options || [])
    .filter((o) => !o.hidden)
    .sort((a, b) => a.displayOrder - b.displayOrder);

/** What doesn't depend on the person: currency, pipeline stages, property options, owner names. */
async function loadAccount() {
  const [details, dealPipelines, ticketPipelines, lifecycle, leadStatus] = await Promise.all([
    hubspot('/account-info/v3/details'),
    hubspot('/crm/v3/pipelines/deals'),
    hubspot('/crm/v3/pipelines/tickets').catch(() => null),
    hubspot('/crm/v3/properties/contacts/lifecyclestage'),
    hubspot('/crm/v3/properties/contacts/hs_lead_status'),
  ]);
  return {
    currency: details?.companyCurrency || 'USD',
    dealStages: stagesOf(dealPipelines),
    ticketStages: stagesOf(ticketPipelines),
    options: { lifecyclestage: optionsOf(lifecycle), hs_lead_status: optionsOf(leadStatus) },
    owners: {},
  };
}

function ownerName(account, id) {
  if (!id) return Promise.resolve(null);
  if (!(id in account.owners)) {
    account.owners[id] = hubspot(`/crm/v3/owners/${id}`)
      .then((o) => (o ? [o.firstName, o.lastName].filter(Boolean).join(' ') || o.email : null))
      .catch(() => null);
  }
  return account.owners[id];
}

async function loadPerson(account, email) {
  const contact = await hubspot(
    `/crm/v3/objects/contacts/${encodeURIComponent(email)}?idProperty=email&properties=${PROPS.contacts}&associations=companies,deals,tasks,notes,calls,meetings`
  );
  if (!contact) {
    // Not a contact yet, but their company may already be in HubSpot.
    const match = await hubspot('/crm/v3/objects/companies/search', {
      method: 'POST',
      body: {
        filterGroups: [
          { filters: [{ propertyName: 'domain', operator: 'EQ', value: email.split('@')[1] }] },
        ],
        properties: PROPS.companies,
        limit: 1,
      },
    });
    return { contact: null, companies: { value: match?.results || [] } };
  }
  const [companies, deals, tickets, tasks, notes, calls, meetings, owner] = await Promise.all([
    settle(batchRead('companies', associated(contact, 'companies'))),
    settle(batchRead('deals', associated(contact, 'deals'))),
    settle(
      searchByContact('tickets', contact.id, [
        { propertyName: 'createdate', direction: 'DESCENDING' },
      ])
    ),
    settle(batchRead('tasks', associated(contact, 'tasks'))),
    settle(batchRead('notes', associated(contact, 'notes'))),
    settle(batchRead('calls', associated(contact, 'calls'))),
    settle(batchRead('meetings', associated(contact, 'meetings'))),
    ownerName(account, contact.properties.hubspot_owner_id),
  ]);
  return { contact, companies, deals, tickets, tasks, notes, calls, meetings, owner, emails: [] };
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

function money(amount, currency) {
  if (amount == null || amount === '') return null;
  try {
    return new Intl.NumberFormat([], {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(Number(amount));
  } catch {
    return Number(amount).toLocaleString();
  }
}

function plainText(html) {
  return new DOMParser().parseFromString(html || '', 'text/html').body.textContent.trim();
}

function asHtml(text) {
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<p>${escaped.replace(/\n/g, '<br>')}</p>`;
}

function splitName(name, email) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length || lc(parts[0]) === lc(email)) return { firstname: '', lastname: '' };
  return { firstname: parts[0], lastname: parts.slice(1).join(' ') };
}

function initials(name) {
  return String(name || '?')
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('');
}

function activityOf(person) {
  const at = (p) => p.hs_timestamp;
  const items = [
    ...(person.notes.value || []).map((n) => ({
      id: n.id,
      icon: StickyNote,
      title: 'Note',
      body: plainText(n.properties.hs_note_body),
      at: at(n.properties),
    })),
    ...(person.calls.value || []).map((c) => ({
      id: c.id,
      icon: PhoneCall,
      title:
        c.properties.hs_call_title ||
        (c.properties.hs_call_direction === 'INBOUND' ? 'Inbound call' : 'Call'),
      body: plainText(c.properties.hs_call_body),
      at: at(c.properties),
    })),
    ...(person.meetings.value || []).map((m) => ({
      id: m.id,
      icon: CalendarDays,
      title: m.properties.hs_meeting_title || 'Meeting',
      body: plainText(m.properties.hs_meeting_body),
      at: m.properties.hs_meeting_start_time || at(m.properties),
    })),
    ...person.emails.map((e) => ({
      id: e.id,
      icon: Mail,
      title: e.properties.hs_email_subject || 'Email',
      body: 'Logged from Mailspring',
      at: at(e.properties),
    })),
  ];
  return items.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 8);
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

function OpenLink({ href, title = 'Open in HubSpot' }) {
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
      <div className="truncate">{children || '—'}</div>
    </div>
  );
}

function PropertySelect({ label, value, options, onChange }) {
  const [saving, setSaving] = useState(false);
  const change = async (e) => {
    setSaving(true);
    try {
      await onChange(e.target.value);
    } finally {
      setSaving(false);
    }
  };
  return (
    <label className="block min-w-0">
      <span className="text-[11px] text-ms-muted">{label}</span>
      <select
        value={value || ''}
        onChange={change}
        disabled={saving}
        className="ms-input mt-0.5 py-1 text-[13px]"
      >
        <option value="">—</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function ContactCard({ account, person, onUpdate }) {
  const p = person.contact.properties;
  const name = [p.firstname, p.lastname].filter(Boolean).join(' ') || p.email;
  const company = person.companies.value?.[0]?.properties.name || p.company;
  const subtitle = [p.jobtitle, company].filter((part) => part && part !== name).join(' at ');
  return (
    <Card>
      <div className="flex items-start gap-3">
        <Avatar name={name} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold text-ms-heading">{name}</span>
            <OpenLink href={person.contact.url} />
          </div>
          {subtitle && <div className="truncate text-xs">{subtitle}</div>}
        </div>
      </div>
      <div className="mt-3 space-y-1 text-xs">
        <div className="flex items-center gap-2 truncate text-ms-muted">
          <Mail size={12} className="shrink-0" /> <span className="truncate">{p.email}</span>
        </div>
        {p.phone && (
          <div className="flex items-center gap-2 text-ms-muted">
            <Phone size={12} className="shrink-0" /> <span className="truncate">{p.phone}</span>
          </div>
        )}
      </div>
      <div className="-mx-[var(--ms-card-padding-top,15px)] my-3 border-t border-ms-border" />
      <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 text-[13px]">
        <PropertySelect
          label="Lifecycle stage"
          value={p.lifecyclestage}
          options={account.options.lifecyclestage}
          onChange={(v) => onUpdate('lifecyclestage', v)}
        />
        <PropertySelect
          label="Lead status"
          value={p.hs_lead_status}
          options={account.options.hs_lead_status}
          onChange={(v) => onUpdate('hs_lead_status', v)}
        />
        <Fact label="Contact owner">{person.owner}</Fact>
        <Fact label="Last contacted">{shortDate(p.notes_last_contacted)}</Fact>
        <Fact label="Original source">
          {p.hs_analytics_source && humanize(p.hs_analytics_source)}
        </Fact>
        <Fact label="Create date">{shortDate(p.createdate)}</Fact>
      </div>
    </Card>
  );
}

const ACTIONS = [
  { id: 'note', icon: StickyNote, label: 'Note' },
  { id: 'email', icon: Mail, label: 'Email' },
  { id: 'task', icon: ListTodo, label: 'Task' },
];

// Note, email and task: what HubSpot's own inbox extensions let you do from a message.
function QuickActions({ thread, messages, contact, onCreated, loggedIds }) {
  const [mode, setMode] = useState(null);
  const [text, setText] = useState('');
  const [due, setDue] = useState(3);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  // The thread's reply drafts are in its messages too, and must not be logged as sent mail.
  const latest = messages.filter((m) => !m.draft).pop();

  const open = (next) => {
    setError(null);
    setMode(mode === next ? null : next);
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
      const note = await hubspot('/crm/v3/objects/notes', {
        method: 'POST',
        body: {
          properties: { hs_timestamp: new Date().toISOString(), hs_note_body: asHtml(text.trim()) },
          associations: toContact('notes', contact.id),
        },
      });
      onCreated('notes', note);
    });

  const createTask = () =>
    run(async () => {
      const dueAt = new Date();
      dueAt.setDate(dueAt.getDate() + due);
      dueAt.setHours(9, 0, 0, 0);
      const task = await hubspot('/crm/v3/objects/tasks', {
        method: 'POST',
        body: {
          properties: {
            hs_task_subject: text.trim(),
            hs_task_status: 'NOT_STARTED',
            hs_task_priority: 'NONE',
            hs_task_type: 'TODO',
            hs_timestamp: dueAt.toISOString(),
          },
          associations: toContact('tasks', contact.id),
        },
      });
      onCreated('tasks', task);
    });

  const logEmail = () =>
    run(async () => {
      const content = (await getContent([latest.id]))[latest.id];
      const person = (c) =>
        c && {
          email: c.email,
          firstName: splitName(c.name, c.email).firstname,
          lastName: splitName(c.name, c.email).lastname,
        };
      const email = await hubspot('/crm/v3/objects/emails', {
        method: 'POST',
        body: {
          properties: {
            hs_timestamp: latest.date,
            hs_email_direction: latest.isSent ? 'EMAIL' : 'INCOMING_EMAIL',
            hs_email_status: 'SENT',
            hs_email_subject: latest.subject || thread.subject,
            hs_email_text: content?.text || latest.snippet || '',
            hs_email_headers: JSON.stringify({
              from: person(latest.from),
              to: latest.to.map(person),
              cc: latest.cc.map(person),
            }),
          },
          associations: toContact('emails', contact.id),
        },
      });
      loggedIds.add(latest.id);
      onCreated('emails', email);
    });

  const logged = latest && loggedIds.has(latest.id);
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
              <textarea
                autoFocus
                rows={4}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Start typing to leave a note…"
                className="ms-input resize-none"
              />
              <button
                disabled={busy || !text.trim()}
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
              <div className="text-xs text-ms-muted">
                Log the latest message to the contact's timeline:
              </div>
              <div className="mt-1.5 truncate font-medium">{latest.subject || thread.subject}</div>
              <div className="truncate text-xs text-ms-muted">
                {latest.isSent ? 'You' : latest.from?.name || latest.from?.email} ·{' '}
                {shortDate(latest.date)}
              </div>
              <button
                disabled={busy || logged}
                onClick={logEmail}
                className="ms-button-primary mt-2"
              >
                {logged ? (
                  <>
                    <Check size={13} /> Logged
                  </>
                ) : busy ? (
                  'Logging…'
                ) : (
                  'Log email'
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

function TasksCard({ section, onComplete }) {
  const open = (section.value || [])
    .filter((t) => t.properties.hs_task_status !== 'COMPLETED')
    .sort((a, b) =>
      String(a.properties.hs_timestamp).localeCompare(String(b.properties.hs_timestamp))
    );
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
              new Date(t.properties.hs_timestamp) < new Date(new Date().setHours(0, 0, 0, 0));
            return (
              <div key={t.id} className="flex items-start gap-2">
                <button
                  onClick={() => onComplete(t)}
                  title="Mark complete"
                  className="group mt-0.5 shrink-0 text-ms-muted hover:text-ms-success"
                >
                  <Circle size={15} className="group-hover:hidden" />
                  <Check size={15} className="hidden group-hover:block" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate">{t.properties.hs_task_subject || 'Untitled task'}</div>
                  <div className={`text-[11px] ${overdue ? 'text-ms-danger' : 'text-ms-muted'}`}>
                    {dueLabel(t.properties.hs_timestamp)}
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

function DealsCard({ account, section }) {
  const deals = section.value || [];
  const isClosed = (d) => !!account.dealStages[d.properties.dealstage]?.closed;
  const open = deals.filter((d) => !isClosed(d));
  const currencies = unique(open.map((d) => d.properties.deal_currency_code || account.currency));
  // Amounts in different currencies don't add up to one total.
  const total =
    currencies.length === 1 &&
    money(
      open.reduce((sum, d) => sum + Number(d.properties.amount || 0), 0),
      currencies[0]
    );
  return (
    <Card
      icon={Briefcase}
      title="Deals"
      aside={open.length > 0 && [`${open.length} open`, total].filter(Boolean).join(' · ')}
    >
      {section.error ? (
        <SectionError error={section.error} />
      ) : deals.length === 0 ? (
        <Empty>No deals.</Empty>
      ) : (
        <div className="-my-1 divide-y divide-ms-border">
          {[...open, ...deals.filter(isClosed)].map((deal) => {
            const p = deal.properties;
            const stage = account.dealStages[p.dealstage] || {
              label: p.dealstage,
              closed: false,
              probability: 0,
            };
            const won = stage.closed && stage.probability >= 1;
            return (
              <div
                key={deal.id}
                onClick={() => ui.openExternal(deal.url)}
                className={`cursor-pointer py-2 ${stage.closed && !won ? 'opacity-60' : ''}`}
              >
                <div className="flex items-baseline gap-2">
                  <span className="flex-1 truncate hover:text-ms-accent">{p.dealname}</span>
                  <span className="shrink-0 font-medium tabular-nums">
                    {money(p.amount, p.deal_currency_code || account.currency)}
                  </span>
                </div>
                <div className="flex items-center gap-1 text-[11px] text-ms-muted">
                  <span className={`truncate ${won ? 'text-ms-success' : ''}`}>{stage.label}</span>
                  {!stage.closed && p.closedate && (
                    <span className="shrink-0">· closes {shortDate(p.closedate)}</span>
                  )}
                </div>
                {!stage.closed && (
                  <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-ms-border">
                    <div
                      className="h-full rounded-full bg-ms-accent"
                      style={{ width: `${Math.round(stage.probability * 100)}%` }}
                    />
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function TicketsCard({ account, section }) {
  // Tickets need their own scope (crm.objects.tickets.read). Without it the card stays out of
  // the way rather than showing an error on every contact.
  if (section.error?.status === 403) return null;
  const tickets = section.value || [];
  const open = tickets.filter((t) => !account.ticketStages[t.properties.hs_pipeline_stage]?.closed);
  return (
    <Card icon={Ticket} title="Tickets" aside={open.length > 0 && `${open.length} open`}>
      {section.error ? (
        <SectionError error={section.error} />
      ) : tickets.length === 0 ? (
        <Empty>No tickets.</Empty>
      ) : (
        <div className="space-y-2">
          {tickets.slice(0, 5).map((t) => {
            const p = t.properties;
            const stage = account.ticketStages[p.hs_pipeline_stage];
            return (
              <div
                key={t.id}
                onClick={() => ui.openExternal(t.url)}
                className={`cursor-pointer ${stage?.closed ? 'opacity-60' : ''}`}
              >
                <div className="truncate hover:text-ms-accent">
                  {p.subject || 'Untitled ticket'}
                </div>
                <div className="flex items-center gap-1 text-[11px] text-ms-muted">
                  <span className="truncate">{stage?.label || humanize(p.hs_pipeline_stage)}</span>
                  {p.hs_ticket_priority && (
                    <span
                      className={`shrink-0 ${p.hs_ticket_priority === 'HIGH' ? 'text-ms-danger' : ''}`}
                    >
                      · {humanize(p.hs_ticket_priority)} priority
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function CompanyRow({ company }) {
  const p = company.properties;
  const detail = [
    p.industry && humanize(p.industry),
    p.numberofemployees && `${Number(p.numberofemployees).toLocaleString()} employees`,
    p.city,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <div>
      <div className="flex items-center gap-1.5">
        <span className="truncate font-medium">{p.name || p.domain}</span>
        <OpenLink href={company.url} title="Open company in HubSpot" />
      </div>
      {p.domain && p.name && <div className="truncate text-xs text-ms-muted">{p.domain}</div>}
      {detail && <div className="truncate text-xs text-ms-muted">{detail}</div>}
    </div>
  );
}

function CompaniesCard({ section }) {
  const companies = section.value || [];
  if (!section.error && companies.length === 0) return null;
  return (
    <Card icon={Building2} title={companies.length > 1 ? 'Companies' : 'Company'}>
      {section.error ? (
        <SectionError error={section.error} />
      ) : (
        <div className="space-y-2">
          {companies.map((c) => (
            <CompanyRow key={c.id} company={c} />
          ))}
        </div>
      )}
    </Card>
  );
}

function ActivityCard({ person }) {
  const items = activityOf(person);
  const failed = [person.notes, person.calls, person.meetings].find((s) => s.error);
  return (
    <Card icon={Activity} title="Recent activity">
      {failed && <SectionError error={failed.error} />}
      {!failed && items.length === 0 && <Empty>No notes, calls or meetings yet.</Empty>}
      <div className="space-y-2.5">
        {items.map((item) => (
          <div key={item.id} className="flex gap-2">
            <item.icon size={13} className="mt-0.5 shrink-0 text-ms-muted" />
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline gap-2">
                <span className="flex-1 truncate font-medium">{item.title}</span>
                <span
                  className={`shrink-0 text-[11px] ${new Date(item.at) > new Date() ? 'text-ms-accent' : 'text-ms-muted'}`}
                >
                  {new Date(item.at) > new Date()
                    ? `Upcoming · ${shortDate(item.at)}`
                    : shortDate(item.at)}
                </span>
              </div>
              {item.body && (
                <div className="line-clamp-3 whitespace-pre-line text-xs text-ms-muted">
                  {item.body}
                </div>
              )}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

function NewContactCard({ email, who, companies, onCreate }) {
  const company = companies[0];
  const [fields, setFields] = useState(() => ({ ...splitName(who?.name, email), jobtitle: '' }));
  const [withCompany, setWithCompany] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key) => (e) => setFields({ ...fields, [key]: e.target.value });

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      await onCreate(fields, withCompany ? company : null);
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
          ? `Not a contact yet, but ${company.properties.name || company.properties.domain} is in HubSpot.`
          : "This person isn't in your HubSpot CRM yet."}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <input
          value={fields.firstname}
          onChange={set('firstname')}
          placeholder="First name"
          className="ms-input"
        />
        <input
          value={fields.lastname}
          onChange={set('lastname')}
          placeholder="Last name"
          className="ms-input"
        />
        <input
          value={fields.jobtitle}
          onChange={set('jobtitle')}
          placeholder="Job title"
          className="ms-input col-span-2"
        />
      </div>
      {company && (
        <label className="mt-2 flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={withCompany}
            onChange={(e) => setWithCompany(e.target.checked)}
          />
          Associate with {company.properties.name || company.properties.domain}
        </label>
      )}
      <button disabled={busy} onClick={create} className="ms-button-primary mt-3 w-full">
        <UserPlus size={13} /> {busy ? 'Creating…' : 'Create contact'}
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
        <div className="text-[15px] font-semibold text-ms-heading">Connect HubSpot</div>
        <p className="mt-1.5 text-xs text-ms-muted">
          See the CRM record for the people you email: deals, tasks, tickets and recent activity.
          Log emails, notes and follow-up tasks without leaving your inbox.
        </p>
        <button className="ms-button-primary mt-4" onClick={onConnect}>
          Connect HubSpot
        </button>
        <p className="mt-3 text-[11px] text-ms-muted">
          Mailspring keeps your service key in the system keychain. This View never sees it.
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

export default function HubSpotPanel() {
  const hubspotKey = useCredentialStatus('hubspot');
  const selected = useSelectedThread();
  const [picked, setPicked] = useState(null);
  const [account, setAccount] = useState(null);
  const [person, setPerson] = useState(null);
  const [error, setError] = useState(null);
  const [nonce, setNonce] = useState(0);
  const cache = useRef(new Map());
  // Bumped by Refresh, so a load that started before it can't refill the cache with old data.
  const generation = useRef(0);
  const loggedIds = useRef(new Set());

  const others = (selected?.thread.participants || []).filter((p) => !p.isMe);
  const lastInbound = selected && [...selected.messages].reverse().find((m) => !m.isSent && m.from);
  const defaultEmail = lc(lastInbound?.from?.email || others[0]?.email);
  const email = others.some((p) => lc(p.email) === picked) ? picked : defaultEmail;
  const who = others.find((p) => lc(p.email) === email) || lastInbound?.from;

  useEffect(() => {
    if (!hubspotKey.connected || account) return;
    loadAccount().then(setAccount, setError);
  }, [hubspotKey.connected, account, nonce]);

  useEffect(() => {
    if (!account || !email) return;
    let live = true;
    setError(null);
    setPerson(cache.current.get(email) || null);
    if (!cache.current.has(email)) {
      const started = generation.current;
      loadPerson(account, email).then(
        (result) => {
          if (started === generation.current) cache.current.set(email, result);
          if (live) setPerson(result);
        },
        (err) => live && setError(err)
      );
    }
    return () => {
      live = false;
    };
  }, [account, email, nonce]);

  const reload = (all) => {
    generation.current += 1;
    if (all) {
      cache.current.clear();
      setAccount(null);
      setPerson(null);
    } else {
      cache.current.delete(email);
    }
    setError(null);
    setNonce((n) => n + 1);
  };

  const shownEmail = useRef(email);
  shownEmail.current = email;

  // Writes update the cached record from HubSpot's response rather than reading it again:
  // HubSpot's search index takes a few seconds to include new records. `forEmail` is the
  // person the write was for, who may no longer be the one shown, or may have been dropped
  // from the cache by a Refresh that already reads the new data.
  const update = (forEmail, fn) => {
    const prev = cache.current.get(forEmail);
    if (!prev) return;
    const next = fn(prev);
    cache.current.set(forEmail, next);
    if (shownEmail.current === forEmail) setPerson(next);
  };

  const onCreated = (type, record) =>
    update(email, (p) =>
      type === 'emails'
        ? { ...p, emails: [record, ...p.emails] }
        : { ...p, [type]: { value: [record, ...(p[type].value || [])] } }
    );

  const onUpdateProperty = async (name, value) => {
    const path = `/crm/v3/objects/contacts/${person.contact.id}`;
    const set = (v) => hubspot(path, { method: 'PATCH', body: { properties: { [name]: v } } });
    const current = person.contact.properties[name];
    const order = (v) => account.options[name].findIndex((o) => o.value === v);
    try {
      // HubSpot only moves a lifecycle stage forward; going back means clearing it first. If
      // the new value then fails, put the old one back rather than leave the stage empty.
      let contact;
      if (name === 'lifecyclestage' && current && value && order(value) < order(current)) {
        await set('');
        contact = await set(value).catch(async (err) => {
          await set(current);
          throw err;
        });
      } else {
        contact = await set(value);
      }
      update(email, (p) => ({
        ...p,
        contact: { ...p.contact, properties: { ...p.contact.properties, ...contact.properties } },
      }));
    } catch (err) {
      setError(err);
    }
  };

  const onCompleteTask = async (task) => {
    try {
      const done = await hubspot(`/crm/v3/objects/tasks/${task.id}`, {
        method: 'PATCH',
        body: { properties: { hs_task_status: 'COMPLETED' } },
      });
      update(email, (p) => ({
        ...p,
        tasks: {
          value: p.tasks.value.map((t) =>
            t.id === task.id ? { ...t, properties: { ...t.properties, ...done.properties } } : t
          ),
        },
      }));
    } catch (err) {
      setError(err);
    }
  };

  const onCreateContact = async (fields, company) => {
    await hubspot('/crm/v3/objects/contacts', {
      method: 'POST',
      body: {
        properties: { email, ...fields },
        associations: company
          ? [
              {
                to: { id: company.id },
                types: [
                  { associationCategory: 'HUBSPOT_DEFINED', associationTypeId: CONTACT_TO_COMPANY },
                ],
              },
            ]
          : [],
      },
    });
    reload(false);
  };

  let body;
  if (hubspotKey.loading) {
    body = null;
  } else if (!hubspotKey.connected) {
    body = <ConnectCard onConnect={hubspotKey.connect} />;
  } else if (!selected || !email) {
    body = null;
  } else if (error && !person) {
    body = (
      <Card>
        <div className="text-xs text-ms-danger">{error.message}</div>
        <div className="mt-3 flex gap-2">
          <button className="ms-button" onClick={() => reload(true)}>
            Try again
          </button>
          {(error.status === 401 || error.status === 403) && (
            <button className="ms-button" onClick={hubspotKey.connect}>
              Replace key
            </button>
          )}
        </div>
      </Card>
    );
  } else if (!person || !account) {
    body = <LoadingCard />;
  } else if (!person.contact) {
    body = (
      <NewContactCard
        key={email}
        email={email}
        who={who}
        companies={person.companies.value}
        onCreate={onCreateContact}
      />
    );
  } else {
    body = (
      <>
        <ContactCard account={account} person={person} onUpdate={onUpdateProperty} />
        {error && <div className="px-1 text-xs text-ms-danger">{error.message}</div>}
        <QuickActions
          key={email}
          thread={selected.thread}
          messages={selected.messages}
          contact={person.contact}
          onCreated={onCreated}
          loggedIds={loggedIds.current}
        />
        <TasksCard section={person.tasks} onComplete={onCompleteTask} />
        <DealsCard account={account} section={person.deals} />
        <TicketsCard account={account} section={person.tickets} />
        <CompaniesCard section={person.companies} />
        <ActivityCard person={person} />
      </>
    );
  }

  return (
    <div className="space-y-2.5 pb-4 text-[13px] text-ms-text">
      <ParticipantPicker others={others} email={email} onPick={setPicked} />
      {body}
      {hubspotKey.connected && selected && (
        <button
          onClick={() => reload(true)}
          className="flex items-center gap-1 px-1 text-xs text-ms-muted hover:text-ms-text"
        >
          <RefreshCw size={11} /> Refresh from HubSpot
        </button>
      )}
    </div>
  );
}
