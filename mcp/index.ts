// stdio entry point; Node (22.18+) runs the TypeScript directly, so there is no build step.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { createServer } from './server.ts'

const { CALDAV_URL, CALDAV_USER, CALDAV_TOKEN } = process.env
if (!CALDAV_URL || !CALDAV_USER || !CALDAV_TOKEN) {
  console.error('Set CALDAV_URL, CALDAV_USER and CALDAV_TOKEN')
  process.exit(1)
}

await createServer({
  url: CALDAV_URL.replace(/\/?$/, '/'),
  user: CALDAV_USER,
  token: CALDAV_TOKEN
}).connect(new StdioServerTransport())
