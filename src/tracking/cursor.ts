import { createHash } from 'node:crypto';
import { RpcFailure } from '../messaging/messages';

/** Posición dentro de una lista ordenada por fecha e id descendentes. */
export interface CursorPosition {
  createdAt: string;
  id: string;
}

/** Alcance al que pertenece un cursor: sujeto, operación y filtros. */
export interface CursorScope {
  subjectId: string;
  operation: string;
  filter?: string;
}

interface CursorBody {
  v: 1;
  s: string;
  o: string;
  f: string;
  t: string;
  i: string;
}

function scopeHash(scope: CursorScope): string {
  return createHash('sha256').update(`${scope.subjectId}|${scope.operation}|${scope.filter ?? ''}`).digest('base64url').slice(0, 22);
}

/** Codifica un cursor opaco ligado al alcance (no expone el subjectId). */
export function encodeCursor(position: CursorPosition, scope: CursorScope): string {
  const body: CursorBody = { v: 1, s: scopeHash(scope), o: scope.operation, f: scope.filter ?? '', t: position.createdAt, i: position.id };
  return Buffer.from(JSON.stringify(body)).toString('base64url');
}

/**
 * Decodifica un cursor y verifica que pertenezca al mismo sujeto, operación y filtros.
 * @throws RpcFailure BAD_USER_INPUT si es inválido o ajeno.
 */
export function decodeCursor(cursor: string, scope: CursorScope): CursorPosition {
  try {
    const body = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as Partial<CursorBody>;
    if (body.v === 1 && body.s === scopeHash(scope) && typeof body.t === 'string' && Number.isFinite(Date.parse(body.t)) &&
        typeof body.i === 'string' && body.i.length > 0 && body.i.length <= 128) {
      return { createdAt: body.t, id: body.i };
    }
  } catch {
    // Se informa abajo como entrada inválida.
  }
  throw new RpcFailure('BAD_USER_INPUT', 'Cursor inválido.');
}

/** Orden estable: fecha descendente y luego id descendente. */
export function compareDesc(a: CursorPosition, b: CursorPosition): number {
  return b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id);
}

/** Devuelve los elementos posteriores a `after` (ya ordenados) y como máximo `first + 1`. */
export function sliceAfter<T extends CursorPosition>(sorted: T[], first: number, after?: CursorPosition): T[] {
  const start = after ? sorted.findIndex((item) => compareDesc(after, item) < 0) : 0;
  return start < 0 ? [] : sorted.slice(start, start + first + 1);
}
