import { Readable } from 'node:stream'

export const DAY_ONE = Date.UTC(2026, 11, 20, 10, 0, 0)
export const DAY_TWO = Date.UTC(2026, 11, 20, 10, 5, 0)
export const EXPORTED_AT = Date.UTC(2026, 11, 21, 2, 30, 0)

const RICH_ANSWER = [
  '当然可以。把这段对话装订成册，只要三步：',
  '',
  '## 三个步骤',
  '',
  '1. **选纸**：纸色决定阅读时的心情。',
  '2. 收下 HTML，或交给系统打印成 PDF。',
  '3. 在夜里也可以换一张深色纸。',
  '',
  '> 慢一点读，反而更快抵达。',
  '',
  '| 纸色 | 气质 | 适合 |',
  '| :--- | :---: | ---: |',
  '| 素笺 | 温暖 | 午后 |',
  '| 夜航 | 沉静 | 深夜 |',
  '',
  '```js',
  'const edition = "clearly written"',
  'console.log(edition)',
  '```',
  '',
  '- [x] 可读',
  '- [ ] 可打印',
  '',
  '临时令牌 sk-test-1234567890abcdefghijklmnop 已放在 D:\\Users\\demo\\note.txt，联系 hello@example.com。',
].join('\n')

/** A compact but feature-rich synthetic DSH session log. */
export function sampleEvents({ image = false } = {}) {
  const events = [
    { type: 'session', version: 4, id: 'session-demo', createdAt: DAY_ONE, cwd: 'D:\\demo' },
    { type: 'session/title', seq: 1, time: DAY_ONE, data: { title: '把一天写成一首诗' } },
    { type: 'turn/start', seq: 2, time: DAY_ONE, data: { turn: 1 } },
    {
      type: 'user/message', seq: 3, time: DAY_ONE + 1, surfaceOp: 'append',
      data: { source: { kind: 'runtime-context' }, content: [{ type: 'text', text: 'RUNTIME-CONTEXT-MUST-NOT-APPEAR' }] },
    },
    {
      type: 'user/message', seq: 4, time: DAY_ONE + 2, surfaceOp: 'append',
      data: {
        source: { kind: 'user' },
        content: [{ type: 'text', text: '你好，能帮我把这段对话排成一本可读的小书吗？' }],
      },
    },
    {
      type: 'assistant/message', seq: 5, time: DAY_TWO, data: {
        turn: 1, step: 1,
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: '先想一下：用户要的是一本读起来舒服的小书。' },
            { type: 'tool-call', id: 'call_1', name: 'read', arguments: '{"file_path":"D:\\\\Users\\\\demo\\\\notes.md"}' },
          ],
        },
      },
    },
    {
      type: 'tool/result', seq: 6, time: DAY_TWO + 1, surfaceOp: 'append',
      data: { message: { role: 'tool', toolCallId: 'call_1', isError: false, content: [{ type: 'text', text: 'TOOL-RESULT-' + '甲'.repeat(40) }] } },
    },
    {
      type: 'assistant/message', seq: 7, time: DAY_TWO + 2, data: {
        turn: 1, step: 2,
        message: {
          role: 'assistant',
          content: [
            { type: 'reasoning', text: '再想一下：版式需要留白，代码也要好看。' },
            { type: 'text', text: '过程草稿：先看看行文，再决定版式。' },
            { type: 'tool-call', id: 'call_2', name: 'write', arguments: '{"path":"D:\\\\Users\\\\demo\\\\out.md","content":"# demo"}' },
          ],
        },
      },
    },
    {
      type: 'tool/result', seq: 8, time: DAY_TWO + 3, surfaceOp: 'append',
      data: { message: { role: 'tool', toolCallId: 'call_2', isError: true, content: [{ type: 'text', text: 'disk full' }] } },
    },
    {
      type: 'assistant/message', seq: 9, time: DAY_TWO + 4, data: {
        turn: 1, step: 3,
        message: {
          role: 'assistant',
          content: [{ type: 'reasoning', text: '最后整理答案。' }, { type: 'text', text: RICH_ANSWER }],
        },
      },
    },
    { type: 'turn/end', seq: 10, time: DAY_TWO + 5, data: { turn: 1 } },
    { type: 'turn/start', seq: 11, time: DAY_TWO + 100, data: { turn: 2 } },
    {
      type: 'user/message', seq: 12, time: DAY_TWO + 101, surfaceOp: 'append',
      data: {
        source: { kind: 'user' },
        content: image
          ? [
              { type: 'text', text: '再看看这张小图，然后告诉我你的感受。' },
              { type: 'image', attachment: { attachmentId: 'att-1', name: 'painted-sky.png', mediaType: 'image/png', bytes: 1200, width: 320, height: 180 } },
            ]
          : [{ type: 'text', text: '再看看这段话，然后告诉我你的感受。' }],
      },
    },
    {
      type: 'assistant/message', seq: 13, time: DAY_TWO + 102, data: {
        turn: 2, step: 1,
        message: {
          role: 'assistant',
          content: [{ type: 'text', text: '它让人想到傍晚的风，安静，却一直在往前走。你也可以保留自己的节奏。' }],
        },
      },
    },
    { type: 'turn/end', seq: 14, time: DAY_TWO + 103, data: { turn: 2 } },
    // A previous question that the user later rewound: it must stay hidden.
    { type: 'turn/start', seq: 20, time: DAY_TWO + 200, data: { turn: 3 } },
    {
      type: 'user/message', seq: 21, time: DAY_TWO + 201, surfaceOp: 'append',
      data: { source: { kind: 'user' }, content: [{ type: 'text', text: 'REWOUND-QUESTION-MUST-NOT-APPEAR' }] },
    },
    {
      type: 'assistant/message', seq: 22, time: DAY_TWO + 202, data: {
        turn: 3, step: 1, message: { role: 'assistant', content: [{ type: 'text', text: 'REWOUND-ANSWER-MUST-NOT-APPEAR' }] },
      },
    },
    { type: 'turn/end', seq: 23, time: DAY_TWO + 203, data: { turn: 3 } },
    {
      type: 'user/message', seq: 24, time: DAY_TWO + 300,
      surfaceOp: { op: 'replace', startSeq: 21, endSeq: 22 },
      data: { source: { kind: 'dsh-rewind' }, content: [{ type: 'text', text: 'rewind marker' }] },
    },
  ]
  return events
}

/** A second fixture: an in-progress turn with commentary, tools and no final answer yet. */
export function inProgressEvents() {
  return [
    { type: 'session/title', seq: 1, time: DAY_ONE, data: { title: '仍在进行的一轮' } },
    { type: 'turn/start', seq: 2, time: DAY_ONE, data: { turn: 1 } },
    { type: 'user/message', seq: 3, time: DAY_ONE + 1, surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '帮我查一下今天的安排。' }] } },
    {
      type: 'assistant/message', seq: 4, time: DAY_ONE + 2, data: {
        turn: 1, step: 1, message: { role: 'assistant', content: [{ type: 'reasoning', text: '需要先读取日程。' }, { type: 'tool-call', id: 'c1', name: 'calendar', arguments: '{}' }] },
      },
    },
    { type: 'tool/result', seq: 5, time: DAY_ONE + 3, surfaceOp: 'append', data: { message: { role: 'tool', toolCallId: 'c1', content: [{ type: 'text', text: '{}' }], isError: false } } },
  ]
}

/** A tiny request/response pair that speaks the Node IncomingMessage API used by the routes. */
export class FakeResponse {
  constructor() {
    this.statusCode = 0
    this.headers = {}
    this.body = ''
    this.headersSent = false
    this.ended = false
    this._resolve = null
    this.done = new Promise((resolve) => { this._resolve = resolve })
  }

  writeHead(status, headers) {
    this.statusCode = status
    this.headers = Object.fromEntries(Object.entries(headers || {}).map(([key, value]) => [key.toLowerCase(), value]))
    this.headersSent = true
  }

  end(chunk = '') {
    if (chunk !== undefined && chunk !== null) this.body += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk)
    this.ended = true
    if (this._resolve) this._resolve()
  }

  json() {
    return JSON.parse(this.body)
  }
}

export function makeRequest(body, options = {}) {
  const payload = typeof body === 'string' ? body : JSON.stringify(body)
  const stream = Readable.from(payload === '' ? [] : [Buffer.from(payload, 'utf8')])
  stream.method = options.method || 'POST'
  stream.headers = {
    host: '127.0.0.1:62648',
    origin: 'http://127.0.0.1:62648',
    'content-type': 'application/json',
    'sec-fetch-site': 'same-origin',
    ...(options.headers || {}),
  }
  return stream
}
