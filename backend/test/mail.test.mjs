import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { sendReset } from '../auth.mjs'

test('Reset-Mail erreicht einen lokalen SMTP-Empfänger', async () => {
  let message = ''
  const smtp = createServer((socket) => {
    socket.setEncoding('utf8')
    socket.write('220 localhost ESMTP test\r\n')
    let buffer = '',
      inData = false
    socket.on('data', (chunk) => {
      buffer += chunk
      let end
      while ((end = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, end)
        buffer = buffer.slice(end + 2)
        if (inData) {
          if (line === '.') {
            inData = false
            socket.write('250 queued\r\n')
          } else message += line + '\n'
        } else if (line === 'DATA') {
          inData = true
          socket.write('354 send data\r\n')
        } else if (line === 'QUIT') socket.end('221 bye\r\n')
        else socket.write('250 localhost\r\n')
      }
    })
  })
  await new Promise((r) => smtp.listen(0, '127.0.0.1', r))
  const original = {
    SMTP_URL: process.env.SMTP_URL,
    MAIL_FROM: process.env.MAIL_FROM,
  }
  try {
    process.env.SMTP_URL = 'smtp://127.0.0.1:' + smtp.address().port
    process.env.MAIL_FROM = 'okhockey@example.invalid'
    await sendReset('test@example.invalid', 'a1b2c3-test-code')
    assert.match(message, /To: test@example.invalid/i)
    assert.match(message, /a1b2c3-test-code/)
  } finally {
    for (const [k, v] of Object.entries(original)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
    await new Promise((r) => smtp.close(r))
  }
})
