import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { Pool } from 'pg'
import { z } from 'zod'
import { browse, filters, Rejection } from '../../../packages/commerce/src/catalog.js'
import { change, mutate, viewCart } from '../../../packages/commerce/src/cart.js'
import { place, placement, preview, previewInput } from '../../../packages/commerce/src/checkout.js'
import { track } from '../../../packages/commerce/src/lifecycle.js'
import { browseOutput, cartOutput, placeOutput, previewOutput, trackOutput } from './outputs.js'

async function respond<T>(work: () => Promise<T>, schema: z.ZodType) {
  try {
    // Convert database timestamps to the same JSON representation returned in text.
    const value: unknown = JSON.parse(JSON.stringify(await work()))
    const output = schema.parse(value) as Record<string, unknown>
    return { content: [{ type: 'text' as const, text: JSON.stringify(output) }], structuredContent: output }
  } catch (error) {
    const rejection = error instanceof Rejection
      ? { code: error.code, message: error.message }
      : error instanceof z.ZodError
        ? { code: 'INVALID_INPUT', message: 'Check fields and values.' }
        : { code: 'INTERNAL', message: 'The operation could not be completed. Check status before retrying.' }
    return { isError: true, content: [{ type: 'text' as const, text: JSON.stringify(rejection) }] }
  }
}

export function registerTools(server: McpServer, pool: Pool, owner: string) {
  server.registerTool('search_restaurants', {
    description: 'Search eligible dishes in the customer city. Prices are rupees and ETA is estimated.',
    inputSchema: filters, outputSchema: browseOutput
  }, async input => respond(() => browse(pool, owner, filters.parse(input)), browseOutput))

  server.registerTool('get_menu', {
    description: 'Read a restaurant menu with eligibility and safety information.',
    inputSchema: filters.extend({ restaurant_id: z.string().regex(/^R\d{3}$/) }), outputSchema: browseOutput
  }, async ({ restaurant_id, ...input }) =>
    respond(() => browse(pool, owner, filters.parse(input), restaurant_id), browseOutput))

  server.registerTool('add_to_cart', {
    description: 'Validate and apply a cart edit. Preserve active constraints. Obtain user approval before a switch or budget/ETA revision.',
    inputSchema: change, outputSchema: cartOutput
  }, async input => respond(() => mutate(pool, owner, change.parse(input)), cartOutput))

  server.registerTool('view_cart', {
    description: 'Read the current versioned cart and its total.',
    inputSchema: z.strictObject({}), outputSchema: cartOutput
  }, async () => respond(() => viewCart(pool, owner), cartOutput))

  server.registerTool('preview_order', {
    description: 'Revalidate the current cart and return a short-lived confirmation for the user to review.',
    inputSchema: previewInput, outputSchema: previewOutput
  }, async input => respond(() => preview(pool, owner, previewInput.parse(input)), previewOutput))

  server.registerTool('place_order', {
    description: 'Place only after explicit user approval of the preview. A separate approval is required above ₹2,000.',
    inputSchema: placement, outputSchema: placeOutput
  }, async input => respond(() => place(pool, owner, placement.parse(input)), placeOutput))

  const orderInput = z.strictObject({ order_id: z.uuid() })
  server.registerTool('track_order', {
    description: 'Read the status and event timeline for your order.',
    inputSchema: orderInput, outputSchema: trackOutput
  }, async ({ order_id }) => respond(() => track(pool, owner, order_id), trackOutput))

  server.registerTool('cancel_order', {
    description: 'Cancel your order before preparation begins.',
    inputSchema: orderInput, outputSchema: trackOutput
  }, async ({ order_id }) => respond(async () => {
    const result = await track(pool, owner, order_id, true)
    if (result.status !== 'CANCELLED') throw new Rejection('TOO_LATE', 'Cancellation closes at preparation.')
    return result
  }, trackOutput))
}
