import type { InvitationStatus, Palette, GiftInfo, ItineraryItem, StoryItem } from '@/lib/types';

export type AdminRole = 'ADMIN' | 'PLANNER' | 'NOVIA' | 'NOVIO';
export type GuestSide = 'NOVIA' | 'NOVIO' | 'AMBOS';

export interface AdminMe {
  email: string;
  role: AdminRole;
}

export interface TeamMember {
  id: string;
  email: string;
  role: Exclude<AdminRole, 'ADMIN'>;
  createdAt: string;
}

export const ROLE_LABELS: Record<AdminRole, string> = {
  ADMIN: 'Administrador',
  PLANNER: 'Wedding planner',
  NOVIA: 'Novia',
  NOVIO: 'Novio',
};

export const SIDE_LABELS: Record<GuestSide, string> = {
  NOVIA: 'Novia',
  NOVIO: 'Novio',
  AMBOS: 'De los dos',
};

/** La novia y el novio solo cargan datos, y sus invitados quedan de su lado */
export const isCouple = (role: AdminRole) => role === 'NOVIA' || role === 'NOVIO';

/** Quién ve y marca los regalos recibidos: todos menos la planner */
export const canSeeGifts = (role: AdminRole) => role !== 'PLANNER';

export type DisplayStatus = 'NO_ENVIADO' | 'ENVIADO' | 'ABIERTO' | 'CONFIRMADO' | 'RECHAZADO';

/** token, link, whatsapp* y la respuesta llegan vacíos para los novios (solo cargan datos) */
export interface AdminInvitation {
  id: string;
  token: string | null;
  familyName: string;
  isPerson: boolean;
  side: GuestSide | null;
  contactPhone: string | null;
  contactEmail: string | null;
  maxGuests: number;
  maxDevices: number;
  status: InvitationStatus;
  displayStatus: DisplayStatus;
  sentAt: string | null;
  firstOpenedAt: string | null;
  confirmedAt: string | null;
  notes: string | null;
  respondentName: string | null;
  attendingCount: number;
  message: string | null;
  /** Solo llega para el administrador y los novios */
  giftReceivedAt: string | null;
  giftNote: string | null;
  deviceCount: number;
  blockedCount: number;
  link: string | null;
  whatsappUrl: string | null;
  whatsappText: string | null;
  createdAt: string;
}

export interface AccessLogRow {
  id: string;
  invitationId: string | null;
  ip: string | null;
  userAgent: string | null;
  fingerprintHash: string | null;
  allowed: boolean;
  reason: string | null;
  createdAt: string;
  invitation?: { id: string; familyName: string } | null;
}

export interface InvitationDetail {
  id: string;
  token: string;
  familyName: string;
  isPerson: boolean;
  side: GuestSide | null;
  contactPhone: string | null;
  contactEmail: string | null;
  maxGuests: number;
  maxDevices: number;
  status: InvitationStatus;
  displayStatus: DisplayStatus;
  sentAt: string | null;
  firstOpenedAt: string | null;
  confirmedAt: string | null;
  message: string | null;
  notes: string | null;
  link: string;
  respondentName: string | null;
  attendingCount: number;
  devices: { id: string; deviceId: string; fingerprintHash: string | null; firstSeen: string; lastSeen: string }[];
  accessLogs: AccessLogRow[];
}

export interface Stats {
  total: number;
  sent: number;
  opened: number;
  confirmed: number;
  rejected: number;
  pending: number;
  attendingGuests: number;
  seatsAssigned: number;
  /** Personas de invitaciones sin responder */
  pendingGuests: number;
  /** Personas que no vendrán: rechazos + cupos no usados de las que confirmaron */
  declinedGuests: number;
  confirmedList: { id: string; familyName: string; side: GuestSide | null; guests: number; seats: number; date: string | null }[];
  pendingList: { id: string; familyName: string; side: GuestSide | null; seats: number; sent: boolean; opened: boolean }[];
  blockedTotal: number;
  blockedWeek: number;
  recentBlocked: AccessLogRow[];
  bySide: { side: GuestSide | null; invitations: number; seats: number; attending: number; confirmed: number; rejected: number; pending: number }[];
}

export interface AdminSettings {
  partnerOneName: string;
  partnerTwoName: string;
  partnerOneParents: string | null;
  partnerTwoParents: string | null;
  adultsOnly: boolean;
  eventDateLocal: string;
  eventEndDateLocal: string;
  timezone: string;
  ceremonyName: string;
  ceremonyAddress: string;
  ceremonyMapsUrl: string | null;
  receptionName: string;
  receptionAddress: string;
  receptionTime: string | null;
  receptionMapsUrl: string | null;
  dressCode: string;
  dressCodeNote: string | null;
  mainPhrase: string;
  quotePhrase: string | null;
  quoteAuthor: string | null;
  closingPhrase: string | null;
  rsvpDeadlineLocal: string;
  defaultMaxGuests: number;
  giftInfo: GiftInfo;
  couplePhone: string;
  whatsappTemplate: string;
  palette: Palette;
  musicUrl: string | null;
  storyItems: StoryItem[];
  itinerary: ItineraryItem[];
}

export const STATUS_META: Record<DisplayStatus | 'BLOQUEADO', { label: string; className: string }> = {
  NO_ENVIADO: { label: 'No enviado', className: 'bg-ink/[0.06] text-ink/60' },
  ENVIADO: { label: 'Enviado', className: 'bg-sky-100 text-sky-700' },
  ABIERTO: { label: 'Abierto', className: 'bg-amber-100 text-amber-700' },
  CONFIRMADO: { label: 'Confirmado', className: 'bg-emerald-100 text-emerald-700' },
  RECHAZADO: { label: 'No asiste', className: 'bg-rose-100 text-rose-700' },
  BLOQUEADO: { label: 'Bloqueado', className: 'bg-red-600 text-white' },
};

export const fmtDateTime = (iso: string | null) =>
  iso
    ? new Intl.DateTimeFormat('es-BO', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(iso))
    : '—';
