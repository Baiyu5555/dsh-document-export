/**
 * Conversation document export — Host half.
 *
 * Registers two authenticated same-origin routes. They read the current Session
 * through sessionQuery and return a compact summary or a directly downloadable
 * Word (.docx) / PDF (.pdf) file. No external service is contacted.
 */

import {
  BUILD_PATH,
  SUMMARY_PATH,
  createBuildHandler,
  createSummaryHandler,
} from './src/production.js'

export const name = 'document-export'
export const inject = ['sessionQuery', 'webServer', 'connection']

export function apply(ctx) {
  const trustedHosts = []
  const pushHost = (value) => {
    if (typeof value === 'string' && value !== '' && !trustedHosts.includes(value)) trustedHosts.push(value)
  }
  try {
    const startup = ctx.get?.('webStartup')
    if (Array.isArray(startup?.trustedHosts)) for (const host of startup.trustedHosts) pushHost(host)
  } catch {
    // Optional in some carriers.
  }
  try {
    const runtime = ctx.get?.('webRuntime')
    if (Array.isArray(runtime?.trustedHosts)) for (const host of runtime.trustedHosts) pushHost(host)
  } catch {
    // Optional in some carriers.
  }
  try {
    pushHost(new URL(ctx.webServer.getOrigin()).host)
  } catch {
    try {
      pushHost(new URL(ctx.get?.('webApp')?.getAdvertisedUrl?.()).host)
    } catch {
      // The request fence also accepts loopback addresses.
    }
  }

  const connection = ctx.get?.('connection') ?? ctx.connection
  const admitRequest = typeof connection?.requestRejection === 'function'
    ? (request) => connection.requestRejection(request)
    : undefined

  let log = null
  try {
    log = ctx.logger ?? ctx.get?.('logger') ?? null
  } catch {
    log = null
  }

  const deps = {
    trustedHosts,
    admitRequest,
    readSession: (sessionId) => ctx.sessionQuery.readSession(sessionId),
    listSessions: () => ctx.sessionQuery.listSessions(),
    getAttachments: () => ctx.get?.('attachments'),
    onError: (error) => {
      try {
        const value = error instanceof Error ? error : new Error(String(error))
        if (typeof log?.warn === 'function') log.warn(value)
        else if (typeof log?.error === 'function') log.error(value)
      } catch {
        // Ignore logger failures.
      }
    },
  }

  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: SUMMARY_PATH, handler: createSummaryHandler(deps) }),
    'document-export: conversation summary route',
  )
  ctx.effect(
    () => ctx.webServer.register({ kind: 'exact', path: BUILD_PATH, handler: createBuildHandler(deps) }),
    'document-export: Word/PDF build route',
  )
}

