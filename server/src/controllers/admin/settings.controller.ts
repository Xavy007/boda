import type { Request, Response } from 'express';
import sharp from 'sharp';
import { prisma } from '../../lib/prisma.js';
import { itinerarySchema, settingsSchema } from '../../schemas/index.js';
import { DEFAULT_PALETTE, getSettings, invalidateSettingsCache } from '../../services/event.service.js';
import { HttpError } from '../../utils/http.js';
import { utcToZonedLocal, zonedLocalToUtc } from '../../utils/time.js';

export async function getAdminSettings(_req: Request, res: Response) {
  invalidateSettingsCache();
  const s = await getSettings();
  const { eventDate, eventEndDate, rsvpDeadline, ...rest } = s;
  res.json({
    ...rest,
    palette: { ...DEFAULT_PALETTE, ...(s.palette as object) },
    eventDateLocal: utcToZonedLocal(eventDate, s.timezone),
    eventEndDateLocal: eventEndDate ? utcToZonedLocal(eventEndDate, s.timezone) : '',
    rsvpDeadlineLocal: utcToZonedLocal(rsvpDeadline, s.timezone),
  });
}

export async function updateAdminSettings(req: Request, res: Response) {
  const { eventDateLocal, eventEndDateLocal, rsvpDeadlineLocal, ...data } = settingsSchema.parse(req.body);
  const eventDate = zonedLocalToUtc(eventDateLocal, data.timezone);
  const eventEndDate = eventEndDateLocal ? zonedLocalToUtc(eventEndDateLocal, data.timezone) : null;
  const rsvpDeadline = zonedLocalToUtc(rsvpDeadlineLocal, data.timezone);

  if (eventEndDate && eventEndDate <= eventDate) {
    throw new HttpError(400, 'INVALID_DATES', 'La hora de fin debe ser posterior al inicio');
  }

  await prisma.eventSettings.update({
    where: { id: 1 },
    data: { ...data, eventDate, eventEndDate, rsvpDeadline },
  });
  invalidateSettingsCache();
  await getAdminSettings(req, res);
}

export async function getItinerary(_req: Request, res: Response) {
  invalidateSettingsCache();
  const s = await getSettings();
  res.json(s.itinerary ?? []);
}

export async function updateItinerary(req: Request, res: Response) {
  const { itinerary } = itinerarySchema.parse(req.body);
  await prisma.eventSettings.update({ where: { id: 1 }, data: { itinerary } });
  invalidateSettingsCache();
  res.json(itinerary);
}

/**
 * Recibe la imagen del QR de pago y la devuelve como data URL PNG optimizada.
 * No se guarda aquí: el panel la pone en giftInfo.qrImage y se guarda con "Guardar cambios".
 * PNG sin pérdida para que los bancos lo lean bien al escanear o al importarlo desde la galería.
 */
export async function uploadGiftQr(req: Request, res: Response) {
  const file = req.file;
  if (!file) throw new HttpError(400, 'NO_FILE', 'Adjunta la imagen del QR');
  let png: Buffer;
  try {
    png = await sharp(file.buffer)
      .rotate()
      .resize(900, 900, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .png({ palette: true, colors: 64, compressionLevel: 9 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'INVALID_IMAGE', 'No se pudo leer la imagen. Prueba con JPG o PNG.');
  }
  const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
  if (dataUrl.length > 150_000) {
    throw new HttpError(400, 'QR_TOO_LARGE', 'La imagen es muy pesada: recórtala para que solo se vea el QR');
  }
  res.json({ qrImage: dataUrl });
}
