import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { LoadingScreen } from '@/components/LoadingScreen';
import { api, downloadFile } from '@/lib/api';
import { fmtDateTime, SIDE_LABELS, type Stats } from './types';
import { PageHeader, useAdminMe, useToast } from './ui';

function StatCard({ label, value, tone = 'default', hint }: { label: string; value: number | string; tone?: 'default' | 'sage' | 'gold' | 'rose'; hint?: string }) {
  const tones = {
    default: 'text-ink',
    sage: 'text-sage',
    gold: 'text-gold',
    rose: 'text-rose-600',
  };
  return (
    <div className="card !rounded-3xl p-5">
      <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink/50">{label}</p>
      <p className={`mt-2 font-serif text-4xl leading-none ${tones[tone]}`}>{value}</p>
      {hint && <p className="mt-1.5 text-xs text-ink/45">{hint}</p>}
    </div>
  );
}

function PeopleCount({ value, label, tone }: { value: number; label: string; tone: string }) {
  return (
    <div className="rounded-2xl bg-ivory p-4 text-center">
      <p className={`font-serif text-4xl leading-none ${tone}`}>{value}</p>
      <p className="mt-1.5 text-xs text-ink/55">{label}</p>
    </div>
  );
}

function PeopleList({ title, count, empty, children }: { title: string; count: string; empty: string; children: ReactNode[] }) {
  return (
    <div className="card !rounded-3xl p-6">
      <div className="flex items-baseline justify-between gap-3">
        <p className="font-serif text-2xl">{title}</p>
        <p className="text-sm text-ink/50">{count}</p>
      </div>
      {children.length ? (
        <ul className="mt-3 max-h-[360px] divide-y divide-ink/[0.06] overflow-y-auto pr-1">{children}</ul>
      ) : (
        <p className="mt-4 text-sm text-ink/50">{empty}</p>
      )}
    </div>
  );
}

export default function Dashboard() {
  const [stats, setStats] = useState<Stats | null>(null);
  const toast = useToast();
  const { role } = useAdminMe();
  const isAdmin = role === 'ADMIN';

  useEffect(() => {
    api<Stats>('/api/admin/stats').then(setStats).catch(() => toast('No se pudieron cargar las estadísticas', 'error'));
  }, [toast]);

  if (!stats) return <LoadingScreen />;

  const pct = stats.seatsAssigned ? Math.round((stats.attendingGuests / stats.seatsAssigned) * 100) : 0;
  const responded = stats.confirmed + stats.rejected;

  return (
    <>
      <PageHeader
        title="Resumen"
        subtitle={`${responded} de ${stats.total} familias ya respondieron`}
        actions={
          <button type="button" className="btn-outline" onClick={() => downloadFile('/api/admin/export', 'invitados-boda.xlsx').catch(() => toast('Error al exportar', 'error'))}>
            Exportar Excel
          </button>
        }
      />

      {isAdmin && stats.blockedWeek > 0 && (
        <div className="mb-6 rounded-3xl border border-red-200 bg-red-50 p-5 text-red-800">
          <p className="font-semibold">⚠️ {stats.blockedWeek} intento(s) bloqueado(s) en los últimos 7 días</p>
          <p className="mt-1 text-sm">Alguien intentó abrir una invitación desde un dispositivo no autorizado. Revisa si es un invitado real y libera sus dispositivos.</p>
          <Link to="/admin/accesos" className="mt-3 inline-block min-h-[44px] text-sm font-semibold underline underline-offset-4">
            Ver intentos bloqueados →
          </Link>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <StatCard label="Invitaciones" value={stats.total} />
        <StatCard label="Enviadas" value={stats.sent} hint={`${stats.total - stats.sent} sin enviar`} />
        <StatCard label="Abiertas" value={stats.opened} />
        <StatCard label="Pendientes" value={stats.pending} tone="gold" />
        <StatCard label="Confirmadas" value={stats.confirmed} tone="sage" />
        <StatCard label="No asisten" value={stats.rejected} tone="rose" />
        {isAdmin ? (
          <StatCard label="Bloqueos" value={stats.blockedTotal} tone={stats.blockedTotal ? 'rose' : 'default'} hint="intentos totales" />
        ) : (
          <StatCard label="Sin responder" value={stats.total - stats.confirmed - stats.rejected} tone="gold" hint="familias" />
        )}
        <StatCard label="Personas" value={stats.attendingGuests} tone="sage" hint={`de ${stats.seatsAssigned} cupos`} />
      </div>

      <div className="card mt-6 !rounded-3xl p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink/50">Personas</p>
        <div className="mt-4 grid grid-cols-3 gap-3">
          <PeopleCount value={stats.attendingGuests} label="confirmadas" tone="text-sage" />
          <PeopleCount value={stats.pendingGuests} label="faltan responder" tone="text-gold" />
          <PeopleCount value={stats.declinedGuests} label="no asistirán" tone="text-rose-600" />
        </div>
        <p className="mt-3 text-xs text-ink/45">
          De {stats.seatsAssigned} cupos en total. "No asistirán" incluye los lugares que una familia confirmó pero no usará.
        </p>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <PeopleList title="Confirmaron" count={`${stats.attendingGuests} personas`} empty="Todavía nadie confirmó">
          {stats.confirmedList.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{r.familyName}</span>
                {r.side && <span className="ml-2 text-xs text-ink/45">{SIDE_LABELS[r.side]}</span>}
              </span>
              <span className="shrink-0 text-ink/60">
                <b className="font-semibold text-sage">{r.guests}</b>
                {r.guests < r.seats && <span className="text-ink/40"> de {r.seats}</span>} {r.guests === 1 ? 'persona' : 'personas'}
              </span>
            </li>
          ))}
        </PeopleList>
        <PeopleList title="Faltan responder" count={`${stats.pendingGuests} personas`} empty="Todos respondieron 🎉">
          {stats.pendingList.map((r) => (
            <li key={r.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
              <span className="min-w-0">
                <span className="font-medium">{r.familyName}</span>
                {r.side && <span className="ml-2 text-xs text-ink/45">{SIDE_LABELS[r.side]}</span>}
              </span>
              <span className="shrink-0 text-ink/60">
                {r.seats} {r.seats === 1 ? 'cupo' : 'cupos'}
                <span className="ml-2 text-xs text-ink/40">{r.opened ? 'la abrió' : r.sent ? 'enviada' : 'sin enviar'}</span>
              </span>
            </li>
          ))}
        </PeopleList>
      </div>

      <div className="card mt-6 !rounded-3xl p-6">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink/50">Asistentes vs. cupos asignados</p>
            <p className="mt-2 font-serif text-3xl">
              {stats.attendingGuests} <span className="text-ink/40">/ {stats.seatsAssigned}</span>
            </p>
          </div>
          <p className="font-serif text-3xl text-sage">{pct}%</p>
        </div>
        <div className="mt-4 h-3 overflow-hidden rounded-full bg-ink/[0.06]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full rounded-full bg-gradient-to-r from-sage to-gold transition-all duration-700" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="card mt-6 !rounded-3xl p-6">
        <p className="text-[11px] font-medium uppercase tracking-[0.16em] text-ink/50">Invitados por lado</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {stats.bySide
            .filter((b) => b.side !== null || b.invitations > 0)
            .map((b) => (
              <div key={b.side ?? 'none'} className="rounded-2xl bg-ivory p-4">
                <p className="font-serif text-2xl">{b.side ? SIDE_LABELS[b.side] : 'Sin asignar'}</p>
                <p className="mt-2 font-serif text-4xl leading-none text-sage">
                  {b.attending} <span className="text-xl text-ink/40">/ {b.seats}</span>
                </p>
                <p className="mt-1 text-xs text-ink/50">personas confirmadas / cupos</p>
                <p className="mt-3 text-sm text-ink/70">
                  {b.invitations} {b.invitations === 1 ? 'invitación' : 'invitaciones'} · {b.confirmed} confirmadas · {b.pending} pendientes · {b.rejected} no asisten
                </p>
              </div>
            ))}
        </div>
      </div>

      {isAdmin && stats.recentBlocked.length > 0 && (
        <div className="card mt-6 !rounded-3xl p-6">
          <p className="font-serif text-2xl">Últimos bloqueos</p>
          <ul className="mt-4 divide-y divide-ink/[0.06]">
            {stats.recentBlocked.map((log) => (
              <li key={log.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                <span className="font-medium">{log.invitation?.familyName ?? '—'}</span>
                <span className="text-ink/50">{fmtDateTime(log.createdAt)} · {log.reason === 'DEVICE_LIMIT' ? 'límite de dispositivos' : log.reason}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </>
  );
}
