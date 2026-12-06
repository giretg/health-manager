import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { Vault } from './vault.js'
import { createServer } from './server.js'

const vault = new Vault(Vault.defaultRoot())
const server = await createServer(vault)
await server.connect(new StdioServerTransport())
console.error(`egeszseg-wiki fut, mappa: ${vault.root}`)
