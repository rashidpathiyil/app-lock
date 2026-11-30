import { defineEventHandler } from 'h3'

// event.$fetch forwards the incoming request's headers, including the login cookie.
export default defineEventHandler(event => event.$fetch('/api/data'))
