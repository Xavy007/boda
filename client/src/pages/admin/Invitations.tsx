import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { IconCopy, IconWhatsapp } from '@/components/Icons';
import { api, ApiError, downloadFile } from '@/lib/api';
import { canPickContacts, isAndroid, isMobileDevice, openInChromeUrl, parseVcard, pickContact, type PickedContact } from '@/lib/contacts';
import { copyText } from '@/lib/format';
import { canSeeGifts, fmtDateTime, type AdminInvitation, type DisplayStatus, type InvitationDetail, SIDE_LABELS, isCouple, type GuestSide } from './types';
import { EmptyState, Field, Modal, PageHeader, StatusBadge, useAdminMe, useToast } from './ui';

type Filter = 'TODOS' | DisplayStatus | 'BLOQUEADO';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'TODOS', label: 'Todos' },
  { value: 'NO_ENVIADO', label: 'No enviado' },
  { value: 'ENVIADO', label: 'Enviado' },
  { value: 'ABIERTO', label: 'Abierto' },
  { value: 'CONFIRMADO', label: 'Confirmado' },
  { value: 'RECHAZADO', label: 'Rechazado' },
  { value: 'BLOQUEADO', label: 'Bloqueado' },
];

type View = 'POR_ENVIAR' | 'ENVIADAS';

/** Ya enviada: se marcó como enviada, se abrió o ya respondieron */
const isSent = (i: AdminInvitation) => i.displayStatus !== 'NO_ENVIADO';

type SideFilter = 'TODOS' | GuestSide | 'SIN_LADO';

const SIDE_FILTERS: { value: SideFilter; label: string }[] = [
  { value: 'TODOS', label: 'Todos los lados' },
  ...(Object.keys(SIDE_LABELS) as GuestSide[]).map((s) => ({ value: s, label: SIDE_LABELS[s] })),
  { value: 'SIN_LADO', label: 'Sin asignar' },
];

type GiftFilter = 'TODOS' | 'CON' | 'SIN';

const GIFT_FILTERS: { value: GiftFilter; label: string }[] = [
  { value: 'TODOS', label: '🎁 Todos' },
  { value: 'CON', label: 'Con regalo' },
  { value: 'SIN', label: 'Sin regalo' },
];

const normalize =(s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

export default function Invitations() {
  const toast = useToast();
  const { role } = useAdminMe();
  const isAdmin = role === 'ADMIN';
  // Todos envían los links; los novios no ven estados ni respuestas
  const canSeeResponses = !isCouple(role);
  const showGifts = canSeeGifts(role);
  const [giftFor, setGiftFor] = useState<AdminInvitation | null>(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [items, setItems] = useState<AdminInvitation[] | null>(null);
  const [view, setView] = useState<View>('POR_ENVIAR');
  const [filter, setFilter] = useState<Filter>('TODOS');
  const [sideFilter, setSideFilter] = useState<SideFilter>('TODOS');
  const [giftFilter, setGiftFilter] = useState<GiftFilter>('TODOS');
  const [query, setQuery] = useState('');
  const [detailId, setDetailId] = useState<string | null>(null);
  const [contactFor, setContactFor] = useState<AdminInvitation | null>(null);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const [defaultMax, setDefaultMax] = useState(2);

  const load = useCallback(() => {
    api<AdminInvitation[]>('/api/admin/invitations')
      .then(setItems)
      .catch(() => toast('No se pudieron cargar las invitaciones', 'error'));
  }, [toast]);

  useEffect(load, [load]);
  useEffect(() => {
    if (!isAdmin) return;
    api<{ defaultMaxGuests: number }>('/api/admin/settings')
      .then((s) => setDefaultMax(s.defaultMaxGuests))
      .catch(() => undefined);
  }, [isAdmin]);

  // Las enviadas se ocultan de "Por enviar" y pasan a "Ya enviadas"
  const inView = useMemo(() => (items ?? []).filter((i) => isSent(i) === (view === 'ENVIADAS')), [items, view]);
  const viewCounts = useMemo(() => {
    const sent = (items ?? []).filter(isSent).length;
    return { POR_ENVIAR: (items?.length ?? 0) - sent, ENVIADAS: sent };
  }, [items]);

  const filtered = useMemo(() => {
    const q = normalize(query.trim());
    return inView.filter((i) => {
      if (q && !normalize(i.familyName).includes(q)) return false;
      if (sideFilter !== 'TODOS' && (i.side ?? 'SIN_LADO') !== sideFilter) return false;
      if (giftFilter !== 'TODOS' && Boolean(i.giftReceivedAt) !== (giftFilter === 'CON')) return false;
      if (view === 'POR_ENVIAR' || filter === 'TODOS') return true;
      if (filter === 'BLOQUEADO') return i.blockedCount > 0;
      return i.displayStatus === filter;
    });
  }, [inView, view, filter, sideFilter, giftFilter, query]);

  // Conteos de regalo dentro del lado elegido
  const giftCounts = useMemo(() => {
    const inSide = inView.filter((i) => sideFilter === 'TODOS' || (i.side ?? 'SIN_LADO') === sideFilter);
    const con = inSide.filter((i) => i.giftReceivedAt).length;
    return { TODOS: inSide.length, CON: con, SIN: inSide.length - con };
  }, [inView, sideFilter]);

  // Los conteos por estado respetan el lado elegido, y los de lado cuentan todas
  const counts = useMemo(() => {
    const c: Record<string, number> = { TODOS: 0, BLOQUEADO: 0 };
    for (const i of inView) {
      if (sideFilter !== 'TODOS' && (i.side ?? 'SIN_LADO') !== sideFilter) continue;
      c.TODOS++;
      c[i.displayStatus] = (c[i.displayStatus] ?? 0) + 1;
      if (i.blockedCount) c.BLOQUEADO++;
    }
    return c;
  }, [inView, sideFilter]);

  const sideCounts = useMemo(() => {
    const c: Record<string, number> = { TODOS: inView.length };
    for (const i of inView) c[i.side ?? 'SIN_LADO'] = (c[i.side ?? 'SIN_LADO'] ?? 0) + 1;
    return c;
  }, [inView]);

  const sendWhatsapp = async (inv: AdminInvitation) => {
    if (!inv.whatsappUrl && !isAdmin) {
      setContactFor(inv);
      return;
    }
    if (inv.whatsappUrl) {
      // Se abre en el mismo gesto del click para que el navegador no lo bloquee
      window.open(inv.whatsappUrl, '_blank', 'noopener');
    } else {
      await copyText(inv.whatsappText ?? '');
      toast('Sin teléfono: copiamos el mensaje para que lo envíes tú');
    }
    try {
      const { sentAt } = await api<{ sentAt: string }>(`/api/admin/invitations/${inv.id}/mark-sent`, { method: 'POST' });
      setItems((prev) => prev?.map((i) => (i.id === inv.id ? { ...i, sentAt, displayStatus: i.displayStatus === 'NO_ENVIADO' ? 'ENVIADO' : i.displayStatus } : i)) ?? null);
      if (!isSent(inv)) toast(`${inv.familyName}: pasó a "Ya enviadas"`);
    } catch {
      toast('No se pudo marcar como enviado', 'error');
    }
  };

  const removeOne = async (inv: AdminInvitation) => {
    if (!confirm(`¿Borrar la invitación de "${inv.familyName}"? Su link dejará de funcionar y no se puede deshacer.`)) return;
    try {
      await api(`/api/admin/invitations/${inv.id}`, { method: 'DELETE' });
      setItems((prev) => prev?.filter((i) => i.id !== inv.id) ?? null);
      toast('Invitación borrada');
    } catch {
      toast('No se pudo borrar la invitación', 'error');
    }
  };

  const copyLink = async (inv: AdminInvitation) => {
    if (inv.link && (await copyText(inv.link))) toast('Link copiado');
  };

  return (
    <>
      <PageHeader
        title="Invitaciones"
        subtitle={
          items
            ? `${items.length} familias · ${items.reduce((a, i) => a + i.maxGuests, 0)} cupos` +
              (showGifts ? ` · ${items.filter((i) => i.giftReceivedAt).length} regalos recibidos` : '')
            : undefined
        }
        actions={
          <>
            <button type="button" className="btn-primary" onClick={() => setCreating(true)}>+ Nueva</button>
            <button type="button" className="btn-outline" onClick={() => setImporting(true)}>Importar</button>
            {canSeeResponses && (
              <button type="button" className="btn-outline" onClick={() => downloadFile('/api/admin/export', 'invitados-boda.xlsx').catch(() => toast('Error al exportar', 'error'))}>
                Exportar
              </button>
            )}
            {isAdmin && Boolean(items?.length) && (
              <button type="button" className="btn border border-red-200 text-red-600" onClick={() => setDeletingAll(true)}>
                Borrar todas
              </button>
            )}
          </>
        }
      />

      <div className="mb-3 grid grid-cols-2 gap-2 rounded-2xl bg-ivory p-1" role="tablist" aria-label="Invitaciones por enviar o ya enviadas">
        {([
          ['POR_ENVIAR', 'Por enviar'],
          ['ENVIADAS', 'Ya enviadas'],
        ] as const).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={view === v}
            onClick={() => {
              setView(v);
              setFilter('TODOS');
            }}
            className={`min-h-[44px] rounded-xl text-sm font-semibold transition ${view === v ? 'bg-white text-ink shadow-sm' : 'text-ink/55'}`}
          >
            {label} <span className="opacity-60">{viewCounts[v]}</span>
          </button>
        ))}
      </div>

      <input
        type="search"
        className="input"
        placeholder="Buscar por nombre…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        aria-label="Buscar invitación"
      />
      <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
        {SIDE_FILTERS.filter((f) => f.value === 'TODOS' || sideCounts[f.value]).map((f) => (
          <button
            key={f.value}
            type="button"
            onClick={() => setSideFilter(f.value)}
            className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-medium transition ${sideFilter === f.value ? 'bg-gold text-on-gold' : 'bg-white text-ink/70 ring-1 ring-ink/10'}`}
          >
            {f.label} <span className="opacity-60">{sideCounts[f.value] ?? 0}</span>
          </button>
        ))}
      </div>
      {showGifts && (
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {GIFT_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setGiftFilter(f.value)}
              className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-medium transition ${giftFilter === f.value ? 'bg-sage text-on-sage' : 'bg-white text-ink/70 ring-1 ring-ink/10'}`}
            >
              {f.label} <span className="opacity-60">{giftCounts[f.value]}</span>
            </button>
          ))}
        </div>
      )}
      {canSeeResponses && view === 'ENVIADAS' && (
        <div className="no-scrollbar -mx-4 mt-3 flex gap-2 overflow-x-auto px-4 pb-1">
          {FILTERS.filter((f) => f.value !== 'NO_ENVIADO' && (isAdmin || f.value !== 'BLOQUEADO')).map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setFilter(f.value)}
              className={`min-h-[40px] shrink-0 rounded-full px-4 text-sm font-medium transition ${filter === f.value ? 'bg-ink text-white' : 'bg-white text-ink/70 ring-1 ring-ink/10'}`}
            >
              {f.label} <span className="opacity-60">{counts[f.value] ?? 0}</span>
            </button>
          ))}
        </div>
      )}

      <div className="mt-5 space-y-3">
        {items === null && <p className="text-sm text-ink/50">Cargando…</p>}
        {items && !filtered.length && (
          <EmptyState text={view === 'POR_ENVIAR' && !viewCounts.POR_ENVIAR ? '¡Todas las invitaciones ya fueron enviadas! 🎉' : 'No hay invitaciones con ese filtro.'} />
        )}
        {filtered.map((inv) => (
          <article key={inv.id} className="card !rounded-3xl p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <button type="button" onClick={() => (isAdmin ? setDetailId(inv.id) : setContactFor(inv))} className="min-w-0 text-left">
                <p className="truncate font-serif text-2xl leading-tight hover:text-gold">{inv.familyName}</p>
                {inv.side && <span className="mr-1.5 mt-1 inline-block rounded-full bg-ink/5 px-2.5 py-0.5 text-[11px] font-semibold text-ink/60">{SIDE_LABELS[inv.side]}</span>}
                {showGifts && inv.giftReceivedAt && (
                  <span className="mt-1 inline-block rounded-full bg-gold/15 px-2.5 py-0.5 text-[11px] font-semibold text-gold" title={inv.giftNote ?? undefined}>
                    🎁 Regalo recibido
                  </span>
                )}
                <p className="mt-1 text-xs text-ink/50">
                  {canSeeResponses && inv.status === 'CONFIRMADO' ? `${inv.attendingCount} de ${inv.maxGuests} asisten${inv.respondentName ? ` (${inv.respondentName})` : ''}` : `${inv.maxGuests} cupos`}
                  {isAdmin && ` · ${inv.deviceCount}/${inv.maxDevices} dispositivos`}
                  {inv.contactPhone ? ` · ${inv.contactPhone}` : ' · sin teléfono'}
                </p>
              </button>
              {canSeeResponses && (
                <div className="flex flex-wrap gap-1.5">
                  <StatusBadge status={inv.displayStatus} />
                  {isAdmin && inv.blockedCount > 0 && <StatusBadge status="BLOQUEADO" />}
                </div>
              )}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button type="button" onClick={() => sendWhatsapp(inv)} className="btn min-h-[44px] bg-[#25D366] px-4 text-white">
                <IconWhatsapp className="h-5 w-5" />
                {inv.sentAt && !inv.firstOpenedAt ? 'Reenviar' : inv.sentAt ? 'WhatsApp' : 'Enviar por WhatsApp'}
              </button>
              <button type="button" onClick={() => copyLink(inv)} className="btn-outline min-h-[44px] px-4">
                <IconCopy className="h-4 w-4" /> Copiar link
              </button>
              {isAdmin ? (
                <button type="button" onClick={() => setDetailId(inv.id)} className="btn-outline min-h-[44px] px-4">
                  Detalle
                </button>
              ) : (
                <button type="button" onClick={() => setContactFor(inv)} className="btn-outline min-h-[44px] px-4">
                  {inv.respondentName ? 'Ver respuesta' : inv.contactPhone ? 'Editar datos' : '+ Agregar teléfono'}
                </button>
              )}
              {showGifts && (
                <button type="button" onClick={() => setGiftFor(inv)} className="btn-outline min-h-[44px] px-4">
                  🎁 {inv.giftReceivedAt ? 'Regalo' : 'Marcar regalo'}
                </button>
              )}
              {isAdmin && (
                <button type="button" onClick={() => removeOne(inv)} className="btn min-h-[44px] border border-red-200 px-4 text-red-600 sm:ml-auto">
                  Borrar
                </button>
              )}
            </div>
          </article>
        ))}
      </div>

      <ContactModal
        invitation={contactFor}
        onClose={() => setContactFor(null)}
        onSaved={() => {
          setContactFor(null);
          toast('Datos guardados');
          load();
        }}
      />
      <DeleteAllModal
        open={deletingAll}
        total={items?.length ?? 0}
        onClose={() => setDeletingAll(false)}
        onDone={(removed) => {
          setDeletingAll(false);
          toast(`${removed} invitaciones borradas`);
          load();
        }}
      />
      <GiftModal
        invitation={giftFor}
        onClose={() => setGiftFor(null)}
        onSaved={(id, gift) => {
          setGiftFor(null);
          setItems((prev) => prev?.map((i) => (i.id === id ? { ...i, ...gift } : i)) ?? null);
          toast(gift.giftReceivedAt ? 'Regalo marcado como recibido' : 'Regalo desmarcado');
        }}
      />
      <DetailModal id={detailId} onClose={() => setDetailId(null)} onChanged={load} />
      <Modal open={creating} onClose={() => setCreating(false)} title="Nueva invitación">
        <InvitationForm
          key={defaultMax}
          initial={{ maxGuests: defaultMax }}
          showDevices={isAdmin}
          onSaved={() => {
            setCreating(false);
            toast('Invitación creada');
            load();
          }}
          onSavedAnother={() => {
            toast('Invitación creada');
            load();
          }}
        />
      </Modal>
      <ImportModal open={importing} onClose={() => setImporting(false)} onDone={load} />
    </>
  );
}

// ── Formulario crear / editar ─────────────────────────────────────────────────
function inviteeHint(isPerson: boolean, maxGuests: number) {
  if (!isPerson) return maxGuests === 1 ? 'Con 1 cupo se le habla en singular, sin decir "familia"' : 'Se mostrará como "Querida familia …"';
  return maxGuests > 1 ? `Se mostrará como "… y acompañante" (${maxGuests} cupos)` : 'Se mostrará solo su nombre';
}

/** De qué lado es el invitado. La novia y el novio no lo eligen: queda del suyo. */
function SidePicker({ value, onChange }: { value: GuestSide | null; onChange: (v: GuestSide | null) => void }) {
  const { role } = useAdminMe();
  if (isCouple(role)) return null;
  return (
    <Field label="Invitado de">
      <select className="input" value={value ?? ''} onChange={(e) => onChange((e.target.value || null) as GuestSide | null)}>
        <option value="">Sin asignar</option>
        {(Object.keys(SIDE_LABELS) as GuestSide[]).map((s) => (
          <option key={s} value={s}>{SIDE_LABELS[s]}</option>
        ))}
      </select>
    </Field>
  );
}

/** Familia o persona: cambia cómo la invitación se dirige al invitado */
function InviteeKind({ isPerson, onChange }: { isPerson: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="grid grid-cols-2 gap-2 rounded-2xl bg-ivory p-1" role="radiogroup" aria-label="Tipo de invitación">
      {[
        { value: false, label: 'Familia' },
        { value: true, label: 'Persona' },
      ].map((o) => (
        <button
          key={o.label}
          type="button"
          role="radio"
          aria-checked={isPerson === o.value}
          onClick={() => onChange(o.value)}
          className={`min-h-[44px] rounded-xl text-sm font-medium transition ${isPerson === o.value ? 'bg-white text-ink shadow-card' : 'text-ink/55'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

interface FormValues {
  familyName: string;
  isPerson: boolean;
  side: GuestSide | null;
  contactPhone: string;
  maxGuests: number;
  maxDevices: number;
  notes: string;
}

/** Botón para llenar nombre y teléfono desde la agenda del celular (o un .vcf en iPhone) */
function ContactImport({ onPick }: { onPick: (c: PickedContact) => void }) {
  const toast = useToast();
  const fromPicker = async () => {
    try {
      const c = await pickContact();
      if (c) onPick(c);
    } catch {
      toast('No se pudo abrir tus contactos', 'error');
    }
  };
  const fromFile = async (file?: File) => {
    if (!file) return;
    const c = parseVcard(await file.text());
    if (c) onPick(c);
    else toast('El archivo no tiene un contacto válido', 'error');
  };
  const vcfInput = (
    <input type="file" accept=".vcf,text/vcard,text/x-vcard" className="sr-only" onChange={(e) => fromFile(e.target.files?.[0]).finally(() => (e.target.value = ''))} />
  );

  // Chrome en Android: abre la agenda directamente
  if (canPickContacts) {
    return <button type="button" className="btn-outline w-full" onClick={fromPicker}>📱 Elegir de mis contactos</button>;
  }

  // Android en otro navegador (o el interno de WhatsApp/Instagram): lo mandamos a Chrome, que sí abre la agenda
  if (isAndroid) {
    return (
      <div className="grid gap-1.5">
        <a href={openInChromeUrl()} className="btn-outline w-full">📱 Elegir de mis contactos (abrir en Chrome)</a>
        <p className="text-center text-xs text-ink/45">
          Este navegador no puede abrir tu agenda. En Chrome sí: inicia sesión ahí y vuelve a crear la invitación.{' '}
          <label className="cursor-pointer text-sage underline underline-offset-2">
            O sube un contacto (.vcf){vcfInput}
          </label>
        </p>
      </div>
    );
  }

  // iPhone: Apple no deja que una página web lea los contactos; solo queda el archivo .vcf
  return (
    <div className="grid gap-1.5">
      <label className="btn-outline w-full cursor-pointer">
        📱 Subir contacto (.vcf)
        {vcfInput}
      </label>
      <p className="text-center text-xs text-ink/45">En iPhone: Contactos → elige a la persona → Compartir contacto → Guardar en Archivos, y súbelo aquí.</p>
    </div>
  );
}

function InvitationForm({ initial, id, onSaved, onSavedAnother, showDevices = true }: { initial?: Partial<FormValues>; id?: string; onSaved: () => void; onSavedAnother?: () => void; showDevices?: boolean }) {
  const blank: FormValues = {
    familyName: '',
    isPerson: false,
    side: null,
    contactPhone: '',
    maxGuests: 2,
    maxDevices: 2,
    notes: '',
    ...initial,
  };
  const [values, setValues] = useState<FormValues>(blank);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof FormValues>(k: K, v: FormValues[K]) => setValues((p) => ({ ...p, [k]: v }));

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // "Guardar y agregar otro" deja el formulario abierto y vacío para cargar seguido
    const another = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'another';
    setSaving(true);
    setError(null);
    try {
      await api(id ? `/api/admin/invitations/${id}` : '/api/admin/invitations', { method: id ? 'PUT' : 'POST', body: values });
      if (another && onSavedAnother) {
        setValues({ ...blank, isPerson: values.isPerson, side: values.side });
        onSavedAnother();
      } else onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-4">
      {!id && isMobileDevice && <ContactImport onPick={(c) => setValues((p) => ({ ...p, familyName: c.name || p.familyName, contactPhone: c.phone || p.contactPhone, isPerson: true }))} />}
      <Field label="Teléfono (WhatsApp)" hint="8 dígitos si es de Bolivia; con código de país si es de afuera (+54 9 11…)">
        <input className="input" type="tel" inputMode="tel" value={values.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="70000000" autoFocus={!id && !isMobileDevice} />
      </Field>
      <InviteeKind isPerson={values.isPerson} onChange={(v) => set('isPerson', v)} />
      <Field label={values.isPerson ? 'Nombre completo' : 'Apellido de la familia'} hint={inviteeHint(values.isPerson, values.maxGuests)}>
        <input className="input" value={values.familyName} onChange={(e) => set('familyName', e.target.value)} placeholder={values.isPerson ? 'Juan Pérez López' : 'Pérez López'} autoComplete="off" required />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Cupos">
          <input className="input" type="number" min={1} max={30} value={values.maxGuests} onChange={(e) => set('maxGuests', Number(e.target.value))} />
        </Field>
        {showDevices && (
          <Field label="Máx. dispositivos">
            <input className="input" type="number" min={1} max={10} value={values.maxDevices} onChange={(e) => set('maxDevices', Number(e.target.value))} />
          </Field>
        )}
      </div>
      <SidePicker value={values.side} onChange={(v) => set('side', v)} />
      <details className="rounded-2xl bg-ivory px-4 py-2" open={Boolean(values.notes)}>
        <summary className="min-h-[40px] cursor-pointer py-2 text-sm font-medium text-ink/60">Notas internas (opcional)</summary>
        <div className="pb-2">
          <textarea className="input min-h-[80px] py-3" value={values.notes} onChange={(e) => set('notes', e.target.value)} aria-label="Notas internas" />
        </div>
      </details>
      {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
      <div className={onSavedAnother ? 'grid gap-2 sm:grid-cols-2' : 'grid'}>
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
        {onSavedAnother && (
          <button type="submit" value="another" className="btn-outline" disabled={saving}>Guardar y agregar otro</button>
        )}
      </div>
    </form>
  );
}

// ── Datos de contacto y respuesta (planner y novios) ─────────────────────────
function ContactModal({ invitation, onClose, onSaved }: { invitation: AdminInvitation | null; onClose: () => void; onSaved: () => void }) {
  const [values, setValues] = useState<{ familyName: string; isPerson: boolean; side: GuestSide | null; contactPhone: string }>({ familyName: '', isPerson: false, side: null, contactPhone: '' });
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof typeof values>(k: K, v: (typeof values)[K]) => setValues((p) => ({ ...p, [k]: v }));

  useEffect(() => {
    setValues({
      familyName: invitation?.familyName ?? '',
      isPerson: invitation?.isPerson ?? false,
      side: invitation?.side ?? null,
      contactPhone: invitation?.contactPhone ?? '',
    });
    setError(null);
  }, [invitation]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!invitation) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/api/admin/invitations/${invitation.id}/contact`, { method: 'PUT', body: values });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={Boolean(invitation)} onClose={onClose} title={invitation?.familyName ?? ''}>
      <form onSubmit={submit} className="grid gap-4">
        {invitation && (invitation.respondentName ? (
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p className="font-medium">
              {invitation.status === 'CONFIRMADO'
                ? `Asisten ${invitation.attendingCount} de ${invitation.maxGuests} ${invitation.attendingCount === 1 ? 'persona' : 'personas'}`
                : 'No asisten'}
            </p>
            <p className="mt-1 text-ink/65">Respondió: {invitation.respondentName} · {fmtDateTime(invitation.confirmedAt)}</p>
            {invitation.message && <p className="mt-2 font-serif italic">“{invitation.message}”</p>}
          </div>
        ) : (
          <p className="text-sm text-ink/65">{invitation.maxGuests} cupos{invitation.link ? ' · aún no responde' : ''}</p>
        ))}
        <InviteeKind isPerson={values.isPerson} onChange={(v) => set('isPerson', v)} />
        <SidePicker value={values.side} onChange={(v) => set('side', v)} />
        <Field label={values.isPerson ? 'Nombre de la persona' : 'Nombre de la familia'} hint={invitation ? inviteeHint(values.isPerson, invitation.maxGuests) : undefined}>
          <input className="input" value={values.familyName} onChange={(e) => set('familyName', e.target.value)} required />
        </Field>
        <Field label="Teléfono (WhatsApp)" hint="Con código de país si no es de Bolivia, p. ej. +54 9 11 1234 5678">
          <input className="input" inputMode="tel" value={values.contactPhone} onChange={(e) => set('contactPhone', e.target.value)} placeholder="70000000" autoFocus />
        </Field>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary" disabled={saving}>{saving ? 'Guardando…' : 'Guardar'}</button>
      </form>
    </Modal>
  );
}

// ── Borrar todas (solo administrador) ────────────────────────────────────────
const DELETE_ALL_PHRASE = 'BORRAR TODO';

function DeleteAllModal({ open, total, onClose, onDone }: { open: boolean; total: number; onClose: () => void; onDone: (removed: number) => void }) {
  const [phrase, setPhrase] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setPhrase('');
    setError(null);
  }, [open]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setDeleting(true);
    setError(null);
    try {
      const { removed } = await api<{ removed: number }>('/api/admin/invitations', { method: 'DELETE', body: { confirm: phrase.trim() } });
      onDone(removed);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'No se pudieron borrar');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Borrar todas las invitaciones">
      <form onSubmit={submit} className="grid gap-4">
        <p className="rounded-2xl bg-red-50 p-4 text-sm text-red-700">
          Se borrarán las <b>{total} invitaciones</b> con sus respuestas, regalos marcados y dispositivos. Los links enviados dejarán de funcionar. <b>No se puede deshacer.</b>
        </p>
        <p className="text-sm text-ink/65">Te recomendamos exportar el Excel antes.</p>
        <Field label={`Escribe ${DELETE_ALL_PHRASE} para confirmar`}>
          <input className="input" value={phrase} onChange={(e) => setPhrase(e.target.value)} autoComplete="off" autoFocus />
        </Field>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn bg-red-600 text-white disabled:opacity-40" disabled={deleting || phrase.trim() !== DELETE_ALL_PHRASE}>
          {deleting ? 'Borrando…' : 'Borrar todas'}
        </button>
      </form>
    </Modal>
  );
}

// ── Regalo recibido (administrador y novios) ─────────────────────────────────
type GiftState = Pick<AdminInvitation, 'giftReceivedAt' | 'giftNote'>;

function GiftModal({ invitation, onClose, onSaved }: { invitation: AdminInvitation | null; onClose: () => void; onSaved: (id: string, gift: GiftState) => void }) {
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNote(invitation?.giftNote ?? '');
    setError(null);
  }, [invitation]);

  const save = async (received: boolean) => {
    if (!invitation) return;
    setSaving(true);
    setError(null);
    try {
      const gift = await api<GiftState>(`/api/admin/invitations/${invitation.id}/gift`, { method: 'PUT', body: { received, note: note.trim() || null } });
      onSaved(invitation.id, gift);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al guardar');
    } finally {
      setSaving(false);
    }
  };

  const received = Boolean(invitation?.giftReceivedAt);
  return (
    <Modal open={Boolean(invitation)} onClose={onClose} title={invitation?.familyName ?? ''}>
      <form onSubmit={(e) => (e.preventDefault(), save(true))} className="grid gap-4">
        <p className="text-sm text-ink/65">
          {received ? `🎁 Regalo recibido · marcado el ${fmtDateTime(invitation?.giftReceivedAt ?? null)}` : 'Aún no se marcó ningún regalo de esta invitación.'}
        </p>
        <Field label="Nota (opcional)" hint="Qué regalaron o cómo: transferencia, regalo de la lista, sobre…">
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Transferencia del 10/12" autoFocus />
        </Field>
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        <button type="submit" className="btn-primary" disabled={saving}>
          {saving ? 'Guardando…' : received ? 'Guardar nota' : 'Marcar regalo recibido'}
        </button>
        {received && (
          <button type="button" className="btn border border-red-200 text-red-600" disabled={saving} onClick={() => save(false)}>
            Quitar marca de regalo
          </button>
        )}
      </form>
    </Modal>
  );
}

// ── Detalle ──────────────────────────────────────────────────────────────────
function DetailModal({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<InvitationDetail | null>(null);
  const [editing, setEditing] = useState(false);

  const load = useCallback(() => {
    if (!id) return;
    api<InvitationDetail>(`/api/admin/invitations/${id}`).then(setDetail).catch(() => toast('Error al cargar el detalle', 'error'));
  }, [id, toast]);

  useEffect(() => {
    setDetail(null);
    setEditing(false);
    load();
  }, [load]);

  const action = async (path: string, confirmText: string, okText: string) => {
    if (!confirm(confirmText)) return;
    try {
      await api(`/api/admin/invitations/${id}${path}`, { method: 'POST' });
      toast(okText);
      load();
      onChanged();
    } catch {
      toast('No se pudo completar la acción', 'error');
    }
  };

  const remove = async () => {
    if (!confirm('¿Eliminar esta invitación y todas sus respuestas? No se puede deshacer.')) return;
    await api(`/api/admin/invitations/${id}`, { method: 'DELETE' });
    toast('Invitación eliminada');
    onClose();
    onChanged();
  };

  return (
    <Modal open={Boolean(id)} onClose={onClose} title={detail?.familyName ?? 'Cargando…'} wide>
      {detail && !editing && (
        <div className="space-y-6 text-sm">
          <div className="flex flex-wrap gap-2">
            <StatusBadge status={detail.displayStatus} />
            <span className="rounded-full bg-ink/5 px-2.5 py-1 text-[11px] font-semibold">{detail.maxGuests} cupos</span>
            <span className="rounded-full bg-ink/5 px-2.5 py-1 text-[11px] font-semibold">{detail.devices.length}/{detail.maxDevices} dispositivos</span>
          </div>

          <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-white p-4 sm:grid-cols-4">
            {[
              ['Enviada', fmtDateTime(detail.sentAt)],
              ['Abierta', fmtDateTime(detail.firstOpenedAt)],
              ['Respondió', fmtDateTime(detail.confirmedAt)],
              ['Teléfono', detail.contactPhone ?? '—'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-[11px] uppercase tracking-wider text-ink/45">{k}</dt>
                <dd className="mt-0.5 font-medium">{v}</dd>
              </div>
            ))}
          </dl>

          <section>
            <h3 className="font-serif text-xl">Respuesta</h3>
            {detail.status === 'PENDIENTE' ? (
              <p className="mt-2 text-ink/50">Aún no respondió.</p>
            ) : (
              <div className="mt-2 rounded-2xl bg-white p-4">
                <p className="font-medium">
                  {detail.status === 'CONFIRMADO'
                    ? `Asisten ${detail.attendingCount} de ${detail.maxGuests} ${detail.attendingCount === 1 ? 'persona' : 'personas'}`
                    : 'No asisten'}
                </p>
                {detail.respondentName && <p className="mt-1 text-ink/65">Confirmó: {detail.respondentName}</p>}
              </div>
            )}
            {detail.message && <p className="mt-3 rounded-2xl bg-sage/10 p-4 font-serif text-base italic">“{detail.message}”</p>}
            {detail.notes && <p className="mt-3 text-xs text-ink/55">Notas: {detail.notes}</p>}
          </section>

          <section>
            <h3 className="font-serif text-xl">Dispositivos registrados</h3>
            {detail.devices.length ? (
              <ul className="mt-2 space-y-2">
                {detail.devices.map((d, i) => (
                  <li key={d.id} className="rounded-2xl bg-white px-4 py-3 text-xs">
                    <span className="font-semibold">Dispositivo {i + 1}</span> · primera vez {fmtDateTime(d.firstSeen)} · última {fmtDateTime(d.lastSeen)}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-ink/50">Aún no se abrió en ningún dispositivo.</p>
            )}
          </section>

          <section>
            <h3 className="font-serif text-xl">Accesos recientes</h3>
            <ul className="mt-2 max-h-56 space-y-1 overflow-y-auto">
              {detail.accessLogs.map((l) => (
                <li key={l.id} className="flex items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${l.allowed ? 'bg-emerald-500' : 'bg-red-500'}`} />
                  <span className="shrink-0">{fmtDateTime(l.createdAt)}</span>
                  <span className="truncate text-ink/50">{l.ip} · {l.userAgent}</span>
                </li>
              ))}
              {!detail.accessLogs.length && <li className="text-ink/50">Sin accesos.</li>}
            </ul>
          </section>

          <div className="grid gap-2 sm:grid-cols-2">
            <button type="button" className="btn-outline" onClick={() => setEditing(true)}>Editar cupos / dispositivos</button>
            <button type="button" className="btn-outline" onClick={() => action('/reset-devices', '¿Liberar todos los dispositivos? El próximo que abra el link quedará registrado.', 'Dispositivos liberados')}>
              Liberar dispositivos
            </button>
            <button type="button" className="btn-outline" onClick={() => action('/regenerate-token', '¿Generar un link nuevo? El link anterior dejará de funcionar.', 'Link regenerado')}>
              Generar link nuevo
            </button>
            <button type="button" className="btn border border-red-200 text-red-600" onClick={remove}>Eliminar</button>
          </div>
        </div>
      )}
      {detail && editing && (
        <InvitationForm
          id={detail.id}
          initial={{
            familyName: detail.familyName,
            isPerson: detail.isPerson,
            side: detail.side,
            contactPhone: detail.contactPhone ?? '',
            maxGuests: detail.maxGuests,
            maxDevices: detail.maxDevices,
            notes: detail.notes ?? '',
          }}
          onSaved={() => {
            setEditing(false);
            toast('Cambios guardados');
            load();
            onChanged();
          }}
        />
      )}
    </Modal>
  );
}

// ── Importar ─────────────────────────────────────────────────────────────────
const TEMPLATE_CSV = 'nombre_familia,telefono,cupos,lado\nPérez Gutiérrez,70011111,4,novia\nMamani Quispe,70022222,3,novio\n';

function ImportModal({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<{ created: number; errors: { row: number; message: string }[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const downloadTemplate = () => {
    const url = URL.createObjectURL(new Blob(['﻿' + TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: 'plantilla-invitados.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const upload = async (e: FormEvent) => {
    e.preventDefault();
    if (!file) return;
    setLoading(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await api<{ created: number; errors: { row: number; message: string }[] }>('/api/admin/invitations/import', { method: 'POST', body: form });
      setResult(res);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Error al importar');
    } finally {
      setLoading(false);
    }
  };

  const close = () => {
    setFile(null);
    setResult(null);
    setError(null);
    onClose();
  };

  return (
    <Modal open={open} onClose={close} title="Importar invitados">
      <p className="text-sm text-ink/65">
        Sube un archivo <b>.csv</b> o <b>.xlsx</b> con las columnas <code className="rounded bg-ink/5 px-1">nombre_familia, telefono, cupos, lado</code>. Se genera un link único por fila.
      </p>
      <button type="button" onClick={downloadTemplate} className="mt-2 min-h-[44px] text-sm font-medium text-sage underline underline-offset-4">
        Descargar plantilla CSV
      </button>
      <form onSubmit={upload} className="mt-4 grid gap-4">
        <input type="file" accept=".csv,.xlsx" onChange={(e) => setFile(e.target.files?.[0] ?? null)} className="block w-full rounded-2xl border border-dashed border-ink/20 bg-white p-4 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-sage file:px-4 file:py-2 file:text-on-sage" />
        {error && <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">{error}</p>}
        {result && (
          <div className="rounded-2xl bg-white p-4 text-sm">
            <p className="font-semibold text-emerald-700">✓ {result.created} invitaciones creadas</p>
            {result.errors.length > 0 && (
              <ul className="mt-2 space-y-1 text-red-700">
                {result.errors.map((er) => (
                  <li key={er.row}>Fila {er.row}: {er.message}</li>
                ))}
              </ul>
            )}
          </div>
        )}
        <button type="submit" className="btn-primary" disabled={!file || loading}>{loading ? 'Importando…' : 'Importar'}</button>
      </form>
    </Modal>
  );
}
