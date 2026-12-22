/**
 * Generate the study/work sample files shipped in examples/.
 * Run from the package root: npm run make-samples
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { extractConversation } from '../src/extract.js'
import { buildDocument } from '../src/production.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const start = Date.UTC(2026, 11, 20, 12, 10, 0)
const at = (seconds) => start + seconds * 1000
const exportedAt = Date.UTC(2026, 11, 21, 2, 30, 0)

const questionOne = '我在准备英语听力考试，想把每周的复盘做得更有条理，也不想花太多时间。能给我一个简单、能坚持的模板吗？'

const answerOne = [
  '可以。把复盘目标定为 **“找出下周最值得改的一件事”**，而不是把所有错题重新做一遍。',
  '',
  '## 三步复盘',
  '',
  '1. **回看错题**：只记录错误类型，不必抄整段材料。例如：连读没听出、数字反应慢、转折词漏听。',
  '2. **归因**：每道错题只选一个主要原因。说不清时就标成“待确认”，不要硬猜。',
  '3. **定一个小动作**：下周只练一个可执行的动作。',
  '',
  '| 环节 | 要回答的问题 | 记录示例 |',
  '| :--- | :--- | :--- |',
  '| 回看 | 错在哪里？ | 第 3 题：没跟上转折 |',
  '| 归因 | 为什么会错？ | 听到 but 时注意力断了 |',
  '| 行动 | 下周怎么练？ | 每天精听 1 个转折句 |',
  '',
  '> 复盘不是给这一周打分，而是给下一周减少一点阻力。',
  '',
  '可以直接复制下面的记录模板：',
  '',
  '```text',
  '日期：',
  '错误类型：',
  '主要原因：',
  '下周的小动作：',
  '```',
  '',
  '- [x] 回看本周错题',
  '- [ ] 给每道错题写一个原因',
  '- [ ] 定下一个可执行的小动作',
  '',
  '如果愿意，也可以把“错误类型”做成固定选项，例如：连读、数字、转折、生词、走神。',
].join('\n')

const answerTwo = [
  '优先做 **第 3 步：定下一个下周能完成的小动作**。',
  '',
  '只有 20 分钟时，可以这样分配：',
  '',
  '- **5 分钟**：快速翻一遍本周错题，圈出重复出现的错误类型；',
  '- **5 分钟**：挑一道最典型的题，写下一个最可能的原因；',
  '- **10 分钟**：把原因改写成下周的小动作，并约定练习的时间和次数。',
  '',
  '小动作要具体到“什么时候、做什么、做多久”，例如：**每天晚上精听一个含转折词的句子，连续 5 天**。',
].join('\n')

const events = [
  { type: 'session', version: 4, id: 'session-study-sample', createdAt: at(0), cwd: 'D:\\学习' },
  { type: 'session/title', seq: 1, time: at(0), data: { title: '每周听力复盘：一个二十分钟的模板' } },
  { type: 'turn/start', seq: 2, time: at(1), data: { turn: 1 } },
  { type: 'user/message', seq: 3, time: at(2), surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: questionOne }] } },
  {
    type: 'assistant/message', seq: 4, time: at(5), data: {
      turn: 1, step: 1, message: {
        role: 'assistant', content: [
          { type: 'reasoning', text: '用户需要的是能坚持的轻量复盘模板。先查一下之前的复盘记录，避免提出过于复杂的步骤。' },
          { type: 'tool-call', id: 'call_notes', name: 'read', arguments: '{"path":"listening-review.md"}' },
        ],
      },
    },
  },
  {
    type: 'tool/result', seq: 5, time: at(6), surfaceOp: 'append', data: {
      message: { role: 'tool', toolCallId: 'call_notes', isError: false, content: [{ type: 'text', text: '上一次复盘：每天精听一个转折句，完成 4/5 天。\n最常错的类型：转折词漏听。' }] },
    },
  },
  {
    type: 'assistant/message', seq: 6, time: at(9), data: {
      turn: 1, step: 2, message: {
        role: 'assistant', content: [{ type: 'text', text: '我先把模板压缩成回看、归因、行动三步，并保留一份可以直接复制的记录格式。' }],
      },
    },
  },
  {
    type: 'assistant/message', seq: 7, time: at(14), data: {
      turn: 1, step: 3, message: {
        role: 'assistant', content: [
          { type: 'reasoning', text: '最终回答要短、可执行。三步加上一个表格和模板就够了，不额外增加工具或复杂规则。' },
          { type: 'text', text: answerOne },
        ],
      },
    },
  },
  { type: 'turn/end', seq: 8, time: at(15), data: { turn: 1 } },
  { type: 'turn/start', seq: 9, time: at(60), data: { turn: 2 } },
  { type: 'user/message', seq: 10, time: at(61), surfaceOp: 'append', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '如果这周只有 20 分钟，应该优先做哪一步？' }] } },
  {
    type: 'assistant/message', seq: 11, time: at(64), data: {
      turn: 2, step: 1, message: {
        role: 'assistant', content: [
          { type: 'reasoning', text: '时间有限时，应该优先选择能直接改变下周行为的那一步。' },
          { type: 'text', text: answerTwo },
        ],
      },
    },
  },
  { type: 'turn/end', seq: 12, time: at(65), data: { turn: 2 } },
]

const conversation = extractConversation(events)
const outputs = [
  ['sample-study.docx', { format: 'docx', lang: 'zh', redact: true }],
  ['sample-study.pdf', { format: 'pdf', lang: 'zh', redact: true }],
  ['sample-study.md', { format: 'md', lang: 'zh', redact: true }],
  ['sample-study-full.pdf', { format: 'pdf', lang: 'zh', redact: true, includeReasoning: true, includeTools: true, includeIntermediate: true }],
  ['sample-study-full.md', { format: 'md', lang: 'zh', redact: true, includeReasoning: true, includeTools: true, includeIntermediate: true }],
  ['sample-study-last-turn.pdf', { format: 'pdf', lang: 'zh', redact: true, selection: { mode: 'last', count: 1 } }],
]
for (const [name, settings] of outputs) {
  const result = await buildDocument(conversation, settings, { exportedAt, imageData: new Map() })
  fs.writeFileSync(path.join(here, name), Buffer.from(result.base64, 'base64'))
  console.log(`${name}: ${result.size} bytes, ${result.stats.turns} turns`)
}
