import { isRecord } from '../lib/util'

export const PERMISSIONS = ['network', 'player', 'notifications', 'storage'] as const
export type Permission = (typeof PERMISSIONS)[number]

export interface Manifest {
  id: string
  name: string
  version: string
  description: string
  permissions: Permission[]
}

/** The manifest is a JSON comment at the top of the file: `/* @xmrsc { … } *​/`. */
export function readManifest(code: string): Manifest | null {
  const found = /^\s*\/\*\s*@xmrsc\s+(\{[\s\S]*?\})\s*\*\//.exec(code)
  if (!found || code.length > 512_000) return null
  try {
    const raw: unknown = JSON.parse(found[1]!)
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') return null
    if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(raw.id) || !raw.name.trim()) return null
    const asked = Array.isArray(raw.permissions) ? raw.permissions : []
    if (!asked.every((permission) => PERMISSIONS.includes(permission))) return null
    return {
      id: raw.id,
      name: raw.name.slice(0, 60),
      version: String(raw.version ?? '1.0.0').slice(0, 20),
      description: String(raw.description ?? '').slice(0, 200),
      permissions: asked
    }
  } catch {
    return null
  }
}
