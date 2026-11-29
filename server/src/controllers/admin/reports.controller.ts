import type { Request, Response } from 'express';
import { prisma } from '../../lib/prisma.js';
import { buildExportWorkbook } from '../../services/export.service.js';

export async function getStats(req: Request, res: Response) {
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  const [total, sent, opened, byStatus, seats, attending, bySideStatus, blockedTotal, blockedWeek, recentBlocked, responses] =
    await Promise.all([
      prisma.invitation.count(),
      prisma.invitation.count({ where: { sentAt: { not: null } } }),
      prisma.invitation.count({ where: { firstOpenedAt: { not: null } } }),
      prisma.invitation.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.invitation.aggregate({ _sum: { maxGuests: true } }),
      prisma.invitation.aggregate({ where: { status: 'CONFIRMADO' }, _sum: { attendingCount: true } }),
      prisma.invitation.groupBy({ by: ['side', 'status'], _count: { _all: true }, _sum: { maxGuests: true, attendingCount: true } }),
      prisma.accessLog.count({ where: { allowed: false } }),
      prisma.accessLog.count({ where: { allowed: false, createdAt: { gte: weekAgo } } }),
      prisma.accessLog.findMany({
        where: { allowed: false, invitationId: { not: null } },
        orderBy: { createdAt: 'desc' },
        take: 8,
        include: { invitation: { select: { id: true, familyName: true } } },
      }),
      // Lista de quién confirmó y quién falta (para el resumen)
      prisma.invitation.findMany({
        where: { status: { in: ['CONFIRMADO', 'PENDIENTE'] } },
        orderBy: [{ confirmedAt: 'desc' }, { familyName: 'asc' }],
        select: { id: true, familyName: true, status: true, maxGuests: true, attendingCount: true, side: true, confirmedAt: true, sentAt: true, firstOpenedAt: true },
      }),
    ]);

  const count = (s: string) => byStatus.find((b) => b.status === s)?._count._all ?? 0;
  const seatsOf = (s: string) => bySideStatus.filter((r) => r.status === s).reduce((a, r) => a + (r._sum.maxGuests ?? 0), 0);
  const confirmedSeats = seatsOf('CONFIRMADO');
  const attendingGuests = attending._sum.attendingCount ?? 0;

  // Reporte por lado: novia, novio, de los dos y sin asignar
  const bySide = (['NOVIA', 'NOVIO', 'AMBOS', null] as const).map((side) => {
    const rows = bySideStatus.filter((r) => r.side === side);
    const of = (status: string) => rows.find((r) => r.status === status);
    return {
      side,
      invitations: rows.reduce((a, r) => a + r._count._all, 0),
      seats: rows.reduce((a, r) => a + (r._sum.maxGuests ?? 0), 0),
      attending: of('CONFIRMADO')?._sum.attendingCount ?? 0,
      confirmed: of('CONFIRMADO')?._count._all ?? 0,
      rejected: of('RECHAZADO')?._count._all ?? 0,
      pending: of('PENDIENTE')?._count._all ?? 0,
    };
  });

  res.json({
    total,
    sent,
    opened,
    confirmed: count('CONFIRMADO'),
    rejected: count('RECHAZADO'),
    pending: count('PENDIENTE'),
    attendingGuests,
    seatsAssigned: seats._sum.maxGuests ?? 0,
    // Personas (no familias): las que faltan responder y las que no vendrán
    pendingGuests: seatsOf('PENDIENTE'),
    declinedGuests: seatsOf('RECHAZADO') + Math.max(0, confirmedSeats - attendingGuests),
    confirmedList: responses
      .filter((r) => r.status === 'CONFIRMADO')
      .map((r) => ({ id: r.id, familyName: r.familyName, side: r.side, guests: r.attendingCount, seats: r.maxGuests, date: r.confirmedAt })),
    pendingList: responses
      .filter((r) => r.status === 'PENDIENTE')
      .sort((a, b) => a.familyName.localeCompare(b.familyName, 'es'))
      .map((r) => ({ id: r.id, familyName: r.familyName, side: r.side, guests: 0, seats: r.maxGuests, sent: !!r.sentAt, opened: !!r.firstOpenedAt })),
    bySide,
    // Los bloqueos (IPs, navegadores) son solo para el administrador
    ...(req.adminRole === 'ADMIN' ? { blockedTotal, blockedWeek, recentBlocked } : { blockedTotal: 0, blockedWeek: 0, recentBlocked: [] }),
  });
}

export async function exportExcel(_req: Request, res: Response) {
  const buffer = await buildExportWorkbook();
  const date = new Date().toISOString().slice(0, 10);
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="invitados-boda-${date}.xlsx"`,
  });
  res.send(buffer);
}

export async function getLogs(req: Request, res: Response) {
  const blocked = req.query.blocked === 'true';
  const invitationId = typeof req.query.invitationId === 'string' ? req.query.invitationId : undefined;
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  const logs = await prisma.accessLog.findMany({
    where: { ...(blocked ? { allowed: false } : {}), ...(invitationId ? { invitationId } : {}) },
    orderBy: { createdAt: 'desc' },
    take: limit,
    include: { invitation: { select: { id: true, familyName: true } } },
  });
  res.json(logs);
}
