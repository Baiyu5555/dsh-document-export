import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = fs.readFileSync(path.join(root, 'client.js'), 'utf8')
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

function loadClient() {
  let captured = null
  const sandbox = {
    window: { __ModuleLoader__: { load(config) { captured = config } } },
    navigator: { language: 'zh-CN' },
    console,
  }
  sandbox.globalThis = sandbox
  vm.runInNewContext(source, sandbox, { filename: 'client.js' })
  assert.ok(captured, 'module loader registration must exist')
  const fakeReact = () => ({
    createElement() { return {} },
    Fragment: Symbol.for('react.fragment'),
    useRef(value) { return { current: value } },
    useState(value) { return [value, () => {}] },
    useEffect() {},
    useSyncExternalStore(_subscribe, getSnapshot) { return getSnapshot() },
  })
  function fakeRequire(id) {
    if (id === 'react') return fakeReact()
    if (id === 'react-dom') return { createPortal(node) { return node } }
    throw new Error('unexpected require: ' + id)
  }
  return { captured, exports: captured.factory(fakeRequire) }
}

test('client registers under the package name, uses no external modules, and has a plain UI', () => {
  const { captured, exports } = loadClient()
  assert.equal(captured.id, pkg.name)
  assert.deepEqual(Array.from(exports.inject), ['slots', 'locale'])
  assert.equal(typeof exports.apply, 'function')
  assert.ok(exports.__test.STYLE.length > 3000)
  assert.equal(source.includes("require('@deepseek-ai/"), false)
  assert.equal(source.includes('http://') || source.includes('https://'), false)
  assert.equal(/墨卷|MOJUAN|装帧|成卷|纸色/.test(source), false)
  assert.equal(source.includes("useState('docx')"), true, 'Word is the default download format')
  assert.equal(source.includes('base64ToBlob'), true)
  assert.equal(source.includes('downloadBlob'), true)
  assert.equal(source.includes("id: 'md', name: t('formatMd')"), true, 'Markdown is the third format option')
  assert.equal(source.includes("scopeMode === 'custom'"), true, 'the dialog includes custom turn picking')
  assert.equal(source.includes('selection,'), true, 'the build request carries the selected turn range')
  assert.equal(source.includes('window.print'), false, 'the clean exporter downloads files directly; it does not use a print dialog')
})

test('dictionaries have identical keys, matching placeholders, and cover all t()/tCount() keys', () => {
  const { exports } = loadClient()
  const { DICT } = exports.__test
  const zhKeys = Object.keys(DICT.zh).sort()
  const enKeys = Object.keys(DICT.en).sort()
  assert.deepEqual(zhKeys, enKeys)
  const placeholders = (value) => [...String(value).matchAll(/\{([a-zA-Z0-9_]+)\}/gu)].map((m) => m[1]).sort()
  for (const key of zhKeys) {
    assert.deepEqual(placeholders(DICT.zh[key]), placeholders(DICT.en[key]), `placeholder mismatch for ${key}`)
    assert.ok(String(DICT.zh[key]).length > 0)
    assert.ok(String(DICT.en[key]).length > 0)
  }
  const used = new Set([
    ...[...source.matchAll(/\bt(?:Count)?\('([A-Za-z0-9_]+)'/gu)].map((m) => m[1]),
    'availableReasoning', 'availableTools', 'availableIntermediate',
  ])
  for (const key of used) assert.ok(Object.hasOwn(DICT.zh, key), `missing zh UI string: ${key}`)
  for (const key of ['availableReasoningOne', 'availableToolsOne', 'availableIntermediateOne', 'successRedactedOne']) {
    assert.ok(Object.hasOwn(DICT.zh, key) && Object.hasOwn(DICT.en, key), key)
  }
  assert.ok(used.size >= 45)
})

test('styles use only inspected DSH theme tokens and no remote resources', () => {
  const { exports } = loadClient()
  const { STYLE } = exports.__test
  const tokens = [...STYLE.matchAll(/var\((--dsw-[a-z0-9-]+)/gu)].map((m) => m[1])
  const allowed = new Set([
    '--dsw-alias-bg-base', '--dsw-alias-bg-layer-1', '--dsw-alias-bg-layer-2', '--dsw-alias-bg-overlay',
    '--dsw-alias-border-l1', '--dsw-alias-border-l2', '--dsw-alias-brand-primary',
    '--dsw-alias-label-primary', '--dsw-alias-label-secondary',
    '--dsw-alias-state-error-primary', '--dsw-alias-state-idle-primary',
    '--dsw-alias-state-success-primary', '--dsw-alias-state-warn-primary',
    '--dsw-specific-sidebar-fill',
  ])
  assert.ok(tokens.length > 40)
  for (const token of tokens) assert.ok(allowed.has(token), `unexpected theme token: ${token}`)
  assert.equal(/url\(\s*["']?https?:/iu.test(STYLE), false)
  assert.equal(/@import/iu.test(STYLE), false)
  assert.equal(/backdrop-filter/iu.test(STYLE), false, 'dialog intentionally stays plain and light')
})

test('apply registers locale dictionaries, one style effect and the header export action', () => {
  const { exports } = loadClient()
  const effects = []
  const registered = []
  let injectedKey = ''
  let slotOptions = null
  let slotComponent = null
  const localeSnapshot = { active: 'zh-CN', revision: 1 }
  const locale = {
    getLocale: () => localeSnapshot,
    getSnapshot: () => localeSnapshot,
    subscribe: () => () => {},
    register(namespace, code, dict) { registered.push({ namespace, code, keys: Object.keys(dict).length }); return () => {} },
    bind(namespace) {
      assert.equal(namespace, 'document-export')
      return (key) => exports.__test.DICT.zh[key]
    },
  }
  const ctx = {
    get(name) { return name === 'locale' ? locale : undefined },
    effect(fn, label) { const dispose = fn(); effects.push({ label, dispose }); return dispose },
    slots: {
      inject(key, callback) { injectedKey = key; return callback() },
      register(options, component) { slotOptions = options; slotComponent = component; return () => {} },
    },
  }
  exports.apply(ctx)
  assert.deepEqual(registered.map((item) => item.code).sort(), ['en', 'zh'])
  assert.ok(registered.every((item) => item.namespace === 'document-export' && item.keys > 45))
  assert.equal(effects.length, 3)
  assert.ok(effects.some((item) => item.label.includes('styles')))
  assert.equal(injectedKey, 'conversation.session.header.utilities')
  assert.equal(slotOptions.id, 'document-export')
  assert.equal(slotOptions.name, 'conversation.session.header.utilities')
  assert.equal(slotOptions.order, 18)
  assert.equal(typeof slotComponent, 'function')
  assert.equal(slotOptions.label(), '导出对话')
})

test('package manifest, display metadata and icons are coherent and non-decorative', () => {
  assert.equal(pkg.name, '@local/dsh-document-export')
  assert.equal(pkg.version, '1.1.0')
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.engines.dsh, '^0.3.0-rc.4')
  assert.equal(pkg.exports['./client'], './client.js')
  assert.equal(pkg.exports['./icon'], './icon.svg')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual(pkg.dsh.client.inject, ['@deepseek-ai/dsh-client-ui-conversation'])
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ['docx', 'marked', 'pdfkit'])
  for (const dep of Object.values(pkg.dependencies)) assert.match(dep, /^\d+\.\d+\.\d+$/u)
  for (const file of ['index.js', 'client.js', 'icon.svg', 'cordis.patch.yml', 'locale/zh.json', 'locale/en.json', 'README.md', 'LICENSE']) {
    assert.equal(fs.existsSync(path.join(root, file)), true, file)
  }
  assert.ok(fs.statSync(path.join(root, 'icon.svg')).size < 256 * 1024)
  const icon = fs.readFileSync(path.join(root, 'icon.svg'), 'utf8')
  assert.match(icon, /width="36" height="36" viewBox="0 0 36 36"/u)
  assert.equal(/<style|<script|<foreignObject|<image/iu.test(icon), false)
  for (const locale of ['zh', 'en']) {
    const value = JSON.parse(fs.readFileSync(path.join(root, 'locale', locale + '.json'), 'utf8'))
    assert.ok(value.meta.title.length > 2)
    assert.ok(value.meta.description.length > 120)
    assert.equal(/墨卷|装帧/u.test(JSON.stringify(value)), false)
    assert.match(value.meta.description, /Word/u)
    assert.match(value.meta.description, /PDF/u)
    assert.match(value.meta.description, /Markdown/u)
    assert.match(value.meta.description, locale === 'zh' ? /前几轮/u : /first few turns/u)
  }
})
