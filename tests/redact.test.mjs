import test from 'node:test'
import assert from 'node:assert/strict'
import { createRedactionReport, redactConversation, redactString } from '../src/redact.js'
import { extractConversation } from '../src/extract.js'
import { sampleEvents } from './helpers.mjs'

test('masks private keys, tokens, credentials, emails, paths, phones and IPs', () => {
  const report = createRedactionReport()
  const source = [
    'api_key: sk-test-1234567890abcdefghijklmnop',
    'github token ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'Authorization: Bearer abcdef1234567890.xyz',
    'password = "correct-horse-battery"',
    '{"client_secret":"my-super-secret-value"}',
    '联系 hello@example.com 或 +86 13800138000。',
    '路径 D:\\Users\\demo\\private.txt 和 /home/alice/secret.txt',
    '服务在 192.168.1.20 上。',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIEowIBAAKCAQEAtotallyfake\n-----END RSA PRIVATE KEY-----',
    'jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.c2lnbmF0dXJlLXRlc3Q',
  ].join('\n')
  const output = redactString(source, report)
  assert.match(output, /api_key: \[REDACTED\]/u)
  assert.match(output, /ghp_\[TOKEN\]|\[TOKEN\]/u)
  assert.equal(output.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.equal(output.includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), false)
  assert.equal(output.includes('abcdef1234567890.xyz'), false)
  assert.equal(output.includes('correct-horse-battery'), false)
  assert.equal(output.includes('my-super-secret-value'), false)
  assert.equal(output.includes('hello@example.com'), false)
  assert.equal(output.includes('13800138000'), false)
  assert.equal(output.includes('D:\\Users\\demo\\private.txt'), false)
  assert.equal(output.includes('/home/alice/secret.txt'), false)
  assert.equal(output.includes('192.168.1.20'), false)
  assert.equal(output.includes('MIIEowIBAAKCAQEAtotallyfake'), false)
  assert.equal(output.includes('c2lnbmF0dXJlLXRlc3Q'), false)
  assert.match(output, /\[EMAIL\]/u)
  assert.match(output, /\[PHONE\]/u)
  assert.match(output, /\[PATH\]/u)
  assert.match(output, /\[IP\]/u)
  assert.match(output, /\[PRIVATE_KEY\]/u)
  assert.ok(report.total >= 10)
  for (const category of ['privateKey', 'secret', 'authorization', 'token', 'jwt', 'email', 'path', 'phone', 'ip']) {
    assert.ok((report.categories[category] || 0) >= 1, `${category} should be counted`)
  }
})

test('leaves ordinary prose and harmless identifiers intact', () => {
  const report = createRedactionReport()
  const source = '把这一段排版成一本小书，使用 HTML 与 PDF。版本 0.3.0-rc.4，共 3 轮对话。'
  assert.equal(redactString(source, report), source)
  assert.equal(report.total, 0)
})

test('does not mangle labels when a quoted JSON key contains a secret', () => {
  const report = createRedactionReport()
  const output = redactString('{"api_key": "sk-test-1234567890abcdefghijklmnop", "mode":"quiet"}', report)
  assert.equal(output, '{"api_key": "[REDACTED]", "mode":"quiet"}')
  assert.equal(report.total, 1)
})

test('redacts the whole conversation copy, including title and optional details', () => {
  const conversation = extractConversation(sampleEvents())
  const result = redactConversation(conversation, true)
  const json = JSON.stringify(result.conversation)
  assert.equal(result.conversation.title, conversation.title)
  assert.equal(json.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.equal(json.includes('D:\\\\Users\\\\demo\\\\note.txt'), false)
  assert.equal(json.includes('hello@example.com'), false)
  assert.equal(json.includes('D:\\\\Users\\\\demo\\\\notes.md'), false)
  assert.equal(json.includes('D:\\\\Users\\\\demo\\\\out.md'), false)
  assert.ok(result.report.total >= 4)
  assert.match(result.conversation.turns[0].toolCalls[0].arguments, /\[PATH\]/u)
  // The original remains untouched: redaction always works on a copy.
  assert.match(conversation.turns[0].answer.text, /hello@example\.com/u)
  const raw = redactConversation(conversation, false)
  assert.equal(raw.conversation, conversation)
  assert.equal(raw.report.total, 0)
})

test('redacts the title used in filename and document', () => {
  const conversation = extractConversation(sampleEvents())
  conversation.title = '关于 hello@example.com 的 sk-test-1234567890abcdefghijklmnop 讨论'
  const result = redactConversation(conversation, true)
  assert.equal(result.conversation.title.includes('hello@example.com'), false)
  assert.equal(result.conversation.title.includes('sk-test-1234567890abcdefghijklmnop'), false)
  assert.match(result.conversation.title, /\[EMAIL\]/u)
  assert.match(result.conversation.title, /\[REDACTED\]|\[TOKEN\]/u)
})

