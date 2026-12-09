import { customAlphabet } from 'nanoid';
import { env } from '../config/env.js';

/**
 * 36 caracteres alfanuméricos (~214 bits de entropía): imposible de adivinar.
 * Sin "-" ni "_": WhatsApp los toma como formato (_cursiva_) o los deja fuera
 * del link al final, y el invitado recibía un link cortado.
 */
export const TOKEN_LENGTH = 36;
export const TOKEN_REGEX = /^[A-Za-z0-9_-]{32,64}$/;
const generate = customAlphabet('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', TOKEN_LENGTH);

/**
 * Con 24 caracteres correctos (~143 bits) un link dañado (cortado, o con texto
 * pegado al final) sigue identificando una sola invitación sin poder adivinarse.
 */
export const TOKEN_REPAIR_PREFIX = 24;

export function generateToken(): string {
  return generate();
}

/** Primer tramo válido del token recibido, sin espacios, signos ni caracteres invisibles. */
export function tokenRepairCandidate(raw: string): string | null {
  const match = raw.match(/[A-Za-z0-9_-]{24,}/);
  return match ? match[0].slice(0, TOKEN_REPAIR_PREFIX) : null;
}

export function invitationUrl(token: string): string {
  return `${env.CLIENT_URL}/i/${token}`;
}
